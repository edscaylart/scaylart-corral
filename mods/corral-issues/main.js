// Issues panel for the focused terminal's GitHub repository (gh).
//   - "Linked to this branch": the issues the branch's open PR closes (an idea from Branch Issue,
//     https://github.com/munza/herdr-mods/tree/main/branch-issue; no code copied).
//   - "In this terminal": the #numbers the focused terminal mentions (its last 300 lines).
//   - Open / Closed / Assigned to me, a search field and a sort menu.
//   - Each issue: state (shape and word), title, labels (bug in danger), number, age, comments,
//     and "you" when it's assigned to the person.
//   - Clicking one opens it in a dialog (this mod with props.issue): description, assignee,
//     linked PR, comments, a comment field, Hand to Claude Code, Comment and Close.
// Adapted from herdr-issues by Jankees van Woezik (MIT): its cache, incremental sync, terminal
// mention scan and gh actions. See NOTICE.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, TextView } from "gpui-base";
import { exec, hc, shared, setShared, focused, spaces, run, layout, openOverlay, closeOverlay, props, appHome, notify, checking } from "herdr";
import * as fs from "fs/promises";
import { tk, FONT, icon, eyebrow, mono, primary, secondary, iconButton, tag, hidden, ago } from "./ui.js";
import { mentions, oneLine, safeMarkdown, linkedIssues } from "./logic.js";
import * as alias from "./alias.js";

export const FIELDS = "number,title,body,author,state,stateReason,labels,assignees,createdAt,updatedAt,comments,url";
const DETAIL = `${FIELDS},closedByPullRequestsReferences`;
const FULL = 300, CLOSED = 100, SYNC = 30000, RESYNC = 6 * 3600 * 1000, MENTIONS = 8, VERSION = 2;
const folder = () => `${appHome()}/data/corral/issues`;
const file = (repo) => `${folder()}/repo-${repo.replace("/", "__")}.json`;

const SORTS = {
  newest: { label: "Newest", by: (a, b) => b.number - a.number },
  oldest: { label: "Oldest", by: (a, b) => a.number - b.number },
  updated: { label: "Recently updated", by: (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) },
  comments: { label: "Most commented", by: (a, b) => b.comments.length - a.comments.length || b.number - a.number },
};
const FILTERS = [["open", "Open"], ["closed", "Closed"], ["mine", "Assigned to me"]];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}

// Only the shown panel syncs and reads the terminal.
function away() {
  const root = layout(), body = find(root, "panel-body");
  return find(root, "panel")?.hidden || body?.active !== "issues";
}

function upsert(store, issues) {
  const changed = new Set(issues.map((i) => i.number));
  store.issues = [...store.issues.filter((i) => !changed.has(i.number)), ...issues];
  for (const i of issues) store.known[i.number] = { number: i.number, title: i.title, state: i.state };
}

async function save(repo, store) {
  await fs.mkdir(folder(), { recursive: true });
  await fs.writeFile(file(repo), JSON.stringify(store));
}

