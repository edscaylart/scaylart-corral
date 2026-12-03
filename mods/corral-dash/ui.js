// Corral's shared look: Scaylart.Dev tokens, fonts and small pieces every Corral mod draws.
// A mod imports only from its own folder, so tools/sync.sh copies this file into each
// mods/corral-*/ folder. Edit shared/ui.js, never the copies (tests/sync.test.mjs checks).

import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { settings, shared, agents, terminals, panes, run, openOverlay } from "herdr";
export { ago } from "./logic.js";
import * as alias from "./alias.js";

export const TOKENS = {
  dark: {
    surface: "#14110E", raised: "#1E1A16", sunken: "#0E0C0A",
    ink: "#F5EFE6", muted: "#B3A89A", line: "#332D26", strong: "#8C8173",
    brand: "#D9693A", brandHover: "#E5784A", onBrand: "#14110E", accent: "#E8855A",
    tide: "#5EEAD4", amber: "#F0BA5C", success: "#5BD69A", danger: "#FF8A80", focus: "#E8855A",
  },
  light: {
    surface: "#FBF8F4", raised: "#FFFFFF", sunken: "#F2ECE3",
    ink: "#1A1612", muted: "#5E554B", line: "#E6DED3", strong: "#8A7F72",
    brand: "#D9693A", brandHover: "#CE5F31", onBrand: "#1A1612", accent: "#A8431A",
    tide: "#0F766E", amber: "#B7791F", success: "#17724F", danger: "#B42318", focus: "#A8431A",
  },
};

// amber is fill only (squares, bars): light amber is 3.4:1 on surface, below the 4.5:1 text rule.

export const FONT = { head: "Bricolage Grotesque", body: "Instrument Sans", mono: "JetBrains Mono" };

// The tokens for the appearance shown now.
export function tk() {
  return settings()?.dark === false ? TOKENS.light : TOKENS.dark;
}

export const ICONS = "mods/corral-top/icons";
export function icon(name, size = 16, color) {
  const el = svg(`${ICONS}/${name}.svg`).size(size).flex_none();
  return color ? el.text_color(color) : el;
}

// Status is never color alone: a shape and a word.
export const WORD = { blocked: "needs you", working: "working", done: "done", idle: "idle" };
export function mark(status, size = 10) {
  const c = tk();
  const base = div().size(size).flex_none();
  if (status === "blocked") return base.bg(c.brand);
  // Working is the one moving mark: a tide arc that turns (Herdr's native spin, only while drawn).
  if (status === "working") return icon("spinner", size, c.tide).spin(900);
  if (status === "done") return base.rounded(size).bg(c.success);
  return base.rounded(size).border(1.5).border_color(c.strong);
}
// An agent's own icon (Herdr's Program: svg drawn in a color when `tint`, else an image).
export function programIcon(prog, size = 16, color) {
  if (!prog?.icon) return icon(prog?.agent ? "bot" : "terminal", size, color ?? tk().muted);
  return prog.tint ? svg(prog.icon).size(size).flex_none().text_color(color ?? tk().ink) : image(prog.icon).size(size).flex_none();
}
export function statusColor(status) {
  const c = tk();
  return { blocked: c.accent, working: c.tide, done: c.success }[status] ?? c.muted;
}

// 12px uppercase JetBrains Mono label in accent-text.
export function eyebrow(text, color) {
  return div().font_family(FONT.mono).font_semibold().text_size(12).text_color(color ?? tk().accent).child(String(text).toUpperCase());
}

export function mono(text, size = 12, color) {
  return div().font_family(FONT.mono).font_medium().text_size(size).text_color(color ?? tk().muted).child(String(text));
}

export function heading(text, size = 20) {
  return div().font_family(FONT.head).font_semibold().text_size(size).text_color(tk().ink).truncate().child(String(text));
}

const stop = (_e, cx) => cx.stop_propagation();

// Primary: brand fill, on-brand text, 2px corners.
export function primary(id, label, onClick, opts = {}) {
  const c = tk();
  const off = opts.disabled;
  const ok = opts.tone === "success"; // success fill takes surface text: 4.5:1 in both themes, on-brand fails in light
  return h_flex().id(id).h(opts.h ?? 28).px(12).gap(8).items_center().flex_none().rounded(2)
    .bg(off ? c.line : ok ? c.success : c.brand).text_color(off ? c.muted : ok ? c.surface : c.onBrand)
    .font_family(FONT.body).font_semibold().text_size(opts.size ?? 13)
    .when(!off, (el) => el.hover((s) => ok ? s.opacity(0.88) : s.bg(c.brandHover)).on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); }))
    .on_mouse_down("left", stop)
    .children(Array.isArray(label) ? label : [label]);
}

