// Corral's sidebar, "Attention first, then spaces", top to bottom:
//   1. Folder tabs: one per folder (shared "space.folders", the same store as herdr-powertools)
//      and "All". The active one is underlined in the folder's color; an inactive one carries a
//      brand square when an agent there needs you, else a tide ring when one works.
//   2. NEEDS A LOOK: in the selected tab's spaces, the agents and hc subagents that need you,
//      then the ones Herdr marks done (finished while you weren't looking), newest first.
//   3. SPACES: one container per space. Closed: chevron, name, agent count, and a status strip
//      with a segment per agent. Open: the agents, status marker first, and their hc subagents.
//      The focused agent's space opens by itself; open/closed and the tab are remembered.
//   4. Add machine over SSH, Settings.
// Clicking a subagent opens its terminal in a window over the tab (corral-sub draws its bar);
// the parent's tab stays active.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, machines, agents, terminals, panes, run, openOverlay, closeOverlay, shared, props, nextCommand, appHome, readTextFile, writeTextFile, setAgentOrder } from "herdr";
import * as model from "./model.js";
import * as alias from "./alias.js";
import { tk, FONT, icon, WORD, eyebrow, iconButton, hidden, primary, secondary, accountName, allAgents, openSub, goToAgent } from "./ui.js";
import { folderColor, summary, subSummary, ago } from "./logic.js";

const MOD = "corral-sidebar";
const CLEAR = "#00000000";

