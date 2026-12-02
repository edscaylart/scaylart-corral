// The design kit: Herdr's own conventions, measured from its shipped mods, as
// tokens and small components. UI only: values in, callbacks out, no Git or
// Herdr commands. Components return ordinary elements, so callers can chain.
// Corral: restyled with the Scaylart.Dev tokens (../ui.js): sharp corners (0 on panels and rows,
// 2px on controls), sizes in steps of 4, JetBrains Mono labels, brand primary, no spinner.
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Popover, Textarea } from "gpui-base";
import { settings } from "herdr";
import { tk, FONT } from "../ui.js";
import { fileIcon, isLight } from "../file-icons.js";

// Plain px: Herdr scales a mod's sizes by zoom itself.
export const TEXT = { badge: 11, caption: 11, small: 12, menu: 13, body: 13 };
const RADIUS = { small: 2, control: 2, row: 0, button: 2, panel: 0 };
export const SIZE = {
  button: 32,
  header: 44,
  paneHeader: 32,
  tab: 28,
  row: 28,
  group: 32,
  menu: 32,
  icon: 24,
  iconSmall: 20,
};
// The tree's grid: a 14px slot and a 6px gap. Every row at a depth starts in the
// same column, a folder with its chevron and a file with its icon, and names align.
const SLOT = 16;
const ROW_GAP = 8;
const ROW_PADDING = 8;
const INDENT = SLOT + ROW_GAP;
// One turn of a spinning icon, the speed of Herdr's own spinner.
export const SPIN_MS = 900;
const GUIDE_X = ROW_PADDING + SLOT / 2 - 0.5;
const STEM = 7; // From just under a 12px chevron, centred in a 28px row, to the row's end.

// shortcut: icons resolve inside this mod, upgrade when the kit is copied into a second mod.
const ICONS = "mods/corral-changes/icons";

// Corral's tokens under the names this kit reads (theme()-shaped).
export function theme() {
  const c = tk();
  return {
    background: c.surface, foreground: c.ink, muted: c.muted, dim: c.muted, border: c.line, input: c.strong,
    raised: c.raised, hover: c.raised, selected: c.raised, popover: c.raised, accent: c.accent,
    solid: c.brand, solid_hover: c.brandHover, solid_foreground: c.onBrand,
    ansi1: c.danger, ansi2: c.success, blocked: c.accent, working: c.tide, sunken: c.sunken,
  };
}

export const codeFont = () => settings().font_family ?? "JetBrains Mono";
// The terminals' size, which a layout can set. Rows and columns of code grow with it.
export const codeSize = () => settings().font_size ?? 14;

export const Icon = (name, size = 14) => svg(`${ICONS}/${name}.svg`).size(size).flex_none();

// A file's or folder's icon: Better Icons' one when it's installed, else this mod's plain file,
// tinted. Folders draw it only with the table. t: the theme the caller already holds.
export function FileIcon({ icons, path, dir = false, open = false, color, t, size = 14 }) {
  const picture = fileIcon(icons, path, { dir, open, light: isLight(t.background) });
  if (picture) return image(picture).size(size).flex_none();
  return Icon("file", size).text_color(color);
}

// A folder's first column.
export function Chevron(open) {
  const t = theme();
  return div()
    .w(SLOT)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .text_color(t.dim)
    .child(Icon(open ? "chevron-down" : "chevron-right", 12));
}

// A sidebar panel's frame. A tab's content sits inside Herdr's pane frame, so `framed: false`.
export function Panel({ id, framed = true }) {
  const t = theme();
  return v_flex()
    .id(id)
    .size_full()
    .min_h(0)
    .overflow_hidden()
    .bg(t.background)
    .text_color(t.foreground)
    .text_size(TEXT.body)
    .font_family(FONT.body);
}

export function PanelHeader() {
  const t = theme();
  return h_flex()
    .h(SIZE.header)
    .flex_none()
    .px(12)
    .gap(8)
    .items_center()
    .border_b(1)
    .border_color(t.border);
}

// A row matching Herdr's pane header, for a layout that doesn't use ours.
export function PaneBar() {
  const t = theme();
  return h_flex()
    .h(SIZE.paneHeader)
    .flex_none()
    .px(12)
    .gap(8)
    .items_center()
    .border_b(1)
    .border_color(t.border)
    .text_size(TEXT.small);
}

function Badge(text) {
  const t = theme();
  return div()
    .flex_none()
    .px(4)
    .rounded(RADIUS.small)
    .border_1()
    .border_color(t.border)
    .font_family(FONT.mono)
    .font_medium()
    .text_size(TEXT.badge)
    .text_color(t.muted)
    .child(String(text));
}

