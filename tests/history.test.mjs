import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHistory, intervals, stats, lastHours } from "../shared/logic.js";

const H = 3600000;
const day = new Date(2026, 11, 2, 0, 0, 0).getTime(); // local midnight
const NOW = day + 15 * H;

test("parseHistory skips cut and bad lines and sorts", () => {
  const text = 'ut":1}\n{"t":5,"a":"t1","to":"idle"}\n{"t":2,"a":"t1","to":"working"}\nnope\n';
  assert.deepEqual(parseHistory(text).map((e) => e.t), [2, 5]);
});

test("intervals close on any other status and run on while working", () => {
  const ev = [
    { t: day + 9 * H, a: "t1", to: "working", folder: "Work" },
    { t: day + 10 * H, a: "t1", from: "working", to: "blocked", folder: "Work" },
    { t: day + 14 * H, a: "t2", to: "working", folder: "Personal" },
  ];
  const iv = intervals(ev, { t2: "working" }, NOW);
  assert.deepEqual(iv.map((x) => [x.a, (x.to - x.from) / H, x.folder]), [["t1", 1, "Work"], ["t2", 1, "Personal"]]);
  assert.equal(intervals(ev, {}, NOW).length, 1); // t2 not working any more: no end known
});

test("stats per hour, today and 14 days, filtered by folder", () => {
  const ev = [
    { t: day + 9 * H, a: "t1", to: "working", folder: "Work" },
    { t: day + 10.5 * H, a: "t1", from: "working", to: "done", folder: "Work" },
    { t: day + 11 * H, a: "t1", from: "done", to: "blocked", folder: "Work" },
    { t: day - 20 * H, a: "t3", to: "working", folder: "Personal" },
    { t: day - 18 * H, a: "t3", from: "working", to: "idle", folder: "Personal" },
  ];
  const s = stats(ev, {}, NOW);
  assert.equal(Math.round(s.hours[9]), 60);
  assert.equal(Math.round(s.hours[10]), 30);
  assert.equal(Math.round(s.workingToday), 90);
  assert.equal(s.doneToday, 1);
  assert.equal(s.blocked[11], 1);
  assert.equal(s.days.length, 14);
  assert.ok(Math.abs(s.days[13].byFolder.Work - 1.5) < 1e-9);
  assert.ok(Math.abs(s.days[12].byFolder.Personal - 2) < 1e-9);
  const ae = stats(ev, {}, NOW, (f) => f === "Work");
  assert.equal(ae.days[12].byFolder.Personal, undefined);
  assert.deepEqual(lastHours(s.hours, NOW, 3).map(Math.round), [0, 0, 0]);
  assert.equal(lastHours(s.hours, day + 10 * H, 2).map(Math.round)[0], 60);
});
