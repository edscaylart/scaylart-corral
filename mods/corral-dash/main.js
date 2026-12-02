// The Dashboard view (the top bar's Spaces / Dashboard switch shows it in place of the tabs):
//   DASHBOARD / ALL PROFILES, today's date, and an All / <folder> filter for everything below;
//   six stat tiles with a mini bar chart (Working, Needs you, Done today, Open PRs, Lowest quota,
//   Agent time today); NEEDS YOU FIRST and WORKING; agent hours over 14 days stacked by folder;
//   AGENT USAGE per account (5h and 7d windows, % left, reset, run-out warning, who uses it);
//   PULL REQUESTS across every space's repository; MACHINES with status, CPU and RAM.
// Status history comes from corral-core's data/corral/history.jsonl, quota from "corral.usage".
// Layout ideas from Hyper View by Marcel S (MIT); no code from it.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, spaces, panes, shared, setShared, run, exec, hc, appHome, window, layout, nextCommand, checking } from "herdr";
import * as alias from "./alias.js";
import { tk, FONT, icon, eyebrow, mono, heading, mark, WORD, primary, secondary, iconButton, tag, hidden, ago } from "./ui.js";
import { parseHistory, stats, lastHours, minutes, folderShort, folderColor, ci, CI_WORD, runOutText, suggestSwitch } from "./logic.js";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const PR_FIELDS = "number,title,headRefName,statusCheckRollup,url,updatedAt";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}

// Which folder (by name) each space is filed in (shared "space.folders").
function folderBySpace() {
  const out = {};
  for (const e of shared("space.folders")?.root ?? []) if (e && typeof e === "object") for (const s of e.spaces ?? []) out[s] = e.name;
  return out;
}

