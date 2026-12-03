// The design kit: Herdr's own conventions, measured from its shipped mods, as
// tokens and small components, with only what this mod uses. UI only: values in,
// callbacks out. Components return ordinary elements, so callers can chain.
// Corral: restyled with the Scaylart.Dev tokens (../ui.js): sharp corners (0 on panels, rows and
// cards, 2px on controls), spacing in steps of 4, Instrument Sans text, JetBrains Mono labels and
// numbers, brand primary, no spinner, and links that open only http(s).
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Popover, Input, Textarea, TextView } from "gpui-base";
import { settings, exec } from "herdr";
import { tk, FONT } from "../ui.js";
import { fileIcon, isLight } from "../file-icons.js";

// Corral's tokens under the names this kit reads (Herdr's theme() shape).
export function theme() {
  const c = tk();
  return {
    background: c.surface, foreground: c.ink, muted: c.muted, dim: c.muted, border: c.line, input: c.raised, strong: c.strong,
    raised: c.raised, hover: c.raised, selected: c.raised, popover: c.raised, accent: c.accent, canvas: c.sunken,
    solid: c.brand, solid_hover: c.brandHover, solid_foreground: c.onBrand,
    ansi1: c.danger, ansi2: c.success, ansi3: c.amber, ansi5: c.accent, done: c.success, working: c.tide, blocked: c.accent,
  };
}

// Plain px: Herdr scales a mod's sizes by zoom itself.
export const TEXT = { badge: 11, caption: 11, small: 12, tab: 13, body: 13 };
// One turn of a spinning icon, the speed of Herdr's own spinner.
export const SPIN_MS = 900;

// A theme colour at half strength, for a background quieter than `raised`. `surface`
// can't serve: in some themes it's the same as the panel's own background.
export const halfTone = (color) => `${color.slice(0, 7)}80`;

export const codeFont = () => settings().font_family ?? "JetBrains Mono";

export const Icon = (name, size = 14) =>
  svg(`mods/corral-prs/icons/${name}.svg`).size(size).flex_none();

// A file's or folder's icon: Better Icons' one when it's installed, else this mod's plain file,
// tinted. Folders draw it only with the table. t: the theme the caller already holds.
export function FileIcon({ icons, path, dir = false, open = false, color, t, size = 14 }) {
  const picture = fileIcon(icons, path, { dir, open, light: isLight(t.background) });
  if (picture) return image(picture).size(size).flex_none();
  return Icon("file", size).text_color(color);
}

// A sidebar panel's frame.
export function Panel({ id }) {
  const t = theme();
  return v_flex()
    .id(id)
    .size_full()
    .min_w(0)
    .min_h(0)
    .overflow_hidden()
    .bg(t.background)
    .text_color(t.foreground)
    .font_family(FONT.body)
    .text_size(TEXT.body);
}

export function PanelHeader() {
  const t = theme();
  return h_flex().h(44).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border);
}

function Badge(text) {
  const t = theme();
  return div()
    .flex_none()
    .px(4)
    .rounded(2)
    .border_1()
    .border_color(t.border)
    .font_family(FONT.mono)
    .font_medium()
    .text_size(TEXT.badge)
    .text_color(t.muted)
    .child(String(text));
}

// A panel title that doubles as a tab, the same pill as Herdr's tab bar.
export function HeaderTab({
  id,
  label,
  count,
  icon,
  active,
  loading = false,
  onClick,
  disabled = false,
}) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(28)
    .flex_none()
    .px(8)
    .gap(8)
    .items_center()
    .rounded(2)
    .border(1)
    .border_color(active ? t.border : t.background)
    .bg(active ? t.raised : t.background)
    .text_size(TEXT.tab)
    .text_color(active ? t.foreground : disabled ? t.dim : t.muted)
    .role("tab")
    .aria_selected(Boolean(active))
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => onClick(cx)),
    )
    .when(Boolean(icon), (el) => el.child(icon))
    .child(label)
    .when(loading, (el) =>
      el.child(div().font_family(FONT.mono).font_medium().text_size(TEXT.caption).text_color(t.dim).child("loading")),
    )
    .when(!loading && count !== undefined && count !== null, (el) => el.child(Badge(count)));
}

