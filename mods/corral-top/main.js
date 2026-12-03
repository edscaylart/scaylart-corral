// Corral's top bar: the herdr mark, the Spaces / Dashboard switch, the jump field (⌘K) and
// the "N need you" button (⌘J) that goes to the next agent waiting on the person, and the
// "N done" button (⌘⇧J) that goes to the next agent that finished.
// It also carries Corral's fonts (fonts/) and icons (icons/) for every Corral mod.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, run, layout, window, openOverlay, nextCommand, settings, setBadge, shared, setShared, notify, checking } from "herdr";
import * as alias from "./alias.js";
import { tk, FONT, icon, primary, mono, hidden, allAgents, goToAgent } from "./ui.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The agents waiting on the person, the one waiting longest first (lowest seq changed first).
export function waiting(list) {
  return list.filter((a) => a.status === "blocked").sort((a, b) => a.seq - b.seq);
}

// The agents that finished and haven't been looked at, oldest first.
export function finished(list) {
  return list.filter((a) => a.status === "done").sort((a, b) => a.seq - b.seq);
}

export function nextWaiting(list, current, pick = waiting) {
  const w = pick(list);
  if (!w.length) return null;
  const at = w.findIndex((a) => a.address === current);
  return w[(at + 1) % w.length];
}

export default class Top extends View {
  init(_props, cx) {
    this.badge = undefined;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "next-waiting") this.jump();
        else if (c === "next-done") this.jump(finished);
        else if (c === "search") this.search();
        else if (c === "dashboard" || c === "spaces") this.view(c);
        else if (c === "hide-names") setShared("names.hidden", shared("names.hidden") !== true);
        cx.notify();
      }
    });
  }

  jump(pick = waiting) {
    const list = allAgents();
    const next = nextWaiting(list, this.lastJump ?? list.find((a) => a.focused)?.address, pick);
    if (!next) return;
    this.lastJump = next.address;
    if (next.sub) return goToAgent(next);
    this.view("spaces");
    run("agent.focus", { terminal: next.address });
  }

  // Herdr notifies when a pane agent needs you, but not for an hc subagent: say it here, once each
  // time one starts waiting. A click goes to the next agent waiting (⌘J).
  tellSubs(all) {
    const now = new Set(all.filter((a) => a.sub && a.status === "blocked").map((a) => a.address));
    if (this.blockedSubs && !checking()) {
      for (const a of all) {
        if (!now.has(a.address) || this.blockedSubs.has(a.address)) continue;
        const name = hidden() ? alias.title(a.pane_name) : a.pane_name;
        const parent = hidden() ? alias.title(a.parent_name) : a.parent_name;
        notify({ title: `${name} needs you`, body: `Subagent of ${parent}`, level: "warning", action: { name: "corral-top.next-waiting" } });
      }
    }
    this.blockedSubs = now;
  }

  search() {
    openOverlay({ mod: "corral-search", kind: "dialog", width: 640, height: 460, frame: "none" });
  }

  view(child) {
    run("layout.select", { stack: "view", child });
  }

  render() {
    const c = tk();
    const root = layout();
    const shown = find(root, "view")?.active ?? "spaces";
    const all = allAgents();
    const need = waiting(all).length;
    const done = finished(agents()).length;
    this.tellSubs(all);
    const badge = need ? String(need) : null;
    if (badge !== this.badge) { this.badge = badge; setBadge(badge); }
    const w = window();
    const lights = w?.platform === "macos" && root?.traffic_lights && !w.fullscreen ? (root.traffic_lights[0] + 64) / (settings().zoom || 1) : 16;
    const stop = (_e, cx) => cx.stop_propagation();

    const seg = (id, label) => {
      const on = shown === id;
      return div().id(`view-${id}`).h(28).px(12).flex().items_center().rounded(2)
        .font_family(FONT.body).font_semibold().text_size(13)
        .bg(on ? c.raised : c.surface).text_color(on ? c.ink : c.muted)
        .border(1).border_color(on ? c.line : c.surface)
        .hover((s) => s.text_color(c.ink))
        .on_mouse_down("left", stop)
        .on_click(() => this.view(id))
        .child(label);
    };

    const field = h_flex().id("jump").w(360).h(30).px(10).gap(8).items_center().rounded(2)
      .bg(c.raised).border(1).border_color(c.line).hover((s) => s.border_color(c.strong))
      .on_mouse_down("left", stop).on_click(() => this.search())
      .child(icon("search", 14, c.muted))
      .child(div().flex_1().truncate().font_family(FONT.body).text_size(13).text_color(c.muted).child("Jump to agent, space, file or PR"))
      .child(mono("⌘K", 11, c.muted));

    return h_flex().size_full().pl(lights).pr(12).gap(16).items_center().bg(c.surface).border_b(1).border_color(c.line)
      .child(h_flex().gap(8).items_center().flex_none()
        .child(div().size(10).bg(c.brand))
        .child(div().font_family(FONT.head).font_bold().text_size(17).text_color(c.ink).child("herdr")))
      .child(h_flex().gap(4).items_center().flex_none().child(seg("spaces", "Spaces")).child(seg("dashboard", "Dashboard")))
      .child(div().flex_1())
      .child(field)
      .child(div().flex_1())
      .child(primary("need-you", [`${need} need you`, div().font_family(FONT.mono).font_medium().text_size(11).child("⌘J")], () => this.jump(), { disabled: need === 0 }))
      .child(primary("done", [`${done} done`, div().font_family(FONT.mono).font_medium().text_size(11).child("⌘⇧J")], () => this.jump(finished), { disabled: done === 0, tone: "success" }));
  }
}
