/**
 * Supply base (Dec 24, 2026): the quarters-out view on Today. Concentration per part, a supplier scorecard and a short
 * list of structural moves, each opening the tool that does the work: Find alternates (the existing scout), Buffer
 * (the Safety Stock view) or the supplier's scorecard row. From GET /api/today/supply-base (supply_base.py).
 */
import React, { useEffect, useState } from "react";
import { getApiBase } from "../../../config/apiBase";
import ScoutPanel from "../briefs/ScoutPanel";

const LIME = "#9FD63A";
const TEXT = "#E2E8F0";
const MUTED = "#94A3B8";
const DIM = "#7F8FA4";
const RED = "#F59E8B";
const AMBER = "#F5C451";
const CARD = { background: "#111B21", border: "1px solid #1f3a2e", borderRadius: 14 };
const th = { textAlign: "left", fontSize: 11.5, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: MUTED, padding: "10px 12px", borderBottom: "1px solid #22323A", background: "#0F1C22" };
const td = { padding: "10px 12px", borderBottom: "1px solid #1B2A31", verticalAlign: "top", fontSize: 13.5, color: TEXT };
const sub = { fontSize: 12, color: DIM, marginTop: 2 };
const token = () => localStorage.getItem("token") || localStorage.getItem("access_token") || "";
const btn = (primary) => ({ padding: "6px 12px", borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
  background: primary ? LIME : "transparent", color: primary ? "#0B1418" : LIME, border: `1px solid ${LIME}` });
const Tag = ({ c, children, title }) => (
  <span title={title} style={{ display: "inline-block", fontSize: 11, fontWeight: 700, color: c, border: `1px solid ${c}`, borderRadius: 6, padding: "0 6px", marginRight: 6, marginBottom: 3, whiteSpace: "nowrap" }}>{children}</span>
);
const ACTION = { scout: "Find alternates", buffer: "Open Buffer", review: "See scorecard" };

function Trend({ now, before, unit, better }) {
  if (now == null) return <span style={{ color: DIM }}>no deliveries</span>;
  const diff = before == null ? null : now - before;
  const worse = diff != null && (better === "up" ? diff < 0 : diff > 0);
  return (
    <span>{now}{unit}
      {diff != null && Math.abs(diff) >= 0.5
        ? <span style={{ color: worse ? RED : LIME, marginLeft: 6, fontSize: 12 }}>{diff > 0 ? "up" : "down"} {Math.abs(Math.round(diff * 10) / 10)}{unit === "%" ? " pts" : unit}</span>
        : <span style={{ color: DIM, marginLeft: 6, fontSize: 12 }}>steady</span>}
    </span>
  );
}

