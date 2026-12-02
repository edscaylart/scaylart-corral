// The bar over a subagent's terminal window (the sidebar opens it): who it is, whose subagent
// it is, Keep as tab, and close. Dragging the bar moves the window; the parent's tab stays active.
// Props: { terminal, parent, parentName, overlay }.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { terminals, props, run, closeOverlay } from "herdr";
import * as alias from "./alias.js";
import { tk, FONT, mark, WORD, iconButton, secondary, hidden } from "./ui.js";

export default class Sub extends View {
  render() {
    const c = tk();
    const p = props() ?? {};
    const t = terminals().find((x) => x.address === p.terminal);
    const raw = String(t?.name || p.terminal || "");
    const parent = String(p.parentName ?? p.parent ?? "");
    return h_flex().size_full().px(12).gap(10).items_center().bg(c.raised).border_b(1).border_color(c.line)
      .child(mark(t?.status, 10))
      .child(div().font_family(FONT.body).font_semibold().text_size(13).text_color(c.ink).child(hidden() ? alias.title(raw) : raw))
      .child(div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(WORD[t?.status] ?? "ended"))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).text_size(12).text_color(c.muted)
        .child(`Subagent of ${hidden() ? alias.title(parent) : parent} · reports back with hc`))
      .child(secondary("keep", "Keep as tab", () => { closeOverlay(p.overlay); run("terminal.keep", { terminal: p.terminal }); }, { h: 26, size: 12 }))
      .child(iconButton("close", "x", () => closeOverlay(p.overlay), { tip: "Close" }));
  }
}
