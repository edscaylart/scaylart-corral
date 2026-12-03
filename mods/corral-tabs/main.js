// Corral's tab bar: the shown space's tabs (status shape, name, how long its agent has worked),
// an X on the active tab (closing moves to the neighbor), the + menu (corral-new), and on the
// right the panel buttons Files, Changes, PRs and Issues with their counts. One panel at a
// time; clicking the open one closes it. The choice is remembered per space.
// Structure and the per-space panel memory come from Herdr's `tabs` mod (Apache-2.0): see NOTICE.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, shared, setShared, layout, nextCommand } from "herdr";
import * as alias from "./alias.js";
import { tk, FONT, icon, mark, programIcon, hidden, ago } from "./ui.js";

const PANELS = [
  ["files", "Files", "files"],
  ["changes", "Changes", "git-compare"],
  ["prs", "PRs", "git-pull-request"],
  ["issues", "Issues", "circle-dot"],
];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named follows its agent's live title; a name the person gave stays (as Herdr's tabs).
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_props, cx) {
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "find-file") {
          this.show("files");
          setShared("corral.files.find", Date.now());
        } else if (PANELS.some(([id]) => id === c)) this.toggle(c);
        cx.notify();
      }
    });
    cx.timer.every(60_000, (cx) => cx.notify()); // worked-for times
  }

  show(id) {
    run("layout.select", { stack: "view", child: "spaces" });
    run("layout.select", { stack: "panel-body", child: id });
    run("layout.show", { id: "panel" });
  }

  toggle(id) {
    const root = layout();
    const panel = find(root, "panel"), body = find(root, "panel-body");
    if (panel && !panel.hidden && body?.active === id) run("layout.hide", { id: "panel" });
    else this.show(id);
  }

  // Per space, as Herdr's tabs: switching shows that space's panel (closed if it never had one).
  syncPanel(space, panel, body) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id;
      if (!first && space.id in this.panels) {
        const want = this.panels[space.id];
        if (want !== now) {
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  close(space, tab) {
    const list = space.tabs;
    const i = list.findIndex((t) => t.id === tab.id);
    const next = list[i + 1] ?? list[i - 1];
    if (tab.active && next) run("tab.select", { id: next.id });
    run("tab.close", { id: tab.id });
  }

  counts() {
    const repo = shared("corral.repo");
    return {
      changes: repo?.root ? repo.files.length : null,
      prs: shared("corral.prs.count") ?? null,
      issues: shared("corral.issues.count") ?? null,
    };
  }

  render() {
    const c = tk();
    const space = spaces().find((s) => s.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex((t) => t.active);
    if (active !== this.lastActive) { this.lastActive = active; if (active >= 0) this.scroll.scroll_to_item(active); }
    const root = layout();
    const panel = find(root, "panel"), body = find(root, "panel-body");
    this.syncPanel(space, panel, body);
    const counts = this.counts();
    const stop = (_e, cx) => cx.stop_propagation();
    const all = panes();

    const item = (t) => {
      const lead = all.find((p) => p.tab === t.id && p.program?.agent) ?? all.find((p) => p.tab === t.id);
      const raw = label(t, lead);
      const name = hidden() ? alias.title(raw) : raw;
      const worked = t.working_since ? ago(Date.now() - t.working_since) : "";
      const prog = lead?.program;
      return h_flex().id(`tab-${t.id}`).h(32).px(10).gap(8).items_center().flex_none()
        .bg(t.active ? c.raised : c.surface).border(1).border_color(t.active ? c.line : c.surface)
        .text_color(t.active ? c.ink : c.muted).hover((s) => s.text_color(c.ink))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); if (e.click_count === 2) run("tab.rename", { id: t.id }); })
        .on_click(() => run("tab.select", { id: t.id }))
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: t.id, space: space.id } } }); })
        .child(lead?.mod && shared("mod-icons")?.[lead.mod] ? svg(shared("mod-icons")[lead.mod]).size(14).flex_none().text_color(t.active ? c.ink : c.muted) : programIcon(prog, 14, t.active ? c.ink : c.muted))
        .child(div().max_w(200).truncate().font_family(FONT.body).font_semibold().text_size(13).child(t.zoomed ? `${name} (zoomed)` : name))
        .when(Boolean(worked), (el) => el.child(div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(worked)))
        .when(Boolean(t.status), (el) => el.child(mark(t.status, 10)))
        .when(t.active, (el) => el.child(div().id(`close-${t.id}`).size(18).flex().items_center().justify_center().rounded(2)
          .text_color(c.muted).hover((s) => s.bg(c.surface).text_color(c.ink)).tooltip("Close tab")
          .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.close(space, t); })
          .child(icon("x", 14))));
    };

    const panelButton = ([id, name, ic]) => {
      const on = panel && !panel.hidden && body?.active === id;
      const n = counts[id];
      return h_flex().id(`panel-${id}`).h(28).px(8).gap(6).items_center().flex_none().rounded(2)
        .bg(on ? c.raised : c.surface).border(1).border_color(on ? c.line : c.surface)
        .text_color(on ? c.ink : c.muted).hover((s) => s.text_color(c.ink))
        .on_mouse_down("left", stop).on_click(() => this.toggle(id))
        .child(icon(ic, 14))
        .child(div().font_family(FONT.body).font_semibold().text_size(13).child(name))
        .when(n != null && n > 0, (el) => el.child(div().font_family(FONT.mono).font_medium().text_size(11).text_color(on ? c.accent : c.muted).child(String(n))));
    };

    return h_flex().size_full().min_w(0).px(8).gap(4).items_center().bg(c.surface).border_b(1).border_color(c.line)
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().gap(4).items_center().overflow_x_scrollbar().track_scroll(this.scroll)
        .children(shown.map(item))
        .child(div().id("tab-new").size(28).flex_none().flex().items_center().justify_center().rounded(2)
          .text_color(c.muted).hover((s) => s.bg(c.raised).text_color(c.ink)).tooltip("New tab")
          .on_mouse_down("left", stop)
          .on_click(() => openOverlay({ mod: "corral-new", kind: "popup", width: 300, height: 352 }))
          .child(icon("plus", 16))))
      .child(h_flex().gap(4).items_center().flex_none().children(PANELS.map(panelButton)));
  }
}
