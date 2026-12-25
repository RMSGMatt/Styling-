/**
 * Case for approval (Dec 24, 2026): a one-page summary of a decision on Today, to attach in the client's own approval or
 * purchasing process. FOR-C does not place orders; this page carries the case. Built only from what Today already shows
 * for the row (runs short, money at risk, best fix and cost, order-by date, how sure, why urgent) plus the customers it
 * protects (GET /api/today/hits). Opens in a new window; the browser's Save as PDF does the rest, like the brief print.
 */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (v) => (v == null ? "n/a" : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso) => (iso && String(iso).length >= 10 ? `${MONTHS[Number(String(iso).slice(5, 7)) - 1]} ${Number(String(iso).slice(8, 10))}, ${String(iso).slice(0, 4)}` : iso || "");
const LEVEL = { high: "High", medium: "Medium", low: "Low" };

/** The page as an HTML string (exported so it can be tested without a window). */
export function caseHtml(g, hits, today) {
  // The same title the row shows on Today.
  const title = g.kind === "chain" && g.name ? `${g.name} shortage${g.runs_short ? ` from ${day(g.runs_short)}` : ""}` : g.title;
  const p = (x) => (x ? `<p>${x}</p>` : "");
  const sec = (title, body) => (body ? `<h2>${esc(title)}</h2>${body}` : "");
  const fix = g.best_fix || {};
  const alt = g.partial_fix;
  const lk = g.likely;
  const c = g.confidence;
  const ask = fix.title
    ? `Approve <b>${esc(fix.title.toLowerCase())}</b> for ${esc((g.parts || []).join(", "))}${fix.cost != null ? `, estimated cost <b>${money(fix.cost)}</b>` : ""}${g.order_by ? `, by <b>${esc(day(g.order_by))}</b>` : ""}.`
    : `Decide how to cover ${esc((g.parts || []).join(", "))}${g.order_by ? ` by ${esc(day(g.order_by))}` : ""}.`;

  const risk = [
    g.runs_short ? `First runs short on <b>${esc(day(g.runs_short))}</b>${g.lead_part ? ` (${esc(g.lead_part)})` : ""}${g.sites_short ? ` at ${g.sites_short} plant${g.sites_short === 1 ? "" : "s"}` : ""}.` : "",
    lk ? `Likely revenue at risk <b>${money(lk.revenue_at_risk)}</b>${lk.worst_days_down != null ? `, about ${Math.round(lk.worst_days_down)} days down` : ""}; up to ${money(g.revenue_at_risk)} if nothing arrives.` : g.revenue_at_risk != null ? `Revenue at risk up to <b>${money(g.revenue_at_risk)}</b>.` : "",
    g.order_by ? `Order-by date: <b>${esc(day(g.order_by))}</b>${g.order_by_passed ? " (already passed: expedite)" : ""}${g.order_by_rule ? ` <span class="sub">(${esc(g.order_by_rule)})</span>` : ""}.` : "",
  ].filter(Boolean).map((x) => `<li>${x}</li>`).join("");

  const cust = (hits?.customers || []).slice(0, 6).map((h) =>
    `<tr><td><b>${esc(h.customer)}</b></td><td>${esc((h.products || []).join(", "))}<div class="sub">${esc((h.plants || []).join(", "))}</div></td><td>${esc(day(h.first_due))}</td><td>${money(h.value)}<div class="sub">${h.orders} order${h.orders === 1 ? "" : "s"}</div></td></tr>`).join("");
  const protects = cust
    ? `<table><thead><tr><th>Customer</th><th>Products · plants</th><th>First order due</th><th>Open value</th></tr></thead><tbody>${cust}</tbody></table>
       <p class="sub">Open orders due after the parts run out, each counted once: an upper bound on what this decision protects.</p>`
    : "";

  const options = [
    fix.title ? `<tr class="rec"><td><b>${esc(fix.title)}</b> <span class="tag">Recommended</span>${fix.risk ? `<div class="sub">${esc(fix.risk)}</div>` : ""}</td><td>${money(fix.cost)}${fix.cost_note ? `<div class="sub">${esc(fix.cost_note)}</div>` : ""}</td><td>Covers the gap</td></tr>` : "",
    alt?.title ? `<tr><td><b>${esc(alt.title)}</b></td><td>${money(alt.cost)}</td><td>${alt.line_down_days != null ? `Still about ${Math.round(alt.line_down_days)} line-days down` : "Covers part of the gap"}</td></tr>` : "",
    g.runs_short ? `<tr><td><b>Do nothing</b></td><td>$0</td><td>${lk ? `Likely ${money(lk.revenue_at_risk)} at risk` : `Up to ${money(g.revenue_at_risk)} at risk`}</td></tr>` : "",
  ].join("");

  const why = g.signal?.name
    ? `<p>${esc(g.detail || "")}${g.detail ? ". " : ""}Latest sign: ${esc(g.signal.name)}${g.signal.source ? ` (${esc(g.signal.source)}` : ""}${g.signal.date ? `, ${esc(day(g.signal.date))}` : ""}${g.signal.source ? ")" : ""}.</p>`
    : p(esc(g.detail));
  const sure = c ? `<p><b>${esc(LEVEL[c.level] || c.level)} confidence.</b> ${esc((c.reasons || []).join("; "))}${c.stock_date ? `; stock as of ${esc(day(c.stock_date))}` : ""}.</p>` : "";
  const rec = g.recurring ? `<p><b>Recurring:</b> ${esc(g.recurring.parts.join(", "))} has run short in ${g.recurring.episodes} separate episodes since ${esc(day(g.recurring.since))}. A one-off buy will not fix it.</p>` : "";

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Case for approval: ${esc(title)}</title>
<style>
  @page { size: letter; margin: 0.6in; }
  body { font-family: -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; color: #111; font-size: 10.5pt; line-height: 1.45; max-width: 7.3in; margin: 0 auto; }
  .brand { font-size: 9pt; letter-spacing: .12em; text-transform: uppercase; color: #3f6212; font-weight: 700; }
  h1 { font-size: 17pt; line-height: 1.25; margin: 6px 0 4px; }
  .meta { color: #555; font-size: 9pt; margin-bottom: 8px; }
  .ask { background: #f3f9e6; border: 1px solid #c7e29a; border-radius: 6px; padding: 8px 10px; margin: 8px 0 4px; }
  h2 { font-size: 9pt; letter-spacing: .08em; text-transform: uppercase; color: #555; margin: 14px 0 4px; border-bottom: 1px solid #ddd; padding-bottom: 3px; }
  p { margin: 0 0 6px; } ul { margin: 0; padding-left: 18px; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  th { text-align: left; font-size: 8pt; text-transform: uppercase; color: #555; border-bottom: 1px solid #bbb; padding: 4px 6px; }
  td { vertical-align: top; border-bottom: 1px solid #e5e5e5; padding: 5px 6px; }
  tr.rec td { background: #f3f9e6; }
  .tag { font-size: 7.5pt; font-weight: 700; background: #65a30d; color: #fff; border-radius: 8px; padding: 1px 6px; }
  .sub { color: #555; font-size: 8.5pt; }
  .sign { margin-top: 16px; display: flex; gap: 24px; font-size: 9pt; color: #333; }
  .sign div { flex: 1; border-top: 1px solid #999; padding-top: 3px; }
  .foot { margin-top: 14px; font-size: 8pt; color: #777; }
</style></head><body>
<div class="brand">FOR-C · Case for approval</div>
<h1>${esc(title)}</h1>
<div class="meta">Parts: ${esc((g.parts || []).join(", "))}${(g.suppliers || []).length ? ` · Suppliers: ${esc(g.suppliers.join(", "))}` : ""} · Prepared ${esc(day(today))}</div>
<div class="ask">${ask}</div>
${sec("The risk", risk ? `<ul>${risk}</ul>` : "")}
${sec("Who it protects", protects)}
${sec("Options", options ? `<table><thead><tr><th>Option</th><th>Estimated cost</th><th>Effect</th></tr></thead><tbody>${options}</tbody></table>` : "")}
${sec("Why now", why + rec)}
${sec("How sure", sure)}
<div class="sign"><div>Requested by</div><div>Approved by</div><div>Reference in your system</div></div>
<div class="foot">Figures from FOR-C's model of your network, stock as of ${esc(day(c?.stock_date || today))}. Costs are estimates; confirm prices with the supplier or broker before ordering.</div>
<script>window.onload = function () { setTimeout(function () { window.print(); }, 250); };</script>
</body></html>`;
}

/** Opens the window first (so the browser does not block it), then fills it once the customers are in. */
export function printCase(g, loadHits, today = new Date().toISOString().slice(0, 10)) {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.write("<p style=\"font-family:sans-serif\">Preparing the case...</p>");
  Promise.resolve(loadHits ? loadHits() : null).catch(() => null).then((hits) => {
    w.document.open();
    w.document.write(caseHtml(g, hits, today));
    w.document.close();
  });
  return true;
}