// A panel title that doubles as a tab, the same pill as Herdr's tab bar.
export function HeaderTab({ id, label, count, active, onClick }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(SIZE.tab)
    .flex_none()
    .px(10)
    .gap(8)
    .items_center()
    .rounded(RADIUS.small)
    .border(1)
    .border_color(active ? t.border : t.background)
    .bg(active ? t.raised : t.background)
    .font_family(FONT.body)
    .font_semibold()
    .text_size(TEXT.menu)
    .text_color(active ? t.foreground : t.muted)
    .cursor_pointer()
    .hover((s) => s.text_color(t.foreground))
    .role("tab")
    .aria_selected(Boolean(active))
    .on_click((_e, cx) => onClick(cx))
    .child(label)
    .when(count !== undefined && count !== null, (el) => el.child(Badge(count)));
}

export function IconButton({
  id,
  icon,
  label,
  onClick,
  small = false,
  disabled = false,
  spinning = false,
}) {
  const t = theme();
  const size = small ? SIZE.iconSmall : SIZE.icon;
  return div()
    .id(id)
    .size(size)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(small ? RADIUS.small : RADIUS.control)
    .text_color(t.dim)
    .accessibility_label(label)
    .tooltip(label)
    .when(!disabled, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
    .when(Boolean(onClick) && !disabled, (el) =>
      el.on_click((_e, cx) => {
        cx.stop_propagation();
        onClick(cx);
      }),
    )
    // No looping animation in Corral: a refreshing icon dims instead of spinning.
    .when(spinning, (el) => el.opacity(0.5))
    .child(Icon(icon, small ? 12 : 16));
}

// A small labelled action, for a heading with room to say what it does.
export function TextButton({ id, icon, label, onClick, active = false }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(SIZE.iconSmall)
    .flex_none()
    .px(4)
    .gap(4)
    .items_center()
    .rounded(RADIUS.small)
    .font_family(FONT.mono)
    .font_medium()
    .text_size(TEXT.caption)
    .text_color(active ? t.foreground : t.dim)
    .when(active, (el) => el.bg(t.selected))
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .when(Boolean(icon), (el) => el.child(Icon(icon, 12)))
    .child(label);
}

// A section heading in a list, as in Herdr's agents list. With `onClick` it
// collapses its section; `divided` draws the rule that separates it from the last.
export function GroupHeader({
  id,
  label,
  count,
  detail,
  danger = false,
  collapsed = false,
  divided = false,
  action,
  onClick,
}) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(SIZE.group)
    .flex_none()
    .px(ROW_PADDING)
    .gap(ROW_GAP)
    .items_center()
    .text_size(TEXT.caption)
    .text_color(t.muted)
    .when(divided, (el) => el.mt(4).border_t(1).border_color(t.border))
    .when(Boolean(onClick), (el) =>
      el
        .cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => onClick(cx))
        .child(Chevron(!collapsed)),
    )
    .child(
      div()
        .flex_none()
        .font_family(FONT.mono)
        .font_semibold()
        .text_size(12)
        .text_color(danger ? t.ansi1 : t.accent)
        .child(String(label).toUpperCase()),
    )
    .child(Badge(count))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_right()
        .font_family(FONT.mono)
        .font_medium()
        .text_color(t.dim)
        .child(detail ?? ""),
    )
    .when(Boolean(action), (el) => el.child(action));
}

// A list row. `depth` indents it, with a guide under each ancestor's chevron;
// rows touch, so the guides read as one line. `stem` starts an open folder's
// guide right under its own chevron, so it joins the rows inside.
export function Row({ id, depth = 0, selected = false, stem = false, onClick }) {
  const t = theme();
  const guide = (level) =>
    div()
      .absolute()
      .bottom(0)
      .left(GUIDE_X + level * INDENT)
      .w(1)
      .bg(t.border);
  const guides = Array.from({ length: depth }, (_, level) => guide(level).top(0));
  if (stem) guides.push(guide(depth).h(STEM));
  return h_flex()
    .id(id)
    .relative()
    .h(SIZE.row)
    .flex_none()
    .pl(ROW_PADDING + depth * INDENT)
    .pr(ROW_PADDING)
    .gap(ROW_GAP)
    .items_center()
    .rounded(RADIUS.row)
    .cursor_pointer()
    .when(selected, (el) => el.bg(t.selected).border_l(2).border_color(t.accent))
    .hover((s) => s.bg(t.hover))
    .on_click((_e, cx) => onClick(cx))
    .children(guides);
}

export function DiffStat({ add, del }) {
  const t = theme();
  return h_flex()
    .flex_none()
    .gap(4)
    .font_family(FONT.mono)
    .font_medium()
    .text_size(TEXT.caption)
    .when(add > 0, (el) => el.child(div().text_color(t.ansi2).child(`+${add}`)))
    .when(del > 0, (el) => el.child(div().text_color(t.ansi1).child(`−${del}`)));
}

