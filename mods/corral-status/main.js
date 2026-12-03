// Corral's status bar: herdr-core, the machine, the branch, a chip for the branch's PR with its
// CI state, "N agents · N need you", and on the right each account's 5h quota left (a colored
// square and the number). Reads shared "corral.repo", "corral.prs" and "corral.usage".

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, spaces, shared, updates, run } from "herdr";
import * as alias from "./alias.js";
import { tk, FONT, icon, hidden, accountName, allAgents } from "./ui.js";
import { CI_WORD } from "./logic.js";

export default class Status extends View {
  render() {
    const c = tk();
    const space = spaces().find((s) => s.active);
    const repo = shared("corral.repo");
    const prs = shared("corral.prs");
    const usage = shared("corral.usage");
    const list = agents();
    const need = allAgents().filter((a) => a.status === "blocked").length; // subagents count too
    const branch = repo?.branch ?? space?.branch ?? null;
    const pr = prs?.root === repo?.root ? prs?.open?.find((p) => p.branch === branch) : null;
    const core = updates()?.core?.version;
    const txt = (s, color) => div().font_family(FONT.mono).font_medium().text_size(11).text_color(color ?? c.muted).whitespace_nowrap().child(s);
    const item = (ic, s, color) => h_flex().gap(6).items_center().child(icon(ic, 13, c.muted)).child(txt(s, color));

    const prChip = pr ? (() => {
      const s = pr.ci.state;
      const color = { failed: c.danger, running: c.tide, passed: c.success, none: c.muted }[s];
      const shape = s === "failed" ? icon("circle-x", 11, color) : s === "running" ? div().size(7).rounded(7).border(1.5).border_color(color) : div().size(7).rounded(7).bg(color);
      return h_flex().id("pr-chip").h(20).px(6).gap(5).items_center().rounded(2).border(1).border_color(c.line)
        .hover((st) => st.bg(c.raised))
        .on_click(() => { run("layout.select", { stack: "view", child: "spaces" }); run("layout.select", { stack: "panel-body", child: "prs" }); run("layout.show", { id: "panel" }); })
        .child(txt(`#${pr.number}`, c.accent)).child(shape).child(txt(CI_WORD[s], color));
    })() : null;

    const quotas = (usage?.cards ?? []).filter((x) => x.fiveHour).map((x) =>
      h_flex().gap(5).items_center().tooltip(`${accountName(x, true)}: ${x.fiveHour.left}% of the 5h window left`)
        .child(div().size(7).bg(c[x.fiveHour.tone]))
        .child(txt(accountName(x)))
        .child(txt(`${x.fiveHour.left}%`, x.fiveHour.tone === "danger" ? c.danger : x.fiveHour.tone === "success" ? c.success : c.ink)));

    return h_flex().size_full().px(12).gap(16).items_center().bg(c.sunken).border_t(1).border_color(c.line)
      .child(item("cpu", core ? `herdr-core ${core}` : "herdr-core"))
      .child(item(space?.machine ? "server" : "monitor", space?.machine ? (hidden() ? alias.machine(space.machine) : space.machine) : "This computer"))
      .when(Boolean(branch), (el) => el.child(item("git-branch", hidden() ? alias.branch(branch) : branch)))
      .when(Boolean(prChip), (el) => el.child(prChip))
      .child(h_flex().gap(6).items_center()
        .child(txt(`${list.length} ${list.length === 1 ? "agent" : "agents"}`))
        .child(txt("·"))
        .child(need ? h_flex().gap(5).items_center().child(div().size(7).bg(c.brand)).child(txt(`${need} need you`, c.accent)) : txt("0 need you")))
      .child(div().flex_1())
      .child(h_flex().gap(14).items_center().children(quotas));
  }
}
