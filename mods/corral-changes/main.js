// Changes panel for the focused terminal's repository. Two tabs:
//   Changes: the branch, the changed files with +/−, the diff of the selected file, a commit
//            message field, "Commit N files" and "Ask agent to write it" (the tab's agent writes
//            the message to .git/CORRAL_COMMIT_MSG and the field fills itself).
//   History: the last commits; clicking one shows its diff.
// Repository facts come from corral-core (shared "corral.repo").

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, readTextFile, shared, setShared, agents, focused, hc, notify } from "herdr";
import { tk, FONT, icon, eyebrow, mono, primary, secondary, hidden } from "./ui.js";
import { gitArgs, parseNumstat, parseDiff } from "./logic.js";
import * as alias from "./alias.js";

const MSG = "CORRAL_COMMIT_MSG"; // inside the repository's git dir (a worktree has its own)
const MAX_LINES = 1500;

export default class Changes extends View {
  init(_props, cx) {
    this.tab = "changes";
    this.stats = {};
    this.selected = null;
    this.diff = null;
    this.log = [];
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => cx.notify());
    this.input.on("submit", (_e, cx) => this.commit(cx));
  }

  repo() {
    const r = shared("corral.repo");
    return r?.root ? r : null;
  }

  git(args, opts = {}) {
    const r = this.repo();
    return exec("git", [...gitArgs(r.filters ?? []), ...args], { cwd: r.root, on: r.on, timeout: 20000, ...opts });
  }

  // +/− per file: numstat for tracked files, line counts for new ones.
  refreshStats(cx, r) {
    const key = `${r.on ?? ""}:${r.root}:${r.files.map((f) => f.path + f.code).join("|")}`;
    if (key === this.statsKey) return;
    this.statsKey = key;
    cx.spawn(async (cx) => {
      const out = {};
      const ns = await this.git(["diff", "--no-ext-diff", "--no-textconv", "--numstat", "HEAD"]).catch(() => null);
      Object.assign(out, parseNumstat(ns?.stdout ?? ""));
      const fresh = r.files.filter((f) => f.code === "A" && !out[f.path]).slice(0, 60).map((f) => f.path);
      if (fresh.length) {
        const wc = await exec("sh", ["-c", 'for f; do [ -f "$f" ] && wc -l < "$f" || echo 0; done', "sh", ...fresh], { cwd: r.root, on: r.on }).catch(() => null);
        (wc?.stdout ?? "").trim().split("\n").forEach((n, i) => { if (fresh[i]) out[fresh[i]] = { add: Number(n.trim()) || 0, del: 0 }; });
      }
      if (key === this.statsKey) { this.stats = out; cx.notify(); }
    });
  }

  select(path, cx) {
    const r = this.repo();
    const f = r?.files.find((x) => x.path === path);
    this.selected = path;
    this.diff = null;
    if (!f) return cx.notify();
    cx.spawn(async (cx) => {
      let lines;
      if (f.code === "A" && !f.staged) {
        const text = await readTextFile(`${r.root}/${path}`, { on: r.on }).catch(() => null);
        lines = text === null ? [{ kind: "meta", text: "Cannot read this file" }]
          : text.includes("\0") ? [{ kind: "meta", text: "Binary file" }]
          : text.split("\n").slice(0, MAX_LINES).map((t) => ({ kind: "add", text: "+" + t }));
      } else {
        const d = await this.git(["diff", "--no-ext-diff", "--no-textconv", "HEAD", "--", path]).catch(() => null);
        lines = parseDiff(d?.stdout ?? "", MAX_LINES);
      }
      if (this.selected === path) { this.diff = lines; cx.notify(); }
    });
    cx.notify();
  }

  loadLog(cx) {
    cx.spawn(async (cx) => {
      const r = await this.git(["log", "-n", "60", "--format=%h%x1f%s%x1f%an%x1f%cr"]).catch(() => null);
      this.log = (r?.stdout ?? "").split("\n").filter(Boolean).map((l) => { const [hash, subject, author, when] = l.split("\x1f"); return { hash, subject, author, when }; });
      cx.notify();
    });
  }

  showCommit(hash, cx) {
    this.selected = hash;
    this.diff = null;
    cx.spawn(async (cx) => {
      const d = await this.git(["show", "--no-ext-diff", "--no-textconv", "--format=%h %s%n%an, %cr%n", "--patch", hash]).catch(() => null);
      if (this.selected === hash) { this.diff = parseDiff(d?.stdout ?? "", MAX_LINES); cx.notify(); }
    });
    cx.notify();
  }

  commit(cx) {
    const r = this.repo();
    const msg = this.input.value().trim();
    if (!r || !msg || !r.files.length) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      // The person's own commit: plain git, so their hooks run.
      const add = await exec("git", ["add", "-A", "--", ...r.files.map((f) => f.path)], { cwd: r.root, on: r.on, timeout: 30000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      const done = add.code === 0 ? await exec("git", ["commit", "-m", msg], { cwd: r.root, on: r.on, timeout: 120000 }).catch((e) => ({ code: 1, stderr: String(e) })) : add;
      this.busy = false;
      if (done.code === 0) {
        this.input.set_value("");
        notify({ title: "Committed", body: msg, level: "success" });
      } else notify({ title: "Commit failed", body: (done.stderr || done.stdout || "").trim().split("\n").slice(-3).join("\n"), level: "error" });
      setShared("corral.repo.poke", Date.now());
      cx.notify();
    });
    cx.notify();
  }

  // The agent of the focused tab writes the message; the field picks it up from .git/.
  askAgent(cx) {
    const r = this.repo();
    const tab = focused()?.tab;
    const agent = agents().find((a) => a.tab === tab && a.focused) ?? agents().find((a) => a.tab === tab);
    if (!r || !agent) { notify({ title: "No agent in this tab", body: "Start an agent here, then ask again.", level: "warning" }); return; }
    this.asking = true;
    cx.spawn(async (cx) => {
      const gp = await this.git(["rev-parse", "--path-format=absolute", "--git-path", MSG]).catch(() => null);
      const file = gp?.code === 0 ? gp.stdout.trim() : `${r.root}/.git/${MSG}`;
      const text = `Write a short commit message for the uncommitted changes in ${r.root} (git diff HEAD plus untracked files). Save only the message to ${file}. Do not commit.`;
      await hc(["send", agent.address, text]).catch(() => null);
      for (let i = 0; i < 90 && this.asking; i++) {
        await cx.sleep(2000);
        const msg = await readTextFile(file, { on: r.on }).catch(() => null);
        if (msg && msg.trim()) {
          this.input.set_value(msg.trim());
          await exec("rm", ["-f", file], { on: r.on }).catch(() => null);
          break;
        }
      }
      this.asking = false;
      cx.notify();
    });
    cx.notify();
  }

  diffView() {
    const c = tk();
    if (!this.selected) return div().flex_1().p(12).font_family(FONT.body).text_size(13).text_color(c.muted).child(this.tab === "changes" ? "Select a file to see its diff" : "Select a commit to see its diff");
    if (!this.diff) return div().flex_1().p(12).font_family(FONT.body).text_size(13).text_color(c.muted).child("Loading diff…");
    const color = { add: c.success, del: c.danger, hunk: c.accent, meta: c.muted, ctx: c.ink };
    return v_flex().id("diff").flex_1().min_h(0).overflow_y_scrollbar().bg(c.sunken).py(6)
      .children(this.diff.map((l, i) => div().id(`d${i}`).px(10).font_family(FONT.mono).font_medium().text_size(12).text_color(color[l.kind]).whitespace_nowrap().child(l.text || " ")));
  }

  render(cx) {
    const c = tk();
    const r = this.repo();
    if (r) this.refreshStats(cx, r);
    if (this.selected && this.tab === "changes" && r && !r.files.some((f) => f.path === this.selected)) { this.selected = null; this.diff = null; }

    const seg = (id, label) => div().id(`tab-${id}`).h(26).px(10).flex().items_center().rounded(2)
      .font_family(FONT.body).font_semibold().text_size(13)
      .bg(this.tab === id ? c.raised : c.surface).border(1).border_color(this.tab === id ? c.line : c.surface)
      .text_color(this.tab === id ? c.ink : c.muted)
      .on_click((_e, cx) => { this.tab = id; this.selected = null; this.diff = null; if (id === "history") this.loadLog(cx); cx.notify(); })
      .child(label);

    const head = v_flex().flex_none().border_b(1).border_color(c.line)
      .child(h_flex().h(44).px(12).gap(8).items_center().child(eyebrow("Changes")).child(div().flex_1()).child(seg("changes", "Changes")).child(seg("history", "History")))
      .when(Boolean(r), (el) => el.child(h_flex().px(12).pb(10).gap(6).items_center()
        .child(icon("git-branch", 14, c.muted))
        .child(div().flex_1().min_w(0).truncate().font_family(FONT.mono).font_medium().text_size(12).text_color(c.ink).child(hidden() ? alias.branch(r.branch ?? "") : r.branch ?? "detached"))));

    if (!r) return v_flex().size_full().bg(c.surface).child(head).child(div().p(12).font_family(FONT.body).text_size(13).text_color(c.muted).child("The focused terminal is not in a git repository"));

    if (this.tab === "history") {
      const list = v_flex().id("log").h(220).flex_none().overflow_y_scrollbar().border_b(1).border_color(c.line)
        .children(this.log.map((e) => h_flex().id(`c-${e.hash}`).h(36).px(12).gap(8).items_center().flex_none()
          .bg(this.selected === e.hash ? c.raised : c.surface).hover((s) => s.bg(c.raised))
          .on_click((_e, cx) => this.showCommit(e.hash, cx))
          .child(mono(e.hash, 11, c.accent))
          .child(v_flex().flex_1().min_w(0)
            .child(div().truncate().font_family(FONT.body).text_size(13).text_color(c.ink).child(e.subject))
            .child(div().truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(`${hidden() ? "" : e.author + " · "}${e.when}`)))));
      return v_flex().size_full().bg(c.surface).child(head).child(list).child(this.diffView());
    }

    const n = r.files.length;
    const files = v_flex().id("files").max_h(240).flex_none().overflow_y_scrollbar().border_b(1).border_color(c.line)
      .children(r.files.map((f) => {
        const st = this.stats[f.path];
        const codeColor = f.code === "A" ? c.success : f.code === "D" ? c.danger : c.accent;
        return h_flex().id(`cf-${f.path}`).h(28).px(12).gap(8).items_center().flex_none()
          .bg(this.selected === f.path ? c.raised : c.surface).hover((s) => s.bg(c.raised))
          .on_click((_e, cx) => this.select(f.path, cx))
          .child(div().w(12).font_family(FONT.mono).font_semibold().text_size(11).text_color(codeColor).child(f.code))
          .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).text_size(13).text_color(c.ink).child(f.path))
          .when(Boolean(st), (el) => el
            .child(mono(`+${st.add}`, 11, c.success))
            .child(mono(`−${st.del}`, 11, c.danger)));
      }))
      .when(n === 0, (el) => el.child(div().p(12).font_family(FONT.body).text_size(13).text_color(c.muted).child("No changes")));

    const msg = this.input.value().trim();
    const commitBox = v_flex().flex_none().p(12).gap(8).border_t(1).border_color(c.line)
      .child(h_flex().h(32).px(8).items_center().rounded(2).border(1).border_color(c.strong).bg(c.raised)
        .child(Input.new(this.input).flex_1().font_family(FONT.body).text_size(13).text_color(c.ink)))
      .child(h_flex().gap(8)
        .child(primary("commit", this.busy ? "Committing…" : `Commit ${n} ${n === 1 ? "file" : "files"}`, (_e, cx) => this.commit(cx), { disabled: !msg || !n || this.busy }))
        .child(secondary("ask", this.asking ? "Waiting for the agent…" : "Ask agent to write it", (_e, cx) => this.askAgent(cx), { disabled: !n || this.asking })));

    return v_flex().size_full().bg(c.surface).child(head).child(files).child(this.diffView()).child(commitBox);
  }
}
