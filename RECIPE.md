# Corral

A Herdr window for many agents across folders, accounts and machines. A top bar switches between Spaces and a Dashboard, and has a jump field and a button for the next agent waiting on you. The sidebar puts what waits on you first, files spaces in colored folders, and keeps `hc` subagents under their parent. The tab bar opens one right-hand panel at a time: Files, Changes, PRs or Issues. The Dashboard sums up agents, agent hours and each account's quota. Everything uses the Scaylart.Dev tokens: warm surfaces, sharp corners, and status shown as a shape and a word.

![Corral](preview.png)

## What you see

Top to bottom, at zoom 1. Dark theme values first, light second.

- **Top bar, 48px** (`corral-top`, window drag).
  - Background `#14110E` / `#FBF8F4`, 1px bottom line `#332D26` / `#E6DED3`.
  - Left, after the traffic lights (`traffic_lights` [16, 17]): a 10px `#D9693A` square and "herdr" in Bricolage Grotesque 700 17px.
  - A segmented Spaces / Dashboard switch. Each segment is 28px high with 2px corners. The selected one has a `#1E1A16` / `#FFFFFF` fill and a line border.
  - Centered: a 360×30 field with a search icon, "Jump to agent, space, file or PR" and "⌘K".
  - Right: a primary button "N need you ⌘J". Brand fill `#D9693A`, text `#14110E` / `#1A1612`, never white. It is disabled at 0.
  - Next to it, "N done ⌘⇧J": success fill (`#5BD69A` / `#17724F`) with surface text (`#14110E` / `#FBF8F4`, 4.5:1 in both themes). It goes to the next agent that finished, oldest first, and is disabled at 0.
- **Body row**, 1px dividers.
  - **Sidebar, 288px** (`corral-sidebar`). Top to bottom:
    - **Folder tabs**, 40px, 1px line under the row: one tab per folder from `space.folders`, then "All". Tabs size to their label (8px side padding, no wrap), Instrument Sans 600 13px. Active: ink text and a 2px underline in the folder's color (ink for All). Inactive: ink-muted, and after the label an 8px brand square when an agent there needs you, else an 8px tide ring (2px) when one works. Each tab has role tab, aria-selected, and a label and tooltip in words ("AE Studios, 1 agent needs you"). Right-click a folder tab for Rename, Color and Remove. The tab is kept in localStorage; when focus lands on an agent in another folder (⌘J, a notification, search), its folder's tab shows.
    - **"NEEDS A LOOK"** eyebrow, 16px top padding. Across the tab's spaces: every agent or subagent that needs you, then every agent Herdr marks done (finished while you weren't looking), newest first in each. Needs-you card: 12px margins and padding, raised fill, 1px brand border, a 12px brand square, the name in 600 14px, "<space> · needs you" or "<space> · subagent of <parent>" in 12px ink-muted, and the wait in mono 12px. Done card: 10px vertical padding, no fill, 1px line border, a 10px success circle, name 600 13px, "<space> · done, review". 6px between cards. A click goes to the agent (a subagent's window opens over its parent's tab); opening a done agent clears it. Empty: "Nothing needs a look".
    - **"SPACES"** eyebrow in ink-muted, 20px top padding, New folder and New space on the right. In All, spaces in no folder come last under "UNSORTED".
    - **A space**: a container with 8px side margins, 6px apart. Closed (no fill, a clear border): chevron, the name in Instrument Sans 600 14px, the agent count in mono 11px, and under the name a status strip, one 4px segment per agent and subagent, 2px apart (brand needs you, tide working, success done, line idle). Open: raised fill, 1px line border, a 1px line under the header, then the agents. Hovering the header shows its + (the + menu for that space) and its machine. A click toggles it; open/closed is kept per space, and the focused agent's space opens by itself.
    - **Agents** in an open space: 6px vertical and 4px side padding, a 10px status marker first (brand square, a turning tide arc, success circle, line-strong ring), the agent's own 16px icon, the name in 600 14px (ink-muted when idle), "idle · claude ae" in 12px ink-muted, the time in mono 12px. The focused agent has a surface fill and a 1px line-strong border.
    - **`hc` subagents**, indented 14px, rows 26px high: "hc" in accent mono, then "2 subagents · 1 working" (accent when one needs you). Unfolded, each subagent is a 30px row with a 1px guide line on its left.
    - Every row, card, tab and header is a tab stop with a 2px accent border when focused. GPUI here has no letter-spacing, no inset shadow, no focus-ring offset and no color transitions, so the underline and the focused outline are borders.
    - **Footer**: "Add machine over SSH" and "Settings".
  - **View stack** `view`:
    - **`spaces`** (a column):
      - **Tab bar, 40px** (`corral-tabs`). Each tab is 32px high: status shape (or the program icon), name in Instrument Sans 600 13px, and the worked time in mono 11px. The active tab has a raised fill, a line border and an X. Then a + button.
      - **Panel buttons** on the right: Files, Changes, PRs and Issues, each with a Lucide icon and a mono count.
      - **Work row**:
        - The tab's panes, in frames with no border and 1px gaps.
        - Each pane gets a 60px header (`corral-header`): eyebrow "FOLDER / SPACE", the agent's task (its terminal title) in Bricolage 600 16px, a status chip "working · 12m" (2px tag with shape and word), and split / zoom / close icons.
        - The terminal background is sunken `#0E0C0A` / `#F2ECE3`.
      - **Panel column, 400px** (hidden until opened), a stack `panel-body` with files, changes, prs and issues.
    - **`dashboard`** (`corral-dash`): a 24px padded scroll column:
      - The header: eyebrow "DASHBOARD / ALL PROFILES", the date in Bricolage 700 30px ("Wednesday, December 2"), the All / folder filter, and an 84×56 brand block with the day number at 96px, 0.22 opacity, clipped.
      - Six equal tiles, each a raised card with a 1px line border: eyebrow, a shape and the number in Bricolage 700 32px, a mono sub line, and 12 hourly bars 28px high. The tiles are Working, Needs you (brand border), Done today, Open PRs, Lowest quota and Agent time today.
      - Two cards: "NEEDS YOU FIRST" and "WORKING".
      - "AGENT HOURS, 14 DAYS": stacked columns 140px high (tide for tide folders, brand for amber folders, line-strong for unfiled) with a written legend.
      - "AGENT USAGE": a card per account with its label, plan · folder, and 5h and 7d rows (a 6px bar, "N% left" and "resets in 2h"), a danger "Runs out in about 40m", and "Used by N: …". Header controls: Open panes / All accounts and Refresh (r).
      - Two cards: "PULL REQUESTS" and "MACHINES".
