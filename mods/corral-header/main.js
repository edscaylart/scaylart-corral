// Pane header for Corral's main area, one per pane: an eyebrow FOLDER / SPACE, the agent's task
// as the title (its terminal title), a status chip with how long, and split / zoom / close.
// Props: { pane, terminal } (Herdr gives them to pane header mods).

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { panes, spaces, agents, shared, setShared, props, run } from "herdr";
import * as alias from "./alias.js";
import { tk, FONT, eyebrow, heading, statusChip, iconButton, secondary, mono, hidden, ago, folderName as shownFolder } from "./ui.js";
import { folderShort } from "./logic.js";

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

export default class Header extends View {
  render() {
    const c = tk();
    const p = props() ?? {};
    const pane = panes().find((x) => x.pane === p.pane);
    const tab = pane?.tab;
    const space = spaces().find((s) => s.tabs.some((t) => t.id === tab));
    const folder = (shared("space.folders")?.root ?? []).find((e) => e && typeof e === "object" && e.spaces?.includes(space?.id));
    const config = shared("corral.config");
    const agent = agents().find((a) => a.address === pane?.terminal);
    // A mod pane can publish its own head (corral-changes' diff tab does: the file and its folder).
    const head = pane?.mod ? shared("pane-heads")?.[p.pane] : null;
    const raw = head?.title ?? pane?.name ?? (clean(pane?.title) || pane?.program?.name || "Terminal");
    const title = hidden() ? alias.title(raw) : raw;
    const spaceName = space ? (hidden() ? alias.project(space.name) : space.name) : "";
    const folderName = folder ? shownFolder(folder.name) : null;
    const since = (shared("corral.since") ?? {})[pane?.terminal]?.at;
    const status = agent?.status ?? pane?.status ?? null;
    return h_flex().size_full().px(16).gap(12).items_center().bg(c.surface).border_b(1).border_color(c.line)
      .when(pane?.focused, (el) => el.border_l(2).border_color(c.accent))
      .on_click(() => p.pane && run("pane.focus", { pane: p.pane }))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(eyebrow(head ? [pane?.mod === "corral-files" ? "Files" : "Changes", hidden() ? "" : head.detail].filter(Boolean).join(" / ") : [folderName, spaceName].filter(Boolean).join(" / ") || "Terminal"))
        .child(heading(title, 16)))
      .when(Boolean(status), (el) => el.child(statusChip(status, since ? ago(Date.now() - since) : "")))
      .when(Boolean(head), (el) => el
        .when(head.add > 0, (e) => e.child(mono(`+${head.add}`, 12, c.success)))
        .when(head.del > 0, (e) => e.child(mono(`−${head.del}`, 12, c.danger)))
        .when(pane?.mod === "corral-changes", (e) => {
          const full = shared("corral-changes.full-file") === true;
          return e.child(secondary("full-file", full ? "Changes only" : "Whole file", () => setShared("corral-changes.full-file", !full), { h: 24, size: 12 }));
        }))
      .child(iconButton("split", "plus", () => run("pane.split", { pane: p.pane, direction: "right" }), { tip: "Split right" }))
      .child(iconButton("zoom", "arrow-up-right", () => run("pane.zoom", { pane: p.pane }), { tip: pane?.zoomed ? "Unzoom" : "Zoom" }))
      .child(iconButton("close", "x", () => run("pane.close", { pane: p.pane }), { tip: "Close pane" }));
  }
}