export function StatusLetter(status) {
  const t = theme();
  const color = status === "A" ? t.ansi2 : status === "D" || status === "U" ? t.ansi1 : t.accent;
  return div()
    .w(12)
    .flex_none()
    .text_center()
    .font_family(FONT.mono)
    .font_semibold()
    .text_size(TEXT.caption)
    .text_color(color)
    .child(status);
}

export function Message(text, error = false) {
  const t = theme();
  return div()
    .flex_none()
    .p(12)
    .font_family(FONT.body)
    .text_size(TEXT.body)
    .whitespace_normal()
    .text_color(error ? t.ansi1 : t.dim)
    .child(text);
}

// A multi-line field, the look of Herdr's commit message field.
export function TextBox({ id, state, focused, label, height = 84 }) {
  const t = theme();
  return Textarea.new(state)
    .id(id)
    .w_full()
    .h(height)
    .px(8)
    .py(8)
    .rounded(RADIUS.small)
    .bg(t.raised)
    .border(focused ? 2 : 1)
    .border_color(focused ? t.accent : t.input)
    .font_family(FONT.body)
    .text_size(TEXT.body)
    .text_color(t.foreground)
    .accessibility_label(label);
}

// A primary action and, joined to it, the trigger for choosing another one.
export function SplitButton({ id, icon, label, enabled, primary = true, onClick, menu }) {
  const t = theme();
  const solid = enabled && primary;
  return h_flex()
    .id(id)
    .h(SIZE.button)
    .w_full()
    .gap(1)
    .items_center()
    .font_family(FONT.body)
    .font_semibold()
    .text_size(TEXT.body)
    .child(
      h_flex()
        .id(`${id}-main`)
        .h_full()
        .flex_1()
        .min_w(0)
        .px(12)
        .gap(8)
        .items_center()
        .justify_center()
        .rounded_l(RADIUS.button)
        .bg(solid ? t.solid : t.raised)
        .text_color(solid ? t.solid_foreground : enabled ? t.foreground : t.dim)
        .accessibility_label(label)
        .when(enabled, (el) =>
          el
            .cursor_pointer()
            .hover((s) => (solid ? s.bg(t.solid_hover) : s.text_color(t.foreground)))
            .on_click((_e, cx) => onClick(cx)),
        )
        .child(Icon(icon, 14))
        .child(label),
    )
    .child(menu);
}

export function SplitTrigger({ id, label }) {
  const t = theme();
  return div()
    .id(id)
    .w(30)
    .h(SIZE.button)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded_r(RADIUS.button)
    .bg(t.raised)
    .border(1)
    .border_color(t.input)
    .text_color(t.foreground)
    .cursor_pointer()
    .accessibility_label(label)
    .tooltip(label)
    .hover((s) => s.bg(t.background))
    .child(Icon("chevron-down", 12));
}

// A popup anchored to its trigger.
export function Menu({
  id,
  open,
  onOpenChange,
  focus,
  trigger,
  children,
  width = 200,
  anchor = "top_right",
}) {
  const t = theme();
  const body = v_flex()
    .id(`${id}-body`)
    .w(width)
    .p(4)
    .gap(0)
    .rounded(RADIUS.row)
    .border_1()
    .border_color(t.border)
    .bg(t.popover)
    .shadow_md()
    .font_family(FONT.body)
    .text_color(t.foreground)
    .track_focus(focus)
    .on_key_down((event, cx) => {
      if (event.key !== "escape") return;
      cx.stop_propagation();
      onOpenChange(false, cx);
    })
    .children(children);
  return Popover.new(id)
    .open(open)
    .anchor(anchor)
    .track_focus(focus)
    .on_open_change((value, cx) => onOpenChange(value, cx))
    .trigger(trigger)
    .when(open, (el) => el.content(body));
}

export function MenuLabel(text) {
  const t = theme();
  return div()
    .px(8)
    .pt(8)
    .pb(4)
    .font_family(FONT.mono)
    .font_semibold()
    .text_size(12)
    .text_color(t.accent)
    .child(String(text).toUpperCase());
}

export function MenuDivider() {
  const t = theme();
  return div().h(1).my(4).bg(t.border);
}

export function MenuOption({ id, icon, label, selected, onClick }) {
  const t = theme();
  return h_flex()
    .id(id)
    .h(SIZE.menu)
    .flex_none()
    .px(8)
    .gap(8)
    .items_center()
    .rounded(RADIUS.row)
    .cursor_pointer()
    .text_size(TEXT.menu)
    .role("menu_item_radio")
    .aria_selected(Boolean(selected))
    .hover((s) => s.bg(t.background))
    .on_click((_e, cx) => onClick(cx))
    .child(Icon(icon, 14).text_color(t.muted))
    .child(div().flex_1().child(label))
    .when(selected, (el) => el.child(Icon("check", 14).text_color(t.accent)));
}