- **Status bar, 28px** (`corral-status`). Background sunken, 1px top line, mono 11px. Left to right:
  - herdr-core version, machine, branch.
  - A PR chip "#123 ● passing" (danger x "failing", tide ring "running").
  - "7 agents · 2 need you" (brand square when anyone waits).
  - Right: each account's 5h quota as a colored square, its short name and "%".

Fonts:
- Headings: Bricolage Grotesque 600 and 700.
- Body and buttons: Instrument Sans 400 and 600.
- Terminal, labels and eyebrows: JetBrains Mono 500 and 600.

The two theme files keep every text color at 4.5:1 or more. Light amber (3.4:1) is used only for fills.

## How it behaves

- **Status shapes.**
  - blocked: brand square, "needs you".
  - working: a turning tide arc (Herdr's native `spin`), "working".
  - done: success circle, "done".
  - idle: line-strong ring, "idle".
  - A space or tab takes its most urgent agent's status.
- **Times.** Times come from `corral-core`'s since-map: when it first sees an agent, it uses herdr's `working_since` / `changed_at`, and after that the moment the status changes.
- **⌘J and "N need you".** These focus the next blocked agent, oldest change first, and switch to Spaces. The Dock badge shows the count.
- **Subagents need you too.** Herdr's `agents()` lists only agents in a pane, so `allAgents()` (shared/ui.js) adds each `hc` subagent (a live terminal with a parent and no pane) shaped like one, with `sub: true` and `parent`. The top bar's count, the dock badge, ⌘J, the status bar, the sidebar's waiting block, folder and space summaries, the Dashboard's Needs you and corral-core's since-map all read it. ⌘J on a subagent focuses its parent and opens its window. The top bar posts a notification ("a173 needs you", "Subagent of …") when one starts waiting, since Herdr only does that for pane agents. The `hc` row's summary turns accent when one waits.
- **⌘K.** Fuzzy over agents, spaces, the focused repo's files (`git ls-files`) and its open PRs. Arrows and Enter work, and Esc closes it. A file opens in the Files panel and a PR expands in the PRs panel. File rows use Better Icons' icon when it is installed.
- **Folders.**
  - Click a folder to fold it.
  - Right-click a folder: Rename, Color (tide / amber / accent / success, written to `data/corral/config.json`), Remove folder.
  - Right-click a space: Move to a folder, Move out, Rename, Close.
  - New spaces join the root list. Closed spaces leave once every machine's layout is ready.
- **Subagents.** Click the hc row to fold it. Click a subagent to open a window over the tab, made of a 40px `corral-sub` bar ("Subagent of X · reports back with hc", Keep as tab, close) and the terminal. The parent's tab stays selected.
- **Tabs.**
  - Click to select, double-click to rename, right-click for Herdr's tab menu.
  - The X closes the tab after selecting its right neighbor, or its left one when it was last.
- **+ menu.**
  - Terminal (⌘T), then "START AN AGENT IN <SPACE>": Claude Code 1, each config account with `run` 2, Codex 3, OpenCode 4, Antigravity 5.
  - Missing agents are disabled and show "not installed". Other installed agents follow, unnumbered.
  - Then New space (⌘N), New worktree…, Open worktree….
  - Digits start that agent.
- **Panels.** One at a time. Clicking the open one closes it. Each space remembers its panel. All panels follow the focused terminal's repository.
  - **Files**: Corral's fork of [Better Files](https://github.com/munza/herdr-mods/tree/main/better-files) 1.7.0 in `mods/corral-files`.
    - A "FILES" eyebrow with the folder in a badge, Open folder and Refresh; a filter (⌘P focuses it through shared `corral.files.find`) with dotfiles and Collapse all; the tree with Better Icons' icons, git letters (A success, M amber, D/U danger) and an amber square on folders with changes. ⌘⇧E (`corral-files.focus`) gives the tree the keyboard.
    - A click opens the file read-only in one shared centre tab (double-click keeps it): syntax colours, lines changed since the last commit tinted, Markdown rendered with Preview / Code, images shown. Its pane head (file, folder, Preview) goes to corral-header, under a "FILES" eyebrow.
    - Right-click: Open, Open in new tab, Open in an editor, default app, Show in Finder, Show diff (Corral's Changes tab), copy paths, Send to an agent.
    - ⌘K opens a file here through shared `corral.files.open` `{ path, at }`.
    - Restyled like the PRs panel: `views/ui.js` builds a `theme()` from Corral's tokens; 0 radius on the panel, rows, menus and cards, 2px on controls; spacing in steps of 4; mono letters and counts; inputs on raised with a line-strong border; no spinners.
  - **Changes**: Better Changes 2.7.0 by Tawsif Aqib (its own RECIPE.md, github.com/munza/herdr-mods) restyled with Corral's tokens, renamed `corral-changes`:
    - A 44px header with Changes and Commits tabs (28px, 2px corners, mono count badges), refresh and a ⋮ menu (Flat or Tree, Inline or Side by side).
    - Groups Conflicts / Staged / Unstaged / Committed, with headings as eyebrows (danger for Conflicts), and Stage all / Unstage all.
    - 28px rows, square, with the selected row raised and a 2px accent left edge. A mono status letter: A success, D and U danger, M accent. A mono `+N −N`, and a + or − button.
    - The commit box: an 84px field (2px corners, line-strong border, 2px accent border when focused), a split button (brand fill when ready, raised otherwise) with Commit or Amend, and "Ask agent to write it".
    - "Ask agent to write it": `hc send` asks the focused tab's agent to save a message to `<git dir>/CORRAL_COMMIT_MSG` (`git rev-parse --git-path`, so worktrees work). The box polls for 3 minutes, fills itself and deletes the file.
    - Clicking a file opens one reusable centre tab per space with the diff on sunken, in the code font, syntax-coloured. Corral's pane header shows `CHANGES / <folder> · <group>`, the file, `+N −N` and a Whole file / Changes only toggle (shared `corral-changes.full-file`), and the diff drops its own row.
    - The refresh icon dims while reading instead of spinning.
  - **PRs**: Corral's fork of [Branch PR](https://github.com/munza/herdr-mods/tree/main/branch-pr) 2.6.0 in `mods/corral-prs`.
    - Branch / Repo header tabs with mono counts. Branch lists the checkout's PRs and opens the only one; Repo has search, All / Created / Involved and Open / Draft / Merged / Closed / All.
    - A PR: stats (checks, reviews, unresolved threads, Ready / Conflicts / Behind), Overview, Comments, Checks, Files, Reviewers and Worktrees. "Fix with agent" on a failed check and "Send N to agent" for threads pick an agent, a `(spawn)` sub-agent or a new one. Actions holds Merge, Merge when ready, Close and Reopen, each confirmed first.
    - Files opens a file's diff in Corral's Changes centre tab, with Better Icons' icons.
    - Restyled in `views/ui.js`: a `theme()` built from Corral's tokens, 0 radius on the panel, rows and cards, 2px on controls, spacing in steps of 4, Instrument Sans text, uppercase JetBrains Mono group labels, mono counts and numbers, brand primary, no spinners, agents with Corral's status mark and word. Markdown draws no raw HTML and opens only http(s) links.
    - Every read goes through `mods/corral-prs/bin/herdr-pr`, a Go bridge to `gh` that `install.sh` builds from `tools/pr-helper` (Go 1.23+). It isn't committed.
    - ⌘K opens a PR here through shared `corral-prs.open` `{ space, number, repo, at }`.
  - **Issues**:
    - Open / Closed / Assigned to me, search, and sort (Newest, Oldest, Recently updated, Most commented).
    - Each row shows its state shape and word, title, `#N`, age, comments, "you" and labels (bug in danger).
    - "LINKED TO THIS BRANCH" first: the issues the branch's open PR closes (`closingIssuesReferences` from corral-core's `gh pr list`, same repository only, from the panel's cache). Hidden when there are none.
    - "IN THIS TERMINAL" lists #numbers from the focused terminal's last 300 lines, read every 3s while the panel shows.
    - Clicking an issue opens a dialog: title, state, description, comments, Assignee, Linked PR, Labels, a comment field, "Hand to Claude Code" (a new tab running `claude` with the first message `fix #N: <title>`), Comment, and Close or Reopen.
    - Repos without issues say so.
- **Dashboard.**
  - The folder filter applies to tiles, lists, the chart, accounts (accounts with no folder always show) and PRs.
  - It refreshes every 15s while shown, and PRs every 2 minutes. r refreshes.
  - "Its question" is the last line with a "?" in the agent's last 40 lines.
  - The switch suggestion appears when an account with a folder has under 20% of its 5h window and another account of the same kind has 50% or more: "Use claude for new Work agents".
- **Quota.**
  - % left = 100 − used.
  - Bars and colors: 50% or more is success, 20% or more is amber, less is danger.
  - The 5h run-out rate is a least-squares slope over the last 20 minutes (at least 3 readings spanning 3 minutes). For 7d, the rate is used / max(12h, elapsed).
  - It warns only if the window empties before it resets.
- **Screenshot mode.** ⌘⇧H toggles shared `names.hidden`. Folders, spaces, agents, branches, machines, PR and issue titles get made-up names. Accounts become "claude", "claude 2", "codex". Issue text and agent questions are hidden.
- **Motion.** One loop only: a working agent's tide arc turns (`mark("working")`, Herdr's native `spin`, drawn only while visible). Everything else is still.

## Built from

- **Layout `layouts/scaylart-corral.json`.** Root column (`titlebar: none`, theme `{dark: scaylart-dark, light: scaylart-light}`, `font: JetBrains Mono 13`, `ui_font: Instrument Sans`, `terminal_padding [12, 12]`), with these children:
  - `top` 48px.
  - `body` row: `sidebar` 288px, and stack `view` with `spaces` and `dashboard`. The `spaces` column holds `tabs` 40px and the `work-body` row: `main` (`tab: active`, pane header `corral-header` 60px, `lone: true`) and `panel` 400px (hidden) with stack `panel-body`: files, changes, prs, issues.
  - `status` 28px.
  - `core` 0px (`corral-core`). It must not be `hidden`: a hidden block never starts its mod.
- **Mods.** Each is `mods/<name>/main.js` with copies of `shared/ui.js`, `logic.js` and `alias.js` (`tools/sync.sh`).
  - `corral-core`: config, accounts, since-map and `history.jsonl`, focused repo status, PR and issue counts, quota.
  - `corral-top`: carries `fonts/` and `icons/` for all mods.
  - `corral-sidebar`, `corral-sub`, `corral-tabs`, `corral-new`, `corral-header`, `corral-files`, `corral-changes`, `corral-prs`, `corral-issues` (panel, sort popup and issue dialog by props), `corral-dash`, `corral-search`, `corral-status`.
- **Shared keys.**
  - `corral.config`, `corral.accounts`, `corral.since`, `corral.repo`, `corral.prs`, `corral.prs.count`, `corral.issues.count`, `corral.usage`.
  - Pokes: `corral.repo.poke`, `corral.prs.poke`, `corral.usage.poke`, `corral.files.find`, `corral.files.open`, `corral.prs.expand`, `corral.issues.changed`.
  - Herdr's `space.folders` and `names.hidden`.
- **herdr API.**
  - Data: `agents`, `spaces`, `terminals`, `panes`, `focused`, `layout`, `shared` / `setShared`, `knownAgents`, `setAgentOrder`, `setBadge`, `updates`.
  - Running things: `exec`, `hc`, `readTextFile`, `writeTextFile`, `watchFolder`, `openOverlay` (popup, dialog, window with a terminal block), `nextCommand`, `notify`.
  - Commands: `layout.select` / `show` / `hide`, `tab.new` / `select` / `close`, `space.new` / `select`, `agent.focus`, `pane.split` / `zoom` / `close`, `terminal.keep`.
- **Programs.**
  - `git`: automatic calls use `--no-optional-locks -c core.fsmonitor=false -c core.hooksPath=/dev/null -c diff.external=` and every filter from `git config --get-regexp '^filter\.'` set empty. Diffs also use `--no-ext-diff --no-textconv`.
  - `gh`: `repo view`, `pr list`, `run view --log-failed`, `issue list` / `view` / `comment` / `close` / `reopen`, `api user`.
  - `hc`: `read`, `send`, `machine ls`, `exec`.
  - Also `ps eww -U <user> -o command=`, `tail`, `sysctl` / `memory_pressure`, `open`.
- **Quota sources.**
  - `tools/claude-limits.sh` wraps an account's `statusLine` and saves `{fiveHour, sevenDay, fetchedAtMs}` to `<config dir>/corral/limits.json`.
  - The fallback is `.claude.json` `cachedUsageUtilization` (`~/.claude.json` for `~/.claude`, else `<dir>/.claude.json`).
  - Codex: the newest `sessions/**/*.jsonl` (last 512 KB), its last `rate_limits`.
- **Art.**
  - Lucide icons, stroke 1.75, in `mods/corral-top/icons/`.
  - Static Bricolage Grotesque 600 and 700 (opsz 24) and Instrument Sans 400 and 600 cut from the Google Fonts variable files with fontTools. The Bricolage family name is set so both weights share "Bricolage Grotesque".

## Watch out

- **Symlinks.** Herdr doesn't hot-reload a symlinked mod. Switch layouts to load edits (`tools/reload.sh`). Icons and fonts do load through symlinks.
- **Starting mods.** A `hidden: true` block never starts its mod. Give background mods a 0px visible block.
- **Type files.** Herdr writes `gpui-kit.d.ts` and `jsconfig.json` into each mod folder. They are git-ignored.
- **`ps` on macOS.** Use `ps eww` for environments: `-eww` lists processes without them. An agent's account is its process's `CLAUDE_CONFIG_DIR` (unset means `~/.claude`). `claude-work`-style wrappers `exec claude`, so the process is still `claude`.
- **No history before install.** Herdr keeps live status only. The 14-day chart, Done today, Agent time and the mini charts start empty and grow only while Corral is open.
- **"Its question" is a guess** from terminal text.
- **No styles Corral can't draw.** GPUI here has no letter spacing, so eyebrows are uppercase without the 0.08em tracking. There are no color transitions, only size and opacity ones.
- **Untrusted text.**
  - Issue titles and bodies come from anyone. The title reaches Claude as one cleaned line in `task`, never through the shell.
  - Issue markdown keeps only http(s) links, and `on_link_click` opens nothing else.
- **Gallery installs.** These copy only `layouts/` and `mods/`. Without `themes/scaylart-*.json` the layout falls back to Herdr's default theme. Copy the themes too.
- **Remote spaces.** Panels follow the focused terminal's machine. The issue mention scan skips remote terminals, because reading them every 3s made typing lag.

## Done when

- `herdr-app check` passes for every `mods/corral-*` folder, and `node --test tests/*.test.mjs tests/*.test.cjs` passes.
- Switching to the layout shows the top bar, the sidebar with the waiting block and folders, the tab bar with Files / Changes / PRs / Issues, and the status bar, all in Bricolage, Instrument Sans and JetBrains Mono.
- An agent started from the + menu as Claude Code work shows "· claude work" in the sidebar within 10s.
- An agent that starts `hc run` children shows "hc N subagents" under it, and clicking a child opens its terminal window while the tab stays put.
- Closing the active tab with its X selects its neighbor.
- In a repo with changes, Changes lists them with +/−. "Commit N files" commits them, and the count in the tab bar drops.
- On a branch with a PR, the PRs panel's Branch tab opens it with its stats, and the status bar chip shows its CI state.
- Typing `#5` in the focused terminal of a repo with issue 5 adds it under "In this terminal" within 3s.
- On a branch whose open PR says "Fixes #5", issue 5 shows under "Linked to this branch" after the next PR sync.
- The Dashboard shows today's date, the six tiles, and one usage card per configured account. Codex has numbers without setup. Claude has numbers after `./install.sh --statusline <dir>` and one status line refresh.
- ⌘⇧H replaces folder, space, agent, account and branch names with made-up ones.
