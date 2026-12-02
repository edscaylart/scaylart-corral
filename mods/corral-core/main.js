// Corral's background work, in a hidden block so it runs while the layout shows:
//   - reads data/corral/config.json (folders' colors and short names, the accounts) into
//     shared "corral.config";
//   - works out which account each agent runs as (its process's CLAUDE_CONFIG_DIR or
//     CODEX_HOME, read with `ps`) into shared "corral.accounts" { address: accountId };
//   - keeps since when each agent has its status in shared "corral.since" and appends every
//     change to data/corral/history.jsonl (the Dashboard's charts read it);
//   - follows the focused terminal's repository (branch, changed files) into shared
//     "corral.repo" { cwd, on, root, branch, files: [{ path, code }] } for the tab bar and panels.
// It draws nothing.

import { View, div } from "gpui-kit";
import { agents, appHome, checking, exec, focused, home, readTextFile, setShared, shared, spaces, watchFolder, window } from "herdr";
import { parseConfig, parsePs, accountFor, track, parseStatus, SAFE_GIT } from "./logic.js";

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
            const st = await exec("git", [...SAFE_GIT, "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on, timeout: 10000 });
            next = { cwd, on, root, branch, files: st.code === 0 ? parseStatus(st.stdout) : [] };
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
    const poke = shared("corral.repo.poke") ?? 0;
    if (poke !== this.poke) { const first = this.poke === undefined; this.poke = poke; if (!first) this.repo(cx, true); }
    this.repo(cx, false);
    const tabs = Object.fromEntries(spaces().flatMap((s) => s.tabs.map((t) => [t.id, t])));
    const list = agents().map((a) => {
      const t = tabs[a.tab];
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
