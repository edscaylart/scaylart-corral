// Corral's background work, in a hidden block so it runs while the layout shows:
//   - reads data/corral/config.json (folders' colors and short names, the accounts) into
//     shared "corral.config";
//   - works out which account each agent runs as (its process's CLAUDE_CONFIG_DIR or
//     CODEX_HOME, read with `ps`) into shared "corral.accounts" { address: accountId };
//   - keeps since when each agent has its status in shared "corral.since" and appends every
//     change to data/corral/history.jsonl (the Dashboard's charts read it);
//   - follows the focused terminal's repository (branch, changed files) into shared
//     "corral.repo" { cwd, on, root, branch, filters, files: [{ path, code }] } for the tab bar and panels;
//   - every minute, that repository's open pull requests with their checks (gh) into shared
//     "corral.prs" { slug, root, issues, at, open: [...] }, the count into "corral.prs.count" and
//     the open issues count into "corral.issues.count";
//   - each account's quota (5h and 7d windows) into shared "corral.usage": Claude Code from
//     <config dir>/corral/limits.json (tools/claude-limits.sh) or .claude.json's cache, Codex
//     from its newest session log. Every 15s while the Dashboard shows, else every minute.
// It draws nothing.

import { View, div } from "gpui-kit";
import { agents, appHome, checking, exec, focused, home, layout, readTextFile, setShared, shared, spaces, watchFolder, window } from "herdr";
import { allAgents } from "./ui.js";
import { parseConfig, parsePs, accountFor, track, parseStatus, SAFE_GIT, gitArgs, filterNames, ci, expand, claudeFromStatusline, claudeFromJson, codexFromLines, newest, windowView } from "./logic.js";

const PR_FIELDS = "number,title,author,headRefName,isDraft,reviewDecision,statusCheckRollup,updatedAt,url,closingIssuesReferences";

const FOLDERS = "space.folders";

