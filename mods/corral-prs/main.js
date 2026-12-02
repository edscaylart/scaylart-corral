// PRs panel for the focused terminal's repository (gh). Filters Open / Mine / Review requested.
// The current branch's PR comes first, highlighted and open: its checks (passed, failed,
// running, skipped: an icon and a word each), "Send failure to agent" (the failed jobs' logs go
// to this tab's agent with hc send) and "Open on GitHub". Other PRs open the same way on click.
// Open PRs come from corral-core (shared "corral.prs"); Mine and Review requested are asked here.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, shared, setShared, agents, focused, hc, notify, checking } from "herdr";
import { tk, FONT, icon, eyebrow, mono, primary, secondary, iconButton, tag, hidden, ago } from "./ui.js";
import { ci, CI_WORD } from "./logic.js";
import * as alias from "./alias.js";

const FIELDS = "number,title,author,headRefName,isDraft,reviewDecision,statusCheckRollup,updatedAt,url";
const FILTERS = [["open", "Open"], ["mine", "Mine"], ["review", "Review requested"]];
const LOG_LINES = 120;

function compact(p) {
  return { number: p.number, title: p.title, author: p.author?.login ?? null, branch: p.headRefName, draft: p.isDraft, review: p.reviewDecision || null, updated: p.updatedAt, url: p.url, ci: ci(p.statusCheckRollup) };
}

export function openUrl(url) {
  return exec("open", [url]).catch(() => exec("xdg-open", [url]));
}

export default class Prs extends View {
  init(_props, cx) {
    this.filter = "open";
    this.lists = {};
    this.expanded = null;
    this.expandAt = shared("corral.prs.expand")?.at ?? 0;
    if (checking()) return;
    cx.spawn(async (cx) => {
      const r = await exec("gh", ["api", "user", "-q", ".login"], { timeout: 15000 }).catch(() => null);
      this.me = r?.code === 0 ? r.stdout.trim() : null;
      cx.notify();
    });
  }

  fetch(filter, slug, on, cx) {
    const args = ["pr", "list", "-R", slug, "--state", "open", "--limit", "100", "--json", FIELDS];
    if (filter === "mine") args.push("--author", "@me");
    if (filter === "review") args.push("--search", "review-requested:@me");
    const key = `${filter}:${slug}`;
    this.lists[key] = { loading: true, items: this.lists[key]?.items ?? [] };
    cx.spawn(async (cx) => {
      const r = await exec("gh", args, { on, timeout: 30000 }).catch((e) => ({ code: 1, stderr: String(e) }));
      this.lists[key] = r.code === 0 ? { items: JSON.parse(r.stdout).map(compact) } : { items: [], error: (r.stderr || "gh failed").trim().split("\n")[0] };
      cx.notify();
    });
  }

  refresh(cx) {
    setShared("corral.prs.poke", Date.now());
    const prs = shared("corral.prs");
    if (prs?.slug && this.filter !== "open") this.fetch(this.filter, prs.slug, shared("corral.repo")?.on ?? null, cx);
  }

  agent() {
    const tab = focused()?.tab;
    return agents().find((a) => a.tab === tab && a.focused) ?? agents().find((a) => a.tab === tab);
  }

