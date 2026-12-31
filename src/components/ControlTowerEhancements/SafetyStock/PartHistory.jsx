// Part history (Dec 30, 2026): one part at one plant over the last 12 months, days on hand against its shelf target,
// on the same S, C, B, A and X bands as the page. Opened from a part in the Safety Stock table.
import React, { useEffect, useRef, useState } from "react";
import { getApiBase } from "../../../config/apiBase";

const BANDS = [
  { k: "S", lo: 0, hi: 0.3, color: "#ef4444" },
  { k: "C", lo: 0.3, hi: 0.6, color: "#f87171" },
  { k: "B", lo: 0.6, hi: 0.85, color: "#f59e0b" },
  { k: "A", lo: 0.85, hi: 2, color: "#22c55e" },
  { k: "X", lo: 2, hi: 99, color: "#3b82f6" },
];
const RANK_COLOR = Object.fromEntries(BANDS.map((b) => [b.k, b.color]));
const W = 1000, H = 260, L = 50, R = 24, T = 12, B = 30;
const fmtDay = (iso) => {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

export default function PartHistory({ facility, sku, onClose }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [hover, setHover] = useState(null);
  const ref = useRef(null);

  useEffect(() => {
    let off = false;
    setData(null); setErr(""); setHover(null);
    const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
    const q = new URLSearchParams({ facility, sku }).toString();
    fetch(`${getApiBase()}/api/safety-stock/history?${q}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => { if (!off) { if (ok) setData(j); else setErr(j.message || j.reason || "History is not available."); } })
      .catch(() => { if (!off) setErr("History is not available right now."); });
    ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return () => { off = true; };
  }, [facility, sku]);

  const pts = data?.points || [];
  const s = data?.summary || {};
  const t0 = pts.length ? new Date(`${pts[0].date}T00:00:00`).getTime() : 0;
  const t1 = pts.length ? new Date(`${pts[pts.length - 1].date}T00:00:00`).getTime() : 1;
  const span = Math.max(1, t1 - t0);
  const maxTarget = Math.max(1, ...pts.map((p) => p.target));
  const top = Math.max(maxTarget * 2.4, ...pts.map((p) => p.doh)) * 1.05;
  const x = (iso) => L + ((new Date(`${iso}T00:00:00`).getTime() - t0) / span) * (W - L - R);
  const y = (v) => H - B - (Math.min(v, top) / top) * (H - T - B);
  const lastTarget = pts.length ? pts[pts.length - 1].target : 0;
  const months = [];
  if (pts.length > 1) {
    const d = new Date(t0); d.setDate(1); d.setMonth(d.getMonth() + 1);
    while (d.getTime() <= t1) { months.push(new Date(d)); d.setMonth(d.getMonth() + 1); }
  }
  const tone = (v) => (v >= 85 ? "#22c55e" : v >= 60 ? "#f59e0b" : "#f87171");

  return (
    <div ref={ref} className="rounded-2xl mb-4 p-4" style={{ background: "rgba(9,25,19,0.5)", border: "1px solid rgba(159,214,58,0.25)" }} data-testid="ss-part-history">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <div style={{ color: "#E2E8F0" }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: "#fff" }}>{sku} at {facility}</span>
          <span className="text-sm" style={{ color: "#94A3B8" }}> · last 12 months{lastTarget ? ` · target ${Math.round(lastTarget * 10) / 10} days` : ""}</span>
          {data?.sample ? <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full" style={{ background: "rgba(148,163,184,0.15)", color: "#CBD5E1", border: "1px solid rgba(148,163,184,0.4)" }}>Sample history</span> : null}
        </div>
        <button type="button" onClick={onClose} className="text-xs underline" style={{ color: "#9FD63A", background: "none", border: 0, cursor: "pointer" }}>Close</button>
      </div>

      {err ? <div className="text-sm" style={{ color: "#FCA5A5" }}>{err}</div> : null}
      {!data && !err ? <div className="text-sm" style={{ color: "#94A3B8" }}>Loading history…</div> : null}

      {data && pts.length < 2 ? (
        <div className="text-sm" style={{ color: "#94A3B8" }}>
          One reading so far ({pts[0] ? `${Math.round(pts[0].doh * 10) / 10} days on ${fmtDay(pts[0].date)}` : "none"}). History builds with each upload, or
          add earlier snapshot_date rows to your inventory file to see past months now.
        </div>
      ) : null}

      {data && pts.length >= 2 ? (
        <>
          <div className="grid gap-2 mb-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            {[
              { v: `${s.pct_time_on_target}%`, c: tone(s.pct_time_on_target), t: "of the time at or above 85% of target" },
              { v: s.days_in_s, c: s.days_in_s ? "#ef4444" : "#E2E8F0", t: "days in S, under 30% of target" },
              { v: s.avg_doh, c: "#E2E8F0", t: "average days on hand" },
              { v: s.change_vs_90d == null ? "n/a" : `${s.change_vs_90d >= 0 ? "+" : ""}${s.change_vs_90d}`,
                c: s.change_vs_90d == null ? "#94A3B8" : s.change_vs_90d >= 0 ? "#22c55e" : "#f87171", t: "days vs about 3 months ago" },
            ].map((k) => (
              <div key={k.t} className="rounded-xl px-3 py-2" style={{ background: "rgba(2,6,23,0.35)", border: "1px solid #1E293B" }}>
                <div style={{ color: k.c, fontWeight: 800, fontSize: 20 }}>{k.v}</div>
                <div className="text-xs" style={{ color: "#94A3B8" }}>{k.t}</div>
              </div>
            ))}
          </div>

          <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" style={{ display: "block" }}
               aria-label={`Days on hand for ${sku} at ${facility}, ${pts.length} readings from ${fmtDay(pts[0].date)} to ${fmtDay(pts[pts.length - 1].date)}, ${s.pct_time_on_target}% of the time at or above 85% of target`}
               onMouseLeave={() => setHover(null)}>
            {BANDS.map((b) => {
              if (b.lo * lastTarget > top) return null;
              const y0 = y(Math.min(b.hi * lastTarget, top)), y1 = y(b.lo * lastTarget);
              return (
                <g key={b.k}>
                  <rect x={L} y={y0} width={W - L - R} height={Math.max(0, y1 - y0)} fill={b.color} fillOpacity={0.09} />
                  <text x={W - R - 6} y={y1 - 4} textAnchor="end" fontSize="12" fontWeight="700" fill={b.color}>{b.k}</text>
                </g>
              );
            })}
            <line x1={L} x2={W - R} y1={y(lastTarget)} y2={y(lastTarget)} stroke="#9FD63A" strokeDasharray="6 4" strokeWidth="1.5" />
            <text x={L + 4} y={y(lastTarget) - 5} fontSize="12" fill="#9FD63A">target {Math.round(lastTarget * 10) / 10} days</text>
            {[0, Math.round(top / 2), Math.round(top)].map((v) => (
              <text key={v} x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="#64748B">{v}</text>
            ))}
            {months.map((m) => (
              <text key={m.getTime()} x={L + ((m.getTime() - t0) / span) * (W - L - R)} y={H - 10} textAnchor="middle" fontSize="12" fill="#64748B">
                {m.toLocaleDateString("en-US", { month: "short" })}
              </text>
            ))}
            <polyline fill="none" stroke="#E2E8F0" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
                      points={pts.map((p) => `${x(p.date)},${y(p.doh)}`).join(" ")} />
            {pts.map((p, i) => (
              <circle key={p.date} cx={x(p.date)} cy={y(p.doh)} r={hover === i ? 5 : 3} fill={RANK_COLOR[p.rank] || "#E2E8F0"} />
            ))}
            {pts.map((p, i) => {
              const prev = i ? x(pts[i - 1].date) : L, next = i < pts.length - 1 ? x(pts[i + 1].date) : W - R;
              const a = (prev + x(p.date)) / 2, b = (x(p.date) + next) / 2;
              return <rect key={`h${p.date}`} x={i ? a : L} y={T} width={Math.max(2, (i < pts.length - 1 ? b : W - R) - (i ? a : L))} height={H - T - B}
                           fill="transparent" onMouseEnter={() => setHover(i)} />;
            })}
          </svg>
          <div className="text-xs mt-1" style={{ color: "#94A3B8", minHeight: 18 }} aria-live="polite">
            {hover != null && pts[hover] ? (
              <>
                {fmtDay(pts[hover].date)}: <b style={{ color: "#E2E8F0" }}>{pts[hover].doh} days</b>, {Math.round(pts[hover].pct)}% of a {pts[hover].target}-day target, rank{" "}
                <b style={{ color: RANK_COLOR[pts[hover].rank] }}>{pts[hover].rank}</b>
              </>
            ) : "Hover the line for a reading."}
          </div>
          <div className="text-xs mt-1" style={{ color: "#64748B" }}>
            Days on hand against the shelf target, on the page's S, C, B, A and X bands. Supply timing is on Today.
            {data.sample ? " Sample history for the example network, scaled to today's reading." : ""}
            {data.estimated_targets && !data.sample ? " Readings from before targets were saved use today's target." : ""}
          </div>
        </>
      ) : null}
    </div>
  );
}
