import React, { useEffect, useState } from "react";
import { getApiBase } from "../../../config/apiBase";

// Stock targets proposed by layered simulation runs (Simulate, Layered disruptions, Best way through).
// Accepting one raises the safety-stock floor of each part and site by its buffer days in the table below.
const token = () => { try { return localStorage.getItem("token") || localStorage.getItem("access_token") || ""; } catch { return ""; } };
const money = (v) => (v == null ? "n/a" : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
const nice = (s) => String(s || "");   // names as in the data
const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");

export default function ProposedTargets({ onChanged }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [open, setOpen] = useState({});

  const load = async () => {
    try {
      const r = await fetch(`${getApiBase()}/api/stock-targets`, { headers: { Authorization: `Bearer ${token()}` } });
      setData(r.ok ? await r.json() : null);
    } catch { setData(null); }
  };
  useEffect(() => { load(); }, []);

  const decide = async (id, action, key) => {
    setBusy(id + action); setError("");
    try {
      const r = await fetch(`${getApiBase()}/api/stock-targets/${id}`, {
        method: "POST", headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
        body: JSON.stringify(key ? { action, key } : { action }),
      });
      if (!r.ok) setError("Could not save that. Try again.");
      await load();
      onChanged?.();
    } catch { setError("Could not reach the server."); } finally { setBusy(""); }
  };

  const proposals = data?.proposals || [];
  const accepted = Object.entries(data?.accepted || {});
  const active = accepted.filter(([, v]) => v.active !== false);
  const ended = accepted.filter(([, v]) => v.active === false);
  const sm = data?.summary;
  const soon = (iso) => iso && (new Date(`${iso}T00:00:00`) - new Date()) / 864e5 <= 14;
  if (!proposals.length && !accepted.length) return null;

  return (
    <div id="tour-ss-proposals" className="rounded-2xl border p-4 mb-5" style={{ borderColor: "rgba(159,214,58,0.35)", background: "rgba(9,25,19,0.45)" }}>
      {sm && (
        <div id="tour-ss-summary" className="rounded-xl px-3 py-2.5 mb-3" style={{ background: "rgba(2,6,23,0.5)", border: "1px solid rgba(71,85,105,0.5)" }}>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: "#64748B" }}>Risk buffers in effect</p>
          <p className="text-sm mt-0.5" style={{ color: "#E2E8F0" }}>
            {sm.stock_value != null ? <><span className="font-semibold">{money(sm.stock_value)}</span> of extra stock, <span className="font-semibold">{money(sm.monthly_carry)}</span> a month to carry</> : <>{sm.targets} raised target{sm.targets === 1 ? "" : "s"} without cost data (accepted before pricing, or no unit costs in your inventory file)</>}
            {sm.protects != null && <>, protecting <span className="font-semibold" style={{ color: "#9FD63A" }}>{money(sm.protects)}</span> of revenue at risk</>}
            {sm.next_end && <span style={{ color: soon(sm.next_end) ? "#FCD34D" : "#94A3B8" }}> · first one ends {day(`${sm.next_end}T00:00:00`)}</span>}
          </p>
        </div>
      )}
      <p className="text-sm font-semibold" style={{ color: "#9FD63A" }}>Proposed by simulation</p>
      <p className="text-xs mt-0.5 mb-3" style={{ color: "#94A3B8" }}>Buffers that Layered disruptions found worth holding. Accepting one raises those floors in the table below, so the monitor alerts against the new target.</p>
      {proposals.map((p) => (
        <div key={p.id} className="rounded-xl border px-3 py-2.5 mb-2" style={{ borderColor: "rgba(71,85,105,0.5)" }}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm" style={{ color: "#E2E8F0" }}>
                <span className="font-semibold">+{p.days} days</span> on {p.items.length} part{p.items.length === 1 ? "" : "s"} at {[...new Set(p.items.map((i) => nice(i.facility)))].length} site{[...new Set(p.items.map((i) => i.facility))].length === 1 ? "" : "s"}
                {p.net != null ? <> · avoids {money(p.saved)} for {money(p.cost)} carrying, <span style={{ color: "#9FD63A" }}>net {money(p.net)}</span></> : p.pct != null ? <> · avoids {Math.round(p.pct)}% of the loss</> : null}
              </p>
              <p className="text-[11px]" style={{ color: "#64748B" }}>{p.name} · {day(p.created_at)}{(() => {
                const us = [...new Set((p.items || []).map((i) => i.until).filter(Boolean))].sort();
                if (us.length > 1) return ` · each part steps down when its own disruption ends, ${day(`${us[0]}T00:00:00`)} to ${day(`${us[us.length - 1]}T00:00:00`)}`;
                const u = us[0] || p.until;
                return u ? ` · held until ${day(`${u}T00:00:00`)}, when the disruptions end` : "";
              })()}</p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))} className="text-[11px] underline" style={{ color: "#94A3B8" }}>{open[p.id] ? "Hide parts" : "Show parts"}</button>
              <button type="button" disabled={!!busy} onClick={() => decide(p.id, "accept")} className="px-3 py-1 rounded-md text-xs font-bold" style={{ background: "#9FD63A", color: "#020617", opacity: busy ? 0.5 : 1 }}>Accept</button>
              <button type="button" disabled={!!busy} onClick={() => decide(p.id, "dismiss")} className="px-3 py-1 rounded-md text-xs font-semibold border" style={{ borderColor: "rgba(148,163,184,0.4)", color: "#CBD5E1" }}>Dismiss</button>
            </div>
          </div>
          {open[p.id] && (
            <table className="w-full mt-2 text-[11px]" style={{ color: "#CBD5E1" }}>
              <thead><tr className="text-left" style={{ color: "#64748B" }}><th className="font-normal">Site</th><th className="font-normal">Part</th><th className="font-normal">Extra units</th><th className="font-normal">Stock value</th><th className="font-normal">Carrying cost</th><th className="font-normal">Held until</th></tr></thead>
              <tbody>{p.items.map((i) => (
                <tr key={`${i.facility}|${i.sku}`}><td>{nice(i.facility)}</td><td>{nice(i.sku)}</td><td>{Number(i.units || 0).toLocaleString()}</td><td>{money(i.capital)}</td><td>{money(i.carrying_cost)}</td><td>{i.until ? day(`${i.until}T00:00:00`) : "-"}</td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
      ))}
      {accepted.length > 0 && (
        <details className="mt-2">
          <summary className="text-xs cursor-pointer" style={{ color: "#94A3B8" }}>
            {active.length} accepted target{active.length === 1 ? "" : "s"} in effect{ended.length ? `, ${ended.length} ended` : ""}
          </summary>
          <ul className="mt-1 text-[11px]" style={{ color: "#CBD5E1" }}>
            <li className="py-0.5"><button type="button" disabled={!!busy} onClick={() => decide("x", "remove_all")} className="underline" style={{ color: "#FCA5A5" }}>Remove all accepted targets</button></li>
            {[...active, ...ended].map(([k, v]) => (
              <li key={k} className="flex justify-between gap-3 py-0.5" style={{ opacity: v.active === false ? 0.55 : 1 }}>
                <span>{nice(k.replace("|", " · "))}: +{v.buffer_days} days
                  {v.until ? <span style={{ color: v.active === false ? "#64748B" : soon(v.until) ? "#FCD34D" : "#94A3B8" }}> {v.active === false ? "ended" : "until"} {day(`${v.until}T00:00:00`)}</span> : <span style={{ color: "#64748B" }}> no end date</span>}
                  <span style={{ color: "#64748B" }}> ({v.source})</span></span>
                <button type="button" disabled={!!busy} onClick={() => decide("x", "remove", k)} className="underline" style={{ color: "#94A3B8" }}>Remove</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p className="text-xs mt-2" style={{ color: "#FCA5A5" }}>{error}</p>}
    </div>
  );
}
