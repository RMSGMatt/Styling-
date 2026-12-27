import React, { useEffect, useState, useCallback } from "react";
import { COMMODITY_REGISTRY } from "./RiskIntelligence/commodityRegistry";
import { loadCommodityProfiles } from "./RiskIntelligence/commodityProfiles";

const LABEL = Object.fromEntries(COMMODITY_REGISTRY.map((c) => [c.key, c.label]));
const coverTone = (d, below) => (below || (d != null && d < 7) ? "#EF4444" : d != null && d < 14 ? "#F59E0B" : "#22C55E");

// Parts with thin cover, joined to the commodity risk behind them. Mapping is auto-detected from the part name; the user can correct it.
export default function PartsAtRiskCard({ apiBase, refreshKey, onSelectSite, onOpenRisk, onSiteParts, onCommodities }) {
  const [data, setData] = useState(null);
  const [prof, setProf] = useState({});
  const [editing, setEditing] = useState(false);
  const [openPart, setOpenPart] = useState(null); // facility|sku whose supply detail is open
  const [err, setErr] = useState("");
  const token = () => localStorage.getItem("token") || localStorage.getItem("access_token") || "";

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/network-parts`, { headers: { Authorization: `Bearer ${token()}` } });
      const body = await res.json().catch(() => ({}));
      setData(body);
      if (body.status === "ok") {
        const keys = body.skus.map((s) => s.commodity).filter(Boolean);
        let pr = await loadCommodityProfiles(keys);
        // A failed request (server restarting) returns {}: try once more so the parts do not stay "not scored".
        // The first request after the server has been idle can fail while it scores: try three more times, further apart.
        for (const wait of [5000, 15000, 30000]) {
          if (!keys.length || Object.keys(pr).length) break;
          await new Promise((ok) => setTimeout(ok, wait));
          pr = await loadCommodityProfiles(keys);
        }
        setProf(pr);
      }
    } catch { setData({ status: "error" }); }
  }, [apiBase]);
  useEffect(() => { load(); }, [load, refreshKey]);

  const setMap = async (sku, value) => {
    setErr("");
    try {
      const res = await fetch(`${apiBase}/api/network-parts/mapping`, {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token()}` },
        body: JSON.stringify({ mapping: { [sku]: value || null } }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setErr((body.errors || ["Could not save."])[0]); return; }
      setData(body);
      setProf(await loadCommodityProfiles(body.skus.map((s) => s.commodity).filter(Boolean)));
    } catch { setErr("Could not save."); }
  };

  // Tell the parent which parts at each site sit on a scored commodity, so the map and site panel can show it.
  useEffect(() => {
    if (!onSiteParts) return;
    const by = {};
    if (data && data.status === "ok") {
      data.parts.forEach((p) => {
        const c = p.commodity ? prof[p.commodity] : null;
        if (!c || !(p.below_safety || (p.days_cover != null && p.days_cover < 14))) return;
        (by[p.facility] = by[p.facility] || []).push({ sku: p.sku, days_cover: p.days_cover, below_safety: p.below_safety, commodity: p.commodity, commodity_label: LABEL[p.commodity] || p.commodity, score: c.score, level: c.label, color: c.color, source: c.source });
      });
    }
    onSiteParts(by);
  }, [data, prof, onSiteParts]);

  // Tell the parent which commodities this network's parts sit on, with cover and risk, for Early Warning and the alert list.
  useEffect(() => {
    if (!onCommodities) return;
    if (!data || data.status !== "ok") { onCommodities([]); return; }
    const by = {};
    data.parts.forEach((p) => {
      if (!p.commodity) return;
      const g = (by[p.commodity] = by[p.commodity] || { key: p.commodity, label: LABEL[p.commodity] || p.commodity, skus: new Set(), sites: new Set(), tight: 0, minCover: null });
      g.skus.add(p.sku); g.sites.add(p.facility);
      if (p.below_safety || (p.days_cover != null && p.days_cover < 14)) g.tight += 1;
      if (p.days_cover != null && (g.minCover == null || p.days_cover < g.minCover)) g.minCover = p.days_cover;
    });
    onCommodities(Object.values(by).map((g) => {
      const c = prof[g.key];
      return { key: g.key, label: g.label, parts: g.skus.size, sites: g.sites.size, tight: g.tight, minCover: g.minCover,
               score: c ? c.score : null, level: c ? c.label : null, color: c ? c.color : null, source: c ? c.source : null, triggers: c ? c.triggers : [] };
    }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1)));
  }, [data, prof, onCommodities]);

  if (!data || data.status !== "ok") return null;
  const box = { borderColor: "rgba(148,163,184,0.15)", background: "rgba(9,25,19,0.5)" };
  const mapped = data.skus.filter((s) => s.commodity);
  const tight = data.parts.filter((p) => p.below_safety || (p.days_cover != null && p.days_cover < 14));
  const rows = tight.slice().sort((a, b) => {
    const sa = a.commodity && prof[a.commodity] ? prof[a.commodity].score : -1;
    const sb = b.commodity && prof[b.commodity] ? prof[b.commodity].score : -1;
    return (a.days_cover ?? 999) - (b.days_cover ?? 999) || sb - sa;
  }).slice(0, 8);
  const used = [...new Set(mapped.map((s) => s.commodity))].filter((k) => prof[k]);
  const anyMock = used.some((k) => prof[k].source === "mock");

  return (
    <section className="mb-6 rounded-2xl border px-5 py-4" style={box} data-testid="parts-risk-block">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold" style={{ color: "#9FD63A" }}>Parts at risk</h2>
          <div className="text-sm" style={{ color: "#64748B" }}>Thin cover, with the commodity risk behind each part. {mapped.length} of {data.skus.length} parts mapped to a commodity.</div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setEditing(!editing)} className="px-3 py-1.5 rounded-lg text-xs font-semibold border" style={{ borderColor: "rgba(148,163,184,0.3)", color: "#94A3B8" }}>{editing ? "Done" : "Edit mapping"}</button>
          {onOpenRisk && <button type="button" onClick={onOpenRisk} className="px-3 py-1.5 rounded-lg text-xs font-semibold border" style={{ borderColor: "rgba(159,214,58,0.35)", color: "#9FD63A" }}>Open Risk Intelligence</button>}
        </div>
      </div>

      {used.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {used.map((k) => (
            <span key={k} className="text-xs rounded-lg px-2 py-1 border" style={{ borderColor: `${prof[k].color}66`, color: prof[k].color, background: `${prof[k].color}14` }}>
              {LABEL[k] || k}: {prof[k].score} {prof[k].label}{prof[k].triggers.length ? ` · ${prof[k].triggers.length} trigger${prof[k].triggers.length > 1 ? "s" : ""}` : ""}
            </span>
          ))}
        </div>
      )}

      {!editing && (
        rows.length ? (
          <ul className="mt-3 space-y-2">
            {rows.map((p) => {
              const c = p.commodity ? prof[p.commodity] : null;
              const k = `${p.facility}|${p.sku}`;
              const isOpen = openPart === k;
              return (
                <li key={k} className="rounded-xl" style={{ background: "rgba(2,6,23,0.35)" }}>
                <div className="px-3 py-2 flex items-center gap-3 cursor-pointer" onClick={() => setOpenPart(isOpen ? null : k)} title="Show this part's supply">
                  <span className="shrink-0 text-xs font-bold rounded-md px-2 py-0.5" style={{ background: `${coverTone(p.days_cover, p.below_safety)}22`, color: coverTone(p.days_cover, p.below_safety) }}>{p.days_cover != null ? `${p.days_cover}d` : "n/a"}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold" style={{ color: "#E2E8F0" }}>{p.sku} <span className="font-normal" style={{ color: "#64748B" }}>at {p.facility}{p.below_safety ? " · below safety stock" : ""}</span></span>
                    <span className="block text-xs" style={{ color: p.cover_under_lead ? "#FCA5A5" : "#64748B" }} data-testid="part-lead">
                      {p.lead_days != null ? `Lead time ${p.lead_days}d` : "No lead time in your POs"}
                      {p.cover_with_orders != null && p.on_order ? ` · ${p.cover_with_orders}d with open POs` : p.lead_days != null ? " · nothing on order" : ""}
                      {p.cover_under_lead ? " · cover is shorter than lead time" : ""}
                    </span>
                  </span>
                  {c ? <span className="shrink-0 text-xs rounded-md px-2 py-0.5 border" style={{ color: c.color, borderColor: `${c.color}66` }} title={LABEL[p.commodity]}>{LABEL[p.commodity] || p.commodity} {c.score}</span>
                     : <span className="shrink-0 text-[11px]" style={{ color: "#64748B" }} title={p.commodity ? "No commodity risk score right now; it fills in when scoring next succeeds" : "Set the commodity under Edit mapping"}>
                         {/* The commodity name, not "not scored" on every row (Dec 26, 2026). */}
                         {p.commodity ? (LABEL[p.commodity] || p.commodity) : "no commodity"}
                       </span>}
                </div>
                {isOpen && (
                  <div className="px-3 pb-3 text-xs grid grid-cols-2 md:grid-cols-4 gap-2" style={{ color: "#CBD5E1" }} data-testid="part-detail">
                    <div><div style={{ color: "#64748B" }}>On hand</div>{Math.round(p.on_hand).toLocaleString("en-US")} units, {p.days_cover != null ? `${p.days_cover} days` : "usage unknown"}</div>
                    <div><div style={{ color: "#64748B" }}>Open POs</div>{p.on_order ? `${Math.round(p.on_order).toLocaleString("en-US")} units, cover ${p.cover_with_orders}d` : "None in your data"}</div>
                    <div><div style={{ color: "#64748B" }}>Supplier lead time</div>{p.lead_days != null ? `${p.lead_days} days (from your POs)` : "Not in your POs"}</div>
                    <div><div style={{ color: "#64748B" }}>Commodity</div>{p.commodity ? `${LABEL[p.commodity] || p.commodity}${c ? `, risk ${c.score} ${c.level || ""}` : ""}` : "None mapped"} <button type="button" className="underline ml-1" style={{ color: "#94A3B8" }} onClick={() => setEditing(true)}>change</button></div>
                    {onSelectSite && <div className="col-span-2 md:col-span-4"><button type="button" className="underline" style={{ color: "#9FD63A" }} onClick={() => onSelectSite(p.facility)}>Open {p.facility} on the map</button></div>}
                  </div>
                )}
                </li>
              );
            })}
          </ul>
        ) : <p className="mt-3 text-sm" style={{ color: "#94A3B8" }}>No parts below 14 days of cover or under safety stock.</p>
      )}

      {editing && (
        <div className="mt-3 space-y-1">
          {data.skus.map((s) => (
            <div key={s.sku} className="flex items-center gap-3 text-sm">
              <span className="w-56 truncate" style={{ color: "#E2E8F0" }}>{s.sku}</span>
              <select value={s.source === "user" ? (s.commodity || "none") : ""} onChange={(e) => setMap(s.sku, e.target.value)} className="rounded-md px-2 py-1 text-xs" style={{ background: "#0B1F17", color: "#E2E8F0", border: "1px solid rgba(148,163,184,0.3)" }}>
                <option value="">{s.source === "auto" ? `Auto: ${LABEL[s.commodity]}` : "Auto: none"}</option>
                <option value="none">Not a tracked commodity</option>
                {data.commodities.map((k) => <option key={k} value={k}>{LABEL[k] || k}</option>)}
              </select>
            </div>
          ))}
          {err && <p className="text-xs" style={{ color: "#FCA5A5" }}>{err}</p>}
        </div>
      )}

      <p className="mt-2 text-[11px]" style={{ color: "#64748B" }}>
        Part-to-commodity mapping is guessed from part names; correct it under Edit mapping.{anyMock ? " Commodity scores currently use illustrative and analyst-reviewed signals, not a full live feed." : ""}
      </p>
    </section>
  );
}
