// Corral's pure logic: no herdr or gpui imports, so tests run it under node (tests/*.test.mjs).
// tools/sync.sh copies this file into every mods/corral-*/ folder; edit shared/logic.js only.

// ---------- config ----------

export const DEFAULT_CONFIG = {
  folders: {},
  accounts: [
    { id: "claude", label: "Claude Code", short: "claude", kind: "claude", configDir: "~/.claude" },
    { id: "codex", label: "Codex", short: "codex", kind: "codex", home: "~/.codex" },
  ],
};

const COLORS = ["tide", "amber", "accent", "success"];

export function expand(path, home) {
  if (!path) return path;
  return path === "~" ? home : path.startsWith("~/") ? `${home}/${path.slice(2)}` : path;
}

// The config file's text, or null, to a usable config: bad parts fall back to defaults.
export function parseConfig(text) {
  let raw = null;
  try { raw = text ? JSON.parse(text) : null; } catch { raw = null; }
  const folders = raw && typeof raw.folders === "object" && !Array.isArray(raw.folders) ? raw.folders : {};
  const accounts = Array.isArray(raw?.accounts) && raw.accounts.length
    ? raw.accounts.filter((a) => a && typeof a.id === "string" && (a.kind === "claude" || a.kind === "codex"))
    : DEFAULT_CONFIG.accounts;
  return { folders, accounts: accounts.length ? accounts : DEFAULT_CONFIG.accounts, ok: raw !== null };
}

// A folder's color token: the config's, else one picked from its position.
export function folderColor(config, name, index = 0) {
  const c = config?.folders?.[name]?.color;
  return COLORS.includes(c) ? c : COLORS[index % COLORS.length];
}

export function folderShort(config, name) {
  return config?.folders?.[name]?.short || name;
}

// ---------- accounts per terminal ----------

// `ps -U <user> -eww -o command=` lines: a program, its arguments, then its environment.
// Returns { terminal: { program, env: { CLAUDE_CONFIG_DIR?, CODEX_HOME? } } } for agent processes.
export function parsePs(text) {
  const out = {};
  for (const line of String(text ?? "").split("\n")) {
    const m = line.match(/(?:^|\s)HC_TERMINAL_ID=(\S+)/);
    if (!m) continue;
    const first = line.trim().split(/\s+/)[0] ?? "";
    const program = first.split("/").pop();
    const kind = program === "claude" ? "claude" : program === "codex" ? "codex" : null;
    if (!kind) continue;
    const env = {};
    for (const k of ["CLAUDE_CONFIG_DIR", "CODEX_HOME"]) {
      const v = line.match(new RegExp(`(?:^|\\s)${k}=(\\S+)`));
      if (v) env[k] = v[1];
    }
    out[m[1]] = { program: kind, env };
  }
  return out;
}

const norm = (p) => (p ? p.replace(/\/+$/, "") : p);

// The account a process runs as: its config dir (or Codex home) matched against the config.
export function accountFor(proc, accounts, home) {
  if (!proc) return null;
  if (proc.program === "claude") {
    const dir = norm(expand(proc.env.CLAUDE_CONFIG_DIR ?? "~/.claude", home));
    return accounts.find((a) => a.kind === "claude" && norm(expand(a.configDir ?? "~/.claude", home)) === dir) ?? null;
  }
  const dir = norm(expand(proc.env.CODEX_HOME ?? "~/.codex", home));
  return accounts.find((a) => a.kind === "codex" && norm(expand(a.home ?? "~/.codex", home)) === dir) ?? null;
}

// ---------- folders and summaries ----------

const URGENT = { blocked: 0, done: 1, working: 2, idle: 3 };
export const urgent = (a, b) => (URGENT[a] ?? 4) - (URGENT[b] ?? 4);

// "1 need you · 2 working" for a folded folder; "" when nothing runs.
export function summary(statuses) {
  const n = (s) => statuses.filter((x) => x === s).length;
  const parts = [];
  if (n("blocked")) parts.push(`${n("blocked")} need you`);
  if (n("working")) parts.push(`${n("working")} working`);
  if (n("done")) parts.push(`${n("done")} done`);
  if (!parts.length && statuses.length) parts.push(`${statuses.length} idle`);
  return parts.join(" · ");
}

