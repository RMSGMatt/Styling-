/**
 * Pieces of the combined Today layout (Dec 24, 2026), behind the account's today_command switch.
 *   Feed       one list of what is happening near the network: the incident watcher's log (GET /api/watch) and the
 *              live incidents already on Today, each marked Act when it touches a decision's parts or suppliers
 *   BriefRows  finished briefs that suggest an action but have no decision row of their own (commodity triggers and
 *              scenario briefs), so they sit with the decisions instead of in a tab at the bottom
 * Read-only: Act opens the decision; a brief opens in the existing brief view, where it is accepted or dismissed.
 */
import React, { useEffect, useState } from "react";
import { fetchWatch, LEVEL_LABEL, shortDate } from "../watch/watchApi";
import { useBriefs, currentBriefs } from "../briefs/briefStore";

const LIME = "#9FD63A";
const TEXT = "#E2E8F0";
const MUTED = "#94A3B8";
const DIM = "#7F8FA4";
const AMBER = "#F5C451";
const CARD = { background: "#111B21", border: "1px solid #1f3a2e", borderRadius: 14 };
const LEVEL_COLOR = { direct: "#F59E8B", supplier: "#F4A742", commodity: MUTED };
const day = (iso) => {
  if (!iso) return "";
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
};

// The decision an item touches: one whose parts or suppliers the item names.
function decisionFor(text, decisions) {
  const t = String(text || "").toUpperCase();
  if (!t) return null;
  return (decisions || []).find((g) => [...(g.parts || []), ...(g.suppliers || [])].some((n) => n && t.includes(String(n).toUpperCase()))) || null;
}

