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
