/**
 * Weekly status (Dec 24, 2026): the week on one page, to send to a manager or read across the team. From
 * GET /api/today/weekly, which is built from the last Today result, the account's actions and the decision history.
 * Opens in a new window; the browser's Save as PDF does the rest, like the case for approval.
 */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (v) => (v == null ? "n/a" : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso) => (iso && String(iso).length >= 10 ? `${MONTHS[Number(String(iso).slice(5, 7)) - 1]} ${Number(String(iso).slice(8, 10))}` : iso || "");
const STATE = { overdue: "Overdue", waiting: "Waiting", po_seen: "New PO seen, still short", in_approval: "In approval" };

export function weeklyHtml(w) {
  const c = w.counts || {};
  const sec = (title, body) => (body ? `<h2>${esc(title)}</h2>${body}` : "");
  const table = (head, rows) => (rows.length ? `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>` : "");
  const r = w.risk || {};
  const riskLine = r.now != null
    ? `Largest likely revenue at risk: <b>${money(r.now)}</b>${r.week_ago != null ? `, against ${money(r.week_ago)} on ${esc(day(r.week_ago_date))}` : ""}.`
    : "";

  const summary = [
    `<b>${c.acted || 0}</b> action${c.acted === 1 ? "" : "s"} taken${w.spend_estimated ? ` (about ${money(w.spend_estimated)} committed, estimated)` : ""}`,
    `<b>${c.closed || 0}</b> closed`,
    `<b>${c.open || 0}</b> in progress${c.overdue ? `, <b class="bad">${c.overdue} overdue</b>` : ""}${c.in_approval ? `, ${c.in_approval} in approval` : ""}`,
    `<b>${c.decide || 0}</b> decision${c.decide === 1 ? "" : "s"} still open${c.new ? `, ${c.new} new this week` : ""}${c.worse ? `, <b class="bad">${c.worse} worse</b>` : ""}${c.recurring ? `, ${c.recurring} recurring` : ""}`,
  ].map((x) => `<li>${x}</li>`).join("");

  const decide = table(["Decision", "Runs short", "Order by", "Best fix", "At risk (likely)"], (w.decide || []).map((d) =>
    `<tr><td><b>${esc(d.title)}</b>${d.new ? ' <span class="tag">New</span>' : ""}${d.worse ? ' <span class="tag bad">Worse</span>' : ""}${d.recurring ? ' <span class="tag amber">Recurring</span>' : ""}</td>
     <td>${esc(day(d.runs_short))}</td><td class="${d.order_by_passed ? "bad" : ""}">${esc(day(d.order_by))}${d.order_by_passed ? " (passed)" : ""}</td>
     <td>${esc(d.best_fix || "")}${d.cost != null ? `<div class="sub">${money(d.cost)}</div>` : ""}</td><td>${d.at_risk != null ? money(d.at_risk) : '<span class="sub">not priced</span>'}</td></tr>`));
  const acted = table(["Action", "Owner", "Sent", "Status", "Est. cost"], (w.acted || []).map((a) =>
    `<tr><td><b>${esc(a.title)}</b><div class="sub">${esc(a.option_title || "")}${a.po ? ` · PO ${esc(a.po)}` : ""}</div></td><td>${esc(a.owner || "")}</td>
     <td>${esc(day(a.sent_on || a.sent_at))}</td><td>${a.status === "closed" ? "Closed" : a.in_approval ? "In approval" : "Open"}</td><td>${a.est_cost != null ? money(a.est_cost) : ""}</td></tr>`));
  const open = table(["Action", "Owner", "Expected", "Status"], (w.open || []).map((a) =>
    `<tr><td><b>${esc(a.title)}</b><div class="sub">${esc(a.option_title || "")}</div></td><td>${esc(a.owner || "")}</td>
     <td class="${a.state === "overdue" ? "bad" : ""}">${esc(day(a.expected))}</td><td class="${a.state === "overdue" ? "bad" : ""}">${esc(STATE[a.state] || a.state || "")}</td></tr>`));
  const closed = (w.closed || []).map((a) => `<li><b>${esc(a.title)}</b>: ${esc(a.option_title || "")}, closed ${esc(day(a.closed_on || a.closed_at))} ${a.closed_by === "data" ? "(confirmed by your data)" : "(marked done)"}</li>`).join("");
  const next = (w.next_week || []).map((n) => {
    const when = n.kind === "passed" ? `Passed ${esc(day(n.date))}:` : n.date === w.to ? "Today" : esc(day(n.date));
    return `<li><b class="${n.kind === "passed" || n.date === w.to ? "bad" : ""}">${when}</b> ${esc(n.what)}</li>`;
  }).join("");
  const sups = (w.suppliers || []).map((s) => `<li><b>${esc(s.supplier)}</b>: ${s.late} late PO${s.late === 1 ? "" : "s"} on today's parts${s.on_time != null ? `, on time ${s.on_time}%${s.on_time_prior != null ? ` (was ${s.on_time_prior}%)` : ""}` : ""}</li>`).join("");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Weekly status: ${esc(day(w.from))} to ${esc(day(w.to))}</title>
<style>
  @page { size: letter; margin: 0.6in; }
  body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #111; font-size: 10.5pt; line-height: 1.45; max-width: 7.3in; margin: 0 auto; }
  .brand { font-size: 9pt; letter-spacing: .12em; text-transform: uppercase; color: #3f6212; font-weight: 700; }
  h1 { font-size: 17pt; margin: 6px 0 4px; } .meta { color: #555; font-size: 9pt; margin-bottom: 8px; }
  h2 { font-size: 9pt; letter-spacing: .08em; text-transform: uppercase; color: #555; margin: 14px 0 4px; border-bottom: 1px solid #ddd; padding-bottom: 3px; }
  p { margin: 0 0 6px; } ul { margin: 0; padding-left: 18px; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  th { text-align: left; font-size: 8pt; text-transform: uppercase; color: #555; border-bottom: 1px solid #bbb; padding: 4px 6px; }
  td { vertical-align: top; border-bottom: 1px solid #e5e5e5; padding: 5px 6px; }
  .sub { color: #555; font-size: 8.5pt; } .bad { color: #b42318; }
  .tag { font-size: 7.5pt; font-weight: 700; border: 1px solid #65a30d; color: #3f6212; border-radius: 8px; padding: 0 5px; }
  .tag.bad { border-color: #b42318; color: #b42318; } .tag.amber { border-color: #b7791f; color: #8a5a00; }
  .box { background: #f6f8f3; border: 1px solid #dfe7d2; border-radius: 6px; padding: 8px 12px; }
  .foot { margin-top: 14px; font-size: 8pt; color: #777; }
</style></head><body>
<div class="brand">FOR-C · Weekly status</div>
<h1>Week of ${esc(day(w.from))} to ${esc(day(w.to))}</h1>
<div class="meta">Stock as of ${esc(day(w.data_as_of))}</div>
<div class="box"><ul>${summary}</ul>${riskLine ? `<p style="margin-top:6px">${riskLine}</p>` : ""}</div>
${sec("Decisions still open", decide)}
${sec("Actions taken this week", acted)}
${sec("In progress", open)}
${sec("Closed this week", closed ? `<ul>${closed}</ul>` : "")}
${sec("Due today and next week", next ? `<ul>${next}</ul>` : "<p>Nothing dated in the next 7 days.</p>")}
${sec("Suppliers to chase", sups ? `<ul>${sups}</ul>` : "")}
<div class="foot">From FOR-C's Today page: your stock, open POs, the latest signals and the actions logged in FOR-C. Costs are the row's own estimates.${w.history_days < 7 ? ` Week-on-week comparisons fill in as Today's daily history builds (${w.history_days} day${w.history_days === 1 ? "" : "s"} so far).` : ""}</div>
<script>window.onload = function () { setTimeout(function () { window.print(); }, 250); };</script>
</body></html>`;
}

/** Opens the window first (so the browser does not block it), then fills it once the week is loaded. */
export function printWeekly(load) {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write("<p style=\"font-family:sans-serif\">Preparing the weekly status...</p>");
  Promise.resolve(load()).then((res) => {
    w.document.open();
    w.document.write(res && res.status === "ok" ? weeklyHtml(res)
      : `<p style="font-family:sans-serif">${esc((res && res.message) || "The weekly status is not available yet. Open Today once, then try again.")}</p>`);
    w.document.close();
  }).catch(() => { w.document.body.innerHTML = "<p style=\"font-family:sans-serif\">Could not load the weekly status.</p>"; });
  return true;
}