export default class Core extends View {
  init(_props, cx) {
    this.since = shared("corral.since") ?? {};
    this.dir = `${appHome()}/data/corral`;
    if (checking()) return;
    this.loadConfig(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        await watchFolder(this.dir);
        await this.loadConfig(cx);
      }
    });
    this.scan(cx);
    cx.timer.every(10_000, (cx) => this.scan(cx));
    cx.timer.every(8_000, (cx) => { if (window()?.visible !== false) this.repo(cx, true); });
    this.slugs = {};
    cx.timer.every(60_000, (cx) => { if (window()?.visible !== false) this.prs(cx); });
    try { this.samples = JSON.parse(localStorage.getItem("usage.samples") ?? "{}"); } catch { this.samples = {}; }
    this.usageAt = 0;
    this.usage(cx);
    cx.timer.every(15_000, (cx) => {
      if (window()?.visible === false) return;
      const dash = findNode(layout(), "view")?.active === "dashboard";
      if (dash || Date.now() - this.usageAt > 60_000) this.usage(cx);
    });
    // Keep the history file small: the last 40,000 changes.
    exec("sh", ["-c", 'f="$1"; [ -f "$f" ] && [ $(wc -c < "$f") -gt 4000000 ] && tail -n 40000 "$f" > "$f.tmp" && mv "$f.tmp" "$f"; true', "sh", `${this.dir}/history.jsonl`]).catch(() => {});
  }

  usage(cx) {
    if (this.usageBusy) return;
    this.usageBusy = true;
    this.usageAt = Date.now();
    cx.spawn(async () => {
      const h = home(), now = Date.now();
      const accounts = (this.config ?? parseConfig(null)).accounts;
      const byAcct = shared("corral.accounts") ?? {};
      const cards = [];
      for (const a of accounts) {
        let reading = null;
        try {
          if (a.kind === "claude") {
            const dir = expand(a.configDir ?? "~/.claude", h).replace(/\/+$/, "");
            const json = dir === `${h}/.claude` ? `${h}/.claude.json` : `${dir}/.claude.json`;
            const [sl, cj] = await Promise.all([readTextFile(`${dir}/corral/limits.json`).catch(() => null), readTextFile(json).catch(() => null)]);
            reading = newest(sl ? claudeFromStatusline(sl) : null, cj ? claudeFromJson(cj) : null);
          } else {
            const dir = expand(a.home ?? "~/.codex", h);
            const r = await exec("sh", ["-c", 'f=$(ls -t $(find "$1/sessions" -name "*.jsonl" -type f -mtime -8 2>/dev/null) 2>/dev/null | head -1); [ -n "$f" ] && tail -c 524288 "$f"', "sh", dir], { timeout: 10000 });
            reading = codexFromLines(r.stdout);
          }
        } catch { reading = null; }
        const samples = (this.samples[a.id] ??= []);
        if (reading?.fiveHour && reading.at && samples.at(-1)?.[0] !== reading.at) samples.push([reading.at, reading.fiveHour.used]);
        this.samples[a.id] = samples.filter(([t]) => now - t < 30 * 60000).slice(-40);
        cards.push({
          id: a.id, label: a.label ?? a.id, short: a.short ?? a.id, kind: a.kind, folder: a.folder ?? null,
          plan: reading?.plan ?? null, source: reading?.source ?? null, at: reading?.at ?? null,
          stale: reading?.at ? now - reading.at > 30 * 60000 : true,
          fiveHour: windowView(reading?.fiveHour, now, this.samples[a.id]),
          sevenDay: windowView(reading?.sevenDay, now, []),
          agents: Object.entries(byAcct).filter(([, id]) => id === a.id).map(([addr]) => addr),
        });
      }
      localStorage.setItem("usage.samples", JSON.stringify(this.samples));
      this.usageBusy = false;
      setShared("corral.usage", { at: now, cards });
    });
  }

  // gh's owner/name for a repository root and whether it has issues, cached; null without a GitHub remote.
  async slug(root, on) {
    const k = `${on ?? ""}:${root}`;
    if (k in this.slugs) return this.slugs[k];
    const r = await exec("gh", ["repo", "view", "--json", "nameWithOwner,hasIssuesEnabled"], { cwd: root, on, timeout: 15000 }).catch(() => null);
    let v = null;
    try { if (r?.code === 0) { const j = JSON.parse(r.stdout); v = { slug: j.nameWithOwner, issues: j.hasIssuesEnabled !== false }; } } catch { v = null; }
    this.slugs[k] = v;
    return v;
  }

  prs(cx) {
    const repo = shared("corral.repo");
    if (!repo?.root || this.prBusy) return;
    this.prBusy = true;
    cx.spawn(async () => {
      let next;
      try {
        const gh = await this.slug(repo.root, repo.on);
        const slug = gh?.slug ?? null;
        if (gh?.issues) {
          const n = await exec("gh", ["issue", "list", "-R", slug, "--state", "open", "--limit", "500", "--json", "number", "-q", "length"], { on: repo.on, timeout: 30000 }).catch(() => null);
          const count = n?.code === 0 ? Number(n.stdout.trim()) : null;
          if (shared("corral.issues.count") !== count) setShared("corral.issues.count", count);
        } else if (shared("corral.issues.count") != null) setShared("corral.issues.count", null);
        if (!slug) next = { root: repo.root, slug: null, at: Date.now(), open: [], error: "No GitHub remote" };
        else {
          const r = await exec("gh", ["pr", "list", "-R", slug, "--state", "open", "--limit", "100", "--json", PR_FIELDS], { on: repo.on, timeout: 30000 });
          if (r.code !== 0) next = { root: repo.root, slug, at: Date.now(), open: [], error: (r.stderr || "gh failed").trim().split("\n")[0] };
          else next = { root: repo.root, slug, issues: gh.issues, at: Date.now(), open: JSON.parse(r.stdout).map(compactPr) };
        }
      } catch (e) { next = { root: repo.root, slug: null, at: Date.now(), open: [], error: String(e.message ?? e) }; }
      this.prBusy = false;
      setShared("corral.prs", next);
      if (shared("corral.prs.count") !== next.open.length) setShared("corral.prs.count", next.open.length);
    });
  }

  // The focused terminal's repository; `force` re-reads it even when the folder didn't change.
  repo(cx, force) {
    const f = focused();
    const space = spaces().find((s) => s.active);
    const cwd = f?.cwd ?? null, on = space?.machine ?? null;
    const key = `${on ?? ""}:${cwd ?? ""}`;
    if (!force && key === this.repoKey) return;
    this.repoKey = key;
    if (this.repoBusy) return;
    this.repoBusy = true;
    cx.spawn(async () => {
      let next = { cwd, on, root: null, branch: null, files: [] };
      try {
        if (cwd) {
          const head = await exec("git", [...SAFE_GIT, "rev-parse", "--show-toplevel", "--abbrev-ref", "HEAD"], { cwd, on, timeout: 5000 });
          if (head.code === 0) {
            const [root, branch] = head.stdout.trim().split("\n");
            const fc = await exec("git", [...SAFE_GIT, "config", "--get-regexp", "^filter\\."], { cwd: root, on, timeout: 5000 }).catch(() => null);
            const filters = filterNames(fc?.stdout);
            const st = await exec("git", [...gitArgs(filters), "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on, timeout: 10000 });
            next = { cwd, on, root, branch, filters, files: st.code === 0 ? parseStatus(st.stdout) : [] };
          }
        }
      } catch { /* not a repo, or the machine is away */ }
      this.repoBusy = false;
      if (JSON.stringify(next) !== JSON.stringify(shared("corral.repo"))) setShared("corral.repo", next);
    });
  }

  async loadConfig(cx) {
    const text = await readTextFile(`${this.dir}/config.json`).catch(() => null);
    const config = parseConfig(text);
    if (JSON.stringify(config) !== JSON.stringify(shared("corral.config"))) setShared("corral.config", config);
    this.config = config;
  }

  scan(cx) {
    cx.spawn(async () => {
      const user = home().split("/").pop();
      const r = await exec("ps", ["eww", "-U", user, "-o", "command="], { timeout: 5000 }).catch(() => null);
      if (!r || r.code !== 0) return;
      const procs = parsePs(r.stdout);
      const accounts = (this.config ?? parseConfig(null)).accounts;
      const map = {};
      for (const [t, p] of Object.entries(procs)) {
        const a = accountFor(p, accounts, home());
        if (a) map[t] = a.id;
      }
      if (JSON.stringify(map) !== JSON.stringify(shared("corral.accounts") ?? {})) setShared("corral.accounts", map);
    });
  }

  folderOf(spaceId) {
    const f = (shared(FOLDERS)?.root ?? []).find((e) => e && typeof e === "object" && e.spaces?.includes(spaceId));
    return f?.name ?? null;
  }

  record(moves) {
    if (!moves.length || checking()) return;
    const byAddr = Object.fromEntries(agents().map((a) => [a.address, a]));
    const accounts = shared("corral.accounts") ?? {};
    const lines = moves.map((m) => {
      const a = byAddr[m.address];
      return JSON.stringify({ t: m.at, a: m.address, from: m.from, to: m.to, space: a?.space ?? null, folder: a ? this.folderOf(a.space) : null, acct: accounts[m.address] ?? null });
    }).join("\n") + "\n";
    exec("sh", ["-c", 'mkdir -p "$(dirname "$1")" && printf "%s" "$2" >> "$1"', "sh", `${this.dir}/history.jsonl`, lines]).catch(() => {});
  }

  render(cx) {
    const root = shared("corral.repo")?.root ?? null;
    const prPoke = shared("corral.prs.poke") ?? 0;
    if ((root !== this.prRoot || prPoke !== this.prPoke) && !checking()) { this.prRoot = root; this.prPoke = prPoke; this.prs(cx); }
    const usagePoke = shared("corral.usage.poke") ?? 0;
    if (usagePoke !== this.usagePoke) { const first = this.usagePoke === undefined; this.usagePoke = usagePoke; if (!first && !checking()) this.usage(cx); }
    const poke = shared("corral.repo.poke") ?? 0;
    if (poke !== this.poke) { const first = this.poke === undefined; this.poke = poke; if (!first) this.repo(cx, true); }
    this.repo(cx, false);
    const tabs = Object.fromEntries(spaces().flatMap((s) => s.tabs.map((t) => [t.id, t])));
    // With hc subagents (allAgents), so "longest wait" and history cover them; their tab is the parent's.
    const list = allAgents().map((a) => {
      const t = a.sub ? null : tabs[a.tab];
      return { address: a.address, status: a.status, hint: (a.status === "working" ? t?.working_since : t?.changed_at) ?? undefined };
    });
    const { map, moves } = track(this.since, list, Date.now());
    if (map !== this.since) {
      this.since = map;
      setShared("corral.since", map);
      this.record(moves);
    }
    return div();
  }
}

// What the panels need of a PR, with its checks summed up (not gh's whole rollup).
export function compactPr(p) {
  return {
    number: p.number, title: p.title, author: p.author?.login ?? null, branch: p.headRefName,
    draft: p.isDraft, review: p.reviewDecision || null, updated: p.updatedAt, url: p.url, ci: ci(p.statusCheckRollup),
    // The issues this PR closes ("Fixes #12"), for the Issues panel's "Linked to this branch".
    closes: (p.closingIssuesReferences ?? []).map((r) => ({ number: r.number, repo: `${r.repository?.owner?.login}/${r.repository?.name}` })),
  };
}

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = findNode(child, id); if (f) return f; }
  return null;
}
