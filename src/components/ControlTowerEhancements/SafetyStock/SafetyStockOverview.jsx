// Safety Stock overview (Dec 30, 2026): how many parts sit in each rank, and every part on one scale of days on hand
// as a share of its target. A tile or a band filters the table below.
import React from "react";

const BANDS = [
  { k: "S", from: 0, to: 30, color: "#ef4444", label: "S", text: "Severe", sub: "under 30%" },
  { k: "C", from: 30, to: 60, color: "#f87171", label: "C", text: "Well below", sub: "30 to 59%" },
  { k: "B", from: 60, to: 85, color: "#f59e0b", label: "B", text: "Below", sub: "60 to 84%" },
  { k: "A", from: 85, to: 200, color: "#22c55e", label: "A", text: "On target", sub: "85% or more" },
  { k: "X", from: 200, to: 300, color: "#3b82f6", label: "X", text: "Excess", sub: "over 200%" },
];
const MAX = 300;
const W = 1000, H = 150, L = 28, R = 28, TOP = 18, BOT = 34;
const xOf = (pct) => L + (Math.min(Math.max(pct, 0), MAX) / MAX) * (W - L - R);

export default function SafetyStockOverview({ rows, filter, onFilter }) {
  const ranked = (rows || []).filter((r) => r.rank);
  if (!ranked.length) return null;
  const count = Object.fromEntries(BANDS.map((b) => [b.k, ranked.filter((r) => r.rank === b.k).length]));
  const flagged = ranked.filter((r) => r.rank_note).length;
  const total = ranked.length;
  const healthy = (count.A || 0) + (count.X || 0);
  const pick = (k) => onFilter(filter === k ? null : k);
  // Dots stacked within their own column of the scale, so parts at the same share do not hide each other.
  const lanes = {};
  const dots = ranked.map((r) => {
    const x = xOf(r.score_pct || 0);
    const col = Math.round(x / 14);
    const n = (lanes[col] = (lanes[col] || 0) + 1) - 1;
    const y = H - BOT - 10 - (n % 6) * 15;
    const band = BANDS.find((b) => b.k === r.rank) || BANDS[3];
    return { r, x, y, color: band.color };
  });
  return (
    <div className="rounded-2xl mb-4 p-4" style={{ background: "rgba(9,25,19,0.5)", border: "1px solid rgba(159,214,58,0.2)" }} data-testid="ss-overview">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <div className="text-sm" style={{ color: "#E2E8F0" }}>
          <b style={{ color: "#fff", fontSize: 18 }}>{Math.round((healthy / total) * 100)}%</b> of {total} part-sites at or above 85% of target
          {flagged ? <span style={{ color: "#FCD34D" }}> · {flagged} with enough on the shelf but supply running short within 14 days</span> : null}
        </div>
        {filter ? (
          <button type="button" onClick={() => onFilter(null)} className="text-xs underline" style={{ color: "#9FD63A", background: "none", border: 0, cursor: "pointer" }}>
            Showing rank {filter} only · show all
          </button>
        ) : <span className="text-xs" style={{ color: "#64748B" }}>Click a rank to filter the table</span>}
      </div>

      <div className="grid gap-2 mb-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
        {["S", "C", "B", "A", "X"].map((k) => {
          const b = BANDS.find((x) => x.k === k);
          const on = filter === k;
          return (
            <button key={k} type="button" onClick={() => pick(k)} aria-pressed={on}
                    className="rounded-xl px-3 py-2 text-left"
                    style={{ background: on ? `${b.color}33` : "rgba(2,6,23,0.35)", border: `1px solid ${on ? b.color : `${b.color}55`}`, cursor: "pointer" }}>
              <div className="flex items-baseline gap-2">
                <span style={{ color: b.color, fontWeight: 800, fontSize: 22 }}>{count[k] || 0}</span>
                <span style={{ color: "#fff", fontWeight: 700 }}>{b.label}</span>
              </div>
              <div className="text-xs" style={{ color: "#94A3B8" }}>{b.text}, {b.sub}</div>
            </button>
          );
        })}
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Days on hand as a share of target for ${total} part-sites`} style={{ display: "block" }}>
        {BANDS.map((b) => (
          <g key={b.k} onClick={() => pick(b.k)} style={{ cursor: "pointer" }}>
            <rect x={xOf(b.from)} y={TOP} width={xOf(b.to) - xOf(b.from)} height={H - TOP - BOT} fill={b.color}
                  fillOpacity={filter && filter !== b.k ? 0.04 : 0.12} />
            <text x={(xOf(b.from) + xOf(b.to)) / 2} y={TOP + 14} textAnchor="middle" fontSize="13" fontWeight="700" fill={b.color}>{b.label}</text>
          </g>
        ))}
        {[0, 30, 60, 85, 100, 200, 300].map((t) => (
          <g key={t}>
            <line x1={xOf(t)} x2={xOf(t)} y1={TOP} y2={H - BOT} stroke={t === 100 ? "#9FD63A" : "#334155"} strokeDasharray={t === 100 ? "4 4" : undefined} />
            <text x={xOf(t)} y={H - BOT + 16} textAnchor="middle" fontSize="12" fill={t === 100 ? "#9FD63A" : "#64748B"}>{t === 300 ? "300%+" : `${t}%`}</text>
          </g>
        ))}
        <text x={xOf(100) + 6} y={H - BOT - 4} fontSize="11" fill="#9FD63A">target</text>
        {dots.map(({ r, x, y, color }, i) => (
          <circle key={i} cx={x} cy={y} r={r.rank_note ? 6 : 5} fill={color}
                  fillOpacity={filter && filter !== r.rank ? 0.15 : 0.9}
                  stroke={r.rank_note ? "#FCD34D" : "#0B1220"} strokeWidth={r.rank_note ? 2 : 1}>
            <title>{`${r.sku} at ${r.facility}: ${Math.round(r.score_pct)}% of a ${r.target_doh}-day target${r.rank_note ? `. ${r.rank_note}` : ""}`}</title>
          </circle>
        ))}
      </svg>
      <div className="text-xs mt-1" style={{ color: "#64748B" }}>
        Each dot is a part at a plant: days on hand as a share of its shelf target. Gold rings: enough on the shelf, but Today shows supply running short within 14 days.
      </div>
    </div>
  );
}
