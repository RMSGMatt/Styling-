/**
 * Today (Dec 22, 2026): the buyer's first screen. One row per decision (a chain at Act, or parts whose cover is shorter
 * than lead time), with when it runs short, what waiting costs, the cheapest fix that closes the gap and the order-by
 * date; then the map, live incidents sorted by how close they are, the network and its health.
 *
 * Additive: shown only when the account's Today switch is on (GET /api/today answers "off" otherwise). Every number
 * comes from /api/today, which uses the same functions as Early Warning and Parts at risk. The map and the network strip
 * are the Dashboard's own components, passed in by the Control Tower.
 */
import React, { useEffect, useState } from "react";
import { getApiBase } from "../../../config/apiBase";
import { ActPanel, InProgress, Closed } from "./ActPanel";
import SidePanel from "./SidePanel";
import { WhoItHits, LiveQuotes, NearSuppliers, HowSure, KeepsComingBack, ActOrWait } from "./PanelSections";
import { setReturn, getReturn, clearReturn } from "./returnToRow";
import TeamView, { readLanding } from "./TeamView";
import { Feed, BriefRows, AcceptedBriefNote, rowFor } from "./CommandParts";
import SupplierView from "./SupplierView";
import SupplyBase from "./SupplyBase";
import { printCase } from "./casePrint";
import { printWeekly } from "./weeklyPrint";
import BriefCostSettings from "../briefs/BriefCostSettings";

const LIME = "#9FD63A";
const TEXT = "#E2E8F0";
const MUTED = "#94A3B8";
const DIM = "#7F8FA4";   // was #64748B (3.4:1); 4.9:1 or better on every Today background (Dec 23, 2026)
const RED = "#F59E8B";
const AMBER = "#F5C451";
const CARD = { background: "#111B21", border: "1px solid #1f3a2e", borderRadius: 14 };
const token = () => localStorage.getItem("token") || localStorage.getItem("access_token") || "";

const money = (v) => (v == null ? null : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`);
// A date more than six months back carries its year, so "since Jan 14" never reads as a future date (Dec 30, 2026).
const sinceDay = (iso) => {
  if (!iso) return "";
  const d = new Date(String(iso).slice(0, 10) + "T00:00:00");
  if (isNaN(d)) return String(iso);
  return (Date.now() - d.getTime()) / 864e5 > 180 ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : day(iso);
};
const day = (iso) => {
  if (!iso) return null;
  // A timestamp is the viewer's own date, as In progress shows it (Dec 30, 2026): an evening send read as the next day in UTC.
  if (String(iso).length > 10) { const t = new Date(iso); if (!Number.isNaN(t.getTime())) return t.toLocaleDateString("en-US", { month: "short", day: "numeric" }); }
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};
const inDays = (iso) => {
  if (!iso) return null;
  const t = new Date(); const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86400000);
};
const whenText = (iso) => {
  const n = inDays(iso);
  if (n == null) return "";
  return n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
};

// The Today headline (decisions, late count) for another page, fetched only while `enabled` (Dec 23, 2026).
export function useTodayHeadline(enabled) {
  const [h, setH] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    fetch(`${getApiBase()}/api/today`, { headers: { Authorization: `Bearer ${token()}` } })
      .then((r) => r.json()).then((b) => { if (live && b?.status === "ok") setH(b.headline || null); }).catch(() => {});
    return () => { live = false; };
  }, [enabled]);
  return h;
}

// The in-app digest (Dec 23, 2026; in-app only, no email): open decisions, how many are late or overdue and what is new,
// read from the account's saved Today result, so the sidebar badge costs no rebuild. Refreshed every 10 minutes.
export function useTodayDigest(enabled) {
  const [d, setD] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    const load = () => fetch(`${getApiBase()}/api/today?cached=1`, { headers: { Authorization: `Bearer ${token()}` } })
      .then((r) => r.json()).then((b) => {
        if (!live || b?.status !== "ok") return;
        const h = b.headline || {};
        const s = b.since || {};
        setD({ decisions: h.decisions || 0, late: h.passed || 0, overdue: h.overdue || 0, inProgress: h.in_progress || 0,
               fresh: (s.new || []).length, closed: (s.closed || []).length, from: s.from || null });
      }).catch(() => {});
    load();
    const t = setInterval(load, 600000);
    return () => { live = false; clearInterval(t); };
  }, [enabled]);
  return d;
}

export function useTodayEnabled() {
  return useTodayCheck().on;
}

// Whether Today is on for this account, and whether its team lens is (Dec 24, 2026: the team flag decides whether a
// saved landing choice applies).
export function useTodayCheck() {
  const [st, setSt] = useState({ on: false, team: false });
  useEffect(() => {
    let live = true;
    fetch(`${getApiBase()}/api/today?check=1`, { headers: { Authorization: `Bearer ${token()}` } })
      .then((r) => r.json()).then((b) => { if (live) setSt({ on: b?.status === "on", team: !!b?.team }); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return st;
}

function Stat({ label, value, color, sub, onClick, title }) {
  const body = (
    <>
      <div style={{ fontSize: 12, color: MUTED }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 700, color }}>{value}</div>
      {sub ? <div style={{ fontSize: 12, color: DIM }}>{sub}</div> : null}
    </>
  );
  // A tile that leads somewhere is a button (Dec 24, 2026: In progress opens the Activity tab).
  return onClick
    ? <button type="button" onClick={onClick} title={title} style={{ ...CARD, padding: "12px 18px", minWidth: 150, textAlign: "left", cursor: "pointer", font: "inherit" }}>{body}</button>
    : <div style={{ ...CARD, padding: "12px 18px", minWidth: 150 }}>{body}</div>;
}

// Opens a combined-layout tab from elsewhere on the page and brings it into view.
const openCmdTab = (key) => { try { window.dispatchEvent(new CustomEvent("forc:cmdtab", { detail: key })); } catch { /* old browser */ } };

// Why a revenue figure is an upper bound, by the basis Early Warning used for it (Dec 22, 2026).
const BASIS_TEXT = {
  bom: "Upper bound: every finished good that uses a short part loses its full daily revenue for each day it would be down, once the finished goods on the shelf have shipped. Allocation, substitutes and catch-up production usually make the real loss smaller.",
};
// An explanation that keyboard and touch users can open too, not only a mouse hover (Dec 23, 2026).
function Tip({ text, label = "ⓘ" }) {
  const [open, setOpen] = useState(false);
  return (
    <span style={{ position: "relative", display: "inline-block" }}>
      <button type="button" aria-label="Explain" aria-expanded={open} title={text} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
              style={{ all: "unset", cursor: "help", color: DIM, fontWeight: 400, padding: "0 2px" }}>{label}</button>
      {open ? (
        <span role="note" style={{ position: "absolute", zIndex: 20, left: 0, top: "1.6em", width: 280, background: "#0D181D", border: "1px solid #2B3D45",
                                   borderRadius: 8, padding: "8px 10px", fontSize: 12, fontWeight: 400, lineHeight: 1.45, color: TEXT, whiteSpace: "normal",
                                   textTransform: "none", letterSpacing: 0, textAlign: "left" }}>{text}</span>
      ) : null}
    </span>
  );
}

const likelyText = (share) =>
  `Likely: assumes suppliers on allocation keep shipping ${Math.round(share * 100)}% of your usual volume, so you are short ${Math.round((1 - share) * 100)}% of the time the upper bound counts. The upper bound assumes nothing arrives at all for the whole stretch, not even your open POs. Change the share under Stress tests, Cost settings (Allocation share %).`;
const basisText = (b) => BASIS_TEXT[b] || "Upper bound from Early Warning's model: daily revenue of the affected products times the days they would be down.";

// Plain words for the row (Dec 23, 2026): what runs short and when, not the product's stage names.
const rowTitle = (g) => (g.kind === "chain" && g.name ? `${g.name} shortage${g.runs_short ? ` from ${day(g.runs_short)}` : ""}` : g.title);
const lateDays = (iso) => { const n = inDays(iso); return n != null && n < 0 ? -n : 0; };
const lateText = (iso) => { const n = lateDays(iso); return `${n} day${n === 1 ? "" : "s"} late`; };
// Options price days down added across plants; the row shows the worst single plant. Named so the two never read as one.
const PLANT_DAYS_TIP = "Days down added up across every plant short of the part. The row above shows the worst single plant.";
const STRETCH_SOURCE = { quotes: "live quotes", mixed: "partly live quotes", override: "your setting", default: "default assumption" };
// The chain's Early Warning stage, named as a stage (Dec 31, 2026): "Urgent" beside "Low confidence" read as a
// contradiction; the stage is about the market, confidence about this row's own figures.
const STAGE_WORD = { act: ["Market: Act", "The commodity chain is at Early Warning stage Act: confirmed by several kinds of signal. Confidence on the left is about this row's own figures."], warning: ["Market: Warning", "The commodity chain is at Early Warning stage Warning: signals are building. Confidence on the left is about this row's own figures."] };

// Words that tie a headline to a part category (Dec 23, 2026). Countries and gateways come from the account's network.
const CATEGORY_WORDS = {
  mcu: ["mcu", "microcontroller", "chip", "semiconductor", "foundry", "wafer"],
  mem: ["dram", "memory", "nand", "hbm", "micron", "sk hynix"],
  pwr: ["power semiconductor", "mosfet", "igbt", "silicon carbide", "sic ", "gan ", "power chip"],
  pcb: ["pcb", "circuit board", "substrate", "abf", "copper clad", "laminate"],
};
function relevantHeadlines(headlines, rel) {
  if (!rel) return headlines;
  const words = [
    ...(rel.countries || []).flatMap((c) => [c, ...(c === "South Korea" ? ["Korea", "Korean"] : []), ...(c === "Taiwan" ? ["Taiwanese", "TSMC"] : []), ...(c === "Japan" ? ["Japanese"] : [])]),
    ...(rel.places || []).flatMap((p) => String(p).split(/\s*\/\s*/)),
    ...(rel.categories || []).flatMap((c) => CATEGORY_WORDS[c] || []),
  ].map((w) => String(w).toLowerCase()).filter((w) => w.length > 2);
  return headlines.filter((x) => { const t = ` ${String(x.title || "").toLowerCase()} `; return words.some((w) => t.includes(w)); });
}

// One plain paragraph from the decisions themselves, so the first thing read is the plan (Dec 23, 2026).
function decisionRead(groups) {
  const out = [];
  const chains = groups.filter((g) => g.kind === "chain");
  const late = chains.filter((g) => g.order_by_passed);
  const join = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
  if (late.length) {
    const dates = [...new Set(late.map((g) => day(g.runs_short)))];
    const fixes = late.map((g) => (g.best_fix?.cost != null ? money(g.best_fix.cost) : null)).filter(Boolean);
    const fixTitle = [...new Set(late.map((g) => (g.best_fix?.title || "").toLowerCase()))];
    // Say what the best fix still does (Dec 30, 2026): when it leaves days down, the plan no longer claims it closes the gap.
    const down = late.reduce((t, g) => t + (Number(g.best_fix?.line_down_days) || 0), 0);
    const fixName = fixTitle.length === 1 && fixTitle[0] ? `a ${fixTitle[0]}` : "the best fix";
    out.push(`${join(late.map((g) => g.name || g.title))} run${late.length === 1 ? "s" : ""} short ${dates.length === 1 ? `on ${dates[0]}` : `from ${dates[0]}`} and the order-by date has passed: `
      + (down > 0
        ? `nothing closes the gap now; ${fixName} placed today${fixes.length ? ` (${join(fixes)})` : ""} still leaves about ${Math.round(down)} plant-days down.`
        : `${fixName} still closes the gap${fixes.length ? ` (${join(fixes)})` : ""} if placed today.`));
  }
  for (const g of chains.filter((x) => !x.order_by_passed)) {
    const by = inDays(g.order_by) != null && inDays(g.order_by) <= 1 ? whenText(g.order_by) : `by ${day(g.order_by)}`;   // "today" reads at a glance (Dec 24, 2026)
    out.push(`${g.name || g.title} runs short on ${day(g.runs_short)}; ${(g.best_fix?.title || "act").toLowerCase()} ${by}${g.best_fix?.cost != null ? ` (${money(g.best_fix.cost)})` : ""}.`);
  }
  const own = groups.find((g) => g.kind === "own_plan");
  if (own) {
    const n = own.parts.length, s = n === 1 ? "" : "s";
    const fixKey = own.best_fix?.key;
    const how = fixKey === "spot" ? "a broker buy covers most of the gap, then order to restart normal supply"
      : fixKey === "expedite" ? "expedite the late POs, then order to restart normal supply"
      : own.order_by_passed ? "expedite now" : `order by ${day(own.order_by)}`;
    out.push(`${n} part${s} run${n === 1 ? "s" : ""} out before a normal order can arrive, ${own.lead_part} first on ${day(own.runs_short)}: ${how}.`);
  }
  for (const g of groups.filter((x) => x.kind === "incident")) out.push(`${g.title}: confirm the impact with ${g.suppliers.join(", ") || "the supplier"} today.`);
  return out.join(" ");
}

const fmtDays = (v) => (v == null ? "n/a" : `${Math.round(v)} day${Math.round(v) === 1 ? "" : "s"}`);
const STATE_COLOR = { surge: RED, tightening: AMBER, easing: LIME, stable: MUTED, none: MUTED };

function MiniTable({ cols, rows }) {
  const th = { textAlign: "left", fontSize: 11, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: DIM, padding: "6px 10px", borderBottom: "1px solid #22323A" };
  const td = { padding: "8px 10px", borderBottom: "1px solid #18262C", fontSize: 13, color: TEXT, verticalAlign: "top" };
  return (
    <div style={{ overflowX: "auto", maxWidth: "100%" }}>
    <table style={{ width: "100%", borderCollapse: "collapse" }}>
      <thead><tr>{cols.map((c) => <th key={c[0]} scope="col" style={{ ...th, textAlign: c[2] || "left" }}>{c[1]}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} style={r._style}>{cols.map((c) => <td key={c[0]} style={{ ...td, textAlign: c[2] || "left" }}>{r[c[0]]}</td>)}</tr>)}</tbody>
    </table>
    </div>
  );
}

// The options' assumptions in words, not keys (Dec 22, 2026).
function assumptionText(a, st = null) {
  if (!a || typeof a !== "object") return "";
  const n = (v) => (Number.isInteger(Number(v)) ? Number(v) : Number(v).toFixed(1));
  const bits = [];
  // The part that drives the row, with its quote, the same words as How sure (Dec 24, 2026).
  // Two different lead times, named as such (Dec 27, 2026): the distributors' listing for a new order, your POs' own.
  if (st?.sku && st.quoted_weeks != null) bits.push(`new orders take ${n(st.weeks)} weeks longer (${st.sku}: distributor listing ${n(st.quoted_weeks)} weeks against your POs ${n(st.usual_weeks)} weeks)`);
  else if (a.stretch_weeks != null) bits.push(`new orders take ${n(a.stretch_weeks)} weeks longer${a.stretch_source === "quotes" ? " (from distributor listings)" : ""}`);
  if (a.open_pos_counted) bits.push("open POs land as promised");
  if (a.starts_in_days) bits.push(`starting in ${n(a.starts_in_days)} days`);
  if (a.spot_multiple != null) bits.push(`broker price ${n(a.spot_multiple)}x normal`);
  if (a.premium_pct != null) bits.push(`${n(a.premium_pct)}% premium to reserve capacity`);
  if (a.carry_pct != null) bits.push(`${n(a.carry_pct)}% a year to carry extra stock`);
  return bits.join(", ");
}

// What a row opens to (Dec 22, 2026): why, where it runs short, and every option with the last date it still works.
// part: "options" (the decision), "evidence" (why urgent, where it runs short), or both. The side panel shows the
// options right under How sure and the evidence last (Dec 24, 2026).
function Drill({ g, part = null }) {
  const d = g.drill || {};
  const h3 = { margin: "0 0 8px", fontSize: 12, fontWeight: 700, letterSpacing: ".05em", textTransform: "uppercase", color: MUTED };
  if (g.kind !== "chain") {
    if (part === "evidence") return null;
    return (
      <div>
        <h4 style={h3}>{g.kind === "own_plan" ? "Each part: order by its own date" : "Parts behind this incident"}</h4>
        <MiniTable cols={[["sku", "Part"], ["cover", "Cover with open POs"], ["lead", "Lead time"], ["out", "Runs out"], ["ob", "Order by"], ["sup", "Supplier"]]}
          rows={(d.parts || []).map((p) => ({
            sku: <b>{p.sku}</b>, cover: fmtDays(p.days_cover), lead: fmtDays(p.lead_days), out: day(p.runs_out) || "n/a",
            ob: p.order_by ? <span style={{ color: p.order_by_passed ? RED : AMBER, fontWeight: 600 }}>{p.order_by_passed ? lateText(p.order_by) : day(p.order_by)}</span> : "n/a",
            sup: p.suppliers.join(", ") || "n/a" }))} />
      </div>
    );
  }
  const evidence = (
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
        <div style={{ flex: "1 1 300px", minWidth: 0 }}>
          <h4 style={h3}>Why this is urgent</h4>
          {d.headline ? <div style={{ fontSize: 13.5, color: TEXT, marginBottom: 8 }}>{d.headline}</div> : null}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
            {(d.tiers || []).map((t) => (
              <span key={t.label} style={{ fontSize: 12, padding: "3px 9px", borderRadius: 999, border: "1px solid #2B3D45", color: STATE_COLOR[t.state] || MUTED }}>
                {t.label}: {t.state || "no reading"}{t.since ? ` since ${sinceDay(t.since)}` : ""}
              </span>
            ))}
            {d.commodity ? (
              <span style={{ fontSize: 12, padding: "3px 9px", borderRadius: 999, border: "1px solid #2B3D45", color: d.commodity.score >= 60 ? "#F4A742" : MUTED }}
                    title="Risk Intelligence's commodity score, from prices, policy and demand">
                Risk Intelligence: {d.commodity.label} {d.commodity.score} ({d.commodity.level})
              </span>
            ) : null}
          </div>
          {d.window ? <div style={{ fontSize: 12.5, color: MUTED }}>{d.window}</div> : null}
          {d.commodity && d.commodity.note ? <div style={{ fontSize: 12.5, color: d.commodity.agrees === false ? "#F4A742" : DIM, marginTop: 4 }}>{d.commodity.note}</div> : null}
        </div>
        <div style={{ flex: "1.4 1 380px", minWidth: 0 }}>
          <h4 style={h3}>Where it runs short</h4>
          {/* 3. These days assume nothing arrives; the row shows the likely case (Dec 24, 2026). */}
          <div style={{ fontSize: 12, color: DIM, marginBottom: 6 }}>
            Measured against the lead-time stretch: days down with your open POs landing as promised and nothing new arriving for the stretch. Today's distributor quotes check a fresh order at the full quoted lead time.{g.likely?.worst_days_down != null ? ` Likely case: about ${Math.round(g.likely.worst_days_down)} days down at the worst plant, because suppliers on allocation usually keep shipping part of your volume.` : ""}
          </div>
          <MiniTable cols={[["facility", "Plant"], ["sku", "Part"], ["cover", "Cover", "right"], ["short", "Runs short"], ["down", "Days down", "right"]]}
            rows={(d.plants || []).map((p) => ({ facility: p.facility, sku: p.sku, cover: fmtDays(p.days_cover),
              short: p.runs_short ? <span style={{ color: RED }}>{day(p.runs_short)}</span> : "covered",
              down: p.short_days ? Math.round(p.short_days) : "0" }))} />
        </div>
      </div>
  );
  const options = (
      <div>
        {/* When nothing closes the gap, say so: the best fix is then the one with the fewest days down (Dec 30, 2026). */}
        <h4 style={h3}>{(d.options || []).some((o) => o.best && (o.left || o.line_down_days) > 0)
          ? "Options (nothing closes the gap in time: best fix leaves the fewest plant-days down)"
          : "Options (best fix: the cheapest that closes the gap)"}</h4>
        <MiniTable cols={[["opt", "Option"], ["cost", "Cost"], ["left", <span>Plant-days down <Tip text={PLANT_DAYS_TIP} /></span>, "right"], ["last", "Order by"], ["risk", "Watch out for"]]}
          rows={(d.options || []).filter((o) => o.key !== "hold" || o.feasible).map((o) => ({
            _style: o.best ? { background: "rgba(159,214,58,.07)" } : null,
            opt: <div><b style={{ color: o.best ? LIME : "#FFFFFF" }}>{o.title}</b>{o.best ? <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: "#0B1418", background: LIME, borderRadius: 6, padding: "1px 6px" }}>Best fix</span> : null}
                   {o.how ? <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>{o.how}</div> : null}
                   {o.feasible === false ? <div style={{ fontSize: 12, color: RED, marginTop: 2 }}>{o.note || "Not possible in time"}</div>
                     : o.note ? <div style={{ fontSize: 12, color: AMBER, marginTop: 2 }}>{o.note}</div> : null}</div>,
            cost: <div>{o.cost != null ? money(o.cost) : "n/a"}{o.cost_note ? <div style={{ fontSize: 12, color: MUTED }}>{o.cost_note}</div> : null}</div>,
            left: o.line_down_days == null ? <span style={{ color: MUTED }}>does not change supply</span>
                : o.line_down_days ? `${Math.round(o.line_down_days)}` : <span style={{ color: LIME }}>none</span>,
            last: o.last_date ? <span style={{ color: o.passed ? RED : AMBER, fontWeight: 600 }}>{o.passed ? `${lateText(o.last_date)} (${day(o.last_date)})` : day(o.last_date)}</span>
                              : <span style={{ color: MUTED }}>no fixed date</span>,
            risk: <span style={{ fontSize: 12.5, color: MUTED }}>{o.risk || ""}</span> }))} />
        {assumptionText(d.assumptions, g.stretch) ? <div style={{ fontSize: 12, color: DIM, marginTop: 8 }}>Assumes {assumptionText(d.assumptions, g.stretch)}. Plant-days down assume nothing else arrives.</div> : null}
      </div>
  );
  if (part === "options") return options;
  if (part === "evidence") return evidence;
  return <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>{evidence}{options}</div>;
}

const addDays = (n) => { const t = new Date(); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };

async function putMark(body) {
  const r = await fetch(`${getApiBase()}/api/today/mark`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` }, body: JSON.stringify(body) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || b.status !== "ok") throw new Error(b.error || "Could not save.");
  return b;
}