export default class Dash extends View {
  init(_props, cx) {
    this.filter = localStorage.getItem("filter") ?? "all";
    this.scope = localStorage.getItem("scope") ?? "all";
    this.events = [];
    this.questions = {};
    this.prs = [];
    this.machines = [];
    this.slugs = {};
    this.handle = cx.focus_handle();
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "refresh") this.refresh(cx, true);
        cx.notify();
      }
    });
    this.refresh(cx, true);
    cx.timer.every(15_000, (cx) => { if (this.shown()) this.refresh(cx, false); });
    cx.timer.every(120_000, (cx) => { if (this.shown()) this.loadPrs(cx); });
  }

  shown() {
    return window()?.visible !== false && find(layout(), "view")?.active === "dashboard";
  }

  refresh(cx, all) {
    setShared("corral.usage.poke", Date.now());
    this.loadHistory(cx);
    this.loadQuestions(cx);
    this.loadMachines(cx);
    if (all) this.loadPrs(cx);
  }

  loadHistory(cx) {
    cx.spawn(async (cx) => {
      const r = await exec("tail", ["-c", "1500000", `${appHome()}/data/corral/history.jsonl`]).catch(() => null);
      this.events = parseHistory(r?.stdout ?? "");
      this.stats = null;
      cx.notify();
    });
  }

  // "Its question": the last line with a "?" in the agent's last 40 lines, else its last line.
  loadQuestions(cx) {
    const since = shared("corral.since") ?? {};
    for (const a of agents().filter((x) => x.status === "blocked")) {
      const key = `${a.address}:${since[a.address]?.at ?? ""}`;
      if (this.questions[a.address]?.key === key || a.address.includes("/")) continue;
      this.questions[a.address] = { key, text: "" };
      cx.spawn(async (cx) => {
        const r = await hc(["read", a.address, "--lines", "40"]).catch(() => null);
        const lines = (r?.stdout ?? "").split("\n").map((l) => l.replace(/[│┃║╭╮╰╯─━═┌┐└┘├┤▐▌█]/g, "").trim()).filter((l) => l.length > 3);
        const q = [...lines].reverse().find((l) => l.includes("?")) ?? lines.at(-1) ?? "";
        this.questions[a.address] = { key, text: q.slice(0, 160) };
        cx.notify();
      });
    }
  }

  async root(space) {
    const tabs = new Set(space.tabs.map((t) => t.id));
    const cwd = panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd ?? space.folder;
    if (!cwd) return null;
    const r = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "rev-parse", "--show-toplevel"], { cwd, on: space.machine, timeout: 5000 }).catch(() => null);
    return r?.code === 0 ? r.stdout.trim() : null;
  }

  // Open PRs of mine in every space's GitHub repository.
  loadPrs(cx) {
    if (this.prBusy) return;
    this.prBusy = true;
    cx.spawn(async (cx) => {
      const bySlug = {};
      for (const s of spaces()) {
        const root = await this.root(s);
        if (!root) continue;
        const k = `${s.machine ?? ""}:${root}`;
        if (!(k in this.slugs)) {
          const r = await exec("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"], { cwd: root, on: s.machine, timeout: 15000 }).catch(() => null);
          this.slugs[k] = r?.code === 0 ? r.stdout.trim() : null;
        }
        const slug = this.slugs[k];
        if (slug) (bySlug[slug] ??= { slug, on: s.machine, spaces: new Set() }).spaces.add(s.id);
      }
      const out = [];
      for (const { slug, on, spaces: ids } of Object.values(bySlug)) {
        const r = await exec("gh", ["pr", "list", "-R", slug, "--state", "open", "--author", "@me", "--limit", "30", "--json", PR_FIELDS], { on, timeout: 30000 }).catch(() => null);
        if (r?.code !== 0) continue;
        for (const p of JSON.parse(r.stdout)) out.push({ slug, spaces: [...ids], number: p.number, title: p.title, branch: p.headRefName, url: p.url, updated: p.updatedAt, ci: ci(p.statusCheckRollup) });
      }
      this.prs = out.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
      this.prBusy = false;
      cx.notify();
    });
  }

  loadMachines(cx) {
    cx.spawn(async (cx) => {
      const local = 'n=$(sysctl -n hw.ncpu 2>/dev/null || nproc); cpu=$(ps -A -o %cpu= | awk -v n="$n" \'{s+=$1} END {printf "%.0f", s/n}\'); if command -v memory_pressure >/dev/null; then ram=$(memory_pressure -Q | awk -F": " \'/percentage/ {gsub("%","",$2); print 100-$2}\'); else ram=$(awk \'/MemTotal/ {t=$2} /MemAvailable/ {a=$2} END {printf "%.0f", (t-a)*100/t}\' /proc/meminfo); fi; echo "$cpu $ram"';
      const out = [];
      const me = await exec("sh", ["-c", local], { timeout: 8000 }).catch(() => null);
      const [cpu, ram] = (me?.stdout ?? "").trim().split(/\s+/).map(Number);
      out.push({ name: null, online: true, cpu, ram });
      const ls = await hc(["machine", "ls", "--json"]).catch(() => null);
      let list = [];
      try { list = (JSON.parse(ls?.stdout ?? "{}").machines ?? []).filter((m) => !m.temporary); } catch { list = []; }
      for (const m of list) {
        const online = m.state === "connected";
        let usage = [];
        if (online) {
          const r = await hc(["exec", "--on", m.name, "sh", "-c", local]).catch(() => null);
          usage = (r?.stdout ?? "").trim().split(/\s+/).map(Number);
        }
        out.push({ name: m.name, online, cpu: usage[0], ram: usage[1] });
      }
      this.machines = out;
      cx.notify();
    });
  }

  // ---------- pieces ----------

  bars(values, color, h = 28) {
    const c = tk();
    const max = Math.max(1, ...values);
    return h_flex().h(h).gap(2).items_end().children(values.map((v, i) => div().flex_1().h(Math.max(2, Math.round((v / max) * h))).bg(v > 0 ? color : c.line)));
  }

  tile(label, value, sub, series, color, opts = {}) {
    const c = tk();
    return v_flex().flex_1().min_w(0).p(16).gap(8).bg(c.raised).border(1).border_color(opts.border ?? c.line)
      .child(eyebrow(label, opts.eyebrow))
      .child(h_flex().gap(8).items_center()
        .when(Boolean(opts.mark), (el) => el.child(opts.mark))
        .child(div().font_family(FONT.head).font_bold().text_size(32).text_color(c.ink).child(String(value))))
      .child(div().truncate().font_family(FONT.mono).font_medium().text_size(11).text_color(opts.subColor ?? c.muted).child(sub))
      .child(this.bars(series, color));
  }

  section(title, body, right) {
    const c = tk();
    return v_flex().min_w(0).bg(c.raised).border(1).border_color(c.line)
      .child(h_flex().h(44).px(16).gap(8).items_center().border_b(1).border_color(c.line).child(div().flex_1().child(eyebrow(title))).when(Boolean(right), (el) => el.child(right)))
      .child(body);
  }

  empty(text) {
    return div().px(16).py(14).font_family(FONT.body).text_size(13).text_color(tk().muted).child(text);
  }

  agentName(a) {
    const raw = a.pane_name ?? (a.tab_name && !/^\d+$/.test(a.tab_name) ? a.tab_name : a.program?.name ?? a.address);
    return hidden() ? alias.title(raw) : raw;
  }

  goTo(a) {
    run("layout.select", { stack: "view", child: "spaces" });
    run("agent.focus", { terminal: a.address });
  }

  needsYou(list) {
    const c = tk();
    if (!list.length) return this.empty("Nothing is waiting on you");
    const since = shared("corral.since") ?? {};
    return v_flex().children(list.map((a) => h_flex().id(`ny-${a.address}`).px(16).py(10).gap(12).items_center().border_b(1).border_color(c.line)
      .child(mark("blocked", 10))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(8).child(div().truncate().font_family(FONT.body).font_semibold().text_size(13).text_color(c.ink).child(this.agentName(a)))
          .child(mono(hidden() ? alias.project(a.space_name) : a.space_name, 11)))
        .child(div().truncate().font_family(FONT.body).text_size(12).text_color(c.muted).child(hidden() ? "Question hidden for screenshots" : this.questions[a.address]?.text || "Waiting for you")))
      .child(mono(since[a.address]?.at ? ago(Date.now() - since[a.address].at) : "", 11))
      .child(primary(`open-${a.address}`, "Open", () => this.goTo(a), { h: 26, size: 12 }))));
  }

  working(list) {
    const c = tk();
    if (!list.length) return this.empty("No agent is working");
    const since = shared("corral.since") ?? {};
    return v_flex().children(list.map((a) => h_flex().id(`wk-${a.address}`).px(16).py(10).gap(12).items_center().border_b(1).border_color(c.line)
      .hover((s) => s.bg(c.surface)).on_click(() => this.goTo(a))
      .child(mark("working", 10))
      .child(div().flex_1().min_w(0).truncate().font_family(FONT.body).font_semibold().text_size(13).text_color(c.ink).child(this.agentName(a)))
      .child(mono(hidden() ? alias.project(a.space_name) : a.space_name, 11))
      .child(mono(since[a.address]?.at ? ago(Date.now() - since[a.address].at) : "", 11))));
  }

  // Agent hours per day, stacked by folder, with a written legend.
  hoursChart(days, config, folders) {
    const c = tk();
    const names = [...new Set(days.flatMap((d) => Object.keys(d.byFolder)))];
    // Configured folders: tide stays tide, amber charts in brand (a tide Work folder, an amber Personal one in brand); others line-strong.
    const series = (name) => {
      const tok = config?.folders?.[name]?.color;
      return tok === "tide" ? c.tide : tok === "amber" ? c.brand : tok === "accent" ? c.accent : tok === "success" ? c.success : c.strong;
    };
    const totals = days.map((d) => Object.values(d.byFolder).reduce((a, b) => a + b, 0));
    const max = Math.max(1, ...totals);
    const H = 140;
    const sum = (name) => days.reduce((m, d) => m + (d.byFolder[name] ?? 0), 0);
    const legend = h_flex().gap(16).px(16).pb(14).flex_wrap().children(names.map((n) => h_flex().gap(6).items_center()
      .child(div().size(10).bg(series(n)))
      .child(div().font_family(FONT.body).text_size(13).text_color(c.ink).child(hidden() ? alias.folder(n, new Set()) : folderShort(config, n)))
      .child(mono(`${sum(n).toFixed(1)}h`, 11))));
    const cols = h_flex().h(H).px(16).pt(16).gap(6).items_end().children(days.map((d, i) => v_flex().flex_1().h_full().justify_end().tooltip(`${d.key}: ${totals[i].toFixed(1)}h`)
      .children(names.filter((n) => d.byFolder[n]).map((n) => div().w_full().h(Math.max(2, Math.round((d.byFolder[n] / max) * (H - 16)))).bg(series(n))))
      .when(!totals[i], (el) => el.child(div().w_full().h(2).bg(c.line)))));
    const labels = h_flex().px(16).pt(6).pb(10).gap(6).children(days.map((d, i) => div().flex_1().font_family(FONT.mono).font_medium().text_size(10).text_color(c.muted).child(i % 2 === 1 ? d.key.slice(8) : "")));
    return v_flex().child(cols).child(labels)
      .child(names.length ? legend : this.empty("No agent time recorded yet. Corral records it while this layout is open."));
  }

  quotaRow(label, w) {
    const c = tk();
    if (!w) return h_flex().gap(8).items_center().child(mono(label, 11)).child(div().font_family(FONT.body).text_size(12).text_color(c.muted).child("No reading"));
    const fill = c[w.tone];
    return v_flex().gap(4)
      .child(h_flex().gap(8).items_center()
        .child(div().w(24).font_family(FONT.mono).font_semibold().text_size(11).text_color(c.muted).child(label))
        .child(div().flex_1().h(6).bg(c.line).child(div().h_full().w(`${Math.max(0, Math.min(100, w.left))}%`).bg(fill)))
        .child(div().w(80).flex_none().font_family(FONT.mono).font_semibold().text_size(12).text_color(c.ink).whitespace_nowrap().child(`${w.left}% left`)))
      .child(h_flex().pl(32).gap(8)
        .child(mono(w.resetIn ? `resets in ${ago(w.resetIn)}` : "", 11))
        .when(w.runOut != null, (el) => el.child(h_flex().gap(4).items_center().child(icon("circle-x", 12, c.danger)).child(mono(runOutText(w.runOut), 11, c.danger)))));
  }

  usageCard(card, config) {
    const c = tk();
    const names = card.agents.map((addr) => agents().find((a) => a.address === addr)).filter(Boolean).map((a) => this.agentName(a));
    const tip = card.kind === "claude" && card.source !== "statusline" ? "Older reading from .claude.json. Run install.sh --statusline for live numbers." : null;
    return v_flex().flex_1().min_w(220).p(16).gap(12).bg(c.surface).border(1).border_color(c.line)
      .child(v_flex().gap(2)
        .child(div().font_family(FONT.head).font_semibold().text_size(16).text_color(c.ink).child(card.label))
        .child(mono([card.plan, card.folder ? folderShort(config, card.folder) : null].filter(Boolean).join(" · ") || card.kind, 11)))
      .child(this.quotaRow("5h", card.fiveHour))
      .child(this.quotaRow("7d", card.sevenDay))
      .child(div().font_family(FONT.body).text_size(12).text_color(c.muted).child(names.length ? `Used by ${names.length}: ${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}` : "No agent uses it now"))
      .when(card.stale, (el) => el.child(div().font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(card.at ? `Last reading ${ago(Date.now() - card.at)} ago` : "No reading yet")))
      .when(Boolean(tip) && card.stale, (el) => el.child(div().font_family(FONT.body).text_size(12).text_color(c.muted).child(tip)));
  }

  usage(config, keepAcct) {
    const c = tk();
    const u = shared("corral.usage");
    let cards = (u?.cards ?? []).filter(keepAcct);
    if (this.scope === "open") cards = cards.filter((x) => x.agents.length);
    const seg = (id, label) => div().id(`scope-${id}`).h(26).px(10).flex().items_center().rounded(2)
      .font_family(FONT.body).font_semibold().text_size(12)
      .bg(this.scope === id ? c.surface : c.raised).border(1).border_color(this.scope === id ? c.line : c.raised)
      .text_color(this.scope === id ? c.ink : c.muted)
      .on_click((_e, cx) => { this.scope = id; localStorage.setItem("scope", id); cx.notify(); }).child(label);
    const right = h_flex().gap(4).items_center()
      .child(seg("open", "Open panes")).child(seg("all", "All accounts"))
      .child(secondary("refresh", [icon("refresh-cw", 14), "Refresh", mono("r", 11)], (_e, cx) => this.refresh(cx, false), { h: 26, size: 12 }));
    const tip = suggestSwitch(u?.cards ?? []);
    const body = v_flex().p(16).gap(12)
      .when(Boolean(tip), (el) => el.child(h_flex().p(10).gap(8).items_center().border(1).border_color(c.accent)
        .child(icon("arrow-up-right", 14, c.accent))
        .child(div().font_family(FONT.body).font_semibold().text_size(13).text_color(c.ink).child(`Use ${tip.to.short} for new ${folderShort(config, tip.from.folder)} agents`))
        .child(mono(`${tip.from.short} has ${tip.from.fiveHour.left}% of its 5h window left`, 11))))
      .child(h_flex().gap(12).flex_wrap().children(cards.map((x) => this.usageCard(x, config))))
      .when(!cards.length, (el) => el.child(this.empty(this.scope === "open" ? "No open pane uses an account in this view" : "No accounts in this view")));
    return this.section("Agent usage", body, right);
  }

  prList(keepSpace) {
    const c = tk();
    const list = this.prs.filter((p) => p.spaces.some(keepSpace));
    if (!list.length) return this.empty(this.prBusy ? "Loading pull requests…" : "No open pull requests of yours");
    return v_flex().children(list.slice(0, 12).map((p) => {
      const s = p.ci.state;
      const color = { failed: c.danger, running: c.tide, passed: c.success, none: c.muted }[s];
      return h_flex().id(`dpr-${p.slug}-${p.number}`).px(16).py(10).gap(10).items_center().border_b(1).border_color(c.line)
        .hover((st) => st.bg(c.surface)).on_click(() => exec("open", [p.url]).catch(() => null))
        .child(mono(`#${p.number}`, 11, c.accent))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().font_family(FONT.body).font_semibold().text_size(13).text_color(c.ink).child(hidden() ? alias.title(p.title) : p.title))
          .child(mono(hidden() ? alias.project(p.slug.split("/")[1]) : p.slug, 11)))
        .child(tag(CI_WORD[s], color, { mark: s === "failed" ? icon("circle-x", 12, color) : s === "running" ? div().size(8).rounded(8).border(2).border_color(color) : div().size(8).rounded(8).bg(color) }));
    }));
  }

  machineList() {
    const c = tk();
    if (!this.machines.length) return this.empty("Checking machines…");
    const meter = (label, v) => h_flex().gap(6).items_center().w(110)
      .child(div().w(30).font_family(FONT.mono).font_medium().text_size(11).text_color(c.muted).child(label))
      .child(div().flex_1().h(4).bg(c.line).child(div().h_full().w(`${Number.isFinite(v) ? Math.min(100, v) : 0}%`).bg(v >= 85 ? c.danger : v >= 60 ? c.amber : c.tide)))
      .child(div().w(30).font_family(FONT.mono).font_medium().text_size(11).text_color(c.ink).child(Number.isFinite(v) ? `${Math.round(v)}%` : "–"));
    return v_flex().children(this.machines.map((m) => h_flex().id(`m-${m.name ?? "local"}`).px(16).py(10).gap(10).items_center().border_b(1).border_color(c.line)
      .child(m.online ? div().size(10).rounded(10).bg(c.success) : div().size(10).rounded(10).border(1.5).border_color(c.strong))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().font_family(FONT.body).font_semibold().text_size(13).text_color(c.ink).child(m.name ? (hidden() ? alias.machine(m.name) : m.name) : "This computer"))
        .child(mono(m.online ? "online" : "offline", 11, m.online ? c.success : c.muted)))
      .when(m.online, (el) => el.child(meter("CPU", m.cpu)).child(meter("RAM", m.ram)))));
  }

  render(cx) {
    const c = tk();
    const config = shared("corral.config") ?? { folders: {}, accounts: [] };
    const folders = Object.keys(config.folders ?? {});
    const fb = folderBySpace();
    const keepFolder = (name) => this.filter === "all" || name === this.filter;
    const keepSpace = (id) => keepFolder(fb[id] ?? null);
    const accounts = config.accounts ?? [];
    const keepAcct = (card) => this.filter === "all" || !card.folder || card.folder === this.filter;
    const now = Date.now();

    const live = Object.fromEntries(agents().map((a) => [a.address, a.status]));
    // Stats are worked out once per minute, filter or change, not on every frame.
    const memo = `${this.events.length}:${this.events.at(-1)?.t ?? 0}:${this.filter}:${Math.floor(now / 60000)}:${JSON.stringify(live)}`;
    if (memo !== this.memo) { this.memo = memo; this.st = stats(this.events, live, now, (f) => keepFolder(f)); }
    const st = this.st;
    const list = agents().filter((a) => keepSpace(a.space));
    const blocked = list.filter((a) => a.status === "blocked");
    const working = list.filter((a) => a.status === "working");
    const prs = this.prs.filter((p) => p.spaces.some(keepSpace));
    const failing = prs.filter((p) => p.ci.state === "failed").length;
    const cards = (shared("corral.usage")?.cards ?? []).filter(keepAcct).filter((x) => x.fiveHour);
    const low = cards.reduce((m, x) => (!m || x.fiveHour.left < m.fiveHour.left ? x : m), null);
    const d = new Date(now);
    const scopeName = this.filter === "all" ? "All profiles" : folderShort(config, this.filter);

    const filterSeg = (id, label) => div().id(`flt-${id}`).h(30).px(12).flex().items_center().rounded(2)
      .font_family(FONT.body).font_semibold().text_size(13)
      .bg(this.filter === id ? c.raised : c.surface).border(1).border_color(this.filter === id ? c.line : c.surface)
      .text_color(this.filter === id ? c.ink : c.muted)
      .on_click((_e, cx) => { this.filter = id; localStorage.setItem("filter", id); cx.notify(); })
      .child(label);

    const header = h_flex().gap(24).items_end()
      .child(v_flex().flex_1().gap(6)
        .child(eyebrow(`Dashboard / ${scopeName}`))
        .child(div().font_family(FONT.head).font_bold().text_size(30).text_color(c.ink).child(`${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`)))
      .child(h_flex().gap(4)
        .child(filterSeg("all", "All"))
        .children(folders.map((f) => filterSeg(f, hidden() ? alias.folder(f, new Set()) : folderShort(config, f)))))
      .child(div().w(84).h(56).relative().overflow_hidden().bg(c.brand)
        .child(div().absolute().left(8).top(-26).font_family(FONT.head).font_bold().text_size(96).text_color(c.onBrand).opacity(0.22).child(String(d.getDate()).padStart(2, "0"))));

    const tiles = h_flex().gap(12)
      .child(this.tile("Working", working.length, `${working.length === 1 ? "agent" : "agents"} now`, lastHours(st.hours, now), c.tide, { mark: mark("working", 12) }))
      .child(this.tile("Needs you", blocked.length, blocked.length ? "waiting on you" : "nothing waiting", lastHours(st.blocked, now), c.brand, { border: c.brand, mark: mark("blocked", 12) }))
      .child(this.tile("Done today", st.doneToday, "finished turns", lastHours(st.finished, now), c.success, { mark: mark("done", 12) }))
      .child(this.tile("Open PRs", prs.length, failing ? `${failing} failing` : "none failing", prs.map((p) => (p.ci.state === "failed" ? 2 : 1)), failing ? c.danger : c.tide, { subColor: failing ? c.danger : c.muted }))
      .child(this.tile("Lowest quota", low ? `${low.fiveHour.left}%` : "–", low ? `${low.short} · 5h` : "no reading", cards.map((x) => x.fiveHour.left), low ? c[low.fiveHour.tone] : c.line, { mark: low ? div().size(12).bg(c[low.fiveHour.tone]) : null }))
      .child(this.tile("Agent time today", minutes(st.workingToday), "working, all agents", lastHours(st.hours, now), c.tide));

    const two = (a, b) => h_flex().gap(12).items_start().child(div().flex_1().min_w(0).child(a)).child(div().flex_1().min_w(0).child(b));

    return v_flex().id("dash").size_full().bg(c.surface).track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "r" && !e.modifiers.platform && !e.modifiers.control) this.refresh(cx, false); })
      .on_mouse_down("left", () => this.handle.focus())
      .child(v_flex().id("dash-scroll").flex_1().min_h(0).overflow_y_scrollbar().p(24).gap(16)
        .child(header)
        .child(tiles)
        .child(two(this.section("Needs you first", this.needsYou(blocked)), this.section("Working", this.working(working))))
        .child(this.section("Agent hours, 14 days", this.hoursChart(st.days, config, folders)))
        .child(this.usage(config, keepAcct))
        .child(two(this.section("Pull requests", this.prList(keepSpace)), this.section("Machines", this.machineList()))));
  }
}
