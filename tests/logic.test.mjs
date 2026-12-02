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