export default function SupplyBase({ onOpenBuffer }) {
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const [scoutFor, setScoutFor] = useState(null);   // the recommendation whose Find alternates panel is open
  const [hl, setHl] = useState(null);               // the supplier row a review recommendation points at
  useEffect(() => {
    fetch(`${getApiBase()}/api/today/supply-base`, { headers: { Authorization: `Bearer ${token()}` } })
      .then((r) => r.json()).then(setRes).catch(() => setErr("Could not load the supply base."));
  }, []);
  if (err) return <div style={{ ...CARD, padding: 14, color: RED, fontSize: 13.5 }}>{err}</div>;
  if (!res) return <div style={{ ...CARD, padding: 14, color: MUTED, fontSize: 13.5 }}>Loading your supply base...</div>;
  if (res.status !== "ok") return <div style={{ ...CARD, padding: 14, color: MUTED, fontSize: 13.5 }}>{res.message || "Load your network to see your supply base."}</div>;
  const s = res.summary;

  const act = (r) => {
    if (r.action === "scout") setScoutFor(scoutFor === r ? null : r);
    else if (r.action === "buffer") onOpenBuffer?.();
    else if (r.action === "review") {
      setHl(r.supplier);
      document.getElementById(`sb-sup-${r.supplier}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ fontSize: 14, color: TEXT }}>
        <b style={{ color: "#FFFFFF" }}>{s.single_source} of {s.parts}</b> purchased parts have a single source
        {s.one_country ? <>, <b style={{ color: "#FFFFFF" }}>{s.one_country}</b> more rely on one country</> : null}
        {s.chokepoint ? <>, <b style={{ color: "#FFFFFF" }}>{s.chokepoint}</b> route through a chokepoint</> : null}
        {s.review ? <>, and <b style={{ color: RED }}>{s.review}</b> {s.review === 1 ? "supplier needs" : "suppliers need"} a review</> : null}.
        {res.history_days < 14 ? <div style={sub}>Recurring shortages build up from Today's daily history ({res.history_days} day{res.history_days === 1 ? "" : "s"} so far).</div> : null}
      </div>

      <section aria-label="Structural moves">
        <h3 style={{ margin: "0 0 8px", fontSize: 15, color: "#FFFFFF" }}>Structural moves</h3>
        {!res.recommendations.length ? (
          <div style={{ ...CARD, padding: 14, color: MUTED, fontSize: 13.5 }}>Nothing structural stands out: no part that keeps running short or is on today's list depends on one supplier or one country.</div>
        ) : (
          <div style={{ ...CARD, padding: "4px 16px" }}>
            {res.recommendations.map((r, i) => (
              <div key={i} style={{ padding: "12px 0", borderBottom: i < res.recommendations.length - 1 ? "1px solid #1B2A31" : "none" }}>
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap" }}>
                  <div style={{ flex: "1 1 420px", minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: "#FFFFFF", fontSize: 14 }}>{r.title}</div>
                    <div style={{ fontSize: 12.5, color: MUTED, marginTop: 2 }}>{r.why}</div>
                  </div>
                  <button type="button" onClick={() => act(r)} style={btn(r.action === "scout")} aria-expanded={r.action === "scout" ? scoutFor === r : undefined}>
                    {r.action === "scout" && scoutFor === r ? "Hide" : ACTION[r.action]}
                  </button>
                </div>
                {scoutFor === r ? (
                  <div style={{ marginTop: 10 }}>
                    <ScoutPanel source={`supplybase:${r.parts.join(",")}`} prefill={{ category: r.category || r.parts.join(", "), region: r.region || "" }} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-label="Concentration by part">
        <h3 style={{ margin: "0 0 8px", fontSize: 15, color: "#FFFFFF" }}>Concentration by part</h3>
        <div style={{ ...CARD, overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 760, borderCollapse: "separate", borderSpacing: 0 }}>
            <thead><tr>
              <th scope="col" style={th}>Part</th><th scope="col" style={th}>Suppliers</th><th scope="col" style={th}>Concentration</th>
              <th scope="col" style={th}>Buffer (thinnest plant)</th><th scope="col" style={th}>Today</th>
            </tr></thead>
            <tbody>
              {res.parts.map((p) => (
                <tr key={p.sku}>
                  <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 700, color: "#FFFFFF" }}>{p.sku}</th>
                  <td style={td}>{p.suppliers.join(", ")}<div style={sub}>{p.countries.join(", ")}</div></td>
                  <td style={td}>
                    {p.single_source ? <Tag c={RED}>Single source</Tag> : null}
                    {p.one_country ? <Tag c={AMBER}>One country</Tag> : null}
                    {p.chokepoints.length ? <Tag c={MUTED} title={p.chokepoints.join(", ")}>{p.chokepoints.length} chokepoint{p.chokepoints.length === 1 ? "" : "s"}</Tag> : null}
                    {!p.single_source && !p.one_country && !p.chokepoints.length ? <span style={{ color: DIM }}>spread</span> : null}
                    {p.chokepoints.length ? <div style={sub}>{p.chokepoints[0]}{p.chokepoints.length > 1 ? ` and ${p.chokepoints.length - 1} more` : ""}</div> : null}
                  </td>
                  <td style={td}>
                    {p.buffer ? (
                      <>
                        <span style={{ color: p.buffer.below ? RED : TEXT }}>{p.buffer.doh} days</span>
                        <span style={{ color: DIM }}>{p.buffer.floor != null ? ` vs ${p.buffer.floor}-day floor` : " · no floor set"}</span>
                        <div style={sub}>{p.buffer.facility}</div>
                      </>
                    ) : <span style={{ color: DIM }}>no stock data</span>}
                  </td>
                  <td style={td}>
                    {p.decision ? <Tag c={LIME}>On today's list</Tag> : null}
                    {p.recurring ? <Tag c={AMBER} title={`Short in ${p.recurring} separate episodes in 90 days`}>Recurring</Tag> : null}
                    {!p.decision && !p.recurring ? <span style={{ color: DIM }}>none</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Supplier scorecard">
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap", margin: "0 0 8px" }}>
          <h3 style={{ margin: 0, fontSize: 15, color: "#FFFFFF" }}>Supplier scorecard</h3>
          {/* Compliance screening from where supplier reviews start (Dec 25, 2026). */}
          <button type="button" onClick={() => { try { sessionStorage.setItem("forc_ri_tab", "supplierlist"); } catch { /* storage unavailable */ } window.dispatchEvent(new CustomEvent("forc:view", { detail: "risk" })); }}
                  style={{ all: "unset", cursor: "pointer", color: "#9FD63A", fontWeight: 700, fontSize: 13, textDecoration: "underline" }}>
            Screen these suppliers ›
          </button>
        </div>
        <div style={{ ...CARD, overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 760, borderCollapse: "separate", borderSpacing: 0 }}>
            <thead><tr>
              <th scope="col" style={th}>Supplier</th><th scope="col" style={th}>Parts</th><th scope="col" style={th}>On time</th>
              <th scope="col" style={th}>Lead time</th><th scope="col" style={th}>Overdue POs</th>
            </tr></thead>
            <tbody>
              {res.suppliers.map((x) => (
                <tr key={x.supplier} id={`sb-sup-${x.supplier}`} style={{ background: hl === x.supplier ? "rgba(245,158,139,.08)" : undefined }}>
                  <th scope="row" style={{ ...td, textAlign: "left" }}>
                    <div style={{ fontWeight: 700, color: "#FFFFFF" }}>{x.supplier}{x.review ? <span style={{ marginLeft: 8 }}><Tag c={RED}>Review</Tag></span> : null}</div>
                    <div style={sub}>{x.country || "country not set"}{x.decisions.length ? ` · behind ${x.decisions.length} decision${x.decisions.length === 1 ? "" : "s"} today` : ""}</div>
                  </th>
                  <td style={td}>{x.parts.join(", ")}{x.sole_for.length ? <div style={{ ...sub, color: AMBER }}>Only source for {x.sole_for.join(", ")}</div> : null}</td>
                  <td style={td}><Trend now={x.on_time} before={x.on_time_prior} unit="%" better="up" /></td>
                  <td style={td}><Trend now={x.lead_time} before={x.lead_time_prior} unit=" days" better="down" /></td>
                  <td style={{ ...td, color: x.overdue ? RED : TEXT }}>{x.overdue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ ...sub, marginTop: 6 }}>On time and lead time: deliveries received this period against the period before, as in the Dashboard's supplier review.</div>
      </section>
    </div>
  );
}
