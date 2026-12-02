// See claude-limits.sh. Never fails the status line: errors only skip the save.
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";

const [dir, ...rest] = process.argv.slice(2);
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const input = Buffer.concat(chunks);

try {
  const p = JSON.parse(input.toString("utf8"));
  const r = p?.rate_limits;
  const win = (w) => (w && Number.isFinite(w.used_percentage) && Number.isFinite(w.resets_at) ? { usedPercentage: w.used_percentage, resetsAt: w.resets_at } : null);
  const fiveHour = win(r?.five_hour), sevenDay = win(r?.seven_day);
  if (fiveHour || sevenDay) {
    const out = join(dir, "corral");
    mkdirSync(out, { recursive: true });
    const file = join(out, "limits.json");
    writeFileSync(file + ".tmp", JSON.stringify({ fiveHour, sevenDay, fetchedAtMs: Date.now(), model: p?.model?.display_name ?? null }));
    renameSync(file + ".tmp", file);
  }
} catch { /* not JSON or not writable: leave the last reading */ }

if (!rest.length) process.exit(0);
const child = spawn("/bin/sh", ["-c", rest.join(" ")], { stdio: ["pipe", "inherit", "inherit"] });
child.stdin.end(input);
child.on("exit", (code) => process.exit(code ?? 0));