// A tab within a view, quieter than the pills above it: its weight is a line
// that sits on the rule under the row.
export function SubTab({ id, label, count, icon, active, onClick }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(32)
    .flex_none()
    .mb(-1)
    .gap(8)
    .items_center()
    .border_b(2)
    .border_color(active ? t.foreground : t.background)
    .text_size(TEXT.small)
    .text_color(active ? t.foreground : t.muted)
    .cursor_pointer()
    .hover((s) => s.text_color(t.foreground))
    .role("tab")
    .aria_selected(Boolean(active))
    .on_click((_e, cx) => onClick(cx))
    .when(Boolean(icon), (el) => el.child(icon))
    .child(label)
    .when(count !== undefined && count !== null, (el) => el.child(Badge(count)));
}

export function IconButton({
  id,
  icon,
  label,
  onClick,
  disabled = false,
  spinning = false,
  small = false,
}) {
  const t = theme();
  return div()
    .id(id)
    .size(small ? 22 : 26)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(2)
    .text_color(t.dim)
    .accessibility_label(label)
    .tooltip(label)
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onClick(cx);
        }),
    )
    .child(Icon(icon, small ? 12 : 16));
}

// A small labelled action, for a row with room to say what it does.
export function TextButton({ id, icon, label, onClick, disabled = false, active = false }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(24)
    .flex_none()
    .px(8)
    .gap(4)
    .items_center()
    .rounded(2)
    .text_size(TEXT.caption)
    .text_color(active ? t.foreground : t.dim)
    .when(active, (el) => el.bg(t.selected))
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onClick(cx);
        }),
    )
    .when(Boolean(icon), (el) => el.child(Icon(icon, 12)))
    .child(label);
}

// A full-size action. `primary` is the solid one; a view has at most one.
export function Button({ id, icon, label, onClick, primary = false, disabled = false }) {
  const t = theme();
  const solid = primary && !disabled;
  return h_flex()
    .id(id)
    .h(32)
    .flex_none()
    .px(16)
    .gap(8)
    .items_center()
    .justify_center()
    .rounded(2)
    .font_semibold()
    .text_size(TEXT.body)
    .border_1()
    .border_color(solid ? t.solid : t.strong)
    .bg(solid ? t.solid : t.background)
    .text_color(solid ? t.solid_foreground : disabled ? t.dim : t.foreground)
    .accessibility_label(label)
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => (solid ? s.bg(t.solid_hover) : s.bg(t.hover)))
        .on_click((_e, cx) => onClick(cx)),
    )
    .when(Boolean(icon), (el) => el.child(Icon(icon, 14)))
    .child(label);
}

// A small bordered action, for a row with other things in it.
export function SmallButton({ id, icon, label, onClick, disabled = false }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(24)
    .flex_none()
    .px(8)
    .gap(4)
    .items_center()
    .rounded(2)
    .border_1()
    .border_color(t.border)
    .text_size(TEXT.small)
    .text_color(disabled ? t.dim : t.foreground)
    .accessibility_label(label)
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          onClick(cx);
        }),
    )
    .when(Boolean(icon), (el) => el.child(Icon(icon, 13)))
    .child(label);
}

// The same, as the trigger of a menu.
export function MenuButton({ id, label }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(24)
    .flex_none()
    .px(8)
    .gap(4)
    .items_center()
    .rounded(2)
    .border_1()
    .border_color(t.border)
    .text_size(TEXT.small)
    .cursor_pointer()
    .accessibility_label(label)
    .hover((s) => s.bg(t.hover))
    .child(label)
    .child(Icon("chevron-down", 11).text_color(t.dim));
}