// "hc 2 subagents · 1 working"
export function subSummary(statuses) {
  const total = statuses.length;
  const head = `${total} ${total === 1 ? "subagent" : "subagents"}`;
  const rest = summary(statuses);
  return rest && !/^\d+ idle$/.test(rest) ? `${head} · ${rest}` : head;
}

// "4m", "1h 12m", "3d".
export function ago(ms) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "";
  const m = Math.floor(ms / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

// Tracks since when each agent has had its status. `prev`: last map; `list`: [{address, status, hint?}].
// `hint`: when an agent seen for the first time got its status (herdr's tab times), else now.
// Returns the new map (same object when nothing changed) and the transitions seen.
export function track(prev, list, now) {
  const next = {};
  const moves = [];
  let changed = false;
  for (const a of list) {
    const old = prev[a.address];
    if (old && old.status === a.status) next[a.address] = old;
    else {
      const at = old ? now : Math.min(now, a.hint ?? now);
      next[a.address] = { status: a.status, at };
      moves.push({ address: a.address, from: old?.status ?? null, to: a.status, at });
      changed = true;
    }
  }
  if (Object.keys(prev).some((k) => !(k in next))) changed = true;
  return { map: changed ? next : prev, moves };
}

// ---------- git ----------

// Prefix for git calls Corral makes on its own (status, ls-files, log, diff), so a repository's
// own .git/config is less able to run programs or take locks: no fsmonitor, no hooks, no
// external diff. Clean/smudge filters are turned off too, by name (gitArgs). Commands the
// person starts (commit) run plain git, hooks included.
export const SAFE_GIT = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false", "-c", "core.hooksPath=/dev/null", "-c", "diff.external="];

// `git config --get-regexp '^filter\.'` output to the filter names it defines.
export function filterNames(text) {
  const names = new Set();
  for (const line of String(text ?? "").split("\n")) {
    const m = line.match(/^filter\.(.+)\.(clean|smudge|process|required)\s/);
    if (m) names.add(m[1]);
  }
  return [...names];
}

// SAFE_GIT plus every named filter switched off.
export function gitArgs(filters = []) {
  return [...SAFE_GIT, ...filters.flatMap((n) => ["-c", `filter.${n}.clean=`, "-c", `filter.${n}.smudge=`, "-c", `filter.${n}.process=`, "-c", `filter.${n}.required=false`])];
}

// `git status --porcelain=v1 -z --no-renames` to [{ path, code, staged }]: code A (added or
// untracked), D (deleted) or M (anything else changed); staged when the index has the change.
export function parseStatus(text) {
  const out = [];
  for (const entry of String(text ?? "").split("\0")) {
    if (entry.length < 4) continue;
    const x = entry[0], y = entry[1], path = entry.slice(3);
    const code = x === "?" || x === "A" ? "A" : x === "D" || y === "D" ? "D" : "M";
    out.push({ path, code, staged: x !== " " && x !== "?" });
  }
  return out;
}

// ---------- the + menu ----------

const FALLBACK = { claude: "Claude Code", codex: "Codex", opencode: "OpenCode", antigravity: "Antigravity" };

// knownAgents() to the + menu's order: Claude Code, each extra Claude account with a `run`
// (config), Codex, OpenCode, Antigravity (`numbered`, 1 to 5 first); the other installed ones
// after (`others`). An agent Herdr doesn't list at all shows as not installed.
export function pickAgents(known, accounts) {
  const extra = (accounts ?? []).filter((a) => a.kind === "claude" && a.run).map((a) => ({ key: a.run, name: a.label }));
  const want = [{ key: "claude" }, ...extra, { key: "codex" }, { key: "opencode" }, { key: "antigravity" }];
  const used = new Set();
  const numbered = want.map((w) => {
    const hit = (known ?? []).find((k) => k.key === w.key || k.run?.[0] === w.key);
    if (hit) { used.add(hit.key); return hit; }
    return { key: w.key, name: w.name ?? FALLBACK[w.key] ?? w.key, run: [w.key], installed: false, icon: null, tint: false };
  });
  const others = (known ?? []).filter((k) => k.installed && !used.has(k.key));
  return { numbered, others };
}

// ---------- search ----------

// Subsequence match with a score: consecutive letters, word starts and the file name count
// more; shorter paths win ties. Returns the best `limit` items, best first.
export function score(text, query) {
  const t = text.toLowerCase(), q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return 0;
  const base = t.lastIndexOf("/") + 1;
  let ti = 0, s = 0, run = 0;
  for (const ch of q) {
    const at = t.indexOf(ch, ti);
    if (at < 0) return -1;
    run = at === ti ? run + 1 : 0;
    s += 1 + run * 2 + (at === 0 || "/-_. ".includes(t[at - 1]) ? 3 : 0) + (at >= base ? 1 : 0);
    ti = at + 1;
  }
  return s - t.length * 0.01;
}

export function fuzzy(items, query, limit = 50, key = (x) => x) {
  return items
    .map((x) => [x, score(key(x), query)])
    .filter(([, s]) => s >= 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([x]) => x);
}

// `git diff --numstat` to { path: { add, del } } (binary files count 0).
export function parseNumstat(text) {
  const out = {};
  for (const line of String(text ?? "").split("\n")) {
    const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (m) out[m[3]] = { add: Number(m[1]) || 0, del: Number(m[2]) || 0 };
  }
  return out;
}

// A unified diff to lines with a kind for coloring: add, del, hunk, meta, ctx. Tabs become spaces.
export function parseDiff(text, max = 1500) {
  const lines = String(text ?? "").replace(/\n$/, "").split("\n");
  const out = lines.slice(0, max).map((raw) => {
    const t = raw.replace(/\t/g, "    ");
    if (t.startsWith("+++") || t.startsWith("---") || t.startsWith("diff ") || t.startsWith("index ") || t.startsWith("new file") || t.startsWith("deleted file")) return { kind: "meta", text: t };
    if (t.startsWith("@@")) return { kind: "hunk", text: t };
    if (t.startsWith("+")) return { kind: "add", text: t };
    if (t.startsWith("-")) return { kind: "del", text: t };
    return { kind: "ctx", text: t };
  });
  if (lines.length > max) out.push({ kind: "meta", text: `… ${lines.length - max} more lines` });
  return out;
}

// ---------- pull requests ----------

// One check from gh's statusCheckRollup to { name, state, url, run, job }: state is passed,
// failed, running or skipped. `run`/`job`: GitHub Actions ids when the link has them.
export function check(c) {
  const name = c.name ?? c.context ?? "check";
  const url = c.detailsUrl ?? c.targetUrl ?? null;
  let state;
  if (c.__typename === "StatusContext" || c.state) {
    const s = String(c.state ?? "").toUpperCase();
    state = s === "SUCCESS" ? "passed" : s === "FAILURE" || s === "ERROR" ? "failed" : "running";
  } else if (String(c.status ?? "").toUpperCase() !== "COMPLETED") state = "running";
  else {
    const k = String(c.conclusion ?? "").toUpperCase();
    state = k === "SUCCESS" || k === "NEUTRAL" ? "passed" : k === "SKIPPED" || k === "STALE" ? "skipped" : "failed";
  }
  const m = url?.match(/\/actions\/runs\/(\d+)(?:\/job\/(\d+))?/);
  return { name, state, url, run: m?.[1] ?? null, job: m?.[2] ?? null, workflow: c.workflowName ?? null };
}

// A PR's checks summed up: state failed > running > passed > none, and counts.
export function ci(rollup) {
  const list = (rollup ?? []).map(check);
  const n = (s) => list.filter((x) => x.state === s).length;
  const state = n("failed") ? "failed" : n("running") ? "running" : n("passed") ? "passed" : "none";
  return { state, failed: n("failed"), running: n("running"), passed: n("passed"), list };
}

export const CI_WORD = { failed: "failing", running: "running", passed: "passing", none: "no checks" };

// ---------- issues ----------

// #123 and links to this repo's issues and pull requests in terminal text, the newest (lowest)
// line first. From herdr-issues by Jankees van Woezik (MIT).
export function mentions(text, repo) {
  const found = [];
  const pattern = new RegExp(`(?:^|[^\\w&/#])#(\\d{1,5})(?![\\w-])|github\\.com/${String(repo).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/(?:issues|pull)/(\\d+)`, "g");
  for (const line of String(text ?? "").split("\n").reverse()) {
    for (const m of line.matchAll(pattern)) {
      const n = Number(m[1] ?? m[2]);
      if (!found.includes(n)) found.push(n);
    }
  }
  return found;
}

// ---------- agent usage (quota) ----------
// The model follows herdr-agent-usage by senna (MIT): % left = 100 - used, tone by what's left
// (>= 50 success, >= 20 amber, else danger), and a run-out warning only when the window would
// empty before it resets.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function tone(left) {
  return left >= 50 ? "success" : left >= 20 ? "amber" : "danger";
}