  sendFailure(pr, slug, on, cx) {
    const agent = this.agent();
    if (!agent) { notify({ title: "No agent in this tab", body: "Start an agent here, then send the failure.", level: "warning" }); return; }
    const failed = pr.ci.list.filter((c) => c.state === "failed");
    this.sending = pr.number;
    cx.spawn(async (cx) => {
      const parts = [];
      for (const c of failed.slice(0, 3)) {
        let log = "";
        if (c.run) {
          const args = ["run", "view", c.run, "-R", slug, "--log-failed"];
          if (c.job) args.push("--job", c.job);
          const r = await exec("gh", args, { on, timeout: 60000 }).catch(() => null);
          log = (r?.stdout ?? "").trim().split("\n").slice(-LOG_LINES).join("\n");
        }
        parts.push(`Check "${c.name}" failed${c.url ? ` (${c.url})` : ""}.${log ? `\nLast ${LOG_LINES} lines of its log:\n\`\`\`\n${log}\n\`\`\`` : ""}`);
      }
      const text = `CI is failing on PR #${pr.number} (${pr.branch}).\n\n${parts.join("\n\n")}\n\nFind the cause and fix it.`;
      const r = await hc(["send", agent.address, text]).catch(() => null);
      this.sending = null;
      notify(r?.code === 0 ? { title: "Sent to the agent", body: `PR #${pr.number}: ${failed.length} failed ${failed.length === 1 ? "check" : "checks"}`, level: "success" } : { title: "Could not send to the agent", level: "error" });
      cx.notify();
    });
    cx.notify();
  }

  checkRow(c) {
    const t = tk();
    const look = { passed: ["circle-check", t.success, "passed"], failed: ["circle-x", t.danger, "failed"], running: ["loader-circle", t.tide, "running"], skipped: ["circle-dot", t.muted, "skipped"] }[c.state];
    return h_flex().id(`check-${c.name}`).h(26).gap(8).items_center().flex_none()
      .when(Boolean(c.url), (el) => el.hover((s) => s.bg(t.surface)).on_click(() => openUrl(c.url)))
      .child(icon(look[0], 14, look[1]))
      .child(div().w(56).font_family(FONT.mono).font_medium().text_size(11).text_color(look[1]).child(look[2]))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).text_size(12).text_color(t.ink).child(c.name));
  }

  ciTag(p) {
    const t = tk();
    const s = p.ci.state;
    const color = { failed: t.danger, running: t.tide, passed: t.success, none: t.muted }[s];
    const shape = s === "failed" ? icon("circle-x", 12, color) : s === "running" ? div().size(8).rounded(8).border(2).border_color(color) : s === "passed" ? div().size(8).rounded(8).bg(color) : div().size(8).rounded(8).border(1).border_color(color);
    return tag(CI_WORD[s], color, { mark: shape });
  }

  card(p, current, slug, on) {
    const t = tk();
    const open = current || this.expanded === p.number;
    const who = p.author && p.author === this.me ? "you" : hidden() ? "" : p.author ?? "";
    const title = hidden() ? alias.title(p.title) : p.title;
    const head = h_flex().gap(8).items_start()
      .child(mono(`#${p.number}`, 12, t.accent))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().font_family(FONT.body).font_semibold().text_size(13).text_color(t.ink).child(title))
        .child(div().truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(t.muted)
          .child([who, hidden() ? alias.branch(p.branch) : p.branch, p.updated ? ago(Date.now() - Date.parse(p.updated)) : "", p.draft ? "draft" : ""].filter(Boolean).join(" · "))))
      .child(this.ciTag(p));
    const el = v_flex().id(`pr-${p.number}`).mx(12).mb(8).p(10).gap(8).flex_none()
      .bg(open ? t.raised : t.surface).border(1).border_color(current ? t.accent : t.line)
      .when(!current, (e) => e.hover((s) => s.bg(t.raised)).on_click((_e, cx) => { this.expanded = open ? null : p.number; cx.notify(); }))
      .when(current, (e) => e.child(eyebrow("This branch")))
      .child(head);
    if (!open) return el;
    const failed = p.ci.failed > 0;
    return el
      .when(p.ci.list.length > 0, (e) => e.child(v_flex().pt(4).border_t(1).border_color(t.line).children(p.ci.list.map((c) => this.checkRow(c)))))
      .when(p.ci.list.length === 0, (e) => e.child(div().font_family(FONT.body).text_size(12).text_color(t.muted).child("No checks on this PR")))
      .child(h_flex().gap(8).pt(4)
        .child(primary(`send-${p.number}`, this.sending === p.number ? "Sending…" : "Send failure to agent", (_e, cx) => this.sendFailure(p, slug, on, cx), { disabled: !failed || this.sending != null }))
        .child(secondary(`gh-${p.number}`, [icon("external-link", 14), "Open on GitHub"], () => openUrl(p.url))));
  }

  render(cx) {
    const t = tk();
    const ask = shared("corral.prs.expand");
    if (ask?.at && ask.at !== this.expandAt) { this.expandAt = ask.at; this.expanded = ask.number; this.filter = "open"; }
    const prs = shared("corral.prs");
    const repo = shared("corral.repo");
    const slug = prs?.slug, on = repo?.on ?? null;
    const branch = repo?.branch;

    const seg = ([id, label]) => div().id(`f-${id}`).h(26).px(10).flex().items_center().rounded(2)
      .font_family(FONT.body).font_semibold().text_size(13)
      .bg(this.filter === id ? t.raised : t.surface).border(1).border_color(this.filter === id ? t.line : t.surface)
      .text_color(this.filter === id ? t.ink : t.muted)
      .on_click((_e, cx) => { this.filter = id; if (id !== "open" && slug && !this.lists[`${id}:${slug}`]) this.fetch(id, slug, on, cx); cx.notify(); })
      .child(label);

    const head = v_flex().flex_none().border_b(1).border_color(t.line)
      .child(h_flex().h(44).px(12).gap(8).items_center()
        .child(eyebrow("Pull requests"))
        .child(div().flex_1().min_w(0).truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(t.muted).child(slug && !hidden() ? slug : ""))
        .child(iconButton("refresh", "refresh-cw", (_e, cx) => this.refresh(cx), { tip: "Refresh" })))
      .child(h_flex().px(12).pb(10).gap(4).children(FILTERS.map(seg)));

    const note = (text) => div().px(12).py(10).font_family(FONT.body).text_size(13).text_color(t.muted).child(text);
    if (!repo?.root) return v_flex().size_full().bg(t.surface).child(head).child(note("The focused terminal is not in a git repository"));
    if (!prs || prs.root !== repo.root) return v_flex().size_full().bg(t.surface).child(head).child(note("Loading pull requests…"));
    if (!slug) return v_flex().size_full().bg(t.surface).child(head).child(note(prs.error === "No GitHub remote" ? "This repository has no GitHub remote" : prs.error ?? "No GitHub remote"));

    const list = this.filter === "open" ? { items: prs.open, error: prs.error } : this.lists[`${this.filter}:${slug}`] ?? { loading: true, items: [] };
    const current = prs.open.find((p) => p.branch === branch) ?? null;
    const rest = list.items.filter((p) => p.number !== current?.number);

    return v_flex().size_full().bg(t.surface).child(head)
      .child(v_flex().id("prs").flex_1().min_h(0).overflow_y_scrollbar().pt(12)
        .when(Boolean(current), (el) => el.child(this.card(current, true, slug, on)))
        .children(rest.map((p) => this.card(p, false, slug, on)))
        .when(Boolean(list.error), (el) => el.child(note(list.error)))
        .when(!list.error && !list.loading && !rest.length && !current, (el) => el.child(note(this.filter === "review" ? "No reviews requested from you" : this.filter === "mine" ? "You have no open pull requests here" : "No open pull requests")))
        .when(Boolean(list.loading), (el) => el.child(note("Loading…"))));
  }
}