// Anyone can write an issue, so only web links open.
function openUrl(url) {
  if (/^https?:\/\//i.test(url)) exec("open", [url]).catch(() => exec("xdg-open", [url]).catch(() => null));
}

const since = (iso) => (iso ? ago(Date.now() - Date.parse(iso)) : "");

function stateMark(i) {
  const c = tk();
  if (i.state === "OPEN") return [div().size(10).rounded(10).border(2).border_color(c.success), "open", c.success];
  return [div().size(10).rounded(10).bg(c.muted), i.stateReason === "NOT_PLANNED" ? "not planned" : "closed", c.muted];
}

function labelTag(l) {
  const c = tk();
  const bug = /bug/i.test(l.name);
  return tag(hidden() ? "label" : l.name, bug ? c.danger : c.muted, { border: bug ? c.danger : c.line });
}

export default class Issues extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.issue) { this.viewer = true; this.initViewer(p.issue, cx); return; }
    if (p.sortMenu) { this.sortMenu = true; return; }
    this.stores = {}; this.filter = "open"; this.query = ""; this.mentioned = [];
    this.sort = localStorage.getItem("sort") ?? "newest";
    this.changedAt = shared("corral.issues.changed")?.at;
    this.input = InputState.new({ placeholder: "Search issues" });
    this.input.on("change", (_e, cx) => { this.query = this.input.value(); cx.notify(); });
    if (checking()) return;
    cx.spawn(async (cx) => {
      const r = await exec("gh", ["api", "user", "-q", ".login"], { timeout: 15000 }).catch(() => null);
      this.me = r?.code === 0 ? r.stdout.trim() : null;
      cx.notify();
    });
    cx.timer.every(SYNC, (cx) => { if (!away()) this.refresh(cx); });
    cx.timer.every(3000, (cx) => { if (!away()) this.scan(cx); });
  }

  // ---------- data (from herdr-issues) ----------

  async store(repo) {
    if (!this.stores[repo]) {
      const saved = await fs.readFile(file(repo), "utf8").then(JSON.parse).catch(() => null);
      this.stores[repo] ??= saved ?? { issues: [], known: {}, synced: 0, full: 0 };
    }
    return this.stores[repo];
  }

  async pull(repo, store, on) {
    const started = Date.now(), full = store.version !== VERSION || started - store.full > RESYNC;
    const list = async (args) => {
      const r = await exec("gh", ["issue", "list", "-R", repo, ...args, "--json", FIELDS], { on, timeout: 60000 });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
      return JSON.parse(r.stdout);
    };
    let got;
    if (full) {
      got = [...await list(["--state", "open", "--limit", String(FULL)]), ...await list(["--state", "closed", "--limit", String(CLOSED)])];
      store.issues = []; store.full = started; store.version = VERSION;
    } else {
      const from = new Date(store.synced - 120000).toISOString().slice(0, 19) + "Z";
      got = await list(["--state", "all", "--limit", "200", "--search", `updated:>=${from}`]);
    }
    upsert(store, got);
    store.synced = started;
    await save(repo, store);
  }

  refresh(cx) {
    const prs = shared("corral.prs");
    const repo = prs?.slug, on = shared("corral.repo")?.on ?? null;
    if (!repo || prs.issues === false || this.syncing) return;
    this.syncing = true;
    cx.spawn(async (cx) => {
      try {
        const store = await this.store(repo);
        cx.notify();
        await this.pull(repo, store, on);
        this.error = null;
      } catch (e) { this.error = String(e?.message ?? e).split("\n")[0]; }
      finally { this.syncing = false; cx.notify(); }
    });
  }

  changed({ repo, number, on }, cx) {
    const store = this.stores[repo];
    if (!store) return;
    cx.spawn(async (cx) => {
      const r = await exec("gh", ["issue", "view", String(number), "-R", repo, "--json", FIELDS], { on }).catch(() => null);
      if (r?.code !== 0) return;
      upsert(store, [JSON.parse(r.stdout)]);
      await save(repo, store).catch(() => null);
      cx.notify();
    });
  }

  // The focused terminal's last 300 lines, for #numbers. Remote terminals aren't read (typing lag).
  scan(cx) {
    const terminal = (this.terminal = focused()?.terminal ?? this.terminal);
    const repo = shared("corral.prs")?.slug, store = this.stores[repo];
    if (this.scanning || !terminal || !store || terminal.includes("/")) return;
    this.scanning = true;
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["read", terminal, "--lines", "300"]);
        if (r.code !== 0) return;
        const numbers = mentions(r.stdout, repo).filter((n) => store.known[n] !== null);
        for (const n of numbers.slice(0, MENTIONS)) {
          if (n in store.known) continue;
          const v = await exec("gh", ["issue", "view", String(n), "-R", repo, "--json", "number,title,state"], { on: shared("corral.repo")?.on ?? null });
          store.known[n] = v.code === 0 ? JSON.parse(v.stdout) : null;
        }
        const found = numbers.map((n) => store.known[n]).filter(Boolean).slice(0, MENTIONS);
        if (JSON.stringify(found) !== JSON.stringify(this.mentioned)) { this.mentioned = found; cx.notify(); }
      } catch { /* the terminal closed, or gh is missing */ }
      finally { this.scanning = false; }
    });
  }

  open(repo, number) {
    const data = this.stores[repo]?.issues.find((i) => i.number === number) ?? null;
    openOverlay({ mod: "corral-issues", kind: "dialog", width: 0.8, height: 0.88, props: { issue: { repo, number, on: shared("corral.repo")?.on ?? null, root: shared("corral.repo")?.root ?? null, data, me: this.me } } });
  }

  // ---------- panel ----------

  row(i, repo, where) {
    const c = tk();
    const [shape, word, color] = stateMark(i);
    const mine = this.me && (i.assignees ?? []).some((a) => a.login === this.me);
    const title = hidden() ? alias.title(i.title) : i.title;
    return v_flex().id(`${where}-${i.number}`).px(12).py(8).gap(4).flex_none().border_b(1).border_color(c.line)
      .hover((s) => s.bg(c.raised)).on_click(() => this.open(repo, i.number))
      .child(h_flex().gap(8).items_start()
        .child(div().pt(3).child(shape))
        .child(div().flex_1().min_w(0).font_family(FONT.body).font_semibold().text_size(13).text_color(c.ink).child(title)))
      .child(h_flex().pl(18).gap(6).items_center().flex_wrap()
        .child(mono(word, 11, color))
        .child(mono(`#${i.number}`, 11, c.accent))
        .when(Boolean(i.updatedAt ?? i.createdAt), (el) => el.child(mono(since(i.createdAt ?? i.updatedAt), 11)))
        .when(Array.isArray(i.comments), (el) => el.child(h_flex().gap(3).items_center().child(icon("message-square", 12, c.muted)).child(mono(String(i.comments.length), 11))))
        .when(Boolean(mine), (el) => el.child(mono("you", 11, c.accent)))
        .children((i.labels ?? []).slice(0, 4).map(labelTag)));
  }

  shown(store) {
    const q = this.query.trim().toLowerCase();
    return (store?.issues ?? []).filter((i) => {
      if (this.filter === "open" && i.state !== "OPEN") return false;
      if (this.filter === "closed" && i.state === "OPEN") return false;
      if (this.filter === "mine" && !(i.state === "OPEN" && i.assignees.some((a) => a.login === this.me))) return false;
      return !q || `#${i.number} ${i.title} ${i.labels.map((l) => l.name).join(" ")}`.toLowerCase().includes(q);
    }).sort(SORTS[this.sort]?.by ?? SORTS.newest.by);
  }

  renderSortMenu() {
    const c = tk();
    const cur = localStorage.getItem("sort") ?? "newest";
    return v_flex().w_full().p(4).bg(c.raised).children(Object.entries(SORTS).map(([k, s]) => h_flex().id(`s-${k}`).h(30).px(10).gap(8).items_center()
      .hover((e) => e.bg(c.surface)).on_click(() => { localStorage.setItem("sort", k); setShared("corral.issues.sort", k); closeOverlay(props().overlay); })
      .child(div().w(14).child(k === cur ? icon("check", 14, c.accent) : div()))
      .child(div().font_family(FONT.body).text_size(13).text_color(c.ink).child(s.label))));
  }

  renderPanel(cx) {
    const c = tk();
    const prs = shared("corral.prs");
    const repoInfo = shared("corral.repo");
    const repo = prs?.slug;
    const sortPick = shared("corral.issues.sort");
    if (sortPick && sortPick !== this.sort) this.sort = sortPick;
    const changed = shared("corral.issues.changed");
    if (changed?.at && changed.at !== this.changedAt) { this.changedAt = changed.at; this.changed(changed, cx); }
    if (repo && repo !== this.repo) { this.repo = repo; this.mentioned = []; this.refresh(cx); }
    if (!away() && this.wasAway) this.refresh(cx);
    this.wasAway = away();

    const head = h_flex().h(44).px(12).gap(8).items_center().flex_none().border_b(1).border_color(c.line)
      .child(eyebrow("Issues"))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(repo && !hidden() ? repo : ""))
      .child(iconButton("refresh", "refresh-cw", (_e, cx) => { this.refresh(cx); cx.notify(); }, { tip: this.syncing ? "Syncing" : "Refresh" }));
    const note = (text) => div().px(12).py(12).font_family(FONT.body).text_size(13).text_color(c.muted).child(text);
    const shell = v_flex().size_full().bg(c.surface).child(head);
    if (!repoInfo?.root) return shell.child(note("The focused terminal is not in a git repository"));
    if (!prs || prs.root !== repoInfo.root) return shell.child(note("Looking for the repository…"));
    if (!repo) return shell.child(note("This repository has no GitHub remote"));
    if (prs.issues === false) return shell.child(note("This repository has issues turned off"));

    const store = this.stores[repo];
    const list = this.shown(store);
    const linked = linkedIssues(prs, repoInfo.branch, store?.issues ?? []);
    const seg = ([id, label]) => div().id(`f-${id}`).h(26).px(10).flex().items_center().rounded(2)
      .font_family(FONT.body).font_semibold().text_size(13)
      .bg(this.filter === id ? c.raised : c.surface).border(1).border_color(this.filter === id ? c.line : c.surface)
      .text_color(this.filter === id ? c.ink : c.muted)
      .on_click((_e, cx) => { this.filter = id; cx.notify(); }).child(label);

    const tools = v_flex().flex_none().p(12).gap(8).border_b(1).border_color(c.line)
      .child(h_flex().gap(8)
        .child(h_flex().flex_1().h(30).px(8).gap(8).items_center().rounded(2).border(1).border_color(c.strong).bg(c.raised)
          .child(icon("search", 14, c.muted))
          .child(Input.new(this.input).flex_1().font_family(FONT.body).text_size(13).text_color(c.ink)))
        .child(secondary("sort", [SORTS[this.sort]?.label ?? "Newest", icon("chevron-down", 14)], () => openOverlay({ mod: "corral-issues", kind: "popup", width: 200, height: 136, props: { sortMenu: true } }), { h: 30 })))
      .child(h_flex().gap(4).children(FILTERS.map(seg)));

    return shell.child(tools)
      .child(v_flex().id("issues").flex_1().min_h(0).overflow_y_scrollbar()
        .when(linked.length > 0, (el) => el
          .child(div().px(12).pt(12).pb(6).child(eyebrow("Linked to this branch")))
          .children(linked.map((i) => this.row(i, repo, "l")))
          .when(this.mentioned.length === 0, (el) => el.child(div().px(12).pt(12).pb(6).child(eyebrow(FILTERS.find(([id]) => id === this.filter)[1])))))
        .when(this.mentioned.length > 0, (el) => el
          .child(div().px(12).pt(12).pb(6).child(eyebrow("In this terminal")))
          .children(this.mentioned.map((i) => this.row(i, repo, "m")))
          .child(div().px(12).pt(12).pb(6).child(eyebrow(FILTERS.find(([id]) => id === this.filter)[1]))))
        .children(list.map((i) => this.row(i, repo, "i")))
        .when(Boolean(this.error), (el) => el.child(note(this.error)))
        .when(!list.length && !this.error, (el) => el.child(note(!store?.synced ? "Loading issues…" : this.query ? "No issue matches" : this.filter === "mine" ? "No open issues assigned to you" : `No ${this.filter} issues`))));
  }

  // ---------- one issue ----------

  initViewer(p, cx) {
    Object.assign(this, { repo: p.repo, number: p.number, on: p.on, root: p.root, me: p.me, issue: p.data });
    this.reply = TextareaState.new({ placeholder: "Leave a comment" });
    this.reply.set_auto_grow?.(3, 10);
    this.reply.on("change", (_e, cx) => cx.notify());
    if (!checking()) this.load(cx);
  }

  load(cx) {
    cx.spawn(async (cx) => {
      const r = await exec("gh", ["issue", "view", String(this.number), "-R", this.repo, "--json", DETAIL], { on: this.on, timeout: 30000 }).catch(() => null);
      if (r?.code === 0) this.issue = JSON.parse(r.stdout);
      else this.error = (r?.stderr || "Could not load this issue").trim().split("\n")[0];
      cx.notify();
    });
  }

  change(label, args, cx, after) {
    if (this.busy) return;
    this.busy = label;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("gh", ["issue", args[0], String(this.number), "-R", this.repo, ...args.slice(1)], { on: this.on, timeout: 60000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        after?.();
        this.error = null;
      } catch (e) { this.error = String(e?.message ?? e).split("\n")[0]; }
      finally {
        this.busy = null;
        setShared("corral.issues.changed", { repo: this.repo, number: this.number, on: this.on, at: Date.now() });
        this.load(cx);
        cx.notify();
      }
    });
    cx.notify();
  }

  // claude "fix #N: <title>": the title goes in as the agent's first message (task), never
  // through the shell, and as one cleaned line, since anyone can write an issue title.
  handToClaude() {
    const i = this.issue;
    const space = spaces().find((s) => s.active);
    closeOverlay(props().overlay);
    run("tab.new", { name: `#${i.number}`, space: space?.id, folder: this.root ?? undefined, argv: ["claude"], task: `fix #${i.number}: ${oneLine(i.title)}` });
  }

  renderViewer(cx) {
    const c = tk();
    const i = this.issue;
    const close = () => closeOverlay(props().overlay);
    const top = h_flex().h(48).px(16).gap(10).items_center().flex_none().border_b(1).border_color(c.line)
      .child(eyebrow(`Issue #${this.number}`))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(hidden() ? "" : this.repo))
      .when(Boolean(i?.url), (el) => el.child(secondary("gh", [icon("external-link", 14), "Open on GitHub"], () => openUrl(i.url), { h: 28 })))
      .child(iconButton("close", "x", close, { tip: "Close" }));
    if (!i) return v_flex().size_full().bg(c.surface).child(top).child(div().p(16).font_family(FONT.body).text_size(13).text_color(c.muted).child(this.error ?? "Loading issue…"));

    const [shape, word, color] = stateMark(i);
    const who = (u) => (hidden() ? "someone" : u?.login ?? "ghost");
    const linked = (i.closedByPullRequestsReferences ?? []).map((pr) => `#${pr.number}`).join(", ");
    const meta = (label, value) => v_flex().gap(4).child(eyebrow(label, c.muted)).child(div().font_family(FONT.body).text_size(13).text_color(c.ink).child(value));
    const body = (text) => TextView.markdown(`b-${this.number}-${text.length}`, hidden() ? "Text hidden for screenshots." : safeMarkdown(text) || "_No description._").raw_html(false).on_link_click((url) => openUrl(url)).font_family(FONT.body).text_size(13).text_color(c.ink);

    const comments = (i.comments ?? []).map((m, n) => v_flex().id(`cm-${n}`).p(12).gap(6).flex_none().bg(c.raised).border(1).border_color(c.line)
      .child(h_flex().gap(8).child(mono(who(m.author), 11, c.accent)).child(mono(since(m.createdAt), 11)))
      .child(body(m.body)));

    const replying = Boolean(this.reply.value().trim());
    const open = i.state === "OPEN";
    return v_flex().size_full().bg(c.surface).child(top)
      .child(h_flex().flex_1().min_h(0)
        .child(v_flex().id("thread").flex_1().min_w(0).overflow_y_scrollbar().p(16).gap(12)
          .child(div().font_family(FONT.head).font_semibold().text_size(22).text_color(c.ink).child(hidden() ? alias.title(i.title) : i.title))
          .child(h_flex().gap(8).items_center().child(shape).child(mono(word, 12, color)).child(mono(`${who(i.author)} opened ${since(i.createdAt)}`, 12)))
          .child(v_flex().p(12).gap(6).bg(c.raised).border(1).border_color(c.line).child(body(i.body)))
          .children(comments)
          .child(v_flex().gap(8)
            .child(eyebrow("Comment"))
            .child(div().p(8).rounded(2).border(1).border_color(c.strong).bg(c.raised).child(Textarea.new(this.reply).font_family(FONT.body).text_size(13).text_color(c.ink)))
            .when(Boolean(this.error), (el) => el.child(div().font_family(FONT.body).text_size(12).text_color(c.danger).child(this.error)))
            .child(h_flex().gap(8)
              .child(primary("hand", "Hand to Claude Code", () => this.handToClaude(), { disabled: !open }))
              .child(secondary("comment", this.busy === "Commenting" ? "Commenting…" : "Comment", (_e, cx) => this.change("Commenting", ["comment", "--body", this.reply.value().trim()], cx, () => this.reply.set_value("")), { disabled: !replying || Boolean(this.busy) }))
              .child(secondary("state", open ? (this.busy ? "Closing…" : "Close") : "Reopen", (_e, cx) => {
                const text = this.reply.value().trim();
                const args = open ? ["close", "--reason", "completed"] : ["reopen"];
                if (text) args.push("--comment", text);
                this.change(open ? "Closing" : "Reopening", args, cx, () => this.reply.set_value(""));
              }, { disabled: Boolean(this.busy) })))))
        .child(v_flex().w(220).flex_none().p(16).gap(16).border_l(1).border_color(c.line)
          .child(meta("Assignee", (i.assignees ?? []).length ? i.assignees.map((a) => (this.me && a.login === this.me ? "you" : who(a))).join(", ") : "No one"))
          .child(meta("Linked PR", linked || "None"))
          .child(v_flex().gap(6).child(eyebrow("Labels", c.muted)).child(h_flex().gap(4).flex_wrap().children((i.labels ?? []).map(labelTag)).when(!(i.labels ?? []).length, (el) => el.child(div().font_family(FONT.body).text_size(13).text_color(c.muted).child("None")))))));
  }

  render(cx) {
    if (this.viewer) return this.renderViewer(cx);
    if (this.sortMenu) return this.renderSortMenu();
    return this.renderPanel(cx);
  }
}