export function Feed({ incidents, decisions, onAct }) {
  const [entries, setEntries] = useState(null);
  const [tab, setTab] = useState("you");
  const [picked, setPicked] = useState(false);     // the buyer chose a filter; until then, open on the first one with items
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    fetchWatch().then((e) => live && setEntries(e)).catch(() => live && setEntries([]));
    return () => { live = false; };
  }, []);
  const inc = incidents || {};
  const items = [];
  for (const x of inc.touches_you || []) items.push({ key: `i-${x.name}`, group: "you", label: "Touches you", title: x.name, sub: `near ${x.near || "your site"}`, date: x.start, source: x.source, color: LEVEL_COLOR.direct, match: decisionFor(`${x.name} ${x.near}`, decisions) || (decisions || []).find((g) => (g.suppliers || []).includes(x.near)) });
  for (const x of inc.near_suppliers || []) items.push({ key: `i-${x.name}`, group: "suppliers", label: "Near your supplier", title: x.name, sub: `near ${x.near}`, date: x.start, source: x.source, color: LEVEL_COLOR.supplier, match: (decisions || []).find((g) => (g.suppliers || []).includes(x.near)) || null });
  for (const e of entries || []) {
    const group = e.level === "direct" ? "you" : e.level === "supplier" ? "suppliers" : "commodities";
    items.push({ key: `w-${e.id}`, group, label: LEVEL_LABEL[e.level] || e.level, title: e.title, link: e.link, sub: e.why, date: e.event_date || e.created_at, source: e.source,
                 color: LEVEL_COLOR[e.level] || MUTED, match: decisionFor(`${e.title} ${e.why} ${JSON.stringify(e.judge || {})}`, decisions) });
  }
  items.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  const counts = { you: 0, suppliers: 0, commodities: 0 };
  for (const it of items) counts[it.group] += 1;
  const firstFull = ["you", "suppliers", "commodities"].find((k) => counts[k] > 0);
  useEffect(() => { if (!picked && firstFull && counts[tab] === 0) setTab(firstFull); }, [picked, firstFull, counts.you, counts.suppliers, counts.commodities]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = items.filter((it) => it.group === tab);
  const list = all ? shown : shown.slice(0, 5);
  const TABS = [["you", "Touches you"], ["suppliers", "Your suppliers"], ["commodities", "Your commodities"]];
  return (
    <section style={{ ...CARD, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }} aria-label="What's happening near you">
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0, fontSize: 16, color: "#FFFFFF" }}>What's happening near you</h3>
        <span style={{ fontSize: 12, color: DIM }}>watch log and live incidents{entries === null ? " · loading the watch log…" : ""}</span>
      </div>
      <div role="group" aria-label="Filter" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => { setTab(k); setAll(false); setPicked(true); }}
                  style={{ padding: "4px 11px", borderRadius: 999, fontSize: 12.5, cursor: "pointer", fontWeight: tab === k ? 700 : 500,
                           background: tab === k ? LIME : "transparent", color: tab === k ? "#0B1418" : TEXT, border: `1px solid ${tab === k ? LIME : "#2B3D45"}` }}>
            {label} ({counts[k]})
          </button>
        ))}
      </div>
      {/* Quiet is an answer too (Dec 25, 2026): say nothing touches you, and how much is going on elsewhere. */}
      {counts.you === 0 && counts.suppliers === 0 ? (
        <div style={{ fontSize: 13, color: TEXT }}>
          Nothing near your sites or suppliers right now
          {(inc.counts || {}).elsewhere ? <>; <b>{inc.counts.elsewhere}</b> incident{inc.counts.elsewhere === 1 ? "" : "s"} elsewhere, on the map.</> : "."}
          <span style={{ color: DIM }}> Headlines that name a site or supplier show here once reviewed.</span>
        </div>
      ) : null}
      {!list.length ? <div style={{ fontSize: 13, color: MUTED }}>Nothing in this group right now.</div> : (
        <div style={{ display: "grid", gap: 8 }}>
          {list.map((it) => (
            <div key={it.key} style={{ background: "#0B1419", border: "1px solid #1c2c33", borderRadius: 10, padding: "9px 11px" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: it.color, textTransform: "uppercase", letterSpacing: 0.4 }}>{it.label}</span>
                {it.link ? <a href={it.link} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13.5, color: TEXT, fontWeight: 600, textDecoration: "none" }}>{it.title}</a>
                         : <span style={{ fontSize: 13.5, color: TEXT, fontWeight: 600 }}>{it.title}</span>}
                <span style={{ marginLeft: "auto", fontSize: 11.5, color: DIM }}>{[it.source, day(it.date) || shortDate(it.date)].filter(Boolean).join(" · ")}</span>
              </div>
              {it.sub ? <div style={{ fontSize: 12.5, color: MUTED, marginTop: 3 }}>{it.sub}</div> : null}
              <div style={{ marginTop: 5, fontSize: 12.5 }}>
                {it.match ? (
                  <button type="button" onClick={() => onAct?.(it.match.id)}
                          style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, border: `1px solid ${LIME}`, borderRadius: 6, padding: "1px 8px" }}>
                    Act · {it.match.name || it.match.title}
                  </button>
                ) : <span style={{ color: DIM }}>No decision yet · watching</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {shown.length > 5 ? (
        <button type="button" onClick={() => setAll(!all)} style={{ all: "unset", cursor: "pointer", color: LIME, fontSize: 12.5, textDecoration: "underline" }}>
          {all ? "Show fewer" : `Show all ${shown.length}`}
        </button>
      ) : null}
    </section>
  );
}

const needsDecision = (b) => b.status === "done" && !b.decision && !b.other_network && (b.outcome === "action" || b.outcome === "no_payback");

// The decision row a brief is about: its chain, the parts it names, or a row's name or part in its text (Dec 24, 2026).
export function rowFor(b, decisions) {
  const t = b.trigger || {};
  const p = t.params || {};
  const byChain = (decisions || []).find((g) => g.id && g.id === p.chain);
  if (byChain) return byChain;
  const skus = new Set((p.skus || []).map((x) => String(x).toUpperCase()));
  const bySku = (decisions || []).find((g) => (g.parts || []).some((x) => skus.has(String(x).toUpperCase())));
  if (bySku) return bySku;
  const text = ` ${String(b.headline || "")} ${String(t.label || "")} `.toUpperCase();
  return (decisions || []).find((g) => [g.name, ...(g.parts || [])].some((n) => n && new RegExp(`[^A-Z0-9_]${String(n).toUpperCase().replace(/[^A-Z0-9_]/g, "")}[^A-Z0-9_]`).test(text))) || null;
}