// Decided (with an optional note) or snoozed; the row leaves the list until it gets worse or the date comes (Dec 22, 2026).
function RowMarker({ g, onChanged }) {
  const [mode, setMode] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const small = { fontSize: 12, fontWeight: 600, padding: "5px 9px", borderRadius: 8, cursor: "pointer", background: "transparent", border: "1px solid #2B3D45", color: MUTED, whiteSpace: "nowrap" };
  const send = async (body) => {
    setBusy(true); setMsg("");
    try { await putMark({ id: g.id, sig: g.sig, ...body }); setMode(null); onChanged?.(); }
    catch (e) { setMsg(e.message); }
    setBusy(false);
  };
  if (mode === "decided") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="What did you decide? (optional)" aria-label="Decision note"
               style={{ width: 210, fontSize: 12, padding: "6px 8px", borderRadius: 8, border: "1px solid #2B3D45", background: "#0F1C22", color: TEXT }} />
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" disabled={busy} onClick={() => send({ status: "decided", note })} style={{ ...small, color: "#0B1418", background: LIME, borderColor: LIME }}>Save</button>
          <button type="button" onClick={() => setMode(null)} style={small}>Cancel</button>
        </div>
        {msg ? <span style={{ fontSize: 11, color: RED }}>{msg}</span> : null}
      </div>
    );
  }
  if (mode === "snooze") {
    return (
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
        {[[3, "3 days"], [7, "1 week"], [14, "2 weeks"]].map(([n, l]) => (
          <button key={n} type="button" disabled={busy} onClick={() => send({ status: "snoozed", until: addDays(n) })} style={small}>{l}</button>
        ))}
        <button type="button" onClick={() => setMode(null)} style={small}>Cancel</button>
        {msg ? <span style={{ fontSize: 11, color: RED }}>{msg}</span> : null}
      </div>
    );
  }
  return (
    <div style={{ display: "flex", gap: 6 }}>
      <button type="button" onClick={() => setMode("decided")} style={small} title="Take it off the list. It comes back if it gets worse.">Decided ✓</button>
      <button type="button" onClick={() => setMode("snooze")} style={small} title="Hide it until a date.">Snooze</button>
    </div>
  );
}

// Decisions / Team lens (Dec 24, 2026). In the combined layout it sits in the Decide now header (Dec 28, 2026).
function LensToggle({ lens, setLens, small = false }) {
  return (
    <div role="group" aria-label="View" style={{ display: "inline-flex", alignSelf: "flex-start", border: "1px solid #2B3D45", borderRadius: 10, overflow: "hidden" }}>
      {[["decisions", "Decisions"], ["team", "Team"]].map(([v, label]) => (
        <button key={v} type="button" aria-pressed={lens === v} onClick={() => setLens(v)}
                style={{ padding: small ? "6px 12px" : "8px 16px", border: "none", cursor: "pointer", fontSize: small ? 12.5 : 13.5, fontWeight: lens === v ? 700 : 500,
                         background: lens === v ? LIME : "transparent", color: lens === v ? "#0B1418" : MUTED }}>
          {label}
        </button>
      ))}
    </div>
  );
}

function SinceStrip({ since, overdue = [] }) {
  if (!since && !overdue.length) return null;
  since = since || { new: [], passed: [], earlier: [], incidents: [], resolved: [], closed: [], from: null };
  const bits = [];
  if (overdue.length) bits.push(`${overdue.length} action${overdue.length === 1 ? "" : "s"} past the expected date (${overdue.map((a) => a.title).join(", ")})`);
  if (since.new.length) bits.push(`${since.new.length} new decision${since.new.length === 1 ? "" : "s"} (${since.new.map((x) => x.title).join(", ")})`);
  const nm = (t) => String(t || "").replace(/ chain at \w+$/, "");
  for (const x of since.passed) bits.push(`${nm(x.title)}: now late`);
  for (const x of since.earlier) bits.push(`${nm(x.title)}: order-by moved up to ${day(x.to)}`);
  if (since.incidents.length) bits.push(`${since.incidents.length} new incident${since.incidents.length === 1 ? "" : "s"} near you (${since.incidents.slice(0, 2).join("; ")}${since.incidents.length > 2 ? "…" : ""})`);
  for (const x of since.closed || []) bits.push(`${x.title}: ${x.by === "data" ? "covered, confirmed by your data" : "marked done"}`);
  if (since.resolved.length) bits.push(`${since.resolved.length} off the list (${since.resolved.map((x) => x.title).join(", ")})`);
  if (!bits.length) return null;   // "no change" now sits in the subtitle line (Dec 28, 2026)
  return (
    <div style={{ ...CARD, padding: "10px 16px", fontSize: 13.5, color: TEXT, borderColor: "#3A4A2A" }}>
      <b style={{ color: LIME }}>{since.from ? `Since ${day(since.from)}:` : "Today:"}</b>{" "}
      {bits.length ? bits.join(" · ") : <span style={{ color: MUTED }}>no change.</span>}
    </div>
  );
}

// Better or worse than about a week ago (Dec 24, 2026). Before there is a week of history, the market direction from
// the row's signal tiers stands in, labelled as such.
function TrendChip({ t }) {
  if (!t) return null;
  const C = { worse: [RED, "\u2191 Worse"], better: [LIME, "\u2193 Better"], steady: [MUTED, "Steady"], new: [AMBER, "New"] }[t.dir];
  if (!C) return null;
  const label = t.market ? (t.dir === "worse" ? "\u2191 Market tightening" : t.dir === "better" ? "\u2193 Market easing" : "Market steady") : C[1];
  const bits = [];
  if (t.market) bits.push(`${t.tiers_up || 0} signal type${t.tiers_up === 1 ? "" : "s"} tightening, ${t.tiers_down || 0} easing. Your own trend shows after a week of history.`);
  else if (t.dir === "new") bits.push(`Not on the list on ${day(t.since)}.`);
  else {
    if (t.runs_short_days) bits.push(`Runs short ${Math.abs(t.runs_short_days)} days ${t.runs_short_days < 0 ? "sooner" : "later"} than on ${day(t.since)}`);
    if (t.money_change) bits.push(`money at risk ${t.money_change > 0 ? "up" : "down"} ${Math.round(Math.abs(t.money_change) * 100)}%`);
    if (!bits.length) bits.push(`About the same as on ${day(t.since)}`);
  }
  return (
    <span title={bits.join("; ")} style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: C[0], border: `1px solid ${C[0]}`, borderRadius: 6, padding: "0 6px", verticalAlign: "2px", whiteSpace: "nowrap", opacity: t.market ? 0.8 : 1 }}>
      {label}
    </span>
  );
}

