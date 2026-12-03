import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePs, accountFor, parseConfig, summary, subSummary, track, folderColor, ago, parseStatus } from "../shared/logic.js";

const HOME = "/Users/me";
const accounts = [
  { id: "claude", kind: "claude", configDir: "~/.claude" },
  { id: "claude-work", kind: "claude", configDir: "~/.claude-work" },
  { id: "codex", kind: "codex", home: "~/.codex" },
];

test("parsePs finds agent terminals and their config dirs", () => {
  const ps = [
    "claude HC_TERMINAL_ID=t1v PATH=/bin HC_SCOPE=x",
    "claude --resume HC_TERMINAL_ID=t20 CLAUDE_CONFIG_DIR=/Users/me/.claude-work",
    "/opt/homebrew/bin/codex --no-daemon HC_TERMINAL_ID=t9",
    "/opt/homebrew/bin/fish -li HC_TERMINAL_ID=t3",
    "node server.js",
  ].join("\n");
  const m = parsePs(ps);
  assert.deepEqual(Object.keys(m).sort(), ["t1v", "t20", "t9"]);
  assert.equal(m.t20.env.CLAUDE_CONFIG_DIR, "/Users/me/.claude-work");
  assert.equal(accountFor(m.t1v, accounts, HOME).id, "claude");
  assert.equal(accountFor(m.t20, accounts, HOME).id, "claude-work");
  assert.equal(accountFor(m.t9, accounts, HOME).id, "codex");
});

test("accountFor ignores a trailing slash and returns null for unknown dirs", () => {
  assert.equal(accountFor({ program: "claude", env: { CLAUDE_CONFIG_DIR: "/Users/me/.claude-work/" } }, accounts, HOME).id, "claude-work");
  assert.equal(accountFor({ program: "claude", env: { CLAUDE_CONFIG_DIR: "/tmp/x" } }, accounts, HOME), null);
});

test("parseConfig falls back on bad input", () => {
  assert.equal(parseConfig("{nope").ok, false);
  assert.ok(parseConfig(null).accounts.length > 0);
  const c = parseConfig(JSON.stringify({ folders: { Work: { color: "tide" } }, accounts }));
  assert.equal(folderColor(c, "Work", 3), "tide");
  assert.equal(folderColor(c, "Other", 1), "amber");
});

test("summaries say counts in words", () => {
  assert.equal(summary(["blocked", "working", "working", "idle"]), "1 need you · 2 working");
  assert.equal(summary(["idle", "idle"]), "2 idle");
  assert.equal(summary([]), "");
  assert.equal(subSummary(["working", "idle"]), "2 subagents · 1 working");
  assert.equal(subSummary(["idle"]), "1 subagent");
});

test("track keeps since times until the status changes", () => {
  const a = track({}, [{ address: "t1", status: "working" }], 1000);
  assert.equal(a.moves.length, 1);
  const b = track(a.map, [{ address: "t1", status: "working" }], 2000);
  assert.equal(b.map, a.map);
  const c = track(b.map, [{ address: "t1", status: "blocked" }], 3000);
  assert.deepEqual(c.map.t1, { status: "blocked", at: 3000 });
  assert.equal(c.moves[0].from, "working");
  const d = track(c.map, [], 4000);
  assert.deepEqual(d.map, {});
});

test("track uses the hint only for agents seen the first time", () => {
  const a = track({}, [{ address: "t1", status: "idle", hint: 500 }], 1000);
  assert.equal(a.map.t1.at, 500);
  const b = track(a.map, [{ address: "t1", status: "working", hint: 600 }], 2000);
  assert.equal(b.map.t1.at, 2000);
});

test("ago", () => {
  assert.equal(ago(30_000), "now");
  assert.equal(ago(4 * 60_000), "4m");
  assert.equal(ago(72 * 60_000), "1h 12m");
  assert.equal(ago(50 * 3600_000), "2d");
});

test("parseStatus reads porcelain -z", () => {
  const out = parseStatus(" M src/a.js\0?? new.txt\0A  added.js\0 D gone.js\0MM both.js\0");
  assert.deepEqual(out.map((f) => [f.path, f.code, f.staged]), [
    ["src/a.js", "M", false], ["new.txt", "A", false], ["added.js", "A", true], ["gone.js", "D", false], ["both.js", "M", true],
  ]);
});