export function BriefRows({ decisions, inProgress = [], onOpenBrief }) {
  const { briefs } = useBriefs();
  // Briefs a row already shows (its Early Warning brief) are left out; the others stay, marked with the row they concern.
  const rows = currentBriefs(briefs || []).filter((b) => needsDecision(b) && !(((b.trigger || {}).scenario === "chain_act") && rowFor(b, decisions)))
    .map((b) => ({ ...b, _row: rowFor(b, decisions) }));
  if (!rows.length) return null;
  return (
    <section style={{ ...CARD, padding: "12px 14px", display: "flex", flexDirection: "column", gap: 8, borderColor: "#3A3460" }} aria-label="Briefs that suggest an action">
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <h4 style={{ margin: 0, fontSize: 14.5, color: "#FFFFFF" }}>Briefs that suggest an action ({rows.length})</h4>
        <span style={{ fontSize: 12, color: DIM }}>scenario simulations · open one to accept or dismiss it</span>
      </div>
      {rows.slice(0, 4).map((b) => (
        <div key={b.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", background: "#0B1419", border: "1px solid #1c2c33", borderRadius: 10, padding: "9px 11px" }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: "#0B1418", background: AMBER, borderRadius: 6, padding: "1px 7px" }}>Suggests action</span>
          <div style={{ flex: "1 1 320px", minWidth: 0 }}>
            <div style={{ fontSize: 13.5, color: TEXT }}>{b.headline || "Brief ready"}</div>
            <div style={{ fontSize: 12, color: DIM }}>{[(b.trigger || {}).label || String((b.trigger || {}).scenario || "").replace(/_/g, " "), day(b.created_at)].filter(Boolean).join(" · ")}</div>
            {!b._row && rowFor(b, inProgress) ? <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>About {rowFor(b, inProgress).title}, which is in progress (under Activity).</div> : null}
            {b._row ? <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>About the {b._row.name || b._row.title} row above. A scenario test, so its dates and dollars differ: the row uses today's stock, orders and quotes.</div> : null}
          </div>
          <button type="button" onClick={() => onOpenBrief?.(b.id)}
                  style={{ padding: "5px 12px", borderRadius: 8, background: LIME, color: "#0B1418", fontWeight: 700, border: "none", cursor: "pointer", fontSize: 12.5 }}>
            Open brief
          </button>
        </div>
      ))}
    </section>
  );
}


// A brief accepted in the last two weeks about this decision (Dec 25, 2026): accepting records the choice, so the
// decision's panel says it was made and which response, until the buyer acts on it.
export function AcceptedBriefNote({ g, onOpenBrief }) {
  const { briefs } = useBriefs();
  const cutoff = Date.now() - 14 * 864e5;
  const b = (briefs || []).filter((x) => x.decision && x.decision.decision === "accepted" && new Date(x.decision.at).getTime() >= cutoff
    && rowFor(x, [g])).sort((a, c) => String(c.decision.at).localeCompare(String(a.decision.at)))[0];
  if (!b) return null;
  const opt = (b.options || []).find((o) => o.key === b.decision.option);
  const when = new Date(b.decision.at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return (
    <div style={{ background: "rgba(159,214,58,.06)", border: "1px solid rgba(159,214,58,.35)", borderRadius: 12, padding: "10px 14px", fontSize: 13, color: "#E2E8F0" }}>
      <b style={{ color: "#9FD63A" }}>Brief accepted {when}</b>{opt ? `: ${opt.title}` : ""}{b.decision.by ? ` (${b.decision.by})` : ""}.{" "}
      <span style={{ color: "#94A3B8" }}>{(b.trigger || {}).label || "Scenario brief"}. Act on this below to send the drafts and track it.</span>
      {onOpenBrief ? <> <button type="button" onClick={() => onOpenBrief(b.id)} style={{ all: "unset", cursor: "pointer", color: "#9FD63A", textDecoration: "underline" }}>Open brief</button></> : null}
    </div>
  );
}
