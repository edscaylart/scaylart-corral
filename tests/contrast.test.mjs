// Text contrast must be at least 4.5:1 in both themes (Scaylart.Dev rule).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../shared/ui.js", import.meta.url), "utf8");
const TOKENS = Function(`${src.match(/export const TOKENS = (\{[\s\S]*?\n\});/)[1].replace(/^/, "return ")}`)();

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// Every text color Corral draws, on every background it draws it on. Amber is fill only:
// light amber #B7791F is 3.4:1 on surface, so Corral never sets text in it.
const TEXT = ["ink", "muted", "accent", "tide", "success", "danger"];
const BACK = ["surface", "raised", "sunken"];

test("light amber stays below 4.5:1, so it is fill only", () => {
  assert.ok(ratio(TOKENS.light.amber, TOKENS.light.surface) < 4.5);
});

for (const mode of ["dark", "light"]) {
  test(`${mode}: text tokens reach 4.5:1`, () => {
    const t = TOKENS[mode];
    for (const fg of TEXT) for (const bg of BACK) {
      const r = ratio(t[fg], t[bg]);
      assert.ok(r >= 4.5, `${mode} ${fg} on ${bg}: ${r.toFixed(2)}`);
    }
  });
  test(`${mode}: on-brand text on brand reaches 4.5:1`, () => {
    const t = TOKENS[mode];
    assert.ok(ratio(t.onBrand, t.brand) >= 4.5, `${ratio(t.onBrand, t.brand).toFixed(2)}`);
    assert.ok(ratio(t.onBrand, t.brandHover) >= 4.5, `hover ${ratio(t.onBrand, t.brandHover).toFixed(2)}`);
  });
}

test("space tiles: white initials reach 4.5:1 on every fill", async () => {
  const { TILE } = await import("../shared/logic.js");
  for (const [k, fill] of Object.entries(TILE)) assert.ok(ratio("#FFFFFF", fill) >= 4.5, `${k} ${fill}: ${ratio("#FFFFFF", fill).toFixed(2)}`);
});

for (const [file, bgs] of [["scaylart-dark", ["canvas", "raised"]], ["scaylart-light", ["canvas", "raised"]]]) {
  test(`${file}: theme text colors reach 4.5:1`, () => {
    const th = JSON.parse(readFileSync(new URL(`../themes/${file}.json`, import.meta.url), "utf8"));
    for (const fg of ["foreground", "muted", "dim", "accent"]) for (const bg of bgs) {
      const c = fg === "foreground" ? th.foreground : th.colors[fg];
      assert.ok(ratio(c, th.colors[bg]) >= 4.5, `${file} ${fg} on ${bg}: ${ratio(c, th.colors[bg]).toFixed(2)}`);
    }
    assert.ok(ratio(th.foreground, th.background) >= 4.5);
  });
}