// Secondary: line-strong border, ink text.
export function secondary(id, label, onClick, opts = {}) {
  const c = tk();
  const off = opts.disabled;
  return h_flex().id(id).h(opts.h ?? 28).px(10).gap(6).items_center().flex_none().rounded(2)
    .border(1).border_color(c.strong).text_color(off ? c.strong : c.ink)
    .font_family(FONT.body).font_semibold().text_size(opts.size ?? 13)
    .when(!off, (el) => el.hover((s) => s.bg(c.raised)).on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); }))
    .on_mouse_down("left", stop)
    .children(Array.isArray(label) ? label : [label]);
}

// Quiet icon button.
export function iconButton(id, name, onClick, opts = {}) {
  const c = tk();
  return div().id(id).size(opts.size ?? 24).flex_none().flex().items_center().justify_center().rounded(2)
    .text_color(opts.color ?? c.muted).hover((s) => s.bg(c.raised).text_color(c.ink))
    .on_mouse_down("left", stop)
    .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); })
    .when(Boolean(opts.tip), (el) => el.tooltip(opts.tip))
    .child(icon(name, opts.icon ?? 16));
}

// A 2px-cornered tag: a word, optionally a shape before it.
export function tag(text, color, opts = {}) {
  const c = tk();
  return h_flex().h(20).px(6).gap(5).items_center().flex_none().rounded(2).border(1).border_color(opts.border ?? c.line)
    .font_family(FONT.mono).font_medium().text_size(11).text_color(color ?? c.muted)
    .when(Boolean(opts.mark), (el) => el.child(opts.mark))
    .child(String(text));
}

export function statusChip(status, time) {
  return tag(time ? `${WORD[status] ?? "idle"} · ${time}` : WORD[status] ?? "idle", statusColor(status), { mark: mark(status, 8) });
}

// Screenshot mode: powertools' hide-names sets shared `names.hidden`.
export function hidden() {
  return Boolean(shared("names.hidden"));
}

// What to call an account and a folder on screen. Screenshot mode shows "claude", "claude 2",
// "codex" and made-up folder names, so neither account nor folder names leak into a picture.
export function accountName(acc, long = false) {
  if (!acc) return null;
  if (!hidden()) return long ? acc.label ?? acc.short ?? acc.id : acc.short ?? acc.label ?? acc.id;
  const same = (shared("corral.config")?.accounts ?? []).filter((a) => a.kind === acc.kind);
  const n = same.findIndex((a) => a.id === acc.id);
  const base = acc.kind === "codex" ? "codex" : "claude";
  return n > 0 ? `${base} ${n + 1}` : base;
}
export function folderName(name) {
  if (!name) return null;
  if (hidden()) return alias.folder(name, new Set());
  return shared("corral.config")?.folders?.[name]?.short || name;
}

// The macOS-style label of a key binding, "cmd-k" -> "⌘K".
export function keyLabel(keys) {
  if (!keys) return "";
  const names = { cmd: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" };
  const parts = keys.split("-");
  const key = parts.pop();
  return parts.map((p) => names[p] ?? p).join("") + (key.length === 1 ? key.toUpperCase() : key);
}

// Herdr's agents() lists only agents shown in a pane. An `hc` subagent (a live terminal with a
// parent and no pane) needs you just as much, so every "needs you" count, the badge, ⌘J and the
// Dashboard read this: the pane agents, then each subagent shaped like one, with `sub: true`
// and `parent`, in its parent's space and tab. The parent's seq plus a fraction keeps ⌘J's order.
export function allAgents() {
  const list = agents();
  const byAddr = Object.fromEntries(list.map((a) => [a.address, a]));
  const paned = new Set(panes().map((p) => p.terminal).filter(Boolean));
  const subs = terminals()
    .filter((t) => t.state === "live" && t.parent && !paned.has(t.address) && byAddr[t.parent])
    .map((t, i) => {
      const p = byAddr[t.parent];
      return {
        ...p, address: t.address, status: t.status ?? "idle", pane: null, focused: false, sub: true, parent: t.parent,
        pane_name: t.name || t.address, title: t.name || t.address, seq: p.seq + (i + 1) / 1000,
        parent_name: p.pane_name ?? (p.tab_name && !/^\d+$/.test(p.tab_name) ? p.tab_name : p.program?.name ?? p.address),
      };
    });
  return [...list, ...subs];
}

// A subagent's terminal in a window over the tab, its parent's tab staying active (the sidebar's
// click does the same).
export function openSub(address, parent, parentName) {
  openOverlay({
    kind: "window", key: `corral-sub-${address}`, width: 0.62, height: 0.62,
    layout: {
      type: "column", children: [
        { type: "block", size: { px: 40 }, content: { mod: "corral-sub", props: { terminal: address, parent, parentName } } },
        { type: "block", content: { terminal: address } },
      ],
    },
  });
}

// Go to an agent from allAgents(): its pane, or for a subagent its parent's pane and its window.
export function goToAgent(a) {
  run("layout.select", { stack: "view", child: "spaces" });
  run("agent.focus", { terminal: a.sub ? a.parent : a.address });
  if (a.sub) openSub(a.address, a.parent, a.parent_name);
}
