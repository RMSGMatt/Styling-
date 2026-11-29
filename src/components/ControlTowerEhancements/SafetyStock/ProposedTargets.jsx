import React, { useEffect, useState } from "react";
import { getApiBase } from "../../../config/apiBase";

// Stock targets proposed by layered simulation runs (Simulate, Layered disruptions, Best way through).
// Accepting one raises the safety-stock floor of each part and site by its buffer days in the table below.
const token = () => { try { return localStorage.getItem("token") || localStorage.getItem("access_token") || ""; } catch { return ""; } };
const money = (v) => (v == null ? "n/a" : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
const nice = (s) => String(s || "").replace(/_/g, " ");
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
  if (!proposals.length && !accepted.length) return null;

  return (
    <div className="rounded-2xl border p-4 mb-5" style={{ borderColor: "rgba(159,214,58,0.35)", background: "rgba(9,25,19,0.45)" }}>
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
              <p className="text-[11px]" style={{ color: "#64748B" }}>{p.name} · {day(p.created_at)}</p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button type="button" onClick={() => setOpen((o) => ({ ...o, [p.id]: !o[p.id] }))} className="text-[11px] underline" style={{ color: "#94A3B8" }}>{open[p.id] ? "Hide parts" : "Show parts"}</button>
              <button type="button" disabled={!!busy} onClick={() => decide(p.id, "accept")} className="px-3 py-1 rounded-md text-xs font-bold" style={{ background: "#9FD63A", color: "#020617", opacity: busy ? 0.5 : 1 }}>Accept</button>
              <button type="button" disabled={!!busy} onClick={() => decide(p.id, "dismiss")} className="px-3 py-1 rounded-md text-xs font-semibold border" style={{ borderColor: "rgba(148,163,184,0.4)", color: "#CBD5E1" }}>Dismiss</button>
            </div>
          </div>
          {open[p.id] && (
            <table className="w-full mt-2 text-[11px]" style={{ color: "#CBD5E1" }}>
              <thead><tr className="text-left" style={{ color: "#64748B" }}><th className="font-normal">Site</th><th className="font-normal">Part</th><th className="font-normal">Extra units</th><th className="font-normal">Stock value</th><th className="font-normal">Carrying cost</th></tr></thead>
              <tbody>{p.items.map((i) => (
                <tr key={`${i.facility}|${i.sku}`}><td>{nice(i.facility)}</td><td>{nice(i.sku)}</td><td>{Number(i.units || 0).toLocaleString()}</td><td>{money(i.capital)}</td><td>{money(i.carrying_cost)}</td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
      ))}
      {accepted.length > 0 && (
        <details className="mt-2">
          <summary className="text-xs cursor-pointer" style={{ color: "#94A3B8" }}>{accepted.length} accepted target{accepted.length === 1 ? "" : "s"} in effect</summary>
          <ul className="mt-1 text-[11px]" style={{ color: "#CBD5E1" }}>
            {accepted.map(([k, v]) => (
              <li key={k} className="flex justify-between gap-3 py-0.5">
                <span>{nice(k.replace("|", " · "))}: +{v.buffer_days} days <span style={{ color: "#64748B" }}>({v.source})</span></span>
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
