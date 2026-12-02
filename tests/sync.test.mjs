// Every Corral mod carries an identical copy of shared/ui.js (tools/sync.sh).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const root = new URL("../", import.meta.url);
const shared = readFileSync(new URL("shared/ui.js", root), "utf8");

test("ui.js copies match shared/ui.js", () => {
  for (const d of readdirSync(new URL("mods/", root)).filter((n) => n.startsWith("corral-"))) {
    const p = new URL(`mods/${d}/ui.js`, root);
    if (!existsSync(p)) continue;
    assert.equal(readFileSync(p, "utf8"), shared, `mods/${d}/ui.js is stale: run tools/sync.sh`);
  }
});