// A section heading in a list, as in Herdr's agents list. With `onClick` it
// collapses its section; `divided` draws the rule that separates it from the last.
export function GroupHeader({
  id,
  label,
  count,
  icon,
  collapsed = false,
  divided = false,
  action,
  onClick,
}) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(32)
    .flex_none()
    .px(8)
    .gap(8)
    .items_center()
    .text_size(TEXT.caption)
    .text_color(t.muted)
    .when(divided, (el) => el.mt(8).h(36).border_t(1).border_color(t.border))
    .when(Boolean(onClick), (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => onClick(cx))
        .child(Chevron(!collapsed)),
    )
    .when(Boolean(icon), (el) => el.child(icon))
    .child(div().flex_none().font_family(FONT.mono).font_semibold().text_size(12).child(String(label).toUpperCase()))
    .when(count !== undefined && count !== null, (el) => el.child(Badge(count)))
    .child(div().flex_1())
    .when(Boolean(action), (el) => el.child(action));
}

export function Chevron(open) {
  const t = theme();
  return div()
    .w(14)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .text_color(t.dim)
    .child(Icon(open ? "chevron-down" : "chevron-right", 12));
}

// A one-line list row.
export function Row({ id, onClick }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(28)
    .flex_none()
    .px(8)
    .gap(8)
    .items_center()
    .rounded(0)
    .when(Boolean(onClick), (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => onClick(cx)),
    );
}

// A PR in a list: a title with its checks, then details with its number under
// the checks, so titles, details and numbers each line up down the list.
export function PRRow({ id, icon, title, checks, meta, number, onClick }) {
  const t = theme();
  return v_flex()
    .id(id)
    .flex_none()
    .px(8)
    .py(8)
    .gap(4)
    .rounded(0)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => onClick(cx))
    .child(
      h_flex()
        .gap(8)
        .items_center()
        .child(icon)
        .child(div().flex_1().min_w(0).truncate().child(title))
        .when(Boolean(checks), (el) => el.child(checks)),
    )
    .child(
      h_flex()
        .pl(24)
        .gap(8)
        .items_center()
        .text_size(TEXT.caption)
        .text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().child(meta))
        .child(div().flex_none().font_family(FONT.mono).font_medium().child(number)),
    );
}

// A name and its value on one line, the value carrying the colour.
export function Stat({ id, value, label, color, detail, onClick }) {
  const t = theme();
  return h_flex()
    .id(id)
    .flex_none()
    .gap(4)
    .items_center()
    .text_size(TEXT.small)
    .tooltip(detail)
    .when(Boolean(onClick), (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.underline())
        .on_click((_e, cx) => onClick(cx)),
    )
    .child(div().text_color(t.dim).child(label))
    .child(div().font_medium().text_color(color).child(value));
}

// Waiting for a whole view: fills the content below the header.
export function Busy(label) {
  const t = theme();
  return v_flex()
    .id("pr-busy")
    .flex_1()
    .min_h(0)
    .gap(8)
    .items_center()
    .justify_center()
    .text_size(TEXT.small)
    .text_color(t.dim)
        .child(label);
}

export function Message(text, error = false) {
  const t = theme();
  return div()
    .flex_none()
    .p(8)
    .text_size(TEXT.small)
    .whitespace_normal()
    .text_color(error ? t.ansi1 : t.dim)
    .child(text);
}