export const PLAN = { claude_max: "Max", claude_pro: "Pro", claude_team: "Team", claude_enterprise: "Enterprise", plus: "Plus", pro: "Pro", team: "Team", free: "Free" };

// Least-squares slope of used% per minute over recent samples [[ms, used]]: needs at least
// 3 samples spanning 3 minutes within the last 20; null otherwise or when not rising.
export function recentRate(samples, now) {
  const s = (samples ?? []).filter(([t]) => now - t <= 20 * 60000);
  if (s.length < 3 || (s.at(-1)[0] - s[0][0]) < 3 * 60000) return null;
  const xs = s.map(([t]) => t / 60000), ys = s.map(([, u]) => u);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  const slope = den ? num / den : 0;
  return slope > 0 ? slope : null;
}

// Long windows: what's used spread over the time elapsed, at least 12 hours of it.
export function averageRate(used, windowMin, resetInMin) {
  if (!(used > 0)) return null;
  const elapsed = clamp(windowMin - resetInMin, 720, windowMin);
  return used / elapsed;
}

// One window: { used (0-100), resetsAt (ms), windowMin } to what the Dashboard shows.
export function windowView(w, now, samples) {
  if (!w || !Number.isFinite(w.used)) return null;
  const used = clamp(w.used, 0, 100);
  const left = Math.round(100 - used);
  const resetIn = Math.max(0, (w.resetsAt ?? now) - now);
  const resetMin = resetIn / 60000;
  const rate = w.windowMin <= 360 ? recentRate(samples, now) : averageRate(used, w.windowMin, resetMin);
  let runOut = null;
  if (left <= 0) runOut = 0;
  else if (rate) {
    const minutes = (100 - used) / rate;
    if (minutes < resetMin) runOut = minutes * 60000;
  }
  return { used, left, resetIn, tone: tone(left), runOut };
}

