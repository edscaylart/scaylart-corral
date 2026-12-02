import { test } from "node:test";
import assert from "node:assert/strict";
import { tone, recentRate, averageRate, windowView, claudeFromStatusline, claudeFromJson, codexFromLines, newest, runOutText, suggestSwitch } from "../shared/logic.js";

const MIN = 60000, NOW = Date.parse("2026-12-02T12:00:00Z");

test("tone bands: >= 50 success, >= 20 amber, else danger", () => {
  assert.equal(tone(50), "success");
  assert.equal(tone(49), "amber");
  assert.equal(tone(20), "amber");
  assert.equal(tone(19), "danger");
});

test("recentRate needs 3 samples over 3 minutes and a rising line", () => {
  assert.equal(recentRate([[NOW - 2 * MIN, 10], [NOW - MIN, 11], [NOW, 12]], NOW), null); // only 2 minutes
  const r = recentRate([[NOW - 6 * MIN, 10], [NOW - 3 * MIN, 13], [NOW, 16]], NOW);
  assert.ok(Math.abs(r - 1) < 1e-9);
  assert.equal(recentRate([[NOW - 6 * MIN, 10], [NOW - 3 * MIN, 10], [NOW, 10]], NOW), null);
  assert.equal(recentRate([[NOW - 60 * MIN, 1], [NOW - 50 * MIN, 2], [NOW - 40 * MIN, 3]], NOW), null); // too old
});

test("averageRate spreads use over at least 12 hours", () => {
  assert.equal(averageRate(0, 10080, 5000), null);
  assert.ok(Math.abs(averageRate(36, 10080, 10080 - 60) - 36 / 720) < 1e-12);
  assert.ok(Math.abs(averageRate(50, 10080, 0) - 50 / 10080) < 1e-12);
});

test("windowView warns only when the window empties before it resets", () => {
  const samples = [[NOW - 10 * MIN, 60], [NOW - 5 * MIN, 70], [NOW, 80]]; // 2%/min, 20% left: 10 min
  const soon = windowView({ used: 80, resetsAt: NOW + 120 * MIN, windowMin: 300 }, NOW, samples);
  assert.equal(soon.left, 20);
  assert.equal(soon.tone, "amber");
  assert.ok(Math.abs(soon.runOut - 10 * MIN) < 1);
  const late = windowView({ used: 80, resetsAt: NOW + 5 * MIN, windowMin: 300 }, NOW, samples);
  assert.equal(late.runOut, null);
  assert.equal(windowView({ used: 100, resetsAt: NOW + MIN, windowMin: 300 }, NOW, []).runOut, 0);
  assert.equal(windowView(null, NOW), null);
});

test("readers parse each source", () => {
  const s = claudeFromStatusline(JSON.stringify({ fiveHour: { usedPercentage: 12, resetsAt: 1800000000 }, sevenDay: { usedPercentage: 40, resetsAt: 1800500000 }, fetchedAtMs: 5 }));
  assert.deepEqual([s.fiveHour.used, s.fiveHour.resetsAt, s.sevenDay.windowMin, s.at], [12, 1800000000000, 10080, 5]);
  const j = claudeFromJson(JSON.stringify({ oauthAccount: { organizationType: "claude_max" }, cachedUsageUtilization: { fetchedAtMs: 9, utilization: { five_hour: { utilization: 3, resets_at: "2026-12-02T13:00:00Z" } } } }));
  assert.deepEqual([j.plan, j.fiveHour.used, j.sevenDay, j.at], ["Max", 3, null, 9]);
  const lines = [
    "{\"cut", 
    JSON.stringify({ timestamp: "2026-12-02T11:00:00Z", payload: { type: "token_count", rate_limits: { primary: { used_percent: 7, window_minutes: 300, resets_at: 1796235170 }, secondary: { used_percent: 1, window_minutes: 10080, resets_at: 1796821970 }, plan_type: "plus" } } }),
  ].join("\n");
  const c = codexFromLines(lines);
  assert.deepEqual([c.fiveHour.used, c.sevenDay.windowMin, c.plan], [7, 10080, "Plus"]);
  assert.equal(claudeFromStatusline("nope"), null);
});

test("newest reading wins and keeps a known plan", () => {
  const n = newest({ at: 1, plan: "Max", fiveHour: { used: 1 } }, { at: 5, plan: null, fiveHour: { used: 9 } }, null);
  assert.deepEqual([n.fiveHour.used, n.plan], [9, "Max"]);
  assert.equal(newest(null, undefined), null);
});

test("runOutText and suggestSwitch", () => {
  assert.equal(runOutText(null), null);
  assert.equal(runOutText(0), "Ran out");
  assert.equal(runOutText(40 * MIN), "Runs out in about 40m");
  const ae = { id: "ae", kind: "claude", folder: "Work", fiveHour: { left: 12 } };
  const me = { id: "me", kind: "claude", folder: "Personal", fiveHour: { left: 80 } };
  const cx = { id: "cx", kind: "codex", fiveHour: { left: 90 } };
  assert.deepEqual(suggestSwitch([ae, me, cx]), { from: ae, to: me });
  assert.equal(suggestSwitch([{ ...ae, fiveHour: { left: 30 } }, me]), null);
});
