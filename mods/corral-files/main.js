// Files panel: the focused terminal's repository (else its folder) as a tree, a search field
// (⌘P) over every tracked and untracked file, M (accent-text) and A (success) marks on files
// agents changed, and a read-only preview of the clicked file.
// The folder listing and preview come from Herdr's `files` mod (Apache-2.0): see NOTICE.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, InputState, Input } from "gpui-base";
import { exec, readTextFile, shared, settings, focused, spaces, panes } from "herdr";
import { tk, FONT, icon, eyebrow, mono, iconButton, hidden } from "./ui.js";
import { fuzzy, SAFE_GIT } from "./logic.js";
import { followFileIcons, fileIcon, isLight } from "./file-icons.js";

// Better Icons' colour icon for a path when that mod is installed, else `fallback`.
function fileImg(table, path, dir, open, fallback) {
  const p = fileIcon(table, path, { dir, open, light: isLight(tk().surface) });
  return p ? image(p).size(14).flex_none() : fallback;
}

const PER_FOLDER = 500, TOTAL = 5000;
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };

async function directory(path, on) {
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  const r = await exec("sh", ["-c", script, "files", path], { on });
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

// Where the panel looks: the focused terminal's repo root, else its folder, on its machine.
function place() {
  const repo = shared("corral.repo");
  const space = spaces().find((s) => s.active);
  const f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const cwd = pane?.cwd || f?.cwd || space?.folder || null;
  const on = space?.machine ?? null;
  if (repo?.root && repo.cwd === cwd) return { root: repo.root, on, files: repo.files };
  return { root: cwd, on, files: [] };
}

export default class Files extends View {
  init(_props, cx) {
    followFileIcons(this, cx);
    this.key = null;
    this.entries = new Map();
    this.open = new Set();
    this.query = "";
    this.all = null;
    this.input = InputState.new({ placeholder: "Find file" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = 0; if (this.query && !this.all) this.listAll(cx); cx.notify(); });
    this.input.on("submit", (_e, cx) => { const hit = this.hits()[this.at ?? 0]; if (hit) this.show(hit, cx); });
    this.findAt = shared("corral.files.find") ?? 0;
    this.openAt = shared("corral.files.open")?.at ?? 0;
  }

  reset(p, cx) {
    this.key = `${p.on ?? ""}:${p.root ?? ""}`;
    this.root = p.root; this.on = p.on;
    this.entries = new Map(); this.open = new Set(); this.all = null; this.error = null;
    this.code?.release(); this.code = null; this.file = null;
    if (p.root) this.load("", cx);
  }

  load(path, cx) {
    const key = this.key;
    cx.spawn(async (cx) => {
      try {
        const list = await directory(path ? `${this.root}/${path}` : this.root, this.on);
        if (key !== this.key) return;
        this.entries.set(path, list.slice(0, PER_FOLDER));
      } catch (e) { if (key === this.key) this.error = String(e.message ?? e); }
      cx.notify();
    });
  }

  listAll(cx) {
    const key = this.key;
    this.all = [];
    cx.spawn(async (cx) => {
      const r = await exec("git", [...SAFE_GIT, "ls-files", "--cached", "--others", "--exclude-standard"], { cwd: this.root, on: this.on, timeout: 15000 }).catch(() => null);
      if (key !== this.key) return;
      this.all = r?.code === 0 ? r.stdout.split("\n").filter(Boolean).slice(0, 50000) : [];
      cx.notify();
    });
  }

  hits() {
    return this.query ? fuzzy(this.all ?? [], this.query, 200) : [];
  }

  toggle(path, cx) {
    if (this.open.has(path)) this.open.delete(path);
    else { this.open.add(path); if (!this.entries.has(path)) this.load(path, cx); }
    cx.notify();
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    if (!path) { cx.notify(); return; }
    const key = this.key;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(`${this.root}/${path}`, { on: this.on });
        if (key !== this.key || this.file !== path) return;
        if (text === null) this.fileError = "This file is no longer available";
        else if (text.includes("\0")) this.fileError = "Binary file, no text preview";
        else {
          const t = tk(), ext = path.includes(".") ? path.split(".").pop() : "txt";
          this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true, value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file cut at 400 KB)" : text,
            syntax: { keyword: t.accent, string: t.success, comment: t.muted, function: t.tide, type: t.amber, number: t.danger, constant: t.tide } });
        }
      } catch { this.fileError = "Cannot preview this file"; }
      cx.notify();
    });
  }

  marks(files) {
    const m = {};
    for (const f of files ?? []) {
      m[f.path] = f.code;
      // A folder shows that something inside it changed.
      const parts = f.path.split("/");
      for (let i = 1; i < parts.length; i++) m[parts.slice(0, i).join("/") + "/"] ??= "M";
    }
    return m;
  }

  markEl(code) {
    const c = tk();
    if (!code) return null;
    const color = code === "A" ? c.success : code === "D" ? c.danger : c.accent;
    return div().font_family(FONT.mono).font_semibold().text_size(11).text_color(color).child(code);
  }

  rows(prefix, depth, out, marks) {
    const c = tk();
    if (out.length >= TOTAL) return out;
    for (const e of this.entries.get(prefix) ?? []) {
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      const open = this.open.has(path);
      const code = e.dir ? (marks[path + "/"] ? "•" : null) : marks[path];
      out.push(h_flex().id(`f-${path}`).h(26).pl(8 + depth * 16).pr(10).gap(6).items_center().flex_none()
        .hover((s) => s.bg(c.raised))
        .on_click((_e, cx) => (e.dir ? this.toggle(path, cx) : this.show(path, cx)))
        .child(e.dir ? icon(open ? "chevron-down" : "chevron-right", 12, c.muted) : div().w(12).flex_none())
        .child(fileImg(this.fileIcons, path, e.dir, open, icon(e.dir ? "folder" : "file", 14, c.muted)))
        .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).text_size(13).text_color(c.ink).child(e.name))
        .when(Boolean(code), (el) => el.child(code === "•" ? div().size(6).bg(c.accent) : this.markEl(code))));
      if (e.dir && open) this.rows(path, depth + 1, out, marks);
    }
    return out;
  }

  render(cx) {
    const c = tk();
    const p = place();
    if (`${p.on ?? ""}:${p.root ?? ""}` !== this.key) this.reset(p, cx);
    const want = shared("corral.files.open");
    if (want?.at && want.at !== this.openAt) { this.openAt = want.at; if (this.root) this.show(want.path, cx); }
    const find = shared("corral.files.find") ?? 0;
    if (find !== this.findAt) { this.findAt = find; this.input.focus(); }
    const marks = this.marks(p.files);
    const name = this.root ? this.root.split("/").pop() : "";
    const font = settings();

    const header = h_flex().h(44).px(12).gap(8).items_center().flex_none().border_b(1).border_color(c.line)
      .when(Boolean(this.file), (el) => el.child(iconButton("back", "chevron-right", (_e, cx) => this.show(null, cx), { tip: "Back to files" })))
      .child(eyebrow("Files"))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(this.file ?? (hidden() ? "" : name)));

    if (this.file) {
      return v_flex().size_full().bg(c.surface).child(header)
        .child(this.code ? Editor.new(this.code).font_family(font.font_family ?? FONT.mono).text_size(font.font_size ?? 13).flex_1().min_h(0).bg(c.sunken)
          : div().p(12).font_family(FONT.body).text_size(13).text_color(c.muted).child(this.fileError ?? "Loading file…"));
    }

    const search = h_flex().h(32).mx(12).my(10).px(8).gap(8).items_center().flex_none().rounded(2).border(1).border_color(c.strong).bg(c.raised)
      .child(icon("search", 14, c.muted))
      .child(Input.new(this.input).flex_1().font_family(FONT.body).text_size(13).text_color(c.ink))
      .child(mono("⌘P", 11));

    const list = this.query
      ? this.hits().map((path, i) => h_flex().id(`hit-${path}`).h(28).px(12).gap(8).items_center().flex_none()
          .bg(i === (this.at ?? 0) ? c.raised : c.surface).hover((s) => s.bg(c.raised))
          .on_click((_e, cx) => this.show(path, cx))
          .child(fileImg(this.fileIcons, path, false, false, icon("file", 14, c.muted)))
          .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).text_size(13).text_color(c.ink).child(path))
          .when(Boolean(marks[path]), (el) => el.child(this.markEl(marks[path]))))
      : this.rows("", 0, [], marks);

    const note = !this.root ? "No folder in the focused terminal"
      : this.error ? this.error
      : this.query && this.all && !list.length ? "No file matches"
      : !this.query && !this.entries.get("") ? "Loading files…" : null;

    return v_flex().size_full().bg(c.surface)
      .on_key_down((e, cx) => {
        const n = this.hits().length;
        if (!n) return;
        if (e.key === "down") this.at = Math.min(n - 1, (this.at ?? 0) + 1);
        else if (e.key === "up") this.at = Math.max(0, (this.at ?? 0) - 1);
        else return;
        cx.stop_propagation(); cx.notify();
      })
      .child(header).child(search)
      .child(v_flex().id("tree").flex_1().min_h(0).overflow_y_scrollbar().pb(8).children(list)
        .when(Boolean(note), (el) => el.child(div().px(12).py(8).font_family(FONT.body).text_size(13).text_color(c.muted).child(note))));
  }
}