// Claude Code's statusLine payload saved by tools/claude-limits.mjs.
export function claudeFromStatusline(text) {
  try {
    const j = JSON.parse(text);
    const w = (x, min) => (x && Number.isFinite(x.usedPercentage) ? { used: x.usedPercentage, resetsAt: x.resetsAt * 1000, windowMin: min } : null);
    return { fiveHour: w(j.fiveHour, 300), sevenDay: w(j.sevenDay, 10080), at: j.fetchedAtMs ?? 0, source: "statusline" };
  } catch { return null; }
}

// ~/.claude.json's cachedUsageUtilization (refreshed by Claude Code now and then) and its plan.
export function claudeFromJson(text) {
  try {
    const j = JSON.parse(text);
    const c = j.cachedUsageUtilization;
    const w = (x, min) => (x && Number.isFinite(x.utilization) ? { used: x.utilization, resetsAt: Date.parse(x.resets_at), windowMin: min } : null);
    return {
      fiveHour: w(c?.utilization?.five_hour, 300), sevenDay: w(c?.utilization?.seven_day, 10080),
      at: c?.fetchedAtMs ?? 0, source: "claude.json",
      plan: PLAN[j.oauthAccount?.organizationType] ?? null,
    };
  } catch { return null; }
}

// The last rate_limits in Codex session lines (newest wins).
export function codexFromLines(text) {
  let best = null;
  for (const line of String(text ?? "").split("\n")) {
    if (!line.includes("rate_limits")) continue;
    try {
      const j = JSON.parse(line);
      const p = j.payload ?? {};
      const r = p.rate_limits ?? p.info?.rate_limits;
      if (!r) continue;
      const w = (x) => (x && Number.isFinite(x.used_percent) ? { used: x.used_percent, resetsAt: x.resets_at * 1000, windowMin: x.window_minutes } : null);
      best = { fiveHour: w(r.primary), sevenDay: w(r.secondary), at: Date.parse(j.timestamp) || 0, plan: PLAN[r.plan_type ?? p.plan_type] ?? null, source: "codex" };
    } catch { /* a cut line at the start of the tail */ }
  }
  return best;
}

