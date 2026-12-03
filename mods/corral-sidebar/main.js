// Corral's sidebar, top to bottom:
//   1. WAITING ON YOU: how many agents wait on the person and the longest wait, the number
//      repeated oversized behind, clipped by the orange block.
//   2. SPACES with New folder and New space.
//   3. Folders (shared "space.folders", the same store as herdr-powertools), each with a
//      color square from data/corral/config.json; folded, a folder sums its agents up.
//   4. Spaces with their machine on the right; under each, its agents: status, name,
//      "status · account" and how long; under an agent, its `hc` subagents in a foldable row.
//   5. Add machine over SSH, Settings.
// Clicking a subagent opens its terminal in a window over the tab (corral-sub draws its bar);
// the parent's tab stays active.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, machines, agents, terminals, panes, run, openOverlay, closeOverlay, shared, props, nextCommand, appHome, readTextFile, writeTextFile, setAgentOrder } from "herdr";
import * as model from "./model.js";
import * as alias from "./alias.js";
import { tk, FONT, icon, mark, programIcon, WORD, eyebrow, iconButton, hidden, primary, secondary, accountName } from "./ui.js";
import { folderColor, summary, subSummary, ago, urgent, initials, tileColor } from "./logic.js";

const MOD = "corral-sidebar";
const stop = (_e, cx) => cx.stop_propagation();

