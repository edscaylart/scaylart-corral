// The + menu: Terminal; "Start an agent in <space>" with Claude Code, each extra Claude Code
// account from data/corral/config.json (an account with "run"), Codex, OpenCode and
// Antigravity, numbered 1 to 5, the ones not installed shown disabled; then New space,
// New worktree… and Open worktree…. Installed agents come from knownAgents(), not a fixed list.
// With props.space (the sidebar's + on a space row) it starts things in that space and leaves out
// New space and the worktree rows.
// Built on Herdr's `new-menu` mod (Apache-2.0): see NOTICE.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, knownAgents, run, openOverlay, closeOverlay, props, shared, setShared, nextCommand } from "herdr";
import * as alias from "./alias.js";
import { tk, FONT, icon, hidden, eyebrow } from "./ui.js";
import { pickAgents } from "./logic.js";

const KNOWN = "new-menu.agents"; // the cache Herdr's own + menu keeps, shown while checking again

export default class NewMenu extends View {
  // The space things start in: the one the sidebar named, else the shown one.
  target() {
    const id = props()?.space;
    return spaces().find((s) => (id ? s.id === id : s.active));
  }

  init(_props, cx) {
    const machine = this.target()?.machine ?? null;
    this.agents = shared(KNOWN)?.[machine ?? ""] ?? [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
      try {
        this.agents = await knownAgents({ on: machine });
        setShared(KNOWN, { ...(shared(KNOWN) ?? {}), [machine ?? ""]: this.agents });
      } catch { this.failed = true; }
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        const m = /^pick-(\d)$/.exec(c);
        if (m) this.pick(Number(m[1]));
        cx.notify();
      }
    });
  }

  list() {
    return pickAgents(this.agents, shared("corral.config")?.accounts ?? []);
  }

  // One start per menu: the keys.json binding and the menu's own key handler can both see a digit.
  start(agent) {
    if (this.started) return;
    this.started = true;
    const space = this.target();
    closeOverlay(props().overlay);
    run("tab.new", { name: agent.name, space: space?.id, argv: agent.run });
  }

  pick(n) {
    const a = this.list().numbered[n - 1];
    if (a?.installed) this.start(a);
  }

  row(id, left, name, action, hint = "", enabled = true) {
    const c = tk();
    return h_flex().id(id).h(32).px(10).gap(10).items_center().flex_none()
      .text_color(enabled ? c.ink : c.muted)
      .when(enabled, (el) => el.hover((s) => s.bg(c.surface)).on_click(() => { closeOverlay(props().overlay); action(); }))
      .child(left)
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).text_size(13).child(name))
      .child(div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(hint));
  }

  agentIcon(a) {
    const c = tk();
    if (!a.icon) return icon("bot", 16, c.muted);
    return a.tint ? svg(a.icon).size(16).flex_none().text_color(c.ink) : image(a.icon).size(16).flex_none();
  }

  render() {
    const c = tk();
    const space = this.target();
    const only = Boolean(props()?.space);
    const spaceName = space ? (hidden() ? alias.project(space.name) : space.name) : "a new space";
    const folder = panes().find((p) => p.focused)?.cwd;
    const { numbered, others } = this.list();
    return v_flex().id("new-menu").track_focus(this.handle).w_full().p(4).bg(c.raised).border(1).border_color(c.line)
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        if (/^[1-9]$/.test(e.key)) this.pick(Number(e.key));
      })
      .child(this.row("terminal", icon("terminal", 16, c.muted), "Terminal", () => run("tab.new", { space: space?.id }), "⌘T"))
      .child(div().px(10).pt(10).pb(6).truncate().child(eyebrow(`Start an agent in ${spaceName}`).truncate()))
      .children(numbered.map((a, i) => this.row(`agent-${a.key}`, this.agentIcon(a), a.name, () => run("tab.new", { name: a.name, space: space?.id, argv: a.run }), a.installed ? String(i + 1) : "not installed", a.installed)))
      .children(others.map((a) => this.row(`agent-${a.key}`, this.agentIcon(a), a.name, () => run("tab.new", { name: a.name, space: space?.id, argv: a.run }))))
      .when(this.failed, (el) => el.child(div().px(10).py(6).font_family(FONT.body).text_size(12).text_color(c.muted).child("Could not check which agents are installed")))
      .when(!only, (el) => el.child(div().h(1).mx(4).my(4).bg(c.line))
      .child(this.row("space", icon("plus", 16, c.muted), "New space", () => run("space.new"), "⌘N"))
      .child(this.row("worktree", icon("git-branch", 16, c.muted), "New worktree…", () => openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { space: space?.id, folder, action: "new" } }), "", Boolean(space)))
      .child(this.row("worktree-open", icon("git-branch", 16, c.muted), "Open worktree…", () => openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { space: space?.id, folder, action: "open" } }), "", Boolean(space))));
  }
}
