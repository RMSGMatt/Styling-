/**
 * Decide now, supplier by supplier (Dec 24, 2026): the buyer's chase list. Each supplier behind today's decisions, with
 * the decisions and parts it is in, its late POs on those parts, and its on-time delivery and lead time against the
 * period before. From GET /api/today (te.by_supplier). A decision opens the same row or side panel as By decision.
 */
import React from "react";

const LIME = "#9FD63A";
const TEXT = "#E2E8F0";
const MUTED = "#94A3B8";
const DIM = "#7F8FA4";
const RED = "#F59E8B";
const AMBER = "#F5C451";
const CARD = { background: "#111B21", border: "1px solid #1f3a2e", borderRadius: 14 };
const th = { textAlign: "left", fontSize: 11.5, fontWeight: 600, letterSpacing: ".04em", textTransform: "uppercase", color: MUTED, padding: "10px 12px", borderBottom: "1px solid #22323A", background: "#0F1C22" };
const td = { padding: "11px 12px", borderBottom: "1px solid #1B2A31", verticalAlign: "top", fontSize: 13.5, color: TEXT };
const day = (iso) => {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

function Trend({ now, before, unit, better }) {
  if (now == null) return <span style={{ color: DIM }}>no deliveries this period</span>;
  const diff = before == null ? null : now - before;
  const worse = diff != null && (better === "up" ? diff < 0 : diff > 0);
  return (
    <span>
      {now}{unit}
      {diff != null && Math.abs(diff) >= 0.5 ? (
        <span style={{ color: worse ? RED : LIME, marginLeft: 6, fontSize: 12.5 }}>
          {diff > 0 ? "up" : "down"} {Math.abs(Math.round(diff * 10) / 10)}{unit === "%" ? " pts" : unit}
        </span>
      ) : <span style={{ color: DIM, marginLeft: 6, fontSize: 12.5 }}>steady</span>}
    </span>
  );
}

export default function SupplierView({ suppliers, onOpenDecision }) {
  if (!suppliers || !suppliers.length) {
    return <div style={{ ...CARD, padding: 14, fontSize: 13.5, color: MUTED }}>No supplier is behind today's decisions.</div>;
  }
  return (
    <div style={{ ...CARD, overflowX: "auto" }}>
      <table style={{ width: "100%", minWidth: 760, borderCollapse: "separate", borderSpacing: 0 }}>
        <thead>
          <tr>
            <th scope="col" style={th}>Supplier</th>
            <th scope="col" style={th}>Decisions it is in</th>
            <th scope="col" style={th}>Late POs on these parts</th>
            <th scope="col" style={th}>On time</th>
            <th scope="col" style={th}>Lead time</th>
          </tr>
        </thead>
        <tbody>
          {suppliers.map((s) => (
            <tr key={s.supplier}>
              <th scope="row" style={{ ...td, textAlign: "left" }}>
                <div style={{ fontWeight: 700, color: "#FFFFFF" }}>{s.supplier}</div>
                <div style={{ fontSize: 12, color: DIM }}>{[s.country, s.parts.join(", ")].filter(Boolean).join(" · ")}</div>
              </th>
              <td style={td}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {s.decisions.map((d) => (
                    <button key={d.id} type="button" onClick={() => onOpenDecision?.(d.id)}
                            style={{ all: "unset", cursor: "pointer", fontSize: 12.5, fontWeight: 700, color: d.order_by_passed ? RED : LIME,
                                     border: `1px solid ${d.order_by_passed ? RED : LIME}`, borderRadius: 6, padding: "1px 8px" }}>
                      {d.title}{d.runs_short ? ` · ${day(d.runs_short)}` : ""}
                    </button>
                  ))}
                </div>
              </td>
              <td style={td}>
                {s.late_pos.length ? (
                  <>
                    <div style={{ fontWeight: 700, color: RED }}>{s.late_pos.length} late</div>
                    <div style={{ fontSize: 12, color: DIM }}>
                      {s.late_pos.slice(0, 3).map((p) => `${p.po_id}: ${p.sku} ${Math.round(p.open_qty || 0).toLocaleString()} due ${day(p.promised_date)}`).join(" · ")}
                      {s.late_pos.length > 3 ? ` · and ${s.late_pos.length - 3} more` : ""}
                    </div>
                  </>
                ) : <span style={{ color: DIM }}>{s.open_pos ? `${s.open_pos} open, none late` : "no open POs on these parts"}</span>}
              </td>
              <td style={td}><Trend now={s.on_time} before={s.on_time_prior} unit="%" better="up" /></td>
              <td style={td}><Trend now={s.lead_time} before={s.lead_time_prior} unit=" days" better="down" /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ padding: "8px 12px", fontSize: 12, color: DIM }}>On time and lead time: deliveries received this period against the period before. Click a decision to open it.</div>
    </div>
  );
}