export default class Sidebar extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.mode = p.dialog ? "dialog" : p.menu ? "menu" : "sidebar";
    this.open = new Set(JSON.parse(localStorage.getItem("subs.open") ?? "[]"));
    this.folded = new Set(JSON.parse(localStorage.getItem("spaces.folded") ?? "[]"));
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

  toggleFolder(id, folded) {
    const m = model.load();
    model.setFolded(m, id, !folded);
    model.save(m);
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
    const all = agents();
    const terms = terminals();
    const live = terms.filter((t) => t.state === "live");
    const paned = new Set(panes().map((p) => p.terminal).filter(Boolean));
    const parentOf = Object.fromEntries(live.map((t) => [t.address, t.parent ?? null]));
    const isSub = (addr) => Boolean(parentOf[addr]) && !paned.has(addr);
    const subsOf = (addr) => live.filter((t) => t.parent === addr && !paned.has(t.address));
    return { all, top: all.filter((a) => !isSub(a.address)), subsOf };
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

  // ---------- pieces ----------

  waitingBlock(all) {
    const c = tk();
    const blocked = all.filter((a) => a.status === "blocked");
    const since = shared("corral.since") ?? {};
    const longest = blocked.reduce((m, a) => Math.min(m, since[a.address]?.at ?? Date.now()), Date.now());
    const n = blocked.length;
    if (!n) {
      return v_flex().mx(12).mt(12).p(12).gap(4).bg(c.raised).border(1).border_color(c.line)
        .child(eyebrow("Waiting on you", c.muted))
        .child(div().font_family(FONT.body).text_size(13).text_color(c.muted).child("Nothing is waiting on you"));
    }
    return div().id("waiting").mx(12).mt(12).h(84).relative().overflow_hidden().bg(c.brand)
      .hover((s) => s.bg(c.brandHover)).on_click(() => run("corral-top.next-waiting"))
      .child(div().absolute().right(-6).top(-34).font_family(FONT.head).font_bold().text_size(128).text_color(c.onBrand).opacity(0.14).child(String(n)))
      .child(v_flex().absolute().left(12).top(12).gap(6)
        .child(eyebrow("Waiting on you", c.onBrand))
        .child(div().font_family(FONT.head).font_semibold().text_size(20).text_color(c.onBrand).child(`${n} ${n === 1 ? "agent" : "agents"}`))
        .child(div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.onBrand).child(`longest ${ago(Date.now() - longest) || "now"}`)));
  }

  folderRow(f, color, statuses, count, index) {
    const c = tk();
    const sum = summary(statuses);
    const label = hidden() ? alias.folder(f.name, new Set()) : f.name;
    return h_flex().id(`folder-${f.id}`).h(30).px(12).gap(8).items_center().flex_none()
      .hover((s) => s.bg(c.raised))
      .on_click(() => this.toggleFolder(f.id, f.folded))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: MOD, kind: "popup", width: 200, height: 170, props: { menu: "folder", id: f.id, name: f.name } }); })
      .child(icon(f.folded ? "chevron-right" : "chevron-down", 14, c.muted))
      .child(div().size(10).flex_none().bg(c[color]))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).font_semibold().text_size(13).text_color(c.ink).child(label))
      .child(f.folded && sum
        ? div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).truncate().child(sum)
        : div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(String(count)));
  }

  toggleSpace(id) {
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    localStorage.setItem("spaces.folded", JSON.stringify([...this.folded]));
  }

  // Chevron (folds its agents), a two-letter tile, the name, a + that starts a terminal or an
  // agent in this space, and the machine (or, folded, what its agents are doing).
  spaceRow(s, depth, statuses) {
    const c = tk();
    const name = hidden() ? alias.project(s.name) : s.name;
    const where = s.machine ? (hidden() ? alias.machine(s.machine) : s.machine) : "local";
    const folded = this.folded.has(s.id);
    const sum = folded ? summary(statuses) : "";
    return h_flex().id(`space-${s.id}`).h(32).pl(8 + depth * 16).pr(8).gap(8).items_center().flex_none()
      .bg(s.active ? c.raised : c.surface).hover((st) => st.bg(c.raised))
      .when(s.active, (el) => el.border_l(2).border_color(c.accent))
      .on_click(() => run("space.select", { id: s.id }))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: MOD, kind: "popup", width: 220, height: 240, props: { menu: "space", id: s.id } }); })
      .child(div().id(`fold-${s.id}`).size(16).flex_none().flex().items_center().justify_center()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.toggleSpace(s.id); cx.notify(); })
        .child(icon(folded ? "chevron-right" : "chevron-down", 12, c.muted)))
      .child(div().size(20).flex_none().flex().items_center().justify_center().rounded(2)
        .bg(tileColor(s.name))
        .font_family(FONT.body).font_semibold().text_size(12).text_color("#FFFFFF").child(initials(name)))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).font_semibold().text_size(13).text_color(s.active ? c.ink : c.muted).child(name))
      .child(iconButton(`add-${s.id}`, "plus", () => openOverlay({ mod: "corral-new", kind: "popup", width: 300, height: 256, props: { space: s.id } }), { tip: "Start a terminal or an agent here", size: 20, icon: 14 }))
      .child(div().max_w(96).truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(sum || where));
  }

  agentRow(a, depth, tab) {
    const c = tk();
    const acct = this.account(a.address);
    const line = [WORD[a.status], acct].filter(Boolean).join(" · ");
    return h_flex().id(`agent-${a.address}`).h(40).pl(12 + depth * 18).pr(12).gap(10).items_center().flex_none()
      .bg(a.focused ? c.raised : c.surface).hover((s) => s.bg(c.raised))
      .on_click(() => { run("layout.select", { stack: "view", child: "spaces" }); run("agent.focus", { terminal: a.address }); })
      .child(programIcon(a.program, 16))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().font_family(FONT.body).text_size(13).text_color(c.ink).child(this.name(a)))
        .child(div().truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(a.status === "blocked" ? c.accent : c.muted).child(line)))
      .child(div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(this.since(a.address, tab?.changed_at)))
      .child(mark(a.status, 12));
  }

  subRows(a, subs, depth) {
    const c = tk();
    const open = this.open.has(a.address);
    const toggle = () => {
      open ? this.open.delete(a.address) : this.open.add(a.address);
      localStorage.setItem("subs.open", JSON.stringify([...this.open]));
    };
    const head = h_flex().id(`subs-${a.address}`).h(26).pl(12 + depth * 18 + 20).pr(12).gap(6).items_center().flex_none()
      .hover((s) => s.bg(c.raised)).on_click((_e, cx) => { toggle(); cx.notify(); })
      .child(icon(open ? "chevron-down" : "chevron-right", 12, c.muted))
      .child(div().font_family(FONT.mono).font_semibold().text_size(11).text_color(c.accent).child("hc"))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(subSummary(subs.map((t) => t.status))));
    if (!open) return [head];
    const rows = subs.map((t) => {
      const raw = t.name || t.address;
      return h_flex().id(`sub-${t.address}`).h(30).ml(12 + depth * 18 + 25).pl(12).pr(12).gap(8).items_center().flex_none()
        .border_l(1).border_color(c.line).hover((s) => s.bg(c.raised))
        .on_click(() => this.openSub(t.address, a))
        .child(mark(t.status, 8))
        .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).text_size(12).text_color(c.ink).child(hidden() ? alias.title(raw) : raw))
        .child(div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(`${WORD[t.status] ?? "idle"} ${this.since(t.address)}`.trim()));
    });
    return [head, ...rows];
  }

  openSub(address, parent) {
    openOverlay({
      kind: "window", key: `corral-sub-${address}`, width: 0.62, height: 0.62,
      layout: {
        type: "column", children: [
          { type: "block", size: { px: 40 }, content: { mod: "corral-sub", props: { terminal: address, parent: parent.address, parentName: this.name(parent) } } },
          { type: "block", content: { terminal: address } },
        ],
      },
    });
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
    const order = [];
    const rows = [];

    const spaceBlock = (s, depth) => {
      const mine = top.filter((x) => x.space === s.id);
      rows.push(this.spaceRow(s, depth, mine.map((a) => a.status).sort(urgent)));
      for (const a of this.folded.has(s.id) ? [] : mine) {
        order.push(a.address);
        const tab = s.tabs.find((t) => t.id === a.tab);
        rows.push(this.agentRow(a, depth + 1, tab));
        const subs = subsOf(a.address);
        if (subs.length) rows.push(...this.subRows(a, subs, depth + 1));
      }
    };

    let fi = 0;
    for (const e of m.root) {
      if (typeof e === "string") { if (byId[e]) spaceBlock(byId[e], 0); continue; }
      const live = e.spaces.map((id) => byId[id]).filter(Boolean);
      const statuses = all.filter((a) => e.spaces.includes(a.space)).map((a) => a.status).sort(urgent);
      rows.push(this.folderRow(e, folderColor(config, e.name, fi++), statuses, live.length));
      if (!e.folded) for (const s of live) spaceBlock(s, 1);
    }
    setAgentOrder(order);

    return v_flex().id("root").size_full().bg(c.surface)
      .on_size_change((size, cx) => { this.width = size.width; cx.notify(); })
      .child(this.waitingBlock(all))
      .child(h_flex().h(36).px(12).mt(12).items_center().flex_none()
        .child(div().flex_1().child(eyebrow("Spaces")))
        .child(iconButton("new-folder", "folder-plus", () => this.askFolder(), { tip: "New folder" }))
        .child(iconButton("new-space", "plus", () => run("space.new"), { tip: "New space" })))
      .child(v_flex().id("list").flex_1().min_h(0).overflow_y_scrollbar().children(rows))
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
