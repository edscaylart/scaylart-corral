# Corral

A Herdr layout for running many coding agents across folders, accounts and machines. Corral puts the agents that wait on you first, files your spaces in colored folders, keeps `hc` subagents under the agent that started them, and gathers PRs, issues, changes and each account's quota in one window. It uses the Scaylart.Dev look: warm dark and light themes, sharp corners, and status that is always a shape and a word.

![Corral](preview.png)

![Corral's Dashboard](preview-dashboard.png)

## What's in it

- **Top bar.** The herdr mark, a Spaces / Dashboard switch, "Jump to agent, space, file or PR" (⌘K) an "N need you" button (⌘J) that goes to the next agent waiting on you, and an "N done" button (⌘⇧J, success green) that goes to the next agent that finished.
- **Sidebar (288px), attention first, then spaces.**
  - Folder tabs (one per folder, then All), underlined in the folder's color. An inactive tab shows a brand square when an agent there needs you, or a tide ring when one works. The tab is remembered, and follows you when you jump to an agent in another folder.
  - "Needs a look": agents and `hc` subagents that need you, then agents that finished while you weren't looking, newest first. Opening one clears it.
  - Spaces: closed, a space shows its agent count and a status strip with a segment per agent; open, its agents with the status marker first (a working agent's arc turns), their icon, and "idle · claude ae" under the name. The focused agent's space opens by itself. Hover a space for its + and machine.
  - `hc` subagents in a foldable row under their parent. Clicking one opens its terminal over the tab, and the parent's tab stays active. A subagent that needs you counts everywhere a pane agent does (the top bar, ⌘J, the badge, the status bar, the Dashboard), and posts a notification.
- **Tab bar.**
  - Each tab shows its status, its name, and how long its agent has worked.
  - The active tab has an X.
  - The + menu shows Terminal, the installed agents (1 to 5), New space and the worktree actions.
  - Panel buttons: Files, Changes, PRs and Issues, each with a count.
- **Panels (400px).**
  - Files: Corral's restyle of [Better Files](https://github.com/munza/herdr-mods/tree/main/better-files). The focused folder as a tree with Better Icons' icons and git marks, a filter (⌘P) over every file, keyboard control (⌘⇧E), and files that open read-only in one shared centre tab: syntax colours, changed lines marked against the last commit, Markdown rendered, images shown. Right-click opens a file in your editor or Finder, copies its path, shows its diff, or sends it to an agent.
  - Changes: Corral's restyle of [Better Changes](https://github.com/munza/herdr-mods/tree/main/better-changes). Changes and Commits tabs, flat or tree lists grouped as Conflicts / Staged / Unstaged / Committed, stage and unstage per file or all, Commit or Amend, and "Ask agent to write it". Clicking a file opens its diff in one reusable centre tab, inline or side by side, syntax-coloured, with a Whole file toggle in the header.
  - PRs: Corral's restyle of [Branch PR](https://github.com/munza/herdr-mods/tree/main/branch-pr). The branch's PRs and the repo's, with search and filters. A PR shows checks, reviews and unresolved threads at a glance, then its comments, checks with failed output, files (diffs open in the Changes tab), reviewers and worktrees. "Fix with agent" and "Send N to agent" hand failures and threads to an agent, and Actions merges, closes or reopens, asking first.
  - Issues: "Linked to this branch" (issues the branch's PR closes), "In this terminal", filters, search, sorting, and an issue view with "Hand to Claude Code".
- **Dashboard.**
  - Six tiles, each with a mini chart.
  - Needs you first, and Working.
  - Agent hours over 14 days, stacked by folder.
  - Agent usage per account: 5h and 7d windows, % left, reset, a run-out warning, and a switch suggestion.
  - Pull requests across all spaces, and machines with CPU and RAM.
- **Status bar.** herdr-core, machine, branch, a chip for the branch's PR with its CI state, agent counts, and each account's 5h quota.

## Install

### By prompt

Ask your agent in Herdr:

> Add the Corral layout from github.com/edscaylart/scaylart-corral

The agent follows [RECIPE.md](RECIPE.md) and the Herdr app's own guide for shared layouts.

### By hand

```sh
git clone https://github.com/edscaylart/scaylart-corral ~/Developer/herdr/scaylart-corral
cd ~/Developer/herdr/scaylart-corral
./install.sh
```

`install.sh` does the following:
- Symlinks the layout, both themes and every `mods/corral-*` folder into `~/.config/herdr-app` (or `$HERDR_APP_HOME`).
- Copies `mods/better-icons` there when you have none. It's a copy, not a symlink, because Herdr loads its code through a symlink but not its icons.
- Never overwrites a file or mod that already exists.
- Merges `keys.json`. It keeps every key you already bound, and saves your file from before Corral as `keys.json.bak` (once; later runs leave it alone).
- Builds the PRs panel's helper (`tools/pr-helper`, needs Go 1.23+, for example `brew install go`) into `mods/corral-prs/bin/`. Without Go it says so, and the PRs panel shows what to run.
- Creates `data/corral/config.json` from the example when you have none.
- Checks every mod, then switches to Corral. `ctrl-shift-l` switches back.

To remove the symlinks, run `./install.sh --uninstall`.

Notes on symlinks:
- Icons and fonts load fine through them, so nothing is copied.
- Herdr doesn't hot-reload a mod through a symlink. After editing a mod, run `tools/reload.sh`, which switches to `main` and back.

### Folders and accounts

Folders are Herdr's `space.folders`, the same store [herdr-powertools](https://github.com/stefanoginella/herdr-powertools) uses. Create them from the sidebar, then right-click a folder to rename it, change its color or remove it.

`~/.config/herdr-app/data/corral/config.json` sets each folder's color and short name, plus the accounts the Dashboard reports on:

```json
{
  "folders": { "Work": { "color": "tide", "short": "Work" }, "Personal": { "color": "amber" } },
  "accounts": [
    { "id": "claude", "label": "Claude Code personal", "short": "claude", "kind": "claude", "configDir": "~/.claude", "folder": "Personal" },
    { "id": "claude-work", "label": "Claude Code work", "short": "claude work", "kind": "claude", "configDir": "~/.claude-work", "folder": "Work", "run": "claude-work" },
    { "id": "codex", "label": "Codex", "short": "codex", "kind": "codex", "home": "~/.codex" }
  ]
}
```

How accounts work:
- Corral tells which account each agent uses from that process's `CLAUDE_CONFIG_DIR` (or `CODEX_HOME`).
- A second Claude Code account is a small script on your PATH that sets `CLAUDE_CONFIG_DIR` and runs `claude`, plus an entry for it in Herdr's `programs.json` with `"run": ["claude-work"]`.
- The account's `"run"` puts it in the + menu as number 2.

### Agent usage

Corral reads Codex quota from Codex's own session logs, so it works with no setup.

Claude Code needs one step per account. The run below wraps that account's `statusLine` command, so each refresh also saves its `rate_limits` to `<config dir>/corral/limits.json`:

```sh
./install.sh --statusline ~/.claude
./install.sh --statusline ~/.claude-work
```

- Your status line looks the same, because the input goes on to your previous command unchanged.
- A backup of `settings.json` is saved next to it.
- Without this step, Corral falls back to the usage cache in `.claude.json`, which Claude Code refreshes only now and then.

### Keys

All keys are in the `layout:scaylart-corral` section, so they never change your other layouts.

| key | does |
|---|---|
| ⌘K | jump to agent, space, file or PR |
| ⌘J | next agent that needs you |
| ⌘⇧J | next agent that is done |
| ⌘T | new terminal |
| ⌘N | new space |
| ⌘P | find a file (opens the Files panel) |
| ⌘⇧E | give the Files tree the keyboard |
| ⌘⇧H | screenshot mode: made-up names for folders, spaces, agents, accounts and branches |
| 1 to 5 | in the + menu, start that agent |
| r | in the Dashboard, refresh |

## What Corral runs

Mods are trusted code. Corral:
- runs `git` read-only in the focused repository (with fsmonitor, hooks, external diff and filters turned off), and `git add` and `git commit` when you click Commit;
- runs `gh` for PRs, checks, failed job logs and issues (the PRs panel through its helper, `mods/corral-prs/bin/herdr-pr`);
- in the PRs panel, only on a click: posts comments and replies, resolves threads, merges, closes or reopens a PR, requests reviews, fetches PR heads and creates git worktrees and branches, writes `branch.<name>.herdr-pr` to git config, and sends messages to agents;
- runs `hc` to read the focused terminal (to find issue numbers and an agent's question) and to send text to an agent when you click "Send failure to agent" or "Ask agent to write it";
- runs `ps` to match agents to accounts;
- in the Files panel: lists folders with `sh`, finds editors with Spotlight, opens files in your editor, default app or Finder on a click, and downloads a Markdown file's web pictures with `curl` (http and https only, no redirects, never from this computer or the local network) into `mods/corral-files/.cache/` (kept a day);
- reads the Claude Code and Codex files named above;
- writes only under `~/.config/herdr-app/data/corral/` and the Files viewer's picture cache, `mods/corral-files/.cache/`.

## Development

```sh
node --test tests/*.test.mjs tests/*.test.cjs   # (and: cd tools/pr-helper && go test ./...) quota model, history stats, parsers, contrast, shared copies, Changes with real git
tools/sync.sh                  # copy shared/*.js into every mod after editing them
tools/reload.sh                # load edited mods into a running Herdr
```

## Credits

- [Better Changes](https://github.com/munza/herdr-mods) by Tawsif Aqib (Apache-2.0): the Changes panel and diff tab, restyled.
- [Branch PR](https://github.com/munza/herdr-mods/tree/main/branch-pr) by Tawsif Aqib (Apache-2.0): the PRs panel, its Go helper and tests, restyled.
- [Better Files](https://github.com/munza/herdr-mods/tree/main/better-files) by Tawsif Aqib (Apache-2.0): the Files panel and file viewer, restyled.
- [Better Icons](https://github.com/munza/herdr-mods/tree/main/better-icons) by Tawsif Aqib (Apache-2.0), bundled unchanged: file and folder icons in Files, Changes and ⌘K, from the [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) (MIT).
- [herdr-issues](https://github.com/jankeesvw/herdr-issues) by Jankees van Woezik (MIT): the Issues panel's cache, sync, terminal mentions and gh actions.
- [herdr-agent-usage](https://github.com/senna-lang/herdr-agent-usage) by senna (MIT): the quota model (bands, run-out projection), ported to JavaScript.
- [herdr-powertools](https://github.com/stefanoginella/herdr-powertools) by Stefano Ginella (Apache-2.0): the folder model and the screenshot-mode name aliases, copied unchanged.
- [Herdr](https://herdr.dev) shipped mods (Apache-2.0): the tab bar, + menu and Files panel start from them.
- [Branch Issue](https://github.com/munza/herdr-mods/tree/main/branch-issue) by Tawsif Aqib: the idea of listing the issues linked to the checkout's branch. No code was copied.
- [dg-workbench](https://github.com/dobraga/herdr-mods) by dobraga and [Hyper View](https://github.com/MarcelSeremak/Hyper-View-Herdr) by Marcel S: structure and Dashboard ideas. No code was copied.
- Bricolage Grotesque and Instrument Sans (SIL OFL 1.1), Lucide icons (ISC).

See [NOTICE](NOTICE) for each file. Corral is MIT licensed ([LICENSE](LICENSE)).
