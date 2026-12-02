// Pane header for Corral's main area, one per pane: an eyebrow FOLDER / SPACE, the agent's task
// as the title (its terminal title), a status chip with how long, and split / zoom / close.
// Props: { pane, terminal } (Herdr gives them to pane header mods).

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { panes, spaces, agents, shared, props, run } from "herdr";
import * as alias from "./alias.js";
import { tk, FONT, eyebrow, heading, statusChip, iconButton, hidden, ago } from "./ui.js";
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
    const raw = pane?.name ?? (clean(pane?.title) || pane?.program?.name || "Terminal");
    const title = hidden() ? alias.title(raw) : raw;
    const spaceName = space ? (hidden() ? alias.project(space.name) : space.name) : "";
    const folderName = folder ? (hidden() ? alias.folder(folder.name, new Set()) : folderShort(config, folder.name)) : null;
    const since = (shared("corral.since") ?? {})[pane?.terminal]?.at;
    const status = agent?.status ?? pane?.status ?? null;
    return h_flex().size_full().px(16).gap(12).items_center().bg(c.surface).border_b(1).border_color(c.line)
      .when(pane?.focused, (el) => el.border_l(2).border_color(c.accent))
      .on_click(() => p.pane && run("pane.focus", { pane: p.pane }))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(eyebrow([folderName, spaceName].filter(Boolean).join(" / ") || "Terminal"))
        .child(heading(title, 16)))
      .when(Boolean(status), (el) => el.child(statusChip(status, since ? ago(Date.now() - since) : "")))
      .child(iconButton("split", "plus", () => run("pane.split", { pane: p.pane, direction: "right" }), { tip: "Split right" }))
      .child(iconButton("zoom", "arrow-up-right", () => run("pane.zoom", { pane: p.pane }), { tip: pane?.zoomed ? "Unzoom" : "Zoom" }))
      .child(iconButton("close", "x", () => run("pane.close", { pane: p.pane }), { tip: "Close pane" }));
  }
}