// Newest reading wins; the plan comes from wherever it's known.
export function newest(...readings) {
  const list = readings.filter(Boolean);
  if (!list.length) return null;
  const best = list.reduce((a, b) => ((b.at ?? 0) > (a.at ?? 0) ? b : a));
  return { ...best, plan: best.plan ?? list.find((r) => r.plan)?.plan ?? null };
}

// "Runs out in about 40m"
export function runOutText(ms) {
  if (ms == null) return null;
  if (ms <= 0) return "Ran out";
  return `Runs out in about ${ago(ms)}`;
}

// A low account's agents can move to another account of the same kind with room:
// { from, to } when `from` has < 20% of its 5h window left and `to` has >= 50%.
export function suggestSwitch(cards) {
  for (const a of cards) {
    if (!a.fiveHour || a.fiveHour.left >= 20 || !a.folder) continue;
    const to = cards.find((b) => b !== a && b.kind === a.kind && b.fiveHour && b.fiveHour.left >= 50);
    if (to) return { from: a, to };
  }
  return null;
}

// ---------- untrusted text (issue titles and bodies come from anyone) ----------

// One line, no control or format characters (bidi marks included), at most `max` characters.
export function oneLine(text, max = 200) {
  const s = String(text ?? "").replace(/[\p{C}\u2028\u2029]+/gu, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

// Markdown whose only clickable links are http(s): other [text](url) links become their text,
// and bare scheme:// or file: URLs outside code become code spans (not autolinked). A second
// layer only: the view's on_link_click opens http(s) and nothing else.
export function safeMarkdown(md) {
  return String(md ?? "").split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, n) => {
    if (n % 2) return part;
    return part
      .replace(/!?\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (m, text, url) => (/^https?:\/\//i.test(url) ? m.replace(/^!/, "") : text))
      .replace(/<([a-z][a-z0-9+.-]*:[^>\s]+)>/gi, (m, url) => (/^https?:\/\//i.test(url) ? m : `\`${url}\``))
      .replace(/(^|[\s(])((?!https?:)[a-z][a-z0-9+.-]*:\/\/[^\s)]+|file:[^\s)]+)/gi, (_m, pre, url) => `${pre}\`${url}\``);
  }).join("");
}

// ---------- history (data/corral/history.jsonl, written by corral-core) ----------

export function parseHistory(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    if (!line.trim()) continue;
    try { const e = JSON.parse(line); if (Number.isFinite(e.t) && e.a && e.to) out.push(e); } catch { /* a cut first line */ }
  }
  return out.sort((a, b) => a.t - b.t);
}

const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// Working intervals [{ a, folder, from, to }] from status changes; an agent still working
// (`live`: { address: status }) runs until now.
export function intervals(events, live, now) {
  const open = {}, out = [];
  for (const e of events) {
    const cur = open[e.a];
    if (cur && e.to !== "working") { out.push({ a: e.a, folder: cur.folder, from: cur.t, to: e.t }); delete open[e.a]; }
    if (e.to === "working" && !cur) open[e.a] = { t: e.t, folder: e.folder ?? null };
  }
  for (const [a, cur] of Object.entries(open)) if (live?.[a] === "working") out.push({ a, folder: cur.folder, from: cur.t, to: now });
  return out;
}

// Minutes of `iv` inside [lo, hi).
const overlap = (iv, lo, hi) => Math.max(0, Math.min(iv.to, hi) - Math.max(iv.from, lo)) / 60000;

// What the Dashboard draws from history, for the folders `keep(folder)` accepts.
//   hours[24]: working minutes per hour today; finished[24] and blocked[24]: changes per hour;
//   workingToday (minutes), doneToday (finished turns), days: last 14 days of { key, byFolder: { name: hours } }.
export function stats(events, live, now, keep = () => true) {
  const ev = events.filter((e) => keep(e.folder ?? null));
  const today = startOfDay(now);
  const ivs = intervals(ev, live, now);
  const hours = Array.from({ length: 24 }, (_, h) => ivs.reduce((m, iv) => m + overlap(iv, today + h * 3600000, today + (h + 1) * 3600000), 0));
  const finished = Array(24).fill(0), blocked = Array(24).fill(0);
  for (const e of ev) {
    if (e.t < today) continue;
    const h = new Date(e.t).getHours();
    if (e.from === "working" && (e.to === "done" || e.to === "idle")) finished[h]++;
    if (e.to === "blocked") blocked[h]++;
  }
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const lo = startOfDay(today - i * 86400000 + 3600000 * 12);
    const hi = lo + 86400000;
    const byFolder = {};
    for (const iv of ivs) {
      const m = overlap(iv, lo, hi);
      if (m > 0) byFolder[iv.folder ?? "Other"] = (byFolder[iv.folder ?? "Other"] ?? 0) + m / 60;
    }
    days.push({ key: dayKey(lo), byFolder });
  }
  return { hours, finished, blocked, workingToday: hours.reduce((a, b) => a + b, 0), doneToday: finished.reduce((a, b) => a + b, 0), days };
}

// The last `n` hours of a 24-hour series ending at the current hour.
export function lastHours(series, now, n = 12) {
  const h = new Date(now).getHours();
  return Array.from({ length: n }, (_, i) => series[h - n + 1 + i] ?? 0);
}

// "1h 12m" for minutes.
export function minutes(m) {
  return ago(m * 60000) === "now" ? "0m" : ago(m * 60000);
}

// ---------- space tiles ----------

// The letter on a space's tile: its first letter or digit, upper case ("caixa-dois" C); "~" stays.
export function initials(name) {
  const s = String(name ?? "").trim();
  if (!s || s === "~") return s || "?";
  return (s.match(/[\p{L}\p{N}]/u)?.[0] ?? s[0]).toUpperCase();
}

// Space tile fills, white text on each: the deep (light-theme) cuts of Corral's tokens, the same
// in both themes, all at least 4.5:1 with white (tests/contrast.test.mjs).
export const TILE = { tide: "#0F766E", amber: "#8A5A12", accent: "#A8431A", success: "#17724F", danger: "#B42318" };

// A stable tile fill for a name.
export function tileColor(name) {
  let h = 7;
  for (const ch of String(name ?? "")) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const keys = Object.keys(TILE);
  return TILE[keys[h % keys.length]];
}

// The issues the branch's open PR closes, from the panel's cache (an issue not cached yet waits for the next sync).
export function linkedIssues(prs, branch, issues) {
  const pr = branch ? prs?.open?.find((p) => p.branch === branch) : null;
  const slug = prs?.slug?.toLowerCase();
  const numbers = new Set((pr?.closes ?? []).filter((r) => r.repo.toLowerCase() === slug).map((r) => r.number));
  return issues.filter((i) => numbers.has(i.number));
}
