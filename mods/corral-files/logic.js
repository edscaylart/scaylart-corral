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