function Parked({ rows, onChanged }) {
  const [open, setOpen] = useState(false);
  if (!rows?.length) return null;
  return (
    <div style={{ fontSize: 13, color: MUTED }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} style={{ all: "unset", cursor: "pointer", color: MUTED, textDecoration: "underline" }}>
        {open ? "Hide" : "Show"} decided or snoozed ({rows.length})
      </button>
      {open && (
        <div style={{ ...CARD, marginTop: 8, padding: "6px 14px" }}>
          {rows.map((g) => (
            <div key={g.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderBottom: "1px solid #1B2A31", alignItems: "center" }}>
              <div>
                <b style={{ color: "#FFFFFF" }}>{g.title}</b>
                <div style={{ fontSize: 12 }}>
                  {g.mark.status === "snoozed" ? `Snoozed until ${day(g.mark.until)}` : "Decided; back if it gets worse"}
                  {g.mark.at ? ` · ${day(g.mark.at)}` : ""}{g.mark.by ? ` · ${g.mark.by}` : ""}{g.mark.note ? ` · "${g.mark.note}"` : ""}
                </div>
              </div>
              <button type="button" onClick={async () => { try { await putMark({ id: g.id, status: "clear" }); onChanged?.(); } catch (e) { /* stays parked */ } }}
                      style={{ fontSize: 12, fontWeight: 600, padding: "5px 9px", borderRadius: 8, cursor: "pointer", background: "transparent", border: "1px solid #2B3D45", color: LIME }}>
                Undo
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// The opened row's detail: action bar, Act panel and drill. Shown inline under the row, or in the side panel when the
// account's panel switch is on (Dec 24, 2026). Same pieces either way.
function RowDetail({ g, actId, setActId, setOpenId, onChanged, renderActions, onOpen, between = null, top = null, onActed = null, onAsk = null, inProgress = null }) {
  // Already acted on (Dec 30, 2026): say so, so nobody sends a second request; acting again is "Try another option".
  // A broker buy or a fix over the account's threshold leads with the case for approval (Dec 30, 2026).
  const escalate = !inProgress && g.needs_approval;
  const printIt = () => printCase(g, () => fetch(`${getApiBase()}/api/today/hits?parts=${encodeURIComponent((g.parts || []).join(","))}`,
                                                 { headers: { Authorization: `Bearer ${token()}` } }).then((r) => r.json()));
  const primary = { padding: "9px 15px", borderRadius: 10, background: LIME, color: "#0B1418", fontWeight: 700, border: "none", cursor: "pointer", fontSize: 13.5 };
  const secondary = { padding: "6px 12px", borderRadius: 8, background: "transparent", color: "#E2E8F0", border: "1px solid #2B3D45", cursor: "pointer", fontSize: 12.5, whiteSpace: "nowrap" };
  return (
    <>
    {inProgress ? (
      <div role="status" style={{ marginTop: 6, padding: "10px 12px", borderRadius: 10, border: "1px solid #5A4A1A", background: "rgba(245,196,81,0.08)", fontSize: 13, color: "#E2E8F0" }}>
        <b style={{ color: "#F5C451" }}>In progress:</b> {inProgress.option_title || "action"}, sent {day(inProgress.sent_at)}{inProgress.po ? `, PO ${inProgress.po}` : ""}.
        {" "}{inProgress.state === "po_seen" ? "A PO shows in your data." : inProgress.state === "in_approval" ? "Waiting on approval in your system." : inProgress.state === "overdue" ? "Overdue: no PO yet." : "Waiting on the supplier."}
        {" "}Log the PO in In progress when you place it.
      </div>
    ) : null}
    {escalate ? (
      <div style={{ marginTop: 6, padding: "10px 12px", borderRadius: 10, border: "1px solid #2B3D45", background: "#0F1C22", fontSize: 13, color: "#E2E8F0" }}>
        <b style={{ color: "#fff" }}>Escalate first.</b> {g.needs_approval}
        {(g.best_fix || {}).key === "spot" ? (
          <ol style={{ margin: "6px 0 0", paddingLeft: 20, color: "#CBD5E1", lineHeight: 1.6 }}>
            <li>Request quotes from your approved brokers{((g.best_fix || {}).from_distributor || []).length ? ` (distributor stock first for ${(g.best_fix.from_distributor).join(", ")})` : ""}.</li>
            <li>Confirm traceability and certificates of conformance before you commit.</li>
            <li>Send the case for approval through your own process.</li>
            <li>Log the PO here once it is placed; FOR-C tracks it until the parts are covered.</li>
          </ol>
        ) : null}
      </div>
    ) : null}
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginTop: 6, marginBottom: 16, paddingBottom: 14, borderBottom: "1px solid #22323A" }}>
      {escalate ? (
        <button type="button" onClick={printIt} title="A one-page summary to attach in your approval or purchasing system. Opens print; choose Save as PDF." style={primary}>
          Case for approval
        </button>
      ) : null}
      {g.drafts && Object.keys(g.drafts).length && actId !== g.id ? (
        <button type="button" onClick={() => setActId(g.id)} style={inProgress || escalate ? secondary : primary}>
          {inProgress ? "Try another option" : escalate ? "Act after approval" : "Act on this"}
        </button>
      ) : null}
      <RowMarker g={g} onChanged={onChanged} />
      {/* One page to attach in the client's own approval process (Dec 24, 2026). FOR-C does not place the order. */}
      {escalate ? null : (
        <button type="button" title="A one-page summary to attach in your approval or purchasing system. Opens print; choose Save as PDF." onClick={printIt} style={secondary}>
          Case for approval
        </button>
      )}
      {/* Ask about this decision: fills the one Ask box at the top of Today (Dec 28, 2026). */}
      {onAsk ? (
        <button type="button" onClick={() => onAsk(g)} title="Ask your network about this decision; the question is filled in and editable."
                style={{ padding: "6px 12px", borderRadius: 8, background: "transparent", color: "#E2E8F0", border: "1px solid #2B3D45", cursor: "pointer", fontSize: 12.5, whiteSpace: "nowrap" }}>
          Ask about this
        </button>
      ) : null}
      <span style={{ flex: 1 }} />
      {renderActions && !between ? renderActions(g) : null}
      <button type="button" onClick={() => onOpen(g)} title={g.kind === "chain" ? "Open this chain in Early Warning" : "Open the Dashboard"}
              style={{ padding: "6px 12px", borderRadius: 8, background: "transparent", color: LIME, fontWeight: 700, border: `1px solid ${LIME}`, cursor: "pointer", fontSize: 12.5, whiteSpace: "nowrap" }}>
        {g.kind === "chain" ? "Early Warning ›" : "Dashboard ›"}
      </button>
    </div>
    {actId === g.id ? <ActPanel g={g} onDone={() => { setActId(null); setOpenId(null); onActed?.(g); onChanged?.(); }} onCancel={() => setActId(null)} /> : null}
    {between ? (
      // Side panel order (Dec 24, 2026): how sure, the options (the decision), the stress-test note, then what helps
      // weigh it, and the evidence last. Grid columns shrink to the panel so nothing runs off a phone screen.
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12, marginBottom: 16 }}>
        {top}
        <div style={{ minWidth: 0 }}><Drill g={g} part="options" /></div>
        {renderActions ? (() => { const extra = renderActions(g); return extra ? <div>{extra}</div> : null; })() : null}
        {between}
        <div style={{ minWidth: 0, marginTop: 8 }}><Drill g={g} part="evidence" /></div>
      </div>
    ) : <Drill g={g} />}
    </>
  );
}

// Combined layout (Dec 24, 2026): everything under the decisions sits in tabs, one open at a time, so the page stays
// about two screens long. The open tab is remembered in this browser.
function CommandTabs({ tabs }) {
  const [tab, setTab] = useState(() => { try { return localStorage.getItem("forc_cmd_tab") || tabs[0].key; } catch { return tabs[0].key; } });
  const cur = tabs.find((t) => t.key === tab) || tabs[0];
  const pick = (k) => { setTab(k); try { localStorage.setItem("forc_cmd_tab", k); } catch { /* storage unavailable */ } };
  const ref = React.useRef(null);
  useEffect(() => {
    const on = (e) => { if (tabs.some((t) => t.key === e.detail)) { pick(e.detail); setTimeout(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); } };
    window.addEventListener("forc:cmdtab", on);
    return () => window.removeEventListener("forc:cmdtab", on);
  }, [tabs]);
  return (
    <section ref={ref} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div role="tablist" id="today-tabs" aria-label="More about your network" style={{ display: "flex", gap: 6, flexWrap: "wrap", borderBottom: "1px solid #22323A", paddingBottom: 8 }}>
        {tabs.map((t) => (
          <button key={t.key} id={`today-tab-${t.key}`} type="button" role="tab" aria-selected={cur.key === t.key} onClick={() => pick(t.key)}
                  style={{ padding: "7px 14px", borderRadius: 999, fontSize: 13.5, cursor: "pointer", fontWeight: cur.key === t.key ? 700 : 500,
                           background: cur.key === t.key ? LIME : "transparent", color: cur.key === t.key ? "#0B1418" : TEXT, border: `1px solid ${cur.key === t.key ? LIME : "#2B3D45"}` }}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{cur.body}</div>
    </section>
  );
}

// How far to trust a row (Dec 24, 2026): High, Medium or Low from how its lead times were measured and how many
// signal types agree; what it rests on in the tooltip and in the side panel.
const CONF = { high: ["High confidence", LIME], medium: ["Medium confidence", AMBER], low: ["Low confidence", "#F59E8B"] };
function ConfidenceChip({ c }) {
  if (!c || !CONF[c.level]) return null;
  const [word, col] = CONF[c.level];
  const tip = [...(c.reasons || []), c.stock_date ? `stock as of ${day(c.stock_date)}` : null].filter(Boolean).join(" · ");
  return (
    <span title={tip} aria-label={`${word}: ${tip}`}
          style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: col, border: `1px dashed ${col}`, borderRadius: 6, padding: "1px 6px", verticalAlign: "2px", whiteSpace: "nowrap" }}>
      {word}
    </span>
  );
}

const SEV = { escalate: ["Severe", RED], act: ["Elevated", AMBER], watch: ["Watch", MUTED] };

function DecisionTable({ rows, onOpen, renderActions, signals = [], renderSignalActions, onChanged, openId, setOpenId,
                         panel = false, actId: actIdUp, setActId: setActIdUp, compact = false, onActed = null, lensMode = false }) {
  const [actIdOwn, setActIdOwn] = useState(null); // the opened row whose Act panel is showing
  // With the side panel on, Today owns the opened row's Act state so the panel can show it (Dec 24, 2026).
  const actId = panel ? actIdUp : actIdOwn;
  const setActId = panel ? setActIdUp : setActIdOwn;
  const toggle = (id) => { setOpenId((x) => (x === id ? null : id)); setActId(null); };
  const [showSignals, setShowSignals] = useState(false);
  const elevated = signals.filter((x) => x.severity === "escalate" || x.severity === "act").length;
  const th = { textAlign: "left", fontSize: 11.5, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: MUTED, padding: "10px 12px", borderBottom: "1px solid #22323A", background: "#0F1C22" };
  const td = { padding: "12px", borderBottom: "1px solid #1B2A31", verticalAlign: "top", fontSize: 13.5, color: TEXT };
  const sub = { fontSize: 12, color: MUTED, marginTop: 3 };
  return (
    <div className="forc-dt" style={{ ...CARD, overflowX: "auto" }}>
      {/* Below about 900 px the rows become stacked cards with labels instead of squeezed columns (Dec 23, 2026). */}
      <style>{`.forc-dt{container-type:inline-size}
@container (max-width: 900px){
  .forc-dt table{min-width:0 !important}
  .forc-dt thead{display:none}
  .forc-dt tbody tr.forc-row{display:grid;grid-template-columns:1fr 1fr;gap:4px 16px;padding:10px 4px;border-bottom:1px solid #1B2A31}
  .forc-dt tbody tr.forc-row > *{border-bottom:none !important;padding:6px 10px !important;width:auto !important}
  .forc-dt tbody tr.forc-row > th{grid-column:1 / -1}
  .forc-dt tbody tr.forc-row > td[data-label]::before{content:attr(data-label);display:block;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#7C8F98;margin-bottom:2px}
  .forc-dt tbody tr.forc-sub{display:block}
  .forc-dt tbody tr.forc-sub > td, .forc-dt tbody tr.forc-sub > th{display:block}
  .forc-dt tbody tr.forc-row > td[colspan]{grid-column:1 / -1}
}`}</style>
      {/* Five columns so it fits a laptop screen; Decided, Snooze and the link to Early Warning sit in the opened row,
          next to the options (Dec 22, 2026). */}
      <table style={{ width: "100%", minWidth: 700, borderCollapse: "separate", borderSpacing: 0 }}>
        {rows.length ? (
          <thead>
          <tr>
            {lensMode ? <th scope="col" style={{ ...th, width: "9%" }}>Status</th> : null}
            <th scope="col" style={{ ...th, width: lensMode ? "25%" : "30%" }}>Decision</th>
            <th scope="col" style={{ ...th, width: "13%" }}>Runs short</th>
            <th scope="col" style={{ ...th, width: "18%" }}>If you wait</th>
            <th scope="col" style={{ ...th, width: "24%" }}>Best fix</th>
            <th scope="col" style={{ ...th, width: "15%" }}>Order by</th>
          </tr>
        </thead>
          ) : null}
        <tbody>
          {rows.map((g, gi) => {
            const fix = g.best_fix || {};
            const part = g.partial_fix;
            const isOpen = openId === g.id;
            return (
              <React.Fragment key={g.id}>
              <tr className="forc-row" onClick={(e) => { if (!e.target.closest("button, a, input")) toggle(g.id); }}
                  style={{ cursor: "pointer", background: isOpen ? "#132229" : undefined }}>
                {lensMode ? <td style={{ ...td, borderBottom: isOpen ? "none" : td.borderBottom }} data-label="Status"><StatusChip s={g.status} /></td> : null}
                <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 400, borderBottom: isOpen ? "none" : td.borderBottom }}>
                  <button type="button" aria-expanded={isOpen} onClick={() => toggle(g.id)}
                          style={{ all: "unset", cursor: "pointer", fontWeight: 700, color: "#FFFFFF", fontSize: 14.5 }}>
                    <span aria-hidden="true" style={{ display: "inline-block", width: 14, color: LIME, transform: isOpen ? "rotate(90deg)" : "none", transition: "transform .15s" }}>›</span>
                    {rowTitle(g)}
                  </button>
                  {g.assigned_to ? (
                    <span title="Assigned by your manager on the Team view" style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: "#0B1418", background: "#2EC4A6", borderRadius: 6, padding: "1px 6px", verticalAlign: "2px" }}>
                      Assigned to {g.assigned_to}
                    </span>
                  ) : null}
                  <ConfidenceChip c={g.confidence} />
                  <TrendChip t={g.trend} />
                  {g.recurring ? (
                    <span title={`Short in ${g.recurring.episodes} separate episodes in the last ${g.recurring.window_days} days: ${g.recurring.parts.join(", ")}`}
                          style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: "#0B1418", background: AMBER, borderRadius: 6, padding: "1px 6px", verticalAlign: "2px", whiteSpace: "nowrap" }}>
                      Recurring
                    </span>
                  ) : null}
                  {STAGE_WORD[g.stage] && !(g.order_by_passed || (g.order_by && inDays(g.order_by) != null && inDays(g.order_by) <= 0)) ? (
                    <span title={STAGE_WORD[g.stage][1]} style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: g.stage === "act" ? RED : AMBER, border: `1px solid ${g.stage === "act" ? RED : AMBER}`, borderRadius: 6, padding: "1px 6px", verticalAlign: "2px" }}>
                      {STAGE_WORD[g.stage][0]}
                    </span>
                  ) : null}
                  <div style={sub}>{g.parts.join(", ")}</div>
                  {lensMode && g.incident_signals?.length ? (
                    <div style={{ ...sub, color: AMBER, fontWeight: 600 }}>
                      {/* Say what the incident is and how it links (Jan 1, 2027): near a supplier site, or matched to the parts. */}
                      {g.incident_signals[0].near === "matches your parts" ? "Matches your parts" : `Near ${g.incident_signals[0].near}`}: {g.incident_signals[0].title}
                      {g.incident_signals[0].type === "chokepoint" ? " (chokepoint, escalated)" : ""}
                      {g.incident_signals.length > 1 ? ` and ${g.incident_signals.length - 1} more` : ""}
                    </div>
                  ) : null}
                  {/* Compact rows (combined layout, Dec 24, 2026): suppliers, signal and brief move to the panel. */}
                  {!compact && g.suppliers?.length ? <div style={sub}>{g.suppliers.join(", ")}</div> : null}
                  {!compact && g.signal ? (
                    <div style={{ ...sub, color: DIM }}>
                      Signal: {g.signal.url
                        ? <a href={g.signal.url} target="_blank" rel="noreferrer" style={{ color: MUTED }}>{g.signal.source || g.signal.name}</a>
                        : (g.signal.source || g.signal.name)}{" "}· {day(g.signal.date)}
                      {g.confirm?.tiers ? ` · confirmed by ${g.confirm.tiers} of ${g.confirm.of || 3} signal types` : ""}
                    </div>
                  ) : null}
                  {renderActions && !isOpen && !compact ? <div style={{ marginTop: 8 }}>{renderActions(g)}</div> : null}
                </th>
                <td style={td} data-label="Runs short">
                  <div style={{ fontWeight: 600, color: RED }}>{day(g.runs_short) || "n/a"}</div>
                  <div style={sub}>{g.runs_short ? whenText(g.runs_short) : ""}{g.lead_part && g.parts.length > 1 ? ` · ${g.lead_part} first` : ""}</div>
                </td>
                <td style={td} data-label="If you wait">
                  {g.revenue_at_risk != null ? (
                    <>
                      {g.likely ? (
                        // Likely first, the upper bound beside it (Dec 23, 2026).
                        <>
                          <div style={{ fontWeight: 600 }} title={likelyText(g.likely.share)}>
                            Likely {money(g.likely.revenue_at_risk)} at risk <Tip text={likelyText(g.likely.share)} />
                          </div>
                          <div style={sub}>
                            {g.likely.worst_days_down != null ? `About ${Math.round(g.likely.worst_days_down)} days down${g.sites_short ? (g.sites_short === 1 ? " at 1 plant" : ` at the worst of ${g.sites_short} plants`) : ""}` : ""}
                          </div>
                          {g.wait?.per_week ? (
                            <div style={{ ...sub, color: "#F59E8B" }} title="Quick estimate of what each week of delay adds. Open the row for detail.">
                              {g.wait.mode === "switch"
                                ? `Waiting a week: +${money(g.wait.per_week)} (${(g.wait.alt_title || "another option").toLowerCase()} until ${day(g.wait.alt_last_date)})`
                                : g.wait.free_until ? `+${money(g.wait.per_week)} a week after ${day(g.wait.free_until)}` : `+${money(g.wait.per_week)} per week of delay`}
                            </div>
                          ) : null}
                          {!compact && (
                          <div style={{ ...sub, color: DIM }} title={basisText(g.revenue_basis)}>
                            Up to {money(g.revenue_upper ?? g.revenue_at_risk)} and {Math.round((g.worst_days_upper ?? g.worst_days_down) || 0)} days if nothing arrives, open POs included
                          </div>
                          )}
                        </>
                      ) : (
                        <>
                          <div style={{ fontWeight: 600 }} title={basisText(g.revenue_basis)}>
                            Up to {money(g.revenue_at_risk)} at risk <Tip text={basisText(g.revenue_basis)} />
                          </div>
                          <div style={sub}>
                            {g.worst_days_down != null
                              ? `Up to ${Math.round(g.worst_days_down)} days down${g.sites_short ? (g.sites_short === 1 ? " at 1 plant" : ` at the worst of ${g.sites_short} plants`) : ""}`
                              : `${Math.round(g.line_down_days)} line-down days`}
                          </div>
                        </>
                      )}
                      {compact ? null : g.stretch?.sku && g.stretch.quoted_weeks ? (
                        <div style={{ ...sub, color: DIM }}>Driven by {g.stretch.sku}: quoted {g.stretch.quoted_weeks} weeks vs {g.stretch.usual_weeks} usual</div>
                      ) : g.stretch?.weeks ? (
                        <div style={{ ...sub, color: DIM }}>Assumes lead times {g.stretch.weeks} weeks longer ({STRETCH_SOURCE[g.stretch.source] || "assumption"}; no live quote)</div>
                      ) : null}
                    </>
                  ) : <div style={{ color: MUTED }}>Normal orders arrive after you run out</div>}
                </td>
                <td style={td} data-label="Best fix">
                  <div style={{ fontWeight: 600, color: LIME }}>{fix.title || "Hold and watch"}</div>
                  <div style={sub}>{fix.cost != null ? money(fix.cost) : fix.cost_note || ""}</div>
                  {lensMode && g.protect?.avoided_likely ? (
                    <div style={{ ...sub, color: TEXT }} title="The loss without this fix less the loss with it, from the same options the row's dollars use.">
                      Protects about {money(g.protect.avoided_likely)}{g.protect.basis === "likely" ? " likely" : ""}
                    </div>
                  ) : null}
                  {part && !compact ? <div style={sub}>Cheaper: {part.title.toLowerCase()} {money(part.cost)}, <span title={PLANT_DAYS_TIP}>still {Math.round(part.line_down_days)} plant-days short</span></div> : null}
                  {/* A visible way to act from the closed row (Dec 23, 2026): opens the row with the best fix's draft. */}
                  {g.drafts && Object.keys(g.drafts).length && !isOpen ? (
                    <button type="button" id={gi === 0 ? "today-start" : undefined} onClick={() => { setOpenId(g.id); setActId(g.id); }}
                            style={{ marginTop: 8, padding: "6px 12px", borderRadius: 8, background: LIME, color: "#0B1418", fontWeight: 700, border: "none", cursor: "pointer", fontSize: 12.5 }}>
                      Start →
                    </button>
                  ) : null}
                </td>
                <td style={td} data-label="Order by">
                  {g.order_by_passed ? (
                    <>
                      <div style={{ fontWeight: 700, color: RED }}>{lateDays(g.order_by)} day{lateDays(g.order_by) === 1 ? "" : "s"} late</div>
                      <div style={sub}>Order-by was {day(g.order_by)}. {g.kind === "own_plan" ? "Expedite now." : "Act today; ask how fast it can still arrive."}</div>
                    </>
                  ) : (
                    <>
                      <div style={{ fontWeight: 700, color: AMBER }}>{day(g.order_by) || "n/a"}</div>
                      <div style={sub}>{g.order_by ? whenText(g.order_by) : ""}</div>
                    </>
                  )}
                </td>
              </tr>
              {isOpen && !panel && (
                <tr className="forc-sub" style={{ background: "#132229" }}>
                  <td colSpan={lensMode ? 6 : 5} style={{ ...td, padding: "4px 18px 20px 30px" }}>
                    <RowDetail g={g} actId={actId} setActId={setActId} setOpenId={setOpenId} onChanged={onChanged} renderActions={renderActions} onOpen={onOpen} onActed={onActed} />
                  </td>
                </tr>
              )}
              </React.Fragment>
            );
          })}
          {/* The Dashboard's other signals (commodity risk triggers, KPI and safety-stock flags), in the same list so
              nothing that needs the buyer sits in a second place (Dec 22, 2026). */}
          {signals.length > 0 && (
            <tr className="forc-sub">
              <th colSpan={lensMode ? 6 : 5} scope="colgroup" style={{ ...th, background: "#0D181D", textTransform: "none", letterSpacing: 0, fontSize: 13 }}>
                <button type="button" aria-expanded={showSignals} onClick={() => setShowSignals(!showSignals)}
                        style={{ all: "unset", cursor: "pointer", color: MUTED }}>
                  <span aria-hidden="true" style={{ display: "inline-block", width: 14, color: LIME, transform: showSignals ? "rotate(90deg)" : "none" }}>›</span>
                  {rows.length ? "Other signals" : "Signals"}: {signals.length}{elevated ? `, ${elevated} elevated` : ""} (KPI flags and commodity risks) · {showSignals ? "hide" : "show"}
                </button>
              </th>
            </tr>
          )}
          {(showSignals ? signals : []).map((x) => {
            const [label, color] = SEV[x.severity] || SEV.watch;
            return (
              <tr key={x.id} className="forc-row">
                <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 400 }}>
                  <div style={{ fontWeight: 700, color: "#FFFFFF", fontSize: 14 }}>{x.title}</div>
                  <div style={sub}>{x.sourceTag}{x.sourceMock ? " · sample" : ""}</div>
                  {renderSignalActions ? <div style={{ marginTop: 8 }}>{renderSignalActions(x)}</div> : null}
                </th>
                <td colSpan={3} style={{ ...td, color: MUTED }} data-label="Detail">{x.detail}</td>
                <td style={td} data-label="Level"><div style={{ fontWeight: 700, color }}>{label}</div></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const STATUS_COLOR = { upcoming: AMBER, ongoing: "#E879F9", recovering: "#2EC4A6", recent: "#94A3B8" };

function Incidents({ data }) {
  const [tab, setTab] = useState("touches_you");
  const counts = data?.counts || {};
  const tabs = [["touches_you", "Touches you"], ["near_suppliers", "Near your suppliers"], ["elsewhere", "Elsewhere"]];
  const list = (data?.[tab] || []).slice(0, 15);
  return (
    <div style={{ ...CARD, padding: "16px 18px", display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 16, color: "#FFFFFF" }}>Live incidents</h2>
        <span style={{ fontSize: 12, color: DIM }}>{(counts.touches_you || 0) + (counts.near_suppliers || 0) + (counts.elsewhere || 0)} active</span>
      </div>
      <div role="group" aria-label="Filter incidents" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {tabs.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
                  style={{ fontSize: 12.5, fontWeight: tab === k ? 700 : 500, padding: "7px 12px", borderRadius: 999, cursor: "pointer",
                           border: `1px solid ${tab === k ? LIME : "#2B3D45"}`, background: tab === k ? "rgba(159,214,58,.12)" : "transparent",
                           color: tab === k ? "#C4EC7E" : MUTED }}>
            {label} ({counts[k] || 0})
          </button>
        ))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", maxHeight: 420, overflowY: "auto" }}>
        {list.length ? list.map((x, i) => (
          <div key={i} style={{ padding: "10px 0", borderBottom: i < list.length - 1 ? "1px solid #1B2A31" : "none" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
              <b style={{ color: "#FFFFFF", fontSize: 13.5 }}>{x.name}</b>
              <span style={{ flexShrink: 0, fontSize: 11, fontWeight: 700, color: "#0B1418", background: STATUS_COLOR[x.status] || MUTED, borderRadius: 6, padding: "2px 8px", alignSelf: "flex-start" }}>
                {x.status === "upcoming" && x.start ? day(x.start) : x.status}
              </span>
            </div>
            <div style={{ fontSize: 12.5, color: MUTED, marginTop: 3 }}>
              {[x.near ? (tab === "elsewhere" ? null : x.near === "matches your parts" ? "Matches your parts" : `Near ${x.near}`) : null, x.source,
                x.start && x.status !== "upcoming" ? `${x.status === "recent" ? "" : "since "}${day(x.start)}` : null].filter(Boolean).join(" · ")}
            </div>
          </div>
        )) : <div style={{ fontSize: 13, color: DIM }}>Nothing in this group.</div>}
      </div>
    </div>
  );
}

// Moved enough to matter: 2 points on a percentage, a day on a duration, otherwise 5% of the value (Dec 22, 2026).
const moved = (x) => {
  if (x.delta == null) return false;
  const d = Math.abs(Number(x.delta));
  if (x.unit === "%") return d >= 2;
  if (/day/i.test(x.unit || "")) return d >= 1;
  return x.value ? d >= Math.abs(Number(x.value)) * 0.05 : d > 0;
};

function Health({ items }) {
  const [all, setAll] = useState(false);
  if (!items?.length) return null;
  const shown = all ? items : items.filter(moved);
  const steady = items.length - items.filter(moved).length;
  const fmt = (x) => (x.value == null ? "n/a" : x.unit === "%" ? `${Number(x.value).toFixed(1)}%` : `${Number(x.value).toFixed(1)} ${x.unit || ""}`.trim());
  const chg = (x) => {
    if (x.delta == null) return "";
    const pts = x.unit === "%" ? "pts" : x.unit || "";
    return `${x.delta > 0 ? "up" : "down"} ${Math.abs(Number(x.delta)).toFixed(1)} ${pts}`;
  };
  return (
    <div style={{ ...CARD, padding: "16px 18px", minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
        <h2 style={{ margin: 0, fontSize: 16, color: "#FFFFFF" }}>Network health</h2>
        <span style={{ fontSize: 12, color: DIM }}>last 30 days vs prior 30</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${shown.length === 3 ? 3 : shown.length === 1 ? 1 : 2}, minmax(0, 1fr))`, gap: 10 }}>
        {shown.map((x) => (
          <div key={x.key} style={{ background: "#0F1C22", borderRadius: 10, padding: "10px 12px" }}>
            <div style={{ fontSize: 12, color: MUTED }}>{x.label}</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: "#FFFFFF" }}>{fmt(x)}</div>
            <div style={{ fontSize: 12, color: x.trend === "worse" ? RED : x.trend === "better" ? LIME : MUTED }}>{chg(x)}</div>
          </div>
        ))}
      </div>
      {!all && shown.length === 0 ? <div style={{ fontSize: 13, color: MUTED }}>All {items.length} measures steady.</div> : null}
      {steady > 0 && (
        <button type="button" onClick={() => setAll(!all)} style={{ all: "unset", cursor: "pointer", marginTop: 10, fontSize: 12.5, color: MUTED, textDecoration: "underline" }}>
          {all ? "Show only what moved" : `${steady} other${steady === 1 ? "" : "s"} steady · show all`}
        </button>
      )}
    </div>
  );
}

// Watch log, decision briefs and the latest run in one card with tabs, so the page ends quietly (Dec 22, 2026).
function MoreTabs({ sections }) {
  const tabs = [["briefs", "Stress tests"], ["watchLog", "Watch log"], ["latestRun", "Latest simulation"]].filter(([k]) => sections[k]);
  const [tab, setTab] = useState(tabs[0]?.[0]);
  if (!tabs.length) return null;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
      <div role="tablist" aria-label="More" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {tabs.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  style={{ fontSize: 13, fontWeight: tab === k ? 700 : 500, padding: "7px 13px", borderRadius: 999, cursor: "pointer",
                           border: `1px solid ${tab === k ? LIME : "#2B3D45"}`, background: tab === k ? "rgba(159,214,58,.12)" : "transparent",
                           color: tab === k ? "#C4EC7E" : MUTED }}>
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="forc-today-slot" style={{ minWidth: 0 }}>{sections[tab]}</div>
    </section>
  );
}

// What the page looks like while the first answer is worked out: the shape of what is coming, not a line of text.
function Skeleton() {
  const bar = (w, h = 14, extra = {}) => <div style={{ width: w, height: h, borderRadius: 6, background: "#16242B", ...extra }} />;
  return (
    <div aria-busy="true" aria-label="Loading today's decisions" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <style>{`@keyframes forc-sk { 0%,100% { opacity: .55 } 50% { opacity: 1 } } .forc-sk > * { animation: forc-sk 1.4s ease-in-out infinite } @media (prefers-reduced-motion: reduce) { .forc-sk > * { animation: none } }`}</style>
      <div className="forc-sk" style={{ display: "flex", flexDirection: "column", gap: 10 }}>{bar("55%", 30)}{bar("30%")}</div>
      <div className="forc-sk" style={{ ...CARD, padding: 18, display: "flex", flexDirection: "column", gap: 10 }}>{bar("20%", 11)}{bar("95%")}{bar("80%")}</div>
      <div className="forc-sk" style={{ ...CARD, padding: 18, display: "flex", flexDirection: "column", gap: 18 }}>
        {[0, 1, 2, 3].map((i) => <div key={i} style={{ display: "flex", gap: 24 }}>{bar("26%", 16)}{bar("12%", 16)}{bar("16%", 16)}{bar("22%", 16)}{bar("12%", 16)}</div>)}
      </div>
      <div style={{ fontSize: 13, color: MUTED }}>Working out today's decisions from your stock, open POs and the latest signals. The first load of the day can take up to half a minute.</div>
    </div>
  );
}

// First run, no network yet: the two ways in, not a sentence.
function StartCard({ message, onUpload, onLoaded }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const example = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`${getApiBase()}/api/network-snapshot/sample`, { method: "POST", headers: { Authorization: `Bearer ${token()}` } });
      if (!r.ok) throw new Error();
      onLoaded?.();
    } catch { setMsg("Could not load the example network. Try again, or upload your files."); }
    setBusy(false);
  };
  return (
    <section style={{ ...CARD, padding: "26px 28px", display: "flex", flexDirection: "column", gap: 14, maxWidth: 760 }}>
      <h2 style={{ margin: 0, fontSize: 24, color: "#FFFFFF" }}>See which parts need a decision today</h2>
      <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: TEXT }}>
        Today reads your stock, open POs and the latest supply signals, and lists each decision with when it runs short, what waiting costs and the cheapest fix, ready to send.
      </p>
      <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14, lineHeight: 1.7, color: MUTED }}>
        <li>Load your network: your own files, or the example network to look around first.</li>
        <li>Open a row and press Start to get a drafted request for quote, expedite or order.</li>
        <li>Send it from your own email or ERP; Today tracks it until your data shows it done.</li>
      </ol>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <button type="button" disabled={busy} onClick={example} style={{ padding: "11px 16px", borderRadius: 10, background: LIME, color: "#0B1418", fontWeight: 700, border: "none", cursor: "pointer", fontSize: 14 }}>
          {busy ? "Loading the example…" : "Try the example network"}
        </button>
        <button type="button" onClick={() => { try { sessionStorage.setItem("forc_return_today", "1"); } catch { /* storage unavailable */ } onUpload?.(); }} style={{ padding: "11px 16px", borderRadius: 10, background: "transparent", color: TEXT, fontWeight: 700, border: "1px solid #2B3D45", cursor: "pointer", fontSize: 14 }}>
          Upload your files
        </button>
      </div>
      {msg ? <div style={{ fontSize: 13, color: RED }}>{msg}</div> : null}
    </section>
  );
}

// `sections` are the Dashboard's own components, passed in by ControlTower so both pages show the same thing
// (Dec 22, 2026): brief (the network read and the items with Brief buttons), ask, watchLog, briefs, latestRun.
// ---------------- Today by buyer lens (Jan 1, 2027; behind the account's Today lenses switch) ----------------
const STATUS = {
  act: ["Act", "#F59E8B", "#3A1D1A"], watch: ["Watch", "#F5C451", "#33271A"], in_hand: ["In hand", "#7FB8FF", "#18263A"],
  healthy: ["Healthy", "#2EC4A6", "#12302B"], option: ["Option", "#B8C6CE", "#1C2830"],
};
function StatusChip({ s }) {
  const [label, color, bg] = STATUS[s] || STATUS.watch;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "2px 9px", borderRadius: 999, fontSize: 12, fontWeight: 700, color, background: bg, whiteSpace: "nowrap" }}>
      <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: color }} />{label}
    </span>
  );
}
function Rollup({ r }) {
  const keys = ["act", "watch", "in_hand", "healthy", "option"].filter((k) => (r || {})[k]);
  if (!keys.length) return <span style={{ fontSize: 12.5, color: MUTED }}>Nothing open</span>;
  return <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{keys.map((k) => <span key={k} style={{ display: "inline-flex", gap: 4 }}><StatusChip s={k} /><span style={{ fontSize: 12.5, color: TEXT, alignSelf: "center" }}>{r[k]}</span></span>)}</span>;
}
// Rows the decision table does not draw: a chain's own plant gap, and actions already under way.
function LensExtraTable({ rows }) {
  if (!rows.length) return null;
  const th = { textAlign: "left", fontSize: 11.5, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: MUTED, padding: "10px 12px", borderBottom: "1px solid #22323A", background: "#0F1C22" };
  const td = { padding: "12px", borderBottom: "1px solid #1B2A31", verticalAlign: "top", fontSize: 13.5, color: TEXT };
  const sub = { fontSize: 12, color: MUTED, marginTop: 3 };
  return (
    <div style={{ ...CARD, overflowX: "auto" }}>
      <table style={{ width: "100%", minWidth: 700, borderCollapse: "separate", borderSpacing: 0 }}>
        <thead><tr>
          <th scope="col" style={{ ...th, width: "9%" }}>Status</th><th scope="col" style={{ ...th, width: "27%" }}>Item</th>
          <th scope="col" style={{ ...th, width: "14%" }}>Runs short</th><th scope="col" style={{ ...th, width: "26%" }}>Why</th>
          <th scope="col" style={{ ...th, width: "24%" }}>Next</th>
        </tr></thead>
        <tbody>
          {rows.map((r) => r.kind === "chain_gap" ? (
            <tr key={r.id}>
              <td style={td}><StatusChip s={r.status} /></td>
              <th scope="row" style={{ ...td, textAlign: "left" }}><div style={{ fontWeight: 700, color: "#FFFFFF" }}>{r.title}</div><div style={sub}>{r.parts.join(", ")}</div></th>
              <td style={td}><div style={{ fontWeight: 600, color: RED }}>{day(r.runs_short)}</div><div style={sub}>{whenText(r.runs_short)}</div></td>
              <td style={td}>About {Math.round(r.gap_days)} days until releases land<div style={sub}>{r.why}</div></td>
              <td style={td}><div style={{ fontWeight: 600, color: LIME }}>{r.best_move?.title}</div><div style={sub}>{r.order_by_passed ? `Act today; order-by was ${day(r.order_by)}` : `Act by ${day(r.order_by)}`}</div></td>
            </tr>
          ) : (
            <tr key={r.id}>
              <td style={td}><StatusChip s="in_hand" /></td>
              <th scope="row" style={{ ...td, textAlign: "left" }}><div style={{ fontWeight: 700, color: "#FFFFFF" }}>{r.title}</div></th>
              <td style={td}>{r.expected ? day(r.expected) : ""}<div style={sub}>{r.expected ? "expected" : ""}</div></td>
              <td style={td}>{r.option || "Action under way"}</td>
              <td style={td}><div style={sub}>Tracked under In progress</div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const LENSES = [
  ["week", "This week", "Keep the lines running", "Stock runs out before your normal releases land.", LIME],
  ["market", "Market watch", "1 to 6 months", "Early Warning chains: what protecting yourself costs next to what waiting could cost.", AMBER],
  ["base", "Supply base", "Quarters out", "Second sources, capacity and buffers, so the next crunch costs less.", "#2EC4A6"],
];
function LensView({ groups, lv, table, onGo, cards = { market: [], base: [] }, card = null }) {
  const week = groups.filter((g) => g.lens === "week");
  const market = groups.filter((g) => g.lens === "market");
  const extraWeek = [...(lv.week_extra || []), ...(lv.in_hand || []).filter((r) => r.lens === "week")];
  const extraMarket = (lv.in_hand || []).filter((r) => r.lens === "market");
  const base = lv.supply_base || [];
  const counts = { week: week.length + extraWeek.length, market: market.length + extraMarket.length, base: base.length + cards.base.length };
  const nouns = { week: ["decision", "decisions"], market: ["chain", "chains"], base: ["item to plan", "items to plan"] };
  const go = (id) => document.getElementById(`lens-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const h2 = (color) => ({ margin: 0, fontSize: 18, color });
  const th = { textAlign: "left", fontSize: 11.5, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: MUTED, padding: "10px 12px", borderBottom: "1px solid #22323A", background: "#0F1C22" };
  const td = { padding: "12px", borderBottom: "1px solid #1B2A31", verticalAlign: "top", fontSize: 13.5, color: TEXT };
  const sub = { fontSize: 12, color: MUTED, marginTop: 3 };
  const nextLabel = { scenario: "Start a sourcing war game", optimize: "Price it in Optimize", safetystock: "Open Safety Stock" };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>
        {LENSES.map(([id, name, horizon, , color]) => (
          <button key={id} type="button" onClick={() => go(id)}
                  style={{ ...CARD, textAlign: "left", cursor: "pointer", padding: 16, display: "flex", flexDirection: "column", gap: 6, color: TEXT }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".08em", color }}>{name.toUpperCase()} · {horizon.toUpperCase()}</span>
            <span style={{ fontSize: 22, fontWeight: 700, color: "#FFFFFF" }}>{counts[id]} {counts[id] === 1 ? nouns[id][0] : nouns[id][1]}</span>
            <Rollup r={(lv.rollup || {})[id]} />
            {id === "market" && cards.market.length ? <span style={{ fontSize: 12.5, color: MUTED }}>+ {cards.market.length} more watching</span> : null}
          </button>
        ))}
      </div>
      <div style={{ fontSize: 12.5, color: MUTED }}>
        Status: <b style={{ color: STATUS.act[1] }}>Act</b> order-by within {lv.rules?.act_days ?? 14} days or passed · <b style={{ color: STATUS.watch[1] }}>Watch</b> a plan with time to act ·{" "}
        <b style={{ color: STATUS.in_hand[1] }}>In hand</b> a move is under way · <b style={{ color: STATUS.option[1] }}>Option</b> worth considering, nothing at risk
      </div>
      {LENSES.slice(0, 2).map(([id, name, , blurb, color]) => {
        const rows = id === "week" ? week : market;
        const extra = id === "week" ? extraWeek : extraMarket;
        return (
          <section key={id} id={`lens-${id}`} style={{ display: "flex", flexDirection: "column", gap: 8, scrollMarginTop: 80 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}><h3 style={h2(color)}>{name}</h3><span style={{ fontSize: 13, color: MUTED }}>{blurb}</span></div>
            {rows.length ? <DecisionTable {...table} rows={rows} signals={[]} lensMode /> : null}
            <LensExtraTable rows={extra} />
            {id === "market" && card && cards.market.length ? (
              <>
                <div style={{ fontSize: 13, fontWeight: 700, color: TEXT, marginTop: 4 }}>Watching <span style={{ fontWeight: 500, color: MUTED }}>· tightening, no decision yet</span></div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10 }}>{cards.market.map(card)}</div>
              </>
            ) : null}
            {!rows.length && !extra.length && !(id === "market" && cards.market.length) ? <div style={{ ...CARD, padding: 14, fontSize: 13.5, color: MUTED }}>Nothing here today.</div> : null}
          </section>
        );
      })}
      <section id="lens-base" style={{ display: "flex", flexDirection: "column", gap: 8, scrollMarginTop: 80 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}><h3 style={h2("#2EC4A6")}>Supply base</h3><span style={{ fontSize: 13, color: MUTED }}>{LENSES[2][3]}</span></div>
        {base.length ? (
          <div style={{ ...CARD, overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: 700, borderCollapse: "separate", borderSpacing: 0 }}>
              <thead><tr>
                <th scope="col" style={{ ...th, width: "9%" }}>Status</th><th scope="col" style={{ ...th, width: "24%" }}>What to plan</th>
                <th scope="col" style={{ ...th, width: "31%" }}>Why</th><th scope="col" style={{ ...th, width: "20%" }}>Option</th><th scope="col" style={{ ...th, width: "16%" }}>Next step</th>
              </tr></thead>
              <tbody>
                {base.map((b) => (
                  <tr key={b.id}>
                    <td style={td}><StatusChip s={b.status} /></td>
                    <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 700, color: "#FFFFFF" }}>{b.title}</th>
                    <td style={td}>{b.why}</td>
                    <td style={td}><div style={{ fontWeight: 600, color: "#2EC4A6" }}>{b.option}</div>{b.option_note ? <div style={sub}>{b.option_note}</div> : null}</td>
                    <td style={td}>{nextLabel[b.to] ? <button type="button" onClick={() => onGo(b.to)} style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, textDecoration: "underline" }}>{nextLabel[b.to]}&nbsp;›</button> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (!cards.base.length ? <div style={{ ...CARD, padding: 14, fontSize: 13.5, color: MUTED }}>Nothing to plan from today's data.</div> : null)}
        {card && cards.base.length ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 10 }}>{cards.base.map(card)}</div>
        ) : null}
      </section>
    </div>
  );
}

export default function TodayView({ renderMap, networkStrip, headlines = [], onOpenChain, onOpenDashboard, sections = {},
                                    renderActions, signals = [], renderSignalActions, onOpenPlan, onOpenBrief, onOpenBuffer, onOpenScreening }) {
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const [openId, setOpenId] = useState(null);     // the expanded row; its sites are focused on the map
  const [costsOpen, setCostsOpen] = useState(false);   // Cost settings, opened from the headline (Dec 26, 2026)
  const [actId, setActId] = useState(null);       // side panel only: the opened row whose Act panel is showing
  const [byView, setByView] = useState("decision");   // Decide now grouped by decision or by supplier (Dec 24, 2026)
  // After I sent it, say where the action went (Dec 24, 2026): the row leaves the list and In progress may be in a tab.
  const [flash, setFlash] = useState(null);
  // Dated events in the next 14 days on chokepoints your parts route through (tariff decisions, export rules), from the
  // same alerts Early Warning shows, so they reach Today (Dec 25, 2026).
  const [dated, setDated] = useState([]);
  useEffect(() => {
    let live = true;
    fetch(`${getApiBase()}/api/chokepoints/alerts`, { headers: { Authorization: `Bearer ${token()}` } }).then((r) => r.json())
      .then((b) => { if (live) setDated((b.alerts || []).filter((a) => a.kind === "trigger_soon" && a.days != null && a.days <= 14).sort((x, y) => x.days - y.days)); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  useEffect(() => { if (!flash) return undefined; const t = setTimeout(() => setFlash(null), 10000); return () => clearTimeout(t); }, [flash]);
  // The row leaves the list as soon as the action is saved, not when the rebuilt page arrives (about 9 seconds later),
  // so the message and the old row never show together (Dec 26, 2026, sitting 1 carry-over).
  const [actedIds, setActedIds] = useState(() => new Set());
  const [checkedIds, setCheckedIds] = useState(() => new Set());   // To check cards checked this visit (Dec 28, 2026)
  const [openWhy, setOpenWhy] = useState(() => new Set());   // To check cards with their full explanation open
  const [planOpen, setPlanOpen] = useState(false);              // Today's plan in full (combined layout)
  const [wide, setWide] = useState(() => { try { return window.matchMedia("(min-width: 900px)").matches; } catch { return true; } });
  useEffect(() => {
    let mq;
    try { mq = window.matchMedia("(min-width: 900px)"); } catch { return undefined; }
    const on = () => setWide(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  const acted = (g) => { setFlash(g.name || g.title || "The decision"); setActedIds((s) => new Set(s).add(g.id)); };
  useEffect(() => { if (res && !res.cached && res.status === "ok") setActedIds(new Set()); }, [res]);
  // Arrived from Early Warning's "Open in Today": open that chain's decision (Dec 25, 2026).
  useEffect(() => {
    if (!res || !res.decisions) return;
    let want = null;
    try { want = sessionStorage.getItem("forc_open_row"); } catch { /* storage unavailable */ }
    if (!want) return;
    const g = res.decisions.find((x) => x.id === want);
    if (g) { setOpenId(g.id); try { sessionStorage.removeItem("forc_open_row"); } catch { /* storage unavailable */ } }
  }, [res]);
  // From an accepted brief: open the decision it is about, with its drafts (Dec 25, 2026).
  useEffect(() => {
    const on = (e) => {
      const d = e.detail || {};
      const g = rowFor({ trigger: { params: d.params || {}, label: d.label }, headline: d.headline }, (res && res.decisions) || []);
      if (!g) return;
      setOpenId(g.id);
      if (res && res.panel) setActId(g.id);   // the panel opens straight on the drafts
      setTimeout(() => document.getElementById("today-table")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    };
    window.addEventListener("forc:actrow", on);
    return () => window.removeEventListener("forc:actrow", on);
  }, [res]);
  const [lens, setLens] = useState(() => (readLanding() === "team" ? "team" : "decisions"));   // team lens only
  const [tickerPaused, setTickerPaused] = useState(false);
  const reload = () => setTick((t) => t + 1);
  useEffect(() => {
    let live = true, fresh = false;
    const hd = { headers: { Authorization: `Bearer ${token()}` } };
    // First load: the last result at once (marked Updating…), then today's. A reload after an action skips the old
    // one, so a row the buyer just moved does not flash back (Dec 23, 2026).
    if (tick === 0) {
      fetch(`${getApiBase()}/api/today?cached=1`, hd).then((r) => r.json())
        .then((b) => { if (live && !fresh && b?.status === "ok") setRes(b); }).catch(() => {});
    }
    const load = (n) => fetch(`${getApiBase()}/api/today`, hd).then((r) => r.json())
      .then((b) => { fresh = true; if (live) { setRes(b); setErr(""); } })
      .catch(() => {
        // The server may be waking or restarting: try twice more before saying so.
        if (live && n < 2) setTimeout(() => live && load(n + 1), 15000);
        else if (live) setErr("Could not load today's decisions. The server may be restarting: refresh in a minute.");
      });
    load(0);
    return () => { live = false; };
  }, [tick]);
  // On a narrow window the panel covered the menu: opening the menu closes it (Dec 26, 2026).
  useEffect(() => {
    const on = () => { setOpenId(null); setActId(null); };
    window.addEventListener("forc:nav-open", on);
    return () => window.removeEventListener("forc:nav-open", on);
  }, []);
  // What Today shows, kept for the Simulate Verdict so it can say why its dates and dollars differ (Dec 26, 2026).
  useEffect(() => {
    if (!res || res.status !== "ok") return;
    const ds = res.decisions || [];
    const shorts = ds.map((g) => g.runs_short).filter(Boolean).sort();
    const h = res.headline || {};
    try {
      sessionStorage.setItem("forc_today_glance", JSON.stringify({
        first_short: shorts[0] || null, likely: h.revenue_likely_max ?? null, max: h.revenue_at_risk_max ?? null, decisions: ds.length,
        // Simulate reads these (Dec 31, 2026): the account's broker days for its decision clock, and each row's likely
        // figure and best fix so a run started from a row can say why its numbers differ.
        broker_days: (res.rules || {}).broker_days || 14,
        rows: ds.slice(0, 20).map((g) => ({ id: g.id, name: g.name || g.title, likely: (g.likely || {}).revenue_at_risk ?? null,
                                            share: (g.likely || {}).share ?? null, runs_short: g.runs_short || null, revenue_at_risk: g.revenue_at_risk ?? null,
                                            fix: ((g.best_fix || (g.answer || {}).best_fix) || {}).title || null })),
      }));
    } catch { /* storage unavailable */ }
  }, [res]);
  // Back from Early Warning, the Dashboard or Simulate: reopen the row the side panel was showing (Dec 24, 2026).
  useEffect(() => {
    if (!res || res.status !== "ok" || !res.panel) return;
    const r = getReturn();
    if (!r) return;
    if ((res.decisions || []).some((g) => g.id === r.id)) setOpenId(r.id);
    clearReturn();
  }, [res]);

  if (err && !res) return <div style={{ ...CARD, padding: 16, color: RED }}>{err}</div>;
  if (!res) return <Skeleton />;
  if (res.status === "none") return <StartCard message={res.message} onUpload={onOpenDashboard} onLoaded={() => { setRes(null); reload(); }} />;
  if (res.status !== "ok") return <div style={{ ...CARD, padding: 16, color: MUTED }}>The Today view is not available. <button type="button" onClick={onOpenDashboard} style={{ color: LIME, background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}>Open the Dashboard</button></div>;

  const h = res.headline || {};
  const groups = (res.decisions || []).filter((g) => !actedIds.has(g.id));
  // Map colours: suppliers behind a decision red, behind a watching part amber.
  const health = {};
  for (const g of groups) for (const s of g.suppliers || []) health[s] = { status: "bad", reason: `${g.title}: ${g.parts.join(", ")}` };
  for (const r of res.watching || []) for (const s of r.suppliers || []) if (!health[s.name]) health[s.name] = { status: "watch", reason: `Watching ${r.sku}` };
  const title = (h.decisions
    ? `${h.decisions} decision${h.decisions === 1 ? "" : "s"} to make${h.earliest_order_by_in_days != null && h.earliest_order_by_in_days <= 0 && !h.in_progress ? " today" : ""}`
    : h.in_progress ? "No new decisions" : "Nothing needs a decision today") + (h.in_progress ? ` · ${h.in_progress} in progress` : "");
  const open = (g) => (g.kind === "chain" ? onOpenChain?.(g.id) : onOpenDashboard?.());
  const top = groups.find((g) => g.likely && g.likely.revenue_at_risk === h.revenue_likely_max);
  const topName = top ? top.name || top.title : null;
  const mine = relevantHeadlines(headlines, res.relevance);
  const tickMine = mine.length >= 3;            // too few matches: the general feed, labelled as such
  const tick_ = tickMine ? mine : headlines;
  const inProg = res.in_progress || [];
  const late = inProg.filter((a) => a.state === "overdue");
  const read = [decisionRead(groups), inProg.length
    ? `${inProg.length} action${inProg.length === 1 ? " is" : "s are"} in progress${late.length ? `; ${late.map((a) => a.title).join(" and ")} ${late.length === 1 ? "is" : "are"} past the expected date, so chase or try another option` : ""}.`
    : ""].filter(Boolean).join(" ");
  // A decision already acted on still opens from In progress (Dec 30, 2026).
  const openRow = groups.find((g) => g.id === openId) || (res.in_progress || []).map((a) => a.decision).find((g) => g && g.id === openId);
  const panel = !!res.panel;                     // the account's side panel switch (Dec 24, 2026)
  const teamOn = !!res.team;                     // the account's team lens switch (Dec 24, 2026)
  const showTeam = teamOn && lens === "team";
  const command = !!res.command;                 // the combined layout switch (Dec 24, 2026)
  const closePanel = () => { setOpenId(null); setActId(null); };
  // Ask your network sits once, near the top of Today (Dec 28, 2026). Every other way in fills that box and scrolls to it.
  const partOf = (g) => (g && (g.lead_part || (g.parts || [])[0] || g.name)) || "this part";
  const askText = (text) => {
    try { sessionStorage.setItem("forc_ask_prefill", text); } catch { /* storage unavailable */ }
    try { window.dispatchEvent(new CustomEvent("forc:ask", { detail: text })); } catch { /* old browser */ }
    setTimeout(() => document.getElementById("today-ask")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };
  const askAbout = (g) => { closePanel(); askText(`What if ${partOf(g)} lead times slip four more weeks?`); };
  const askTop = command && sections.ask && !showTeam;
  // To check (Dec 28, 2026): things that changed, no decision yet, from engines that already raise them.
  // With the lenses on, an incident that touches a decision's supplier shows on that row instead (Jan 1, 2027).
  const linkedIds = new Set((res?.lenses && res?.lens_view?.linked_ids) || []);
  const toCheck = command && !showTeam ? (res?.to_check || []).filter((c) => !checkedIds.has(c.id) && !linkedIds.has(c.id)) : [];
  const goLens = (to) => { if (to === "safetystock") onOpenBuffer?.(); else onOpenPlan?.({}); };
  const openCheck = (c) => {
    const to = c?.action?.to;
    if (to === "safetystock") onOpenBuffer?.();
    else if (to === "early") onOpenChain?.(String(c.id || "").replace(/^sig\|/, "") || null);
    else if (to === "screening") onOpenScreening?.();
    else if (to === "incidents") { openCmdTab("now"); setTimeout(() => document.getElementById("today-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }
  };
  const markChecked = async (c) => {
    setCheckedIds((s0) => new Set([...s0, c.id]));
    try {
      await fetch(`${getApiBase()}/api/today/check`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
                                                      body: JSON.stringify({ id: c.id, sig: c.sig }) });
    } catch { /* stays hidden for this visit; comes back on the next load if the save failed */ }
  };
  const askChips = groups.filter((g) => g.kind === "chain" || g.lead_part).slice(0, 1).flatMap((g) => [
    `What if ${partOf(g)} lead times slip four more weeks?`,
    `Which customer gets hit first if ${partOf(g)} runs short?`,
  ]);
  // From the panel, other pages remember the row so they can offer the way back to it (Dec 24, 2026).
  const openFromPanel = (g) => { setReturn(g.id, g.name || g.title); open(g); };
  const planFromPanel = onOpenPlan ? (g) => { setReturn(g.id, g.name || g.title); onOpenPlan(g); } : null;
  // The plan, the decision table and parked rows: one block, placed by the layout (Dec 24, 2026).
  const datedEl = dated.length ? dated.map((a) => (
    <span key={a.id} style={{ fontSize: 13 }}>
      <b style={{ color: a.days <= 7 ? AMBER : "#FFFFFF" }}>{a.title}</b>
      {(a.parts || []).length ? <span style={{ color: MUTED }}> · {a.parts.join(", ")}</span> : null}
      {onOpenChain ? <> <button type="button" onClick={() => onOpenChain(null)} style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, fontSize: 12.5 }}>Early Warning ›</button></> : null}
    </span>
  )) : null;
  // To check and Ask as their own pieces (Dec 28, 2026): To check sits above the plan; Ask sits above Decide now on a
  // phone and below it on a wide screen, so the first screen holds what to act on.
  // One To check card (Dec 28, 2026); with the buyer lenses on, each card sits in its lens (Jan 1, 2027).
  const checkCard = (c) => (
              <div key={c.id} style={{ ...CARD, padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".06em", color: "#F5C451" }}>{c.label}</div>
                <div style={{ fontSize: 14.5, fontWeight: 600, color: "#FFFFFF", overflowWrap: "anywhere" }}>{c.title}</div>
                {/* Two lines first, the rest on tap (Dec 28, 2026). */}
                <div style={{ fontSize: 12.5, color: MUTED, ...(openWhy.has(c.id) ? {} : { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }) }}>{c.why}</div>
                {String(c.why || "").length > 90 ? (
                  <button type="button" onClick={() => setOpenWhy((s0) => { const n = new Set(s0); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })}
                          style={{ all: "unset", cursor: "pointer", fontSize: 12, color: LIME, alignSelf: "flex-start" }}>{openWhy.has(c.id) ? "Less" : "More"}</button>
                ) : null}
                <div style={{ display: "flex", gap: 8, marginTop: "auto", paddingTop: 4, flexWrap: "wrap" }}>
                  <button type="button" onClick={() => openCheck(c)}
                          style={{ padding: "8px 12px", borderRadius: 9, background: LIME, color: "#0B1418", fontWeight: 700, border: "none", cursor: "pointer", fontSize: 12.5 }}>
                    {c.action?.label || "Open"}
                  </button>
                  {c.scenario && planFromPanel ? (
                    <button type="button" onClick={() => planFromPanel({ id: c.id, name: c.title, sim_scenario: c.scenario })}
                            title="Opens Simulate with this what-if set up"
                            style={{ padding: "8px 12px", borderRadius: 9, background: "transparent", color: LIME, border: `1px solid ${LIME}`, cursor: "pointer", fontSize: 12.5 }}>
                      {c.test_label || "Test in Simulate"}
                    </button>
                  ) : null}
                  <button type="button" onClick={() => markChecked(c)} title="Hide this until it changes"
                          style={{ padding: "8px 12px", borderRadius: 9, background: "transparent", color: TEXT, border: "1px solid #2B3D45", cursor: "pointer", fontSize: 12.5 }}>
                    Checked
                  </button>
                </div>
              </div>
  );
  // Only while the lenses are on screen (By decision, not Team): otherwise every card stays in To check.
  const lensesOnTop = !!(res?.lenses && res?.lens_view) && byView === "decision" && !showTeam;
  const lensKind = (c) => { const k = String(c.kind || ""); return k.startsWith("signal") ? "market" : (k.startsWith("stock") || k === "list") ? "base" : "near"; };
  const nearCards = lensesOnTop ? toCheck.filter((c) => lensKind(c) === "near") : toCheck;
  const lensCards = { market: lensesOnTop ? toCheck.filter((c) => lensKind(c) === "market") : [], base: lensesOnTop ? toCheck.filter((c) => lensKind(c) === "base") : [] };
  const checkEl = nearCards.length ? (
        <section id="today-check" aria-labelledby="today-check-h" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h3 id="today-check-h" style={{ margin: 0, fontSize: 16, color: "#FFFFFF" }}>
            {lensesOnTop
              ? <>Near your network <span style={{ fontWeight: 500, color: MUTED, fontSize: 13 }}>· not linked to a part yet</span></>
              : <>To check today <span style={{ fontWeight: 500, color: MUTED, fontSize: 13 }}>· changed, no decision yet</span></>}
          </h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 10 }}>
            {nearCards.map(checkCard)}
          </div>
        </section>
  ) : null;
  const askEl = askTop ? (
        <section id="today-ask" className="forc-today-slot" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          {askChips.length ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", fontSize: 12.5, color: MUTED }}>
              <span>From today's decisions:</span>
              {askChips.map((t) => (
                <button key={t} type="button" onClick={() => askText(t)}
                        style={{ padding: "4px 10px", borderRadius: 999, background: "transparent", color: "#E2E8F0", border: "1px solid #2B3D45", cursor: "pointer", fontSize: 12.5 }}>
                  {t}
                </button>
              ))}
            </div>
          ) : null}
          {sections.ask}
        </section>
  ) : null;
  const doneToday = command && !showTeam && groups.length === 0 && (res.in_progress || []).length > 0 && toCheck.length === 0;
  const n2 = nearCards.length;
  const fullTitle = n2 && h.decisions ? title.replace(/ to make( today)?/, (m0) => ` and ${n2} thing${n2 === 1 ? "" : "s"} to check${m0.includes("today") ? " today" : ""}`).replace(/^(\d+ decisions?)/, "$1") : title;
  // With the buyer lenses on, the lenses are the plan, so Today's plan is not repeated above them (Jan 1, 2027).
  const lensesOn = !!(res.lenses && res.lens_view);
  const decideEl = (
    <>
      {!showTeam && read && command && !doneToday && !lensesOn ? (
        // Combined layout (Dec 28, 2026): the plan is a summary of Decide now, so it is one line until opened.
        <section id="today-plan" style={{ ...CARD, padding: "10px 16px", borderColor: "rgba(159,214,58,.35)", display: "flex", gap: 10, alignItems: "baseline" }}>
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".1em", color: LIME, flex: "none" }}>TODAY'S PLAN</span>
          <span style={{ fontSize: 14, color: TEXT, minWidth: 0, flex: 1, ...(planOpen ? { lineHeight: 1.55 } : { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }) }}>{read}</span>
          <button type="button" onClick={() => setPlanOpen((v) => !v)} aria-expanded={planOpen}
                  style={{ all: "unset", cursor: "pointer", fontSize: 12.5, color: LIME, flex: "none" }}>{planOpen ? "Less" : "Full plan"}</button>
        </section>
      ) : null}
      {!showTeam && read && !command && !lensesOn ? (
        <section id="today-plan" style={{ ...CARD, padding: "14px 18px", borderColor: "rgba(159,214,58,.35)" }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: ".1em", color: LIME, marginBottom: 6 }}>TODAY'S PLAN</div>
          <div style={{ fontSize: 14.5, lineHeight: 1.55, color: TEXT }}>{read}</div>
        </section>
      ) : null}


      {askTop && !wide ? askEl : null}

      {!showTeam && (groups.length > 0 || signals.length > 0) && (
        <section id="today-table" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            {/* No decisions left: the table holds only the other signals, so it says so and drops its columns (Dec 28, 2026). */}
            <h3 style={{ margin: 0, fontSize: 16, color: "#FFFFFF" }}>{groups.length ? "Decide now" : "Watching, nothing to decide"}</h3>
            {flash ? (
              <span role="status" style={{ fontSize: 13, color: TEXT, background: "rgba(159,214,58,.12)", border: `1px solid ${LIME}`, borderRadius: 8, padding: "4px 10px" }}>
                {flash} moved to In progress{command ? ", under Activity" : " below"}.{" "}
                <button type="button" onClick={() => (command ? openCmdTab("activity") : document.getElementById("today-inprogress")?.scrollIntoView({ behavior: "smooth" }))}
                        style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, textDecoration: "underline" }}>Show it</button>
              </span>
            ) : null}
            {/* Combined layout (Dec 28, 2026): the Decisions / Team lens sits here, beside how the decisions are grouped. */}
            {command && teamOn ? <LensToggle lens={lens} setLens={setLens} small /> : null}
            {/* The same decisions supplier by supplier, the day's chase list (Dec 24, 2026). */}
            {Array.isArray(res.suppliers) && res.suppliers.length > 0 && (
              <div role="group" aria-label="Group by" style={{ display: "inline-flex", border: "1px solid #2B3D45", borderRadius: 10, overflow: "hidden" }}>
                {[["decision", "By decision"], ["supplier", `By supplier (${res.suppliers.length})`]].map(([v, label]) => (
                  <button key={v} type="button" aria-pressed={byView === v} onClick={() => setByView(v)}
                          style={{ padding: "6px 12px", border: "none", cursor: "pointer", fontSize: 12.5, fontWeight: byView === v ? 700 : 500,
                                   background: byView === v ? LIME : "transparent", color: byView === v ? "#0B1418" : MUTED }}>
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {byView === "supplier" && Array.isArray(res.suppliers) ? (
            <SupplierView suppliers={res.suppliers} onOpenDecision={(id) => { if (!panel) setByView("decision"); setOpenId(id); }} />
          ) : (
          res.lenses && res.lens_view ? (
            // Today by buyer lens (Jan 1, 2027): the same decision table, one per lens, with the other signals after.
            <>
              <LensView groups={groups} lv={res.lens_view} onGo={goLens} cards={lensCards} card={checkCard}
                        table={{ onActed: acted, onOpen: open, renderActions, onChanged: reload, openId, setOpenId, panel, actId, setActId, compact: command && panel }} />
              {signals.length ? <DecisionTable rows={[]} onActed={acted} onOpen={open} renderActions={renderActions} signals={signals} renderSignalActions={renderSignalActions} onChanged={reload}
                                               openId={openId} setOpenId={setOpenId} panel={panel} actId={actId} setActId={setActId} compact={command && panel} /> : null}
            </>
          ) : (
          <DecisionTable rows={groups} onActed={acted} onOpen={open} renderActions={renderActions} signals={signals} renderSignalActions={renderSignalActions} onChanged={reload}
                         openId={openId} setOpenId={setOpenId} panel={panel} actId={actId} setActId={setActId} compact={command && panel} />
          )
          )}
          <Parked rows={res.parked} onChanged={reload} />
        </section>
      )}
      {!showTeam && groups.length === 0 && signals.length === 0 && (res.parked || []).length > 0 && <Parked rows={res.parked} onChanged={reload} />}
    </>
  );
  const focus = openRow ? [...new Set([...(openRow.suppliers || []), ...((openRow.drill || {}).plants || []).map((p) => p.facility)])] : null;

  return (
    <div className={`forc-today${panel && openRow ? " forc-today-panel-open" : ""}`} style={{ display: "flex", flexDirection: "column", gap: 20, color: TEXT }}>
      {/* With the side panel open on a wide screen, the page makes room so the table stays fully readable (Dec 24, 2026). */}
      <style>{`@media (min-width: 1100px){ .forc-today-panel-open{ padding-right: min(640px, 45vw); transition: padding-right .15s } }`}</style>
      <style>{`.forc-today :focus-visible{outline:2px solid #9FD63A !important;outline-offset:2px;border-radius:4px}`}</style>
      {/* The Dashboard's components bring their own outer margins; on Today the page's gap does the spacing (Dec 22, 2026). */}
      <style>{`.forc-today-slot > * { margin-top: 0 !important; margin-bottom: 0 !important; } .forc-today-slot:empty { display: none; }`}</style>
      {tick_.length > 0 && (
        <div style={{ ...CARD, display: "flex", alignItems: "center", gap: 14, padding: "8px 12px", overflow: "hidden", whiteSpace: "nowrap", fontSize: 12 }}>
          <span title={tickMine ? "News that names your supplier countries, gateways or part categories" : "Not enough news names your network right now, so this is the general feed"}
                style={{ flexShrink: 0, padding: "3px 9px", borderRadius: 6, background: LIME, color: "#0B1418", fontWeight: 700, letterSpacing: ".06em" }}>
            {tickMine ? "YOUR NETWORK" : "LIVE INTEL"}
          </span>
          {/* The Dashboard's ticker: every headline, about 35 px a second, paused on hover (Dec 22, 2026). */}
          <div style={{ overflow: "hidden", flex: 1, minWidth: 0 }}>
            <div className="forc-today-ticker" style={{ display: "inline-flex", gap: 48, whiteSpace: "nowrap",
              animationPlayState: tickerPaused ? "paused" : undefined,
              animation: `forc-today-ticker ${Math.max(60, Math.round(tick_.reduce((n, x) => n + String(x.source || "").length + String(x.title || "").length, 0) * 0.17 + tick_.length * 1.4))}s linear infinite` }}>
              {[...tick_, ...tick_].map((x, i) => (
                <a key={i} href={x.link} target="_blank" rel="noreferrer" style={{ color: TEXT, textDecoration: "none", flexShrink: 0 }}
                   aria-hidden={i >= tick_.length ? "true" : undefined} tabIndex={i >= tick_.length ? -1 : undefined}>
                  <span style={{ color: "#2EC4A6", marginRight: 6 }}>{x.source}</span>{x.title}
                </a>
              ))}
            </div>
          </div>
          {/* Moving content needs a way to stop it (WCAG 2.2.2), Dec 23, 2026. */}
          <button type="button" onClick={() => setTickerPaused(!tickerPaused)} aria-pressed={tickerPaused}
                  aria-label={tickerPaused ? "Play the news ticker" : "Pause the news ticker"}
                  style={{ flexShrink: 0, padding: "3px 9px", borderRadius: 6, background: "transparent", color: MUTED, border: "1px solid #2B3D45", cursor: "pointer", fontSize: 12 }}>
            {tickerPaused ? "Play" : "Pause"}
          </button>
          <style>{`@keyframes forc-today-ticker { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } } .forc-today-ticker:hover, .forc-today-ticker:focus-within { animation-play-state: paused !important; } @media (prefers-reduced-motion: reduce) { .forc-today-ticker { animation: none !important; } }`}</style>
        </div>
      )}

      {res.example_preview ? (
        // The example network on a free plan shows the full Pro view; say so, and what the account's own data gets (Dec 26, 2026).
        <div role="note" style={{ ...CARD, padding: "10px 14px", borderColor: "rgba(252,211,77,.45)", fontSize: 13.5, color: TEXT, display: "flex", flexWrap: "wrap", gap: "6px 14px", alignItems: "baseline" }}>
          <span><b style={{ color: AMBER }}>Example network, Pro view.</b> You are seeing what Pro and Enterprise add: decisions split by upstream supply chain, with revenue at risk, costed options and Early Warning signals. On your own data, the free plan lists parts to order or expedite, without the chain analysis or dollar figures.</span>
          <button type="button" onClick={() => { try { window.dispatchEvent(new CustomEvent("forc:view", { detail: "billing" })); } catch { /* old browser */ } }}
                  style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, textDecoration: "underline" }}>See plans ›</button>
        </div>
      ) : null}
      <div id="today-headline" style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 16 }}>
        <div style={{ flex: "1 1 480px" }}>
          <h2 style={{ margin: 0, fontSize: 30, lineHeight: 1.2, color: "#FFFFFF" }}>{fullTitle}</h2>
          <div style={{ fontSize: 14, color: MUTED, marginTop: 4 }}>
            {h.decide_parts ? `${h.decide_parts} purchased part${h.decide_parts === 1 ? "" : "s"} behind them` : "Your parts are covered at today's lead times"}
            {h.watching ? ` · ${h.watching} watching` : ""}{h.fine ? ` · ${h.fine} fine` : ""}
            {res.data_as_of ? ` · stock as of ${day(res.data_as_of)}` : ""}
            {res.since && !res.since.count && !(res.in_progress || []).some((a) => a.state === "overdue") && res.since.from ? ` · no change since ${day(res.since.from)}` : ""}
            {" · "}
            <button type="button" onClick={() => setCostsOpen(true)} title="Allocation share, broker premium and the other figures Today, briefs and Cost of waiting use"
                    style={{ all: "unset", cursor: "pointer", color: LIME, textDecoration: "underline" }}>Cost settings</button>
            {res.cached ? <span title="Showing your last result while today's is worked out" style={{ marginLeft: 10, fontSize: 12, fontWeight: 600, color: "#0B1418", background: AMBER, borderRadius: 6, padding: "2px 8px" }}>Updating…</span> : null}
          </div>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          {h.revenue_at_risk_max != null && (h.revenue_likely_max != null
            ? <Stat label="Revenue at risk, likely" value={money(h.revenue_likely_max)} color={RED} sub={`up to ${money(h.revenue_at_risk_max)} if nothing arrives${h.revenue_rows > 1 && topName ? ` · ${topName}, the largest` : ""}`} />
            : <Stat label="Revenue at risk" value={`Up to ${money(h.revenue_at_risk_max)}`} color={RED} sub={h.revenue_rows > 1 ? "largest of your decisions · upper bound" : "upper bound"} />)}
          {h.in_progress > 0 && <Stat label="In progress" value={String(h.in_progress)} color={h.overdue ? RED : AMBER} sub={h.overdue ? `${h.overdue} overdue` : h.closed_week ? `${h.closed_week} closed this week` : "waiting on suppliers"}
                                       onClick={command ? () => openCmdTab("activity") : () => document.getElementById("today-inprogress")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                                       title="Open the actions in progress" />}
          {/* Combined layout: the two service numbers beside the decision numbers, as the Dashboard's top strip (Dec 24, 2026). */}
          {command && (res.health || []).filter((k) => k.key === "otif" || k.key === "supplier_on_time").map((k) => (
            <Stat key={k.key} label={k.key === "otif" ? "OTIF" : "Supplier on time"} value={`${Number(k.value).toFixed(1)}%`}
                  color={k.status === "bad" ? RED : "#FFFFFF"}
                  sub={k.delta != null ? `${k.delta > 0 ? "up" : k.delta < 0 ? "down" : "flat"} ${Math.abs(Number(k.delta)).toFixed(1)} pts` : ""} />
          ))}
          {(() => {
            // Due today counts too, not only passed dates (Dec 24, 2026).
            const dueToday = groups.filter((g) => !g.order_by_passed && g.order_by && inDays(g.order_by) != null && inDays(g.order_by) <= 0).length;
            if (h.passed > 0) return <Stat label="Order-by dates" value={`${h.passed} late`} color={RED} sub={dueToday ? `${dueToday} more due today` : "act on these first"} />;
            if (dueToday > 0) return <Stat label="Order-by dates" value={`${dueToday} due today`} color={AMBER} sub="act on these first" />;
            return h.earliest_order_by ? <Stat label="Earliest order-by" value={day(h.earliest_order_by)} color={AMBER} sub={whenText(h.earliest_order_by)} /> : null;
          })()}
        </div>
      </div>

      <SinceStrip since={res.since} overdue={(res.in_progress || []).filter((a) => a.state === "overdue")} />

      {/* Team lens (Dec 24, 2026): only when the account's team switch is on. Decisions is the page as before. */}
      {teamOn && (!command || showTeam || !(groups.length > 0 || signals.length > 0)) && <LensToggle lens={lens} setLens={setLens} />}
      {showTeam && (
        <TeamView tick={tick} onChanged={reload} onOpenDecision={(id) => { setLens("decisions"); setOpenId(id); }}
                  onShowInProgress={() => { setLens("decisions"); setTimeout(() => document.getElementById("forc-in-progress")?.scrollIntoView({ behavior: "smooth" }), 60); }} />
      )}

      {/* Safety stock under target or falling fast, not already a decision above (Dec 26, 2026). */}
      {!showTeam && (res.stock_alerts || []).length > 0 && (
        <div data-testid="today-stock-alerts" style={{ ...CARD, padding: "10px 14px", marginTop: 12, fontSize: 13, color: MUTED, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between" }}>
          <span>
            <b style={{ color: AMBER }}>Safety stock: {res.stock_alerts.length} alert{res.stock_alerts.length === 1 ? "" : "s"}.</b>{" "}
            {res.stock_alerts.slice(0, 2).map((a) => `${a.sku} at ${a.facility} (${(a.reasons || []).join(", ")})`).join("; ")}
            {res.stock_alerts.length > 2 ? ` and ${res.stock_alerts.length - 2} more` : ""}.
          </span>
          {onOpenBuffer && (
            <button type="button" onClick={onOpenBuffer} style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, textDecoration: "underline" }}>Open Safety Stock ›</button>
          )}
        </div>
      )}
      {costsOpen && <BriefCostSettings onClose={() => { setCostsOpen(false); reload(); }} />}

      {/* Done for today (Dec 28, 2026): every decision acted on and nothing left to check. */}
      {doneToday ? (() => {
        const ip = res.in_progress || [];
        const dates = ip.map((a) => a.expected).filter(Boolean).sort();
        const first = dates[0];
        const due = first ? ip.filter((a) => a.expected === first).map((a) => String(a.title || "").replace(/ shortage$/, "")) : [];
        return (
          <section id="today-done" style={{ ...CARD, padding: "18px 20px", borderColor: "rgba(159,214,58,.45)", display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
              <svg width="40" height="40" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" fill="none" stroke={LIME} strokeWidth="4"></circle><path d="M20 33 L28 41 L44 24" fill="none" stroke={LIME} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"></path></svg>
              <div>
                <div style={{ fontSize: 20, fontWeight: 700, color: "#FFFFFF" }}>You're done for today</div>
                <div style={{ fontSize: 13.5, color: MUTED, marginTop: 2 }}>
                  {ip.length} in progress, nothing left to decide.{first ? ` Next look: ${day(first)}${due.length ? ` (${due.join(", ")})` : ""}.` : ""}
                </div>
              </div>
            </div>
            <button type="button" onClick={() => { openCmdTab("activity"); setTimeout(() => document.getElementById("today-tabs")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); }}
                    style={{ padding: "9px 14px", borderRadius: 10, background: "transparent", color: LIME, border: `1px solid ${LIME}`, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
              See what's in progress
            </button>
          </section>
        );
      })() : null}
      {!showTeam ? checkEl : null}
      {decideEl}
      {askTop && wide ? askEl : null}
      {/* Combined layout (Dec 24, 2026): briefs that suggest an action but have no part row sit with the decisions. */}
      {command && !showTeam ? <BriefRows decisions={groups} inProgress={res.in_progress || []} onOpenBrief={onOpenBrief} /> : null}

      {command ? null : teamOn ? <div id="forc-in-progress" className="forc-ip"><style>{".forc-ip:empty{display:none}"}</style><InProgress rows={res.in_progress} onChanged={reload} showOwner={teamOn} onOpen={setOpenId} compact={!!(panel && openRow)} /></div>
              : <InProgress rows={res.in_progress} onChanged={reload} showOwner={teamOn} onOpen={setOpenId} compact={!!(panel && openRow)} />}
      {command ? null : <Closed rows={res.closed} />}

      {/* Side panel (Dec 24, 2026): the opened row's detail beside the table, only when the account's switch is on. */}
      {panel && (
        <SidePanel open={!!openRow} onClose={closePanel} title={openRow ? openRow.name || openRow.title : ""}
                   subtitle={openRow && (openRow.parts || []).length ? `Parts: ${openRow.parts.join(", ")}` : ""}>
          {openRow ? <RowDetail g={openRow} actId={actId} setActId={setActId} setOpenId={setOpenId} onChanged={reload} renderActions={renderActions} onOpen={openFromPanel} onActed={acted}
                                inProgress={(res.in_progress || []).find((a) => a.decision && a.decision.id === openRow.id) || null}
                                onAsk={askTop ? askAbout : null}
                                top={<><HowSure g={openRow} onChanged={reload} /><AcceptedBriefNote g={openRow} onOpenBrief={onOpenBrief} /></>}
                                between={<>
                                  <ActOrWait g={openRow} onCheck={planFromPanel ? () => planFromPanel(openRow) : null} />
                                  <KeepsComingBack g={openRow} />
                                  <WhoItHits g={openRow} />
                                  <NearSuppliers g={openRow} incidents={res.incidents} />
                                  <LiveQuotes g={openRow} brokerDays={(res.rules || {}).broker_days || 14} />
                                  {planFromPanel && (
                                    <div style={{ fontSize: 13, color: MUTED }}>
                                      Need a full what-if?{" "}
                                      <button type="button" onClick={() => planFromPanel(openRow)}
                                              style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, textDecoration: "underline" }}>
                                        Test it in Simulate ›
                                      </button>
                                      {openRow.sim_scenario_cut ? (
                                        <>
                                          {" (the lead-time stretch this row prices), or "}
                                          <button type="button" onClick={() => planFromPanel({ ...openRow, sim_scenario: openRow.sim_scenario_cut })}
                                                  style={{ all: "unset", cursor: "pointer", color: LIME, textDecoration: "underline" }}>
                                            test a full cut ›
                                          </button>
                                        </>
                                      ) : null}
                                      {command && sections.ask ? (
                                        <>
                                          {" or "}
                                          <button type="button" onClick={() => {
                                            // Ask about this decision, the question filled in and editable (Dec 25, 2026).
                                            askAbout(openRow);
                                          }} style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, textDecoration: "underline" }}>
                                            Ask about this ›
                                          </button>
                                        </>
                                      ) : null}
                                      
                                    </div>
                                  )}
                                </>} /> : null}
        </SidePanel>
      )}

      {!command && (
        <>
      {/* How the network is running sits under the decisions: the plan above already says what to do (Dec 23, 2026). */}
      {sections.brief ? <section className="forc-today-slot" style={{ minWidth: 0 }}>{sections.brief}</section> : null}

      {sections.ask ? <section id="today-ask" className="forc-today-slot" style={{ minWidth: 0 }}>{sections.ask}</section> : null}

      {((res.watching || []).length > 0 || dated.length > 0) && (
        <section style={{ ...CARD, padding: "14px 18px", display: "flex", flexWrap: "wrap", gap: "8px 28px", alignItems: "baseline" }}>
          <h3 style={{ margin: 0, fontSize: 14.5, color: "#FFFFFF" }}>Watching, no action yet</h3>
          {datedEl}
          {res.watching.map((r) => (
            <span key={r.sku} style={{ fontSize: 13 }} title={r.recheck ? `Re-check: ${r.recheck.why}` : undefined}><b style={{ color: "#FFFFFF" }}>{r.sku}</b> · {(r.why[0] || {}).label || "watching"}{r.recheck ? <span style={{ color: DIM }}> · re-check {day(r.recheck.date)}</span> : null}</span>
          ))}
        </section>
      )}

      {/* Two columns that end level: where (map, then the network) beside what is happening (incidents, then health). */}
      <section id="today-map" style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
        <div style={{ flex: "7 1 460px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ ...CARD, overflow: "hidden" }}>{renderMap ? renderMap(health, focus) : null}</div>
        </div>
        <div style={{ flex: "5 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <Incidents data={res.incidents} />
          <Health items={res.health} />
          {/* Under health, not under the map: the two columns end at about the same height (Dec 23, 2026). */}
          {networkStrip ? <div className="forc-today-slot" style={{ minWidth: 0 }}>{networkStrip}</div> : null}
        </div>
      </section>

      <MoreTabs sections={sections} />

        </>
      )}
      {command && <CommandTabs tabs={[
        { key: "now", label: "Happening now", body: (
          <section id="today-map" style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
            <div style={{ flex: "7 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ ...CARD, overflow: "hidden" }}>{renderMap ? renderMap(health, focus) : null}</div>
              {networkStrip ? <div className="forc-today-slot" style={{ minWidth: 0 }}>{networkStrip}</div> : null}
            </div>
            <div style={{ flex: "5 1 340px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
              <Feed incidents={res.incidents} decisions={groups}
                    onAct={(id) => { setLens("decisions"); setOpenId(id); setTimeout(() => document.getElementById("today-table")?.scrollIntoView({ behavior: "smooth" }), 60); }} />
              {((res.watching || []).length > 0 || dated.length > 0) && (
                <section style={{ ...CARD, padding: "12px 16px", display: "flex", flexDirection: "column", gap: 6 }}>
                  <h4 style={{ margin: 0, fontSize: 14, color: "#FFFFFF" }}>Watching, no action yet</h4>
                  {datedEl}
                  {res.watching.map((r) => (
                    <span key={r.sku} style={{ fontSize: 13 }} title={r.recheck ? `Re-check: ${r.recheck.why}` : undefined}><b style={{ color: "#FFFFFF" }}>{r.sku}</b> · {(r.why[0] || {}).label || "watching"}{r.recheck ? <span style={{ color: DIM }}> · re-check {day(r.recheck.date)}</span> : null}</span>
                  ))}
                </section>
              )}
            </div>
          </section>
        ) },
        { key: "health", label: "Network health", body: (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {sections.brief ? <div className="forc-today-slot" style={{ minWidth: 0 }}>{sections.brief}</div> : null}
            {sections.kpiGrid ? <div className="forc-today-slot" style={{ minWidth: 0 }}>{sections.kpiGrid}</div> : <Health items={res.health} />}
            {sections.partsAtRisk ? <div className="forc-today-slot" style={{ minWidth: 0 }}>{sections.partsAtRisk}</div> : null}
          </div>
        ) },
        { key: "risk", label: "Country risk and exposure", body: (
          <section style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-start" }}>
            {sections.riskCountries ? <div className="forc-today-slot" style={{ flex: "1 1 420px", minWidth: 0 }}>{sections.riskCountries}</div> : null}
            {sections.riskExposure ? <div className="forc-today-slot" style={{ flex: "1 1 360px", minWidth: 0 }}>{sections.riskExposure}</div> : null}
            {!sections.riskCountries && sections.riskSide ? <div className="forc-today-slot" style={{ minWidth: 0 }}>{sections.riskSide}</div> : null}
          </section>
        ) },
        { key: "activity", label: `Activity${(res.in_progress || []).length ? ` (${res.in_progress.length} in progress)` : ""}`, body: (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* The week on one page, to send on (Dec 24, 2026). */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, color: MUTED }}>Actions taken, closed and still open, what got worse, and what comes up next week.</span>
              <button type="button" title="Opens print; choose Save as PDF to send it on."
                      onClick={() => printWeekly(() => fetch(`${getApiBase()}/api/today/weekly`, { headers: { Authorization: `Bearer ${token()}` } }).then((r) => r.json()))}
                      style={{ padding: "7px 14px", borderRadius: 8, background: "transparent", color: LIME, border: `1px solid ${LIME}`, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
                Weekly status
              </button>
            </div>
            <div id="forc-in-progress" className="forc-ip"><style>{".forc-ip:empty{display:none}"}</style><InProgress rows={res.in_progress} onChanged={reload} showOwner={teamOn} onOpen={setOpenId} compact={!!(panel && openRow)} /></div>
            <Closed rows={res.closed} />
            {(sections.briefs || sections.briefsAll) ? <div className="forc-today-slot" style={{ minWidth: 0 }}>{sections.briefs || sections.briefsAll}</div> : null}
            {sections.latestRun ? <div className="forc-today-slot" style={{ minWidth: 0 }}>{sections.latestRun}</div> : null}
          </div>
        ) },
        // Quarters out: concentration, supplier scorecard and structural moves (Dec 24, 2026).
        { key: "supply", label: "Supply base", body: <SupplyBase onOpenBuffer={onOpenBuffer} /> },
        // Ask your network now sits once, above Decide now (Dec 28, 2026); this tab points there rather than holding a copy.
        { key: "ask", label: "Ask your network", body: sections.ask ? (
          <div style={{ fontSize: 13.5, color: MUTED }}>
            Ask your network has its own box on Today.{" "}
            <button type="button" onClick={() => document.getElementById("today-ask")?.scrollIntoView({ behavior: "smooth", block: "start" })}
                    style={{ all: "unset", cursor: "pointer", color: LIME, fontWeight: 700, textDecoration: "underline" }}>Go to it ›</button>
          </div>
        ) : null },
      ]} />}

      <div style={{ fontSize: 12, color: DIM }}>
        Every number here comes from one run of your stock, open POs and the latest signals ({res.generated_at ? new Date(res.generated_at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}), the same figures Early Warning and Parts at risk show.{" "}
        <button type="button" onClick={onOpenDashboard} style={{ color: LIME, background: "none", border: "none", cursor: "pointer", padding: 0, textDecoration: "underline", fontSize: 12 }}>Open Network health</button>
      </div>
    </div>
  );
}