// Anyone can write a PR comment, so only web links open, and raw HTML is not drawn.
const openUrl = (url) => {
  if (/^https?:\/\//i.test(url)) exec("open", [url]).catch(() => exec("xdg-open", [url]).catch(() => null));
};
export const Markdown = (id, text) =>
  TextView.markdown(id, text)
    .raw_html(false)
    .on_link_click((url) => openUrl(url))
    .font_family(FONT.body)
    .text_size(TEXT.body)
    .w_full()
    .min_w(0)
    .scrollable(false)
    .selectable(true);

export function CodeBlock(text) {
  const t = theme();
  return div()
    .flex_none()
    .p(8)
    .rounded(0)
    .bg(t.canvas)
    .text_size(TEXT.small)
    .font_family(codeFont())
    .text_color(t.muted)
    .child(text);
}

export function TextField({ id, state, height = 32 }) {
  const t = theme();
  return Input.new(state)
    .id(id)
    .flex_1()
    .min_w(0)
    .h(height)
    .px(8)
    .rounded(2)
    .border_1()
    .border_color(t.strong)
    .bg(t.input)
    .text_size(TEXT.small)
    .text_color(t.foreground);
}

export function TextBox({ id, state, label, height = 96 }) {
  const t = theme();
  return Textarea.new(state)
    .id(id)
    .w_full()
    .h(height)
    .px(8)
    .py(8)
    .rounded(2)
    .border_1()
    .border_color(t.strong)
    .bg(t.input)
    .text_size(TEXT.small)
    .text_color(t.foreground)
    .accessibility_label(label);
}

function MenuBody({ id, width, focus, children, onKey }) {
  const t = theme();
  return v_flex()
    .id(`${id}-menu`)
    .w(width)
    .max_h(300)
    .overflow_y_scrollbar()
    .p(4)
    .gap(1)
    .rounded(2)
    .border_1()
    .border_color(t.border)
    .bg(t.popover)
    .text_color(t.foreground)
    .track_focus(focus)
    .on_key_down(onKey)
    .children(children);
}

// A chooser: a trigger and a popup of `choices`, with arrow keys, Enter and Esc.
// Each choice is {id, label, detail?, disabled?, divided?}. `value` marks the current one.
export function Select({
  id,
  label,
  prefix,
  trigger,
  choices,
  value,
  open,
  index,
  focus,
  triggerFocus,
  width = 200,
  anchor = "top_right",
  accessibilityLabel,
  small = false,
  onOpenChange,
  onMove,
  onChoose,
}) {
  const t = theme();
  const enabled = choices.filter((c) => !c.disabled);
  const button =
    trigger ??
    h_flex()
      .id(`${id}-trigger`)
      .h(small ? 26 : 32)
      .flex_none()
      .px(small ? 8 : 10)
      .gap(8)
      .items_center()
      .rounded(small ? 6 : 8)
      .border_1()
      .border_color(t.border)
      .text_size(TEXT.small)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .when(Boolean(triggerFocus), (el) =>
        el.track_focus(triggerFocus).on_key_down((event, cx) => {
          if (!["enter", "space", "down", "up"].includes(event.key)) return;
          cx.stop_propagation();
          onOpenChange(!open, cx);
        }),
      )
      .when(Boolean(prefix), (el) => el.child(div().text_color(t.dim).child(prefix)))
      .child(div().truncate().child(label))
      .child(Icon("chevron-down", 11).text_color(t.dim));
  const onKey = (event, cx) => {
    if (event.key === "escape") {
      cx.stop_propagation();
      onOpenChange(false, cx);
    } else if ((event.key === "up" || event.key === "down") && enabled.length) {
      cx.stop_propagation();
      onMove((index + (event.key === "down" ? 1 : enabled.length - 1)) % enabled.length, cx);
    } else if (event.key === "enter" && enabled[index]) {
      cx.stop_propagation();
      onChoose(enabled[index], cx);
    }
  };
  const highlighted = enabled[index]?.id;
  const options = choices.flatMap((choice) => [
    ...(choice.divided ? [div().h(1).my(4).flex_none().bg(t.border)] : []),
    v_flex()
      .id(`${id}-option-${choice.id}`)
      .flex_none()
      .min_h(31)
      .px(8)
      .py(4)
      .gap(1)
      .justify_center()
      .rounded(2)
      .text_size(TEXT.tab)
      .text_color(choice.disabled ? t.dim : t.foreground)
      .role("list_box_option")
      .aria_selected(choice.id === value)
      .when(choice.id === highlighted, (el) => el.aria_active_descendant().bg(t.selected))
      .when(!choice.disabled, (el) =>
        el
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => onChoose(choice, cx)),
      )
      .child(div().truncate().child(choice.label))
      .when(Boolean(choice.detail), (el) =>
        el.child(div().truncate().text_size(TEXT.caption).text_color(t.dim).child(choice.detail)),
      ),
  ]);
  return Popover.new(id)
    .accessibility_label(accessibilityLabel ?? label)
    .open(open)
    .anchor(anchor)
    .track_focus(focus)
    .on_open_change((value, cx) => onOpenChange(value, cx))
    .trigger(button)
    .when(open, (el) => el.content(MenuBody({ id, width, focus, children: options, onKey })));
}