export default class Sidebar extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.mode = p.dialog ? "dialog" : p.menu ? "menu" : "sidebar";
    this.open = new Set(JSON.parse(localStorage.getItem("subs.open") ?? "[]"));
    this.openSpaces = JSON.parse(localStorage.getItem("spaces.open") ?? "{}"); // { spaceId: true|false }
    this.tab = localStorage.getItem("folder.tab") ?? "all"; // a folder id, or "all"
    this.hover = null; // the space header under the pointer: shows its + and machine
    this.width = 288;
    if (this.mode === "dialog") {
      this.input = InputState.new({ placeholder: "Folder name", value: p.name ?? "" });
      this.input.on("submit", () => this.submitDialog());
      this.input.focus();
      cx.timer.after(200, () => this.input.focus());
    }
    if (this.mode === "sidebar") {
      cx.spawn(async (cx) => {
        for (;;) {
          const c = await nextCommand();
          if (c === "new-folder") this.askFolder();
          const n = /^folder-(\d)$/.exec(c);
          if (n) this.pickTab(n[1] === "0" ? "all" : this.tabs()[Number(n[1]) - 1]?.id ?? this.tab);
          cx.notify();
        }
      });
      cx.timer.every(30_000, (cx) => cx.notify()); // wait times
    }
  }

  // ---------- folders ----------

  sync() {
    const m = model.load();
    const live = spaces();
    const ids = new Set(live.map((s) => s.id));
    let changed = false;
    for (const s of live) if (model.admit(m, s.id, null)) changed = true;
    const ready = machines().every((x) => x.layout === "ready");
    if (ready) {
      const before = model.canon(m);
      model.prune(m, (id) => !ids.has(id));
      if (model.canon(m) !== before) changed = true;
    }
    if (changed) model.save(m);
    return m;
  }

  askFolder(folder) {
    openOverlay({ mod: MOD, kind: "dialog", width: 360, height: 150, props: { dialog: folder ? "rename" : "new", id: folder?.id, name: folder?.name } });
  }

  submitDialog() {
    const p = props();
    const name = this.input.value().trim();
    if (name) {
      const m = model.load();
      if (p.dialog === "rename") model.renameFolder(m, p.id, name);
      else model.addFolder(m, name, { start: true }, spaces().find((s) => s.active)?.machine ?? null);
      model.save(m);
    }
    closeOverlay(p.overlay);
  }

  // Colors live in the config file, by folder name, so people can edit them there too.
  async setColor(name, color) {
    const path = `${appHome()}/data/corral/config.json`;
    const text = await readTextFile(path).catch(() => null);
    let cfg = {};
    try { cfg = text ? JSON.parse(text) : {}; } catch { return; }
    cfg.folders = { ...(cfg.folders ?? {}), [name]: { ...(cfg.folders?.[name] ?? {}), color } };
    await writeTextFile(path, JSON.stringify(cfg, null, 2) + "\n", text).catch(() => {});
  }

  // ---------- data ----------

  facts() {
    // all: the pane agents and their hc subagents (allAgents), for counts and summaries.
    const all = allAgents();
    const terms = terminals();
    const live = terms.filter((t) => t.state === "live");
    const paned = new Set(panes().map((p) => p.terminal).filter(Boolean));
    const parentOf = Object.fromEntries(live.map((t) => [t.address, t.parent ?? null]));
    const isSub = (addr) => Boolean(parentOf[addr]) && !paned.has(addr);
    const subsOf = (addr) => live.filter((t) => t.parent === addr && !paned.has(t.address));
    return { all, top: agents().filter((a) => !isSub(a.address)), subsOf };
  }

  name(a) {
    const raw = a.pane_name ?? (a.tab_name && !/^\d+$/.test(a.tab_name) ? a.tab_name : a.program?.name ?? a.address);
    return hidden() ? alias.title(raw) : raw;
  }

  account(addr) {
    const id = (shared("corral.accounts") ?? {})[addr];
    const acc = (shared("corral.config")?.accounts ?? []).find((a) => a.id === id);
    return accountName(acc);
  }

  since(addr, fallback) {
    const at = (shared("corral.since") ?? {})[addr]?.at ?? fallback;
    return at ? ago(Date.now() - at) : "";
  }

  // ---------- tabs and spaces ----------

  // The folder tabs, then "All".
  tabs() {
    return model.load().root.filter((e) => typeof e === "object");
  }

  pickTab(id) {
    this.tab = id;
    localStorage.setItem("folder.tab", id);
  }

  // The spaces a tab shows, in sidebar order: a folder's, or every space with the unsorted last.
  tabSpaces(m, byId, tab) {
    if (tab !== "all") return (m.root.find((e) => typeof e === "object" && e.id === tab)?.spaces ?? []).map((id) => byId[id]).filter(Boolean);
    const folders = m.root.filter((e) => typeof e === "object").flatMap((e) => e.spaces);
    const loose = m.root.filter((e) => typeof e === "string");
    return [...folders, ...loose].map((id) => byId[id]).filter(Boolean);
  }

  isOpen(id) {
    return this.openSpaces[id] === true;
  }

  setOpen(id, open) {
    this.openSpaces = { ...this.openSpaces, [id]: open };
    localStorage.setItem("spaces.open", JSON.stringify(this.openSpaces));
  }

  // When focus lands on an agent in another space (a click, ⌘J, a notification, search), open
  // that space, and show its folder's tab unless "All" already shows it.
  followFocus(m) {
    const f = agents().find((a) => a.focused);
    const space = f?.space ?? null;
    if (space === this.focusedSpace) return;
    this.focusedSpace = space;
    if (!space) return;
    if (!this.isOpen(space)) this.setOpen(space, true);
    const folder = m.root.find((e) => typeof e === "object" && e.spaces.includes(space));
    if (this.tab !== "all" && this.tab !== folder?.id) this.pickTab(folder?.id ?? "all");
  }

  // The status marker: a shape and a color, still (no spinner here).
  marker(status, size = 10) {
    const c = tk();
    const base = div().size(size).flex_none();
    if (status === "blocked") return base.bg(c.brand);
    if (status === "working") return base.rounded(size).border(2).border_color(c.tide);
    if (status === "done") return base.rounded(size).bg(c.success);
    return base.rounded(size).border(1.5).border_color(c.strong);
  }

  tabRow(m, all, byId, config) {
    const c = tk();
    const folders = m.root.filter((e) => typeof e === "object");
    const tab = (id, label, color, spaceIds, index) => {
      const active = this.tab === id;
      const mine = all.filter((a) => spaceIds.includes(a.space));
      const need = mine.filter((a) => a.status === "blocked").length;
      const work = mine.filter((a) => a.status === "working").length;
      const words = need ? `${need} ${need === 1 ? "agent needs" : "agents need"} you` : work ? `${work} ${work === 1 ? "agent" : "agents"} working` : "nothing going on";
      const badge = active ? null : need ? div().size(8).flex_none().bg(c.brand) : work ? div().size(8).flex_none().rounded(8).border(2).border_color(c.tide) : null;
      return h_flex().id(`tab-${id}`).h(40).px(8).gap(6).items_center().justify_center().flex_auto()
        .role("tab").aria_selected(active).tab_index(0).accessibility_label(`${label}, ${words}`).tooltip(`${label}, ${words}`)
        .border_b(2).border_color(active ? color : CLEAR)
        .focus((st) => st.border(2).border_color(c.accent))
        .hover((st) => st.text_color(c.ink))
        .text_color(active ? c.ink : c.muted)
        .on_click((_e, cx) => { this.pickTab(id); cx.notify(); })
        .on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") { this.pickTab(id); cx.notify(); } })
        .when(id !== "all", (el) => el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: MOD, kind: "popup", width: 200, height: 170, props: { menu: "folder", id, name: folders[index].name } }); }))
        .child(div().whitespace_nowrap().font_family(FONT.body).font_semibold().text_size(13).child(label))
        .when(Boolean(badge), (el) => el.child(badge));
    };
    return h_flex().id("folder-tabs").h(40).px(4).flex_none().items_end().border_b(1).border_color(c.line).role("tab_list")
      .children(folders.map((f, i) => tab(f.id, hidden() ? alias.folder(f.name, new Set()) : f.name, c[folderColor(config, f.name, i)], f.spaces, i)))
      .child(tab("all", "All", c.ink, Object.keys(byId), -1));
  }

  // NEEDS A LOOK: needs you first, then done; newest first in each.
  needsLook(list) {
    const c = tk();
    const since = shared("corral.since") ?? {};
    const at = (a) => since[a.address]?.at ?? 0;
    const need = list.filter((a) => a.status === "blocked").sort((a, b) => at(b) - at(a));
    const done = list.filter((a) => a.status === "done" && !a.sub).sort((a, b) => at(b) - at(a));
    const spaceName = (a) => (hidden() ? alias.project(a.space_name) : a.space_name);
    const card = (a, blocked) => h_flex().id(`look-${a.address}`).mx(12).px(12).py(blocked ? 12 : 10).gap(10).items_center().flex_none()
      .bg(blocked ? c.raised : CLEAR).border(1).border_color(blocked ? c.brand : c.line)
      .tab_index(0).focus((st) => st.border(2).border_color(c.accent)).hover((st) => st.bg(c.raised))
      .accessibility_label(`${this.name(a)}, ${blocked ? "needs you" : "done"}`)
      .on_click(() => goToAgent(a))
      .on_key_down((e) => { if (e.key === "enter") goToAgent(a); })
      .child(this.marker(blocked ? "blocked" : "done", blocked ? 12 : 10))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().font_family(FONT.body).font_semibold().text_size(blocked ? 14 : 13).text_color(c.ink).child(this.name(a)))
        .child(div().truncate().font_family(FONT.body).text_size(12).text_color(c.muted)
          .child(`${spaceName(a)} · ${!blocked ? "done, review" : a.sub ? `subagent of ${hidden() ? alias.title(a.parent_name) : a.parent_name}` : "needs you"}`)))
      .child(div().flex_none().font_family(FONT.mono).font_medium().text_size(12).text_color(c.muted).child(at(a) ? ago(Date.now() - at(a)) : ""));
    return v_flex().flex_none().pt(16).gap(6)
      .child(div().px(12).pb(2).child(eyebrow("Needs a look")))
      .children([...need.map((a) => card(a, true)), ...done.map((a) => card(a, false))])
      .when(!need.length && !done.length, (el) => el.child(div().px(12).font_family(FONT.body).text_size(12).text_color(c.muted).child("Nothing needs a look")));
  }

  // One space: a header (chevron, name, + and machine on hover, count), then closed a status
  // strip, open its agents.
  spaceBox(s, mine, subsOf, all, order) {
    const c = tk();
    const open = this.isOpen(s.id);
    const name = hidden() ? alias.project(s.name) : s.name;
    const where = s.machine ? (hidden() ? alias.machine(s.machine) : s.machine) : "local";
    const everyone = all.filter((a) => a.space === s.id);
    const shown = this.hover === s.id;
    const toggle = (cx) => { this.setOpen(s.id, !open); cx.notify(); };
    const head = h_flex().id(`space-${s.id}`).h(32).px(4).gap(6).items_center().flex_none()
      .tab_index(0).accessibility_label(`${name}, ${everyone.length} agents, ${open ? "expanded" : "collapsed"}`)
      .focus((st) => st.border(2).border_color(c.accent))
      .on_hover((h, cx) => { const next = h ? s.id : this.hover === s.id ? null : this.hover; if (next !== this.hover) { this.hover = next; cx.notify(); } })
      .on_click((_e, cx) => toggle(cx))
      .on_key_down((e, cx) => { if (e.key === "enter" || e.key === "space") toggle(cx); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: MOD, kind: "popup", width: 220, height: 240, props: { menu: "space", id: s.id } }); })
      .child(icon(open ? "chevron-down" : "chevron-right", 12, c.muted))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).font_semibold().text_size(14).text_color(c.ink).child(name))
      .when(shown, (el) => el
        .child(iconButton(`add-${s.id}`, "plus", () => openOverlay({ mod: "corral-new", kind: "popup", width: 300, height: 256, props: { space: s.id } }), { tip: "Start a terminal or an agent here", size: 20, icon: 14 }))
        .child(div().max_w(80).truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(where)))
      .child(div().flex_none().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(String(everyone.length)));
    const box = v_flex().id(`box-${s.id}`).mx(8).flex_none().border(1)
      .border_color(open ? c.line : CLEAR).bg(open ? c.raised : CLEAR).child(head);
    for (const a of mine) order.push(a.address);
    if (!open) {
      const colors = { blocked: c.brand, working: c.tide, done: c.success };
      return box.child(h_flex().pl(24).pr(4).pb(8).gap(2).flex_none()
        .accessibility_label(summary(everyone.map((a) => a.status)) || "no agents")
        .children(everyone.map((a) => div().flex_1().h(4).bg(colors[a.status] ?? c.line))));
    }
    const rows = [div().h(1).bg(c.line).flex_none()];
    for (const a of mine) {
      const tab = s.tabs.find((t) => t.id === a.tab);
      rows.push(this.agentRow(a, tab));
      const subs = subsOf(a.address);
      if (subs.length) rows.push(...this.subRows(a, subs));
    }
    return box.child(v_flex().px(4).py(4).gap(2).children(rows));
  }

  agentRow(a, tab) {
    const c = tk();
    const acct = this.account(a.address);
    const line = [WORD[a.status] ?? "idle", acct].filter(Boolean).join(" · ");
    const go = () => { run("layout.select", { stack: "view", child: "spaces" }); run("agent.focus", { terminal: a.address }); };
    return h_flex().id(`agent-${a.address}`).py(6).px(4).gap(10).items_center().flex_none()
      .bg(a.focused ? c.surface : CLEAR).border(1).border_color(a.focused ? c.strong : CLEAR)
      .hover((s) => s.bg(c.surface)).tab_index(0).focus((st) => st.border(2).border_color(c.accent))
      .accessibility_label(`${this.name(a)}, ${line}`)
      .on_click(go).on_key_down((e) => { if (e.key === "enter") go(); })
      .child(this.marker(a.status, 10))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().font_family(FONT.body).font_semibold().text_size(14).text_color(a.status === "idle" || !a.status ? c.muted : c.ink).child(this.name(a)))
        .child(div().truncate().font_family(FONT.body).text_size(12).text_color(c.muted).child(line)))
      .child(div().flex_none().font_family(FONT.mono).font_medium().text_size(12).text_color(c.muted).child(this.since(a.address, tab?.changed_at)));
  }

  subRows(a, subs) {
    const c = tk();
    const open = this.open.has(a.address);
    const toggle = () => {
      open ? this.open.delete(a.address) : this.open.add(a.address);
      localStorage.setItem("subs.open", JSON.stringify([...this.open]));
    };
    const head = h_flex().id(`subs-${a.address}`).h(26).pl(14 + 20).pr(4).gap(6).items_center().flex_none()
      .hover((s) => s.bg(c.raised)).on_click((_e, cx) => { toggle(); cx.notify(); })
      .child(icon(open ? "chevron-down" : "chevron-right", 12, c.muted))
      .child(div().font_family(FONT.mono).font_semibold().text_size(11).text_color(c.accent).child("hc"))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(subs.some((t) => t.status === "blocked") ? c.accent : c.muted).child(subSummary(subs.map((t) => t.status))));
    if (!open) return [head];
    const rows = subs.map((t) => {
      const raw = t.name || t.address;
      return h_flex().id(`sub-${t.address}`).h(30).ml(14 + 25).pl(12).pr(4).gap(8).items_center().flex_none()
        .border_l(1).border_color(c.line).hover((s) => s.bg(c.raised))
        .on_click(() => this.openSub(t.address, a))
        .child(this.marker(t.status, 8))
        .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).text_size(12).text_color(c.ink).child(hidden() ? alias.title(raw) : raw))
        .child(div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(`${WORD[t.status] ?? "idle"} ${this.since(t.address)}`.trim()));
    });
    return [head, ...rows];
  }

  openSub(address, parent) {
    openSub(address, parent.address, this.name(parent));
  }


  footer() {
    const c = tk();
    const row = (id, ic, label, action) => h_flex().id(id).h(32).px(12).gap(10).items_center().flex_none()
      .hover((s) => s.bg(c.raised)).on_click(action)
      .child(icon(ic, 16, c.muted))
      .child(div().font_family(FONT.body).text_size(13).text_color(c.ink).child(label));
    return v_flex().flex_none().py(6).border_t(1).border_color(c.line)
      .child(row("add-machine", "server", "Add machine over SSH", () => run("mod.open", { name: "machine-add" })))
      .child(row("settings", "settings", "Settings", () => run("app.settings")));
  }

  // ---------- views ----------

  renderSidebar() {
    const c = tk();
    const m = this.sync();
    const config = shared("corral.config");
    const { all, top, subsOf } = this.facts();
    const byId = Object.fromEntries(spaces().map((s) => [s.id, s]));
    if (this.tab !== "all" && !m.root.some((e) => typeof e === "object" && e.id === this.tab)) this.pickTab("all");
    this.followFocus(m);
    const shown = this.tabSpaces(m, byId, this.tab);
    const ids = new Set(shown.map((s) => s.id));
    const loose = new Set(m.root.filter((e) => typeof e === "string"));
    const order = [];
    const boxes = [];
    let unsorted = false;
    for (const s of shown) {
      if (this.tab === "all" && loose.has(s.id) && !unsorted) {
        unsorted = true;
        boxes.push(div().px(12).pt(8).flex_none().child(eyebrow("Unsorted", c.muted)));
      }
      boxes.push(this.spaceBox(s, top.filter((x) => x.space === s.id), subsOf, all, order));
    }
    // ⌘⌥1… (agent.select) follows every space in sidebar order, whichever tab is shown.
    for (const s of this.tabSpaces(m, byId, "all")) if (!ids.has(s.id)) for (const a of top.filter((x) => x.space === s.id)) order.push(a.address);
    setAgentOrder(order);

    return v_flex().id("root").size_full().bg(c.surface)
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); })
      .child(this.tabRow(m, all, byId, config))
      .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar()
        .child(this.needsLook(all.filter((a) => ids.has(a.space))))
        .child(h_flex().h(36).px(12).pt(20).items_center().flex_none()
          .child(div().flex_1().child(eyebrow("Spaces", c.muted)))
          .child(iconButton("new-folder", "folder-plus", () => this.askFolder(), { tip: "New folder" }))
          .child(iconButton("new-space", "plus", () => run("space.new"), { tip: "New space" })))
        .child(v_flex().pt(4).pb(12).gap(6).children(boxes)))
      .child(this.footer());
  }

  renderDialog() {
    const c = tk();
    const p = props();
    return v_flex().size_full().p(16).gap(12).bg(c.raised)
      .child(eyebrow(p.dialog === "rename" ? "Rename folder" : "New folder"))
      .child(h_flex().h(32).px(8).items_center().rounded(2).border(1).border_color(c.strong).bg(c.surface)
        .child(Input.new(this.input).flex_1().font_family(FONT.body).text_size(13).text_color(c.ink)))
      .child(h_flex().gap(8).justify_end()
        .child(secondary("cancel", "Cancel", () => closeOverlay(p.overlay)))
        .child(primary("ok", p.dialog === "rename" ? "Rename" : "Create", () => this.submitDialog())));
  }

  renderMenu() {
    const c = tk();
    const p = props();
    const close = () => closeOverlay(p.overlay);
    const item = (id, label, action, color) => h_flex().id(id).h(30).px(10).items_center().flex_none()
      .font_family(FONT.body).text_size(13).text_color(color ?? c.ink).hover((s) => s.bg(c.surface))
      .on_click(() => { close(); action(); }).child(label);
    const items = [];
    if (p.menu === "folder") {
      const f = model.folder(model.load(), p.id);
      items.push(item("rename", "Rename", () => this.askFolder(f)));
      for (const color of ["tide", "amber", "accent", "success"]) {
        items.push(h_flex().id(`color-${color}`).h(30).px(10).gap(8).items_center().flex_none().hover((s) => s.bg(c.surface))
          .on_click((_e, cx) => { close(); cx.spawn(async () => this.setColor(p.name, color)); })
          .child(div().size(10).bg(c[color])).child(div().font_family(FONT.body).text_size(13).text_color(c.ink).child(`Color: ${color}`)));
      }
      items.push(item("remove", "Remove folder", () => { const m = model.load(); model.removeFolder(m, p.id); model.save(m); }, c.danger));
    } else {
      const m = model.load();
      const s = spaces().find((x) => x.id === p.id);
      for (const f of model.foldersOn(m, s?.machine ?? null)) {
        items.push(item(`to-${f.id}`, `Move to ${hidden() ? alias.folder(f.name, new Set()) : f.name}`, () => { const mm = model.load(); model.moveSpace(mm, p.id, { folder: f.id }); model.save(mm); }));
      }
      items.push(item("to-root", "Move out of folder", () => { const mm = model.load(); model.moveSpace(mm, p.id, { folder: null }); model.save(mm); }));
      items.push(item("rename-space", "Rename space", () => run("space.rename", { id: p.id })));
      items.push(item("close-space", "Close space", () => run("space.close", { id: p.id }), c.danger));
    }
    return v_flex().w_full().p(4).bg(c.raised).children(items);
  }

  render() {
    if (this.mode === "dialog") return this.renderDialog();
    if (this.mode === "menu") return this.renderMenu();
    return this.renderSidebar();
  }
}