import { pickAgents } from "../shared/logic.js";
test("pickAgents orders the + menu and marks missing agents", () => {
  const known = [
    { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: true },
    { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
    { key: "pi", name: "Pi", run: ["pi"], installed: true },
    { key: "claude-work", name: "Claude Code work", run: ["claude-work"], installed: true },
    { key: "opencode", name: "OpenCode", run: ["opencode"], installed: false },
  ];
  const { numbered, others } = pickAgents(known, [{ id: "x", kind: "claude", run: "claude-work", label: "Claude Code work" }]);
  assert.deepEqual(numbered.map((a) => [a.key, a.installed]), [["claude", true], ["claude-work", true], ["codex", true], ["opencode", false], ["antigravity", false]]);
  assert.deepEqual(others.map((a) => a.key), ["pi"]);
});

import { fuzzy } from "../shared/logic.js";
test("fuzzy prefers file names and word starts", () => {
  const files = ["src/components/Button.tsx", "docs/button-guide.md", "src/lib/bitbucket.ts", "README.md"];
  assert.deepEqual(fuzzy(files, "button").sort(), ["docs/button-guide.md", "src/components/Button.tsx"]);
  assert.equal(fuzzy(files, "comp/butt")[0], "src/components/Button.tsx");
  assert.deepEqual(fuzzy(files, "zzz"), []);
  assert.equal(fuzzy(files, "rdm")[0], "README.md");
});

import { parseNumstat, parseDiff } from "../shared/logic.js";
test("parseNumstat and parseDiff", () => {
  assert.deepEqual(parseNumstat("3\t1\tsrc/a.js\n-\t-\timg.png\n"), { "src/a.js": { add: 3, del: 1 }, "img.png": { add: 0, del: 0 } });
  const d = parseDiff("diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n ctx\n-old\n+new\n");
  assert.deepEqual(d.map((l) => l.kind), ["meta", "meta", "meta", "hunk", "ctx", "del", "add"]);
  assert.equal(parseDiff("a\nb\nc", 2).at(-1).text, "… 1 more lines");
});

import { check, ci } from "../shared/logic.js";
test("ci sums checks: failed beats running beats passed", () => {
  const run = { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://github.com/o/r/actions/runs/12/job/34" };
  assert.deepEqual([check(run).state, check(run).run, check(run).job], ["failed", "12", "34"]);
  assert.equal(check({ __typename: "CheckRun", status: "IN_PROGRESS" }).state, "running");
  assert.equal(check({ __typename: "StatusContext", context: "ci/x", state: "SUCCESS" }).state, "passed");
  assert.equal(check({ __typename: "CheckRun", status: "COMPLETED", conclusion: "SKIPPED" }).state, "skipped");
  assert.equal(ci([run, { __typename: "CheckRun", status: "QUEUED" }]).state, "failed");
  assert.equal(ci([{ __typename: "CheckRun", status: "QUEUED" }]).state, "running");
  assert.equal(ci([]).state, "none");
});

import { filterNames, gitArgs } from "../shared/logic.js";
test("gitArgs switches off every filter the repo config names", () => {
  const names = filterNames("filter.lfs.clean git-lfs clean -- %f\nfilter.lfs.smudge git-lfs smudge\nfilter.evil.process sh -c x\ncore.bare false\n");
  assert.deepEqual(names, ["lfs", "evil"]);
  const args = gitArgs(names);
  assert.ok(args.includes("filter.evil.process=") && args.includes("filter.lfs.clean=") && args.includes("core.fsmonitor=false"));
});

import { mentions } from "../shared/logic.js";
test("mentions finds #numbers and this repo's links, newest line first", () => {
  const text = "fixed #12 today\nsee https://github.com/o/r.x/issues/40 and #7\ncolor &#39; and a/#5 and #abc";
  assert.deepEqual(mentions(text, "o/r.x"), [40, 7, 12]);
  assert.deepEqual(mentions("https://github.com/other/repo/issues/9", "o/r"), []);
});

import { oneLine, safeMarkdown } from "../shared/logic.js";
test("untrusted text: oneLine and safeMarkdown", () => {
  assert.equal(oneLine("fix\nthis\u0007 now\r\nplease"), "fix this now please");
  assert.equal(oneLine("x".repeat(300)).length, 200);
  assert.equal(oneLine("a\u202Eb\u200Bc\u0085d"), "a b c d");
  const md = "[ok](https://a.b/c) [bad](file:///etc/passwd) [js](javascript:alert(1)) <vscode://x/y> ssh://host/x `file:///kept` ![img](https://i/x.png)";
  const out = safeMarkdown(md);
  assert.ok(out.includes("[ok](https://a.b/c)"));
  assert.ok(!out.includes("(file:///etc/passwd)") && out.includes("bad"));
  assert.ok(!out.includes("javascript:alert"));
  assert.ok(out.includes("`vscode://x/y`") && out.includes("`ssh://host/x`"));
  assert.ok(out.includes("`file:///kept`"));
  assert.ok(out.includes("[img](https://i/x.png)") && !out.includes("![img]"));
});

import { initials, tileColor } from "../shared/logic.js";
test("initials: the first letter or digit", () => {
  assert.equal(initials("caixa-dois"), "C");
  assert.equal(initials("levelsCore"), "L");
  assert.equal(initials(".dotfiles"), "D");
  assert.equal(initials("2fa-app"), "2");
  assert.equal(initials("~"), "~");
  assert.equal(initials(""), "?");
  assert.equal(tileColor("caixa-dois"), tileColor("caixa-dois"));
});

test("linkedIssues: the branch's PR closes, same repository only", async () => {
  const { linkedIssues } = await import("../shared/logic.js");
  const prs = { slug: "Me/App", open: [
    { branch: "fix-login", closes: [{ number: 3, repo: "me/app" }, { number: 4, repo: "other/lib" }] },
    { branch: "other", closes: [{ number: 5, repo: "me/app" }] },
  ] };
  const issues = [3, 4, 5].map((number) => ({ number }));
  assert.deepEqual(linkedIssues(prs, "fix-login", issues), [{ number: 3 }]);
  assert.deepEqual(linkedIssues(prs, "main", issues), []);
  assert.deepEqual(linkedIssues(prs, null, issues), []);
  assert.deepEqual(linkedIssues(null, "fix-login", issues), []);
});
