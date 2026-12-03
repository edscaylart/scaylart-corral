// Every Corral mod carries identical copies of shared/*.js (tools/sync.sh).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const root = new URL("../", import.meta.url);
const files = readdirSync(new URL("shared/", root)).filter((f) => f.endsWith(".js"));

test("shared copies match shared/", () => {
  for (const d of readdirSync(new URL("mods/", root)).filter((n) => n.startsWith("corral-"))) {
    for (const f of files) {
      const p = new URL(`mods/${d}/${f}`, root);
      assert.ok(existsSync(p), `mods/${d}/${f} is missing: run tools/sync.sh`);
      assert.equal(readFileSync(p, "utf8"), readFileSync(new URL(`shared/${f}`, root), "utf8"), `mods/${d}/${f} is stale: run tools/sync.sh`);
    }
  }
});

test("every file-icons.js copy matches Better Icons' own", () => {
  const own = readFileSync(new URL("mods/better-icons/file-icons.js", root), "utf8");
  for (const d of readdirSync(new URL("mods/", root)).filter((n) => n.startsWith("corral-"))) {
    for (const f of ["file-icons.js", "files/file-icons.js"]) {
      const p = new URL(`mods/${d}/${f}`, root);
      if (existsSync(p)) assert.equal(readFileSync(p, "utf8"), own, `mods/${d}/${f} differs from Better Icons'`);
    }
  }
});
