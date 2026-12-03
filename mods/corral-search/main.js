// ⌘K: "Jump to agent, space, file or PR". One fuzzy list over the agents, the spaces, the
// focused repository's files and its open PRs. Enter or a click goes there: an agent's
// terminal, a space, the file in the Files panel, the PR in the PRs panel.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, shared, setShared, run, exec, props, closeOverlay, checking } from "herdr";
import * as alias from "./alias.js";
import { tk, FONT, icon, mark, mono, eyebrow, hidden, WORD } from "./ui.js";
import { fuzzy, gitArgs } from "./logic.js";
import { followFileIcons, fileIcon, isLight } from "./file-icons.js";

// Better Icons' colour icon for a path when that mod is installed, else `fallback`.
function fileImg(table, path, dir, open, fallback) {
  const p = fileIcon(table, path, { dir, open, light: isLight(tk().surface) });
  return p ? image(p).size(14).flex_none() : fallback;
}

const KIND = { agent: "Agent", space: "Space", file: "File", pr: "PR" };

export default class Search extends View {
  init(_props, cx) {
    followFileIcons(this, cx);
    this.query = "";
    this.at = 0;
    this.files = [];
    this.input = InputState.new({ placeholder: "Jump to agent, space, file or PR" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.go(this.items()[this.at]));
    this.input.focus();
    cx.timer.after(150, () => this.input.focus());
    const repo = shared("corral.repo");
    if (repo?.root && !checking()) cx.spawn(async (cx) => {
      const r = await exec("git", [...gitArgs(repo.filters ?? []), "ls-files", "--cached", "--others", "--exclude-standard"], { cwd: repo.root, on: repo.on, timeout: 15000 }).catch(() => null);
      this.files = r?.code === 0 ? r.stdout.split("\n").filter(Boolean).slice(0, 50000) : [];
      cx.notify();
    });
  }

  all() {
    const out = [];
    for (const a of agents()) {
      const raw = a.pane_name ?? (a.tab_name && !/^\d+$/.test(a.tab_name) ? a.tab_name : a.program?.name ?? a.address);
      out.push({ kind: "agent", key: `a:${a.address}`, text: `${raw} ${a.space_name}`, title: hidden() ? alias.title(raw) : raw, sub: `${WORD[a.status]} · ${hidden() ? alias.project(a.space_name) : a.space_name}`, status: a.status, a });
    }
    for (const s of spaces()) out.push({ kind: "space", key: `s:${s.id}`, text: s.name, title: hidden() ? alias.project(s.name) : s.name, sub: s.machine ?? "local", s });
    for (const p of shared("corral.prs")?.open ?? []) out.push({ kind: "pr", key: `p:${p.number}`, text: `#${p.number} ${p.title}`, title: hidden() ? alias.title(p.title) : p.title, sub: `#${p.number} · ${p.branch}`, p });
    return out;
  }

  items() {
    const q = this.query.trim();
    const base = this.all();
    if (!q) return base.filter((x) => x.kind !== "space").slice(0, 12).concat(base.filter((x) => x.kind === "space").slice(0, 6));
    const files = fuzzy(this.files, q, 30).map((f) => ({ kind: "file", key: `f:${f}`, text: f, title: f.split("/").pop(), sub: f, f }));
    return fuzzy([...base, ...files], q, 40, (x) => x.text);
  }

  go(x) {
    if (!x) return;
    closeOverlay(props().overlay);
    if (x.kind === "agent") { run("layout.select", { stack: "view", child: "spaces" }); run("agent.focus", { terminal: x.a.address }); }
    else if (x.kind === "space") { run("layout.select", { stack: "view", child: "spaces" }); run("space.select", { id: x.s.id }); }
    else {
      run("layout.select", { stack: "view", child: "spaces" });
      run("layout.select", { stack: "panel-body", child: x.kind === "file" ? "files" : "prs" });
      run("layout.show", { id: "panel" });
      if (x.kind === "file") setShared("corral.files.open", { path: x.f, at: Date.now() });
      else setShared("corral-prs.open", { space: spaces().find((s) => s.active)?.id, number: x.p.number, repo: shared("corral.prs")?.slug, at: Date.now() });
    }
  }

  render() {
    const c = tk();
    const list = this.items();
    const ic = { space: "folder", file: "file", pr: "git-pull-request" };
    return v_flex().id("search").size_full().bg(c.raised).border(1).border_color(c.line)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return closeOverlay(props().overlay);
        if (e.key === "down") this.at = Math.min(list.length - 1, this.at + 1);
        else if (e.key === "up") this.at = Math.max(0, this.at - 1);
        else return;
        cx.stop_propagation(); cx.notify();
      })
      .child(h_flex().h(48).px(14).gap(10).items_center().flex_none().border_b(1).border_color(c.line)
        .child(icon("search", 16, c.muted))
        .child(Input.new(this.input).flex_1().font_family(FONT.body).text_size(15).text_color(c.ink))
        .child(mono("esc", 11)))
      .child(v_flex().id("results").flex_1().min_h(0).overflow_y_scrollbar().py(4)
        .children(list.map((x, i) => h_flex().id(`r-${x.key}`).h(40).px(14).gap(10).items_center().flex_none()
          .bg(i === this.at ? c.surface : c.raised).hover((s) => s.bg(c.surface))
          .on_click(() => this.go(x))
          .child(x.kind === "agent" ? mark(x.status, 10) : x.kind === "file" ? fileImg(this.fileIcons, x.f, false, false, icon("file", 14, c.muted)) : icon(ic[x.kind], 14, c.muted))
          .child(v_flex().flex_1().min_w(0)
            .child(div().truncate().font_family(FONT.body).font_semibold().text_size(13).text_color(c.ink).child(x.title))
            .child(div().truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(hidden() && x.kind === "file" ? "" : x.sub)))
          .child(eyebrow(KIND[x.kind], c.muted))))
        .when(!list.length, (el) => el.child(div().px(14).py(12).font_family(FONT.body).text_size(13).text_color(c.muted).child("Nothing matches"))));
  }
}
