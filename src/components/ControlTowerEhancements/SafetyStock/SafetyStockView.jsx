// ─────────────────────────────────────────────────────────────────────────────
// SafetyStockView.jsx
// FOR-C v3 · Control Tower, Safety Stock Monitor
//
// Real-data-intent monitor (per direction: Control Tower = real data,
// Simulation Dashboard = simulated data). v1 data source is manual CSV
// upload, clearly disclosed as such, the loadLatestSnapshot()/saveSnapshot()
// seam in safetyStockStore.js is where a future live ERP feed plugs in
// without this component needing to change.
// ─────────────────────────────────────────────────────────────────────────────
import React, { useState, useRef, useEffect } from "react";
import Papa from "papaparse";
import { getApiBase } from "../../../config/apiBase";
import { buildSafetyStockPayload } from "../../SimulationDashboard";
import ProposedTargets from "./ProposedTargets";
import SafetyStockOverview from "./SafetyStockOverview";
import PartHistory from "./PartHistory";
import { setReturn } from "../today/returnToRow";
import PageTour, { usePageTour, TourLink, TOUR_SAFETY_STOCK } from "../tour/PageTour";
import {
  loadLatestSnapshot,
  fetchNetworkSafetyStock,
  loadPreviousSnapshot,
  saveSnapshot,
  clearSnapshots,
  normalizeCsvRows,
  deriveSafetyStockAlerts,
  DEFAULT_DOH_FLOOR,
  WATCH_DROP_PCT,
  ACT_DROP_PCT,
} from "./safetyStockStore";

// Ranks against the part's target days on hand (Dec 30, 2026): X over 200%, A 85%+, B 60-84%, C 30-59%, S under 30%.
const RANK_STYLE = {
  S: { color: "#fff", bg: "#7f1d1d", border: "#ef4444", label: "S", text: "severe, under 30% of target" },
  C: { color: "#FCA5A5", bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.4)", label: "C", text: "30 to 59% of target" },
  B: { color: "#FCD34D", bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.4)", label: "B", text: "60 to 84% of target" },
  A: { color: "#86efac", bg: "rgba(34,197,94,0.10)", border: "rgba(34,197,94,0.3)", label: "A", text: "85% of target or more" },
  X: { color: "#93C5FD", bg: "rgba(59,130,246,0.12)", border: "rgba(59,130,246,0.4)", label: "X", text: "excess, over 200% of target" },
};
const RANK_ORDER = { S: 0, C: 1, B: 2, X: 3, A: 4 };
const SOURCE_TEXT = { yours: "your target", file: "file safety stock", default: "account default", run: "simulation target" };
const fmtDays = (v) => (v == null || !Number.isFinite(Number(v)) ? "-" : Math.abs(Number(v) - Math.round(Number(v))) < 0.05 ? String(Math.round(Number(v))) : Number(v).toFixed(1));

const SEVERITY_STYLE = {
  escalate: { color: "#fff", bg: "#7f1d1d", border: "#ef4444", label: "ESCALATE" },
  act:      { color: "#FCA5A5", bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.4)", label: "ACT" },
  watch:    { color: "#FCD34D", bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.4)", label: "WATCH" },
  build:    { color: "#9FD63A", bg: "rgba(159,214,58,0.12)", border: "rgba(159,214,58,0.4)", label: "BUILD" },
  ok:       { color: "#86efac", bg: "rgba(34,197,94,0.10)", border: "rgba(34,197,94,0.3)", label: "OK" },
};

export default function SafetyStockView({ onOpenToday } = {}) {
  const [ssTouring, startSsTour, endSsTour] = usePageTour("safety_stock");
  const [manualSnapshot, setSnapshot] = useState(() => loadLatestSnapshot());
  const [manualPrevious, setPrevious] = useState(() => loadPreviousSnapshot());
  const [net, setNet] = useState(null);
  const [netKey, setNetKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    fetchNetworkSafetyStock().then((n) => { if (!cancelled) setNet(n); });
    return () => { cancelled = true; };
  }, [netKey]);
  // Alert percentages, account-wide (Dec 26, 2026): under target by, and down since the last reading by.
  const [alertForm, setAlertForm] = useState(null);
  const [alertMsg, setAlertMsg] = useState("");
  useEffect(() => {
    const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
    fetch(`${getApiBase()}/api/safety-stock/alert-settings`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json()).then((b) => { if (b?.status === "ok") setAlertForm({ below: String(b.settings.below_target_pct), drop: String(b.settings.drop_pct) }); })
      .catch(() => {});
  }, []);
  const saveAlerts = async () => {
    setAlertMsg("");
    const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
    try {
      const r = await fetch(`${getApiBase()}/api/safety-stock/alert-settings`, {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ below_target_pct: Number(alertForm.below), drop_pct: Number(alertForm.drop) }),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || "Could not save.");
      setAlertMsg("Saved. Alerts here and on Today use these percentages.");
      setNetKey((k) => k + 1);
    } catch (e) { setAlertMsg(e.message || "Could not save."); }
  };
  // Target days on hand the buyer sets, per part or as the account default (Dec 30, 2026).
  const [editKey, setEditKey] = useState(null);
  const [editVal, setEditVal] = useState("");
  const [defaultDays, setDefaultDays] = useState("");
  const [targetMsg, setTargetMsg] = useState("");
  const [rankFilter, setRankFilter] = useState(null);
  const [historyOf, setHistoryOf] = useState(null); // { facility, sku } for the part history panel
  const saveTargets = async (body) => {
    setTargetMsg("");
    const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
    try {
      const r = await fetch(`${getApiBase()}/api/safety-stock/targets`, {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
      });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || "Could not save.");
      setTargetMsg("Saved. Ranks here and on Today use the new target.");
      setEditKey(null);
      setNetKey((k) => k + 1);
    } catch (e) { setTargetMsg(e.message || "Could not save."); }
  };
  // A CSV the user uploaded wins; otherwise days on hand come from the loaded network.
  const snapshot = manualSnapshot || net?.current || null;
  const previous = manualSnapshot ? manualPrevious : (net?.previous || null);
  const fromNetwork = !manualSnapshot && !!net?.current;

  // Buffer recommendation for one row: runs the optimizer on the same network inputs the Simulation tab uses.
  const simRef = useRef(null);
  const [rec, setRec] = useState(null); // { key, state: "loading" | "done" | "error", hit?, message? }
  const recommend = async (row) => {
    const key = `${row.facility}::${row.sku}`;
    if (rec?.key === key && rec.state !== "loading") { setRec(null); return; }
    // A BUILD row already has its answer: the target you accepted from a simulation. The 95% optimizer only looks at
    // normal demand and lead-time variability, so it would say "no increase needed" and contradict the target.
    if (row.severity === "build") { setRec({ key, state: "done", build: true }); return; }
    setRec({ key, state: "loading" });
    try {
      const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
      const base = getApiBase();
      if (!simRef.current) {
        const r = await fetch(`${base}/api/network-snapshot/sim-inputs`, { headers: { Authorization: `Bearer ${token}` } });
        const b = await r.json().catch(() => ({}));
        if (!r.ok || b.status !== "ok") throw new Error((b.errors && b.errors[0]) || "Load a network with a bill of materials and process capacities to get recommendations.");
        simRef.current = b.files;
      }
      const f = simRef.current;
      const parse = (t) => Papa.parse(String(t || "").replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, "").trim() }).data || [];
      const payload = buildSafetyStockPayload(parse(f.lanes), parse(f.location_materials), parse(f.demand), parse(f.bom), []);
      const by = {};
      for (const r of parse(f.unit_prices)) {
        const sku = String(r.sku ?? "").trim().toUpperCase();
        const price = Number(r.unit_price);
        if (sku && price > 0) (by[sku] = by[sku] || []).push(price);
      }
      const prices = {};
      for (const [k, v] of Object.entries(by)) { v.sort((a, b) => a - b); prices[k] = v[Math.floor(v.length / 2)]; }
      // Use the monitor's own measured usage and unit costs so the recommendation agrees with the days on hand shown here
      // (otherwise demand is rolled up from customer orders, which can differ from what each site actually consumes).
      const demandByFac = { ...(payload.demand_by_facility || {}) };
      const sigmaByFac = { ...(payload.demand_sigma_by_facility || {}) };
      const costBy = {};
      for (const r of net?.current?.rows || []) {
        const fac = String(r.facility).toUpperCase();
        const sku = String(r.sku).toUpperCase();
        if (r.avg_daily_usage > 0) {
          // Measured usage replaces the mean; the variability from customer orders is kept, scaled to that usage
          // (it was set to zero, so the optimizer saw no demand variability at all; Dec 26, 2026).
          const mean0 = Number((demandByFac[fac] || {})[sku]) || 0;
          const sig0 = Number((sigmaByFac[fac] || {})[sku]) || 0;
          demandByFac[fac] = { ...(demandByFac[fac] || {}), [sku]: r.avg_daily_usage };
          sigmaByFac[fac] = { ...(sigmaByFac[fac] || {}), [sku]: mean0 > 0 ? sig0 * (r.avg_daily_usage / mean0) : sig0 };
        }
        if (r.unit_cost > 0) (costBy[sku] = costBy[sku] || []).push(r.unit_cost);
      }
      const unitCosts = { ...(payload.unit_costs || {}) };
      for (const [k, v] of Object.entries(costBy)) { v.sort((x, y) => x - y); unitCosts[k] = v[Math.floor(v.length / 2)]; }
      const res = await fetch(`${base}/api/safety-stock/optimize`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...payload, demand_by_facility: demandByFac, demand_sigma_by_facility: sigmaByFac, unit_costs: unitCosts, unit_prices: prices, target_service_level: 0.95, doh_floor_days: row.floor ?? DEFAULT_DOH_FLOOR }),
      });
      const data = await res.json().catch(() => ({}));
      if (!data.ok) throw new Error(data.error || "The optimizer could not run on this network.");
      const list = data.recommendation?.recommendations || [];
      const hit = list.find((x) => String(x.facility).toUpperCase() === String(row.facility).toUpperCase() && String(x.sku).toUpperCase() === String(row.sku).toUpperCase()) || null;
      setRec({ key, state: "done", hit });
    } catch (e) {
      setRec({ key, state: "error", message: e?.message || "Could not get a recommendation." });
    }
  };
  const [dragOver, setDragOver] = useState(false);
  const [uploadSummary, setUploadSummary] = useState(null); // { added, skipped } | null
  const [parseError, setParseError] = useState(null);
  const fileInputRef = useRef(null);

  const handleFile = (file) => {
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) {
      setParseError("Please upload a .csv file.");
      return;
    }
    setParseError(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = String(e.target.result || "").replace(/^\uFEFF/, "");
      const parsed = Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
        transformHeader: (h) => h.replace(/^\uFEFF/, "").trim(),
      });
      const { rows, skipped } = normalizeCsvRows(parsed.data);

      if (rows.length === 0) {
        setParseError(
          skipped > 0
            ? `Couldn't read any valid rows (${skipped} row${skipped > 1 ? "s" : ""} missing facility/sku/DOH). Expected columns: facility, sku, current_doh, doh_floor (optional).`
            : "The file appears to be empty."
        );
        return;
      }

      const savedSnapshot = saveSnapshot({ rows, source: "csv_upload" });
      setSnapshot(savedSnapshot);
      setPrevious(loadPreviousSnapshot());
      setUploadSummary({ added: rows.length, skipped });
    };
    reader.onerror = () => setParseError("Could not read that file.");
    reader.readAsText(file);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    handleFile(e.dataTransfer?.files?.[0]);
  };

  const handleClear = () => {
    clearSnapshots();
    setSnapshot(null);
    setPrevious(null);
    setUploadSummary(null);
    setParseError(null);
  };

  const alerts = snapshot ? deriveSafetyStockAlerts(snapshot, previous) : [];
  const alertByKey = {};
  alerts.forEach((a) => { alertByKey[`${a.facility}::${a.sku}`] = a; });

  // Independent of alerts, a row can have a previous value worth showing
  // even when it didn't trigger anything (e.g. a small drop, or a rise).
  const prevByKey = {};
  (previous?.rows || []).forEach((r) => { prevByKey[`${r.facility}::${r.sku}`] = r; });

  const tableRows = (snapshot?.rows || []).map((row) => {
    const key = `${row.facility}::${row.sku}`;
    const alert = alertByKey[key];
    const floor = row.doh_floor ?? DEFAULT_DOH_FLOOR;
    const prevRow = prevByKey[key];
    // Signed change for display (can be positive), distinct from dropPct,
    // which only exists on the alert object for drops (that's what drives
    // severity). A rise like PMIC-500's +29% doesn't trigger anything in
    // v1, but hiding it now that Previous DOH is visible would just make
    // the table look wrong ("10 -> 18, no change shown?").
    const pctChange = prevRow && prevRow.current_doh > 0
      ? ((row.current_doh - prevRow.current_doh) / prevRow.current_doh) * 100
      : null;
    return {
      ...row,
      floor,
      // Network rows carry the server's level: Today's decisions and the account's alert percentages (Dec 26, 2026).
      severity: fromNetwork && row.level
        ? (row.level === "act" ? "act" : alert?.building ? "build" : row.level)
        : alert?.building ? "build" : (alert?.severity || "ok"),
      buildUnits: alert?.buildUnits ?? null,
      dropPct: alert?.dropPct ?? null,
      previousDoh: prevRow ? prevRow.current_doh : null,
      pctChange,
    };
  });
  const shownRows = rankFilter ? tableRows.filter((r) => r.rank === rankFilter) : tableRows;
  // Problems first, then stock being built to an accepted target, then healthy rows; each group keeps its order.
  const RANK = { escalate: 0, act: 1, watch: 2, build: 3, ok: 4 };
  tableRows.sort((a, b) => (RANK[a.severity] ?? 5) - (RANK[b.severity] ?? 5)
    || (fromNetwork ? (RANK_ORDER[a.rank] ?? 9) - (RANK_ORDER[b.rank] ?? 9) || (a.score_pct ?? 0) - (b.score_pct ?? 0) : 0));

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <h2 className="text-xl font-semibold flex items-center gap-2" style={{ color: "#2EC4A6" }}>
            🛡️ Safety Stock Monitor
            <TourLink onClick={startSsTour} style={{ fontWeight: 400, marginLeft: 6 }} />
            <span
              className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
              style={{ background: "transparent", color: "#eab308", border: "1px solid rgba(234,179,8,0.5)" }}
              title={fromNetwork ? "Days on hand are calculated from the network loaded in Control Tower: on-hand inventory divided by average daily usage." : "Data source: manual CSV upload."}
            >
              {fromNetwork ? "NETWORK DATA" : "CSV UPLOAD"}
            </span>
          </h2>
          <p className="text-xs mt-1" style={{ color: "#94A3B8" }}>
            Stock against your safety-stock targets, site by site{fromNetwork ? ", from your network" : ", from the CSV you uploaded"}. For what to order this week, use Today.
            {snapshot && (() => {
              const d = (t) => fromNetwork ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : new Date(t).toLocaleString();
              return <> Stock as of {d(snapshot.timestamp)}{previous && `, compared with ${d(previous.timestamp)}`}.</>;
            })()}
          </p>
        </div>
        {manualSnapshot && (
          <button
            onClick={handleClear}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg"
            style={{ background: "rgba(239,68,68,0.1)", color: "#FCA5A5", border: "1px solid rgba(239,68,68,0.35)" }}
          >
            {net?.current ? "Use network data" : "Clear snapshots"}
          </button>
        )}
      </div>

      {fromNetwork && <SafetyStockOverview rows={snapshot?.rows} filter={rankFilter} onFilter={setRankFilter} />}
      {fromNetwork && historyOf && <PartHistory facility={historyOf.facility} sku={historyOf.sku} onClose={() => setHistoryOf(null)} />}
      {fromNetwork && alertForm && (
        <div className="rounded-xl px-4 py-3 mb-4 text-sm flex flex-wrap items-center gap-2" style={{ background: "rgba(9,25,19,0.5)", border: "1px solid rgba(159,214,58,0.2)", color: "#CBD5E1" }} data-testid="ss-alert-settings">
          <span>Rank against target days on hand:</span>
          {["A", "B", "C", "S", "X"].map((k) => (
            <span key={k} className="text-[11px] font-bold px-2 py-0.5 rounded-full" title={RANK_STYLE[k].text}
                  style={{ background: RANK_STYLE[k].bg, color: RANK_STYLE[k].color, border: `1px solid ${RANK_STYLE[k].border}` }}>
              {k} <span className="font-normal">{RANK_STYLE[k].text}</span>
            </span>
          ))}
          <span className="w-full text-xs" style={{ color: "#94A3B8" }}>S alerts as ACT and C as WATCH, here and on Today.</span>
          <span>Default target</span>
          <input value={defaultDays} onChange={(e) => setDefaultDays(e.target.value)} inputMode="decimal" aria-label="Default target days on hand"
                 placeholder={fmtDays(snapshot?.default_days ?? DEFAULT_DOH_FLOOR)}
                 className="w-14 rounded px-2 py-1 text-right" style={{ background: "#0B1220", border: "1px solid #334155", color: "#E2E8F0" }} />
          <span>days, for parts with no target of their own or a thinner file safety stock.</span>
          <button type="button" onClick={() => saveTargets({ default_days: defaultDays === "" ? null : Number(defaultDays) })} className="text-xs font-semibold px-3 py-1.5 rounded-lg" style={{ background: "#9FD63A", color: "#0B0F13" }}>Save default</button>
          {targetMsg && <span className="text-xs" style={{ color: targetMsg.startsWith("Saved") ? "#86efac" : "#FCA5A5" }}>{targetMsg}</span>}
          <span className="w-full" />
          <span>Also alert when stock falls</span>
          <input value={alertForm.drop} onChange={(e) => setAlertForm((f) => ({ ...f, drop: e.target.value }))} inputMode="decimal" aria-label="Percent down since the last reading"
                 className="w-14 rounded px-2 py-1 text-right" style={{ background: "#0B1220", border: "1px solid #334155", color: "#E2E8F0" }} />
          <span>% since the last reading.</span>
          <button type="button" onClick={saveAlerts} className="text-xs font-semibold px-3 py-1.5 rounded-lg" style={{ background: "#9FD63A", color: "#0B0F13" }}>Save</button>
          {alertMsg && <span className="text-xs" style={{ color: alertMsg.startsWith("Saved") ? "#86efac" : "#FCA5A5" }}>{alertMsg}</span>}
          <span className="text-xs w-full" style={{ color: "#64748B" }}>Alerts show here and on Today. A part Today already has a decision on shows ACT here whatever its rank. Click a target to set your own.</span>
        </div>
      )}
      {fromNetwork && (() => {
        const al = (snapshot?.rows || []).filter((r) => r.alert);
        if (!al.length) return null;
        return (
          <div className="rounded-xl px-4 py-2.5 mb-4 text-sm" style={{ background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.35)", color: "#FCD34D" }} data-testid="ss-alert-summary">
            {al.length} alert{al.length === 1 ? "" : "s"}: {al.slice(0, 3).map((r) => `${r.sku} at ${r.facility} (${(r.reasons || []).join(", ")})`).join("; ")}{al.length > 3 ? ` and ${al.length - 3} more` : ""}.
          </div>
        );
      })()}
      <ProposedTargets onChanged={() => setNetKey((k) => k + 1)} />

      {/* Upload zone */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        onClick={() => fileInputRef.current?.click()}
        className="rounded-2xl border-2 border-dashed px-6 py-8 mb-5 text-center cursor-pointer transition"
        style={{
          borderColor: dragOver ? "#9FD63A" : "rgba(159,214,58,0.3)",
          background: dragOver ? "rgba(159,214,58,0.08)" : "rgba(9,25,19,0.4)",
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
        <p className="text-sm font-semibold" style={{ color: "#9FD63A" }}>
          {fromNetwork ? "Optional: drop a CSV here to override the network data, or click to browse" : snapshot ? "Drop a new snapshot to replace, or click to browse" : "Drop your current inventory CSV here, or click to browse"}
        </p>
        <p className="text-xs mt-1" style={{ color: "#64748B" }}>
          Expected columns: facility, sku, current_doh, doh_floor (optional, defaults to {DEFAULT_DOH_FLOOR} days)
        </p>
      </div>

      {parseError && (
        <div className="rounded-xl px-4 py-2.5 mb-4 text-sm" style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.35)", color: "#FCA5A5" }}>
          {parseError}
        </div>
      )}

      {uploadSummary && !parseError && (
        <div className="rounded-xl px-4 py-2.5 mb-4 text-sm" style={{ background: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.3)", color: "#86efac" }}>
          Loaded {uploadSummary.added} row{uploadSummary.added !== 1 ? "s" : ""}
          {uploadSummary.skipped > 0 && ` (${uploadSummary.skipped} skipped, missing facility/sku/DOH)`}.
        </div>
      )}

      {!snapshot ? (
        <div className="rounded-xl px-4 py-6 text-center text-sm" style={{ background: "rgba(9,25,19,0.4)", color: "#64748B" }}>
          No snapshot loaded yet. Load a network with inventory and average daily usage in Control Tower, or upload a CSV, to see current safety stock status.
        </div>
      ) : (
        <div id="tour-ss-table" className="rounded-2xl border overflow-x-auto" style={{ borderColor: "rgba(159,214,58,0.2)" }}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ background: "rgba(9,25,19,0.6)" }}>
                <th className="text-left px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }}>Facility</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }}>SKU</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }}>Previous DOH</th>
                <th className="text-right px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }}>Current DOH</th>
                {fromNetwork && <th className="text-right px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }} title="Days that stock plus open POs last, each PO on its promised date">With open POs</th>}
                <th className="text-right px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }}>{fromNetwork ? "Target DOH" : "Floor"}</th>
                {fromNetwork && <th className="text-right px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }} title="Current DOH as a share of target DOH">Rank</th>}
                <th className="text-right px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }}>Change</th>
                {fromNetwork && <th className="text-right px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }}>Runs short</th>}
                <th className="text-right px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }}>Status</th>
                {fromNetwork && <th className="text-right px-4 py-2.5 text-xs font-semibold" style={{ color: "#64748B" }}>Buffer</th>}
              </tr>
            </thead>
            <tbody>
              {shownRows.map((row, i) => {
                const style = SEVERITY_STYLE[row.severity];
                const changeColor = row.pctChange == null ? "#64748B" : row.pctChange < 0 ? "#FCA5A5" : "#86efac";
                const rowKey = `${row.facility}::${row.sku}`;
                return (
                  <React.Fragment key={rowKey}>
                  <tr style={{ background: i % 2 ? "rgba(9,25,19,0.3)" : "transparent" }}>
                    <td className="px-4 py-2.5" style={{ color: "#E2E8F0" }}>{row.facility}</td>
                    <td className="px-4 py-2.5" style={{ color: "#E2E8F0" }}>
                      {fromNetwork ? (
                        <button type="button" title={`12-month history for ${row.sku} at ${row.facility}`}
                                onClick={() => setHistoryOf({ facility: row.facility, sku: row.sku })}
                                style={{ color: historyOf && historyOf.sku === row.sku && historyOf.facility === row.facility ? "#9FD63A" : "#E2E8F0", background: "none", border: 0, padding: 0, cursor: "pointer", font: "inherit", textDecoration: "underline dotted", textUnderlineOffset: 3 }}>
                          {row.sku}
                        </button>
                      ) : row.sku}
                    </td>
                    <td className="px-4 py-2.5 text-right" style={{ color: "#64748B" }}>
                      {row.previousDoh != null ? row.previousDoh.toFixed(1) : "-"}
                    </td>
                    <td className="px-4 py-2.5 text-right" style={{ color: "#E2E8F0" }}>{row.current_doh.toFixed(1)}</td>
                    {fromNetwork && <td className="px-4 py-2.5 text-right" style={{ color: "#94A3B8" }}>{fmtDays(row.doh_with_pos)}</td>}
                    {fromNetwork ? (
                      <td className="px-4 py-2.5 text-right" title={`From ${SOURCE_TEXT[row.target_source] || row.target_source || "the account default"}. Click to set your own.`}>
                        {editKey === rowKey ? (
                          <span className="inline-flex items-center gap-1">
                            <input autoFocus value={editVal} onChange={(e) => setEditVal(e.target.value)} inputMode="decimal" aria-label={`Target days on hand for ${row.sku} at ${row.facility}`}
                                   onKeyDown={(e) => { if (e.key === "Enter") saveTargets({ targets: { [`${row.facility}|${row.sku}`]: editVal === "" ? null : Number(editVal) } }); if (e.key === "Escape") setEditKey(null); }}
                                   className="w-14 rounded px-1 py-0.5 text-right" style={{ background: "#0B1220", border: "1px solid #334155", color: "#E2E8F0" }} />
                            <button type="button" className="text-[11px] underline" style={{ color: "#9FD63A" }}
                                    onClick={() => saveTargets({ targets: { [`${row.facility}|${row.sku}`]: editVal === "" ? null : Number(editVal) } })}>Save</button>
                            {row.target_source === "yours" && (
                              <button type="button" className="text-[11px] underline" style={{ color: "#94A3B8" }}
                                      onClick={() => saveTargets({ targets: { [`${row.facility}|${row.sku}`]: null } })}>Clear</button>
                            )}
                          </span>
                        ) : (
                          <button type="button" onClick={() => { setEditKey(rowKey); setEditVal(String(row.target_doh ?? "")); }}
                                  style={{ color: row.target_source === "yours" ? "#9FD63A" : "#E2E8F0", background: "none", border: 0, cursor: "pointer", whiteSpace: "nowrap",
                                           textDecoration: "underline dotted", textUnderlineOffset: 3, font: "inherit", padding: 0 }}>
                            {fmtDays(row.target_doh)}
                          </button>
                        )}
                        <div className="text-[10px]" style={{ color: "#64748B", whiteSpace: "nowrap" }}>{SOURCE_TEXT[row.target_source] || row.target_source || ""}</div>
                      </td>
                    ) : (
                      <td className="px-4 py-2.5 text-right" style={{ color: row.target_add_days ? "#9FD63A" : "#64748B" }} title={row.target_add_days ? `Raised by ${row.target_add_days} days from ${row.target_source}${row.target_until ? `, until ${row.target_until}; then it steps back down` : ""}` : undefined}>
                        {Math.abs(Number(row.floor) - Math.round(Number(row.floor))) < 0.05 ? Math.round(Number(row.floor)) : Number(row.floor).toFixed(1)}{row.target_add_days ? ` (+${row.target_add_days})` : ""}
                      </td>
                    )}
                    {fromNetwork && (
                      <td className="px-4 py-2.5 text-right">
                        {row.rank ? (
                          <>
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full" title={RANK_STYLE[row.rank]?.text}
                                  style={{ whiteSpace: "nowrap", background: RANK_STYLE[row.rank]?.bg, color: RANK_STYLE[row.rank]?.color, border: `1px solid ${RANK_STYLE[row.rank]?.border}` }}>
                              {row.rank} · {Math.round(row.score_pct)}%
                            </span>
                          </>
                        ) : "-"}
                      </td>
                    )}
                    <td className="px-4 py-2.5 text-right" style={{ color: changeColor }}>
                      {row.pctChange == null ? "-" : `${row.pctChange > 0 ? "+" : ""}${row.pctChange.toFixed(0)}%`}
                    </td>
                    {fromNetwork && (
                      <td className="px-4 py-2.5 text-right" style={{ color: row.today ? "#FCA5A5" : "#64748B" }}>
                        {row.today ? (
                          <>
                            {row.today.runs_short ? new Date(`${row.today.runs_short}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "On Today"}
                            {onOpenToday && (
                              <div>
                                <button type="button" className="text-[11px] underline" style={{ color: "#9FD63A" }}
                                        onClick={() => { if (row.today.decision_id) setReturn(row.today.decision_id, row.today.decision || row.sku); onOpenToday(); }}>
                                  Open in Today
                                </button>
                              </div>
                            )}
                          </>
                        ) : "-"}
                      </td>
                    )}
                    <td className="px-4 py-2.5 text-right">
                      <span
                        className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                        style={{ background: style.bg, color: style.color, border: `1px solid ${style.border}` }}
                        title={row.severity === "build" ? `Stock is above the old floor but below the target you accepted${row.buildUnits ? `: about ${row.buildUnits.toLocaleString()} more units to reach it` : ""}.` : undefined}
                      >
                        {style.label}
                      </span>
                      {row.severity === "build" && row.buildUnits ? <div className="text-[10px] mt-0.5" style={{ color: "#94A3B8" }}>+{row.buildUnits.toLocaleString()} units</div> : null}
                      {fromNetwork && (row.reasons || []).filter((x) => !String(x).startsWith("Today")).length > 0 && row.severity !== "build" ? <div className="text-[10px] mt-0.5" style={{ color: "#94A3B8" }}>{row.reasons.filter((x) => !String(x).startsWith("Today")).join(", ")}</div> : null}
                    </td>
                    {fromNetwork && (
                      <td className="px-4 py-2.5 text-right">
                        {row.severity !== "ok" && (
                          <button
                            onClick={() => recommend(row)}
                            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg"
                            style={{ color: "#9FD63A", border: "1px solid rgba(159,214,58,0.35)", background: "rgba(9,25,19,0.5)" }}
                          >
                            {rec?.key === rowKey && rec.state !== "loading" ? "Hide" : row.severity === "build" ? "Build plan" : "Recommend"}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                  {rec?.key === rowKey && (
                    <tr style={{ background: "rgba(9,25,19,0.55)" }}>
                      <td colSpan={fromNetwork ? 11 : 7} className="px-4 py-3 text-xs" style={{ color: "#E2E8F0" }}>
                        {rec.state === "loading" && "Working out a buffer from your network..."}
                        {rec.state === "error" && <span style={{ color: "#FCA5A5" }}>{rec.message}</span>}
                        {rec.state === "done" && rec.build && (() => {
                          const units = row.buildUnits || 0;
                          const value = row.unit_cost ? units * row.unit_cost : null;
                          const usage = row.avg_daily_usage || 0;
                          const until = row.target_until ? ` Hold it until ${row.target_until}, when the target steps back down.` : "";
                          return (
                            <span>
                              Build {units.toLocaleString("en-US")} more units of {row.sku} at {row.facility} to reach the {Math.round(row.floor)}-day target you accepted
                              {row.target_source ? ` from ${row.target_source}` : ""} (today {row.current_doh.toFixed(1)} days{usage ? ` at ${Math.round(usage).toLocaleString("en-US")} a day` : ""}).
                              {value != null ? ` That is about $${Math.round(value).toLocaleString("en-US")} of stock at cost.` : " Add unit costs to your inventory file to see what it costs."}
                              {until} Order it on your usual lead time.
                            </span>
                          );
                        })()}
                        {rec.state === "done" && !rec.build && (rec.hit ? (
                          <span>
                            {rec.hit.action}. Cost about ${Math.round(rec.hit.additional_cost_usd || 0).toLocaleString("en-US")}; protects about ${Math.round(rec.hit.revenue_protected_usd || 0).toLocaleString("en-US")}
                            {typeof rec.hit.roi === "number" ? ` (${rec.hit.roi.toFixed(1)}x)` : ""}. Sized for a 95% service level using each site's measured usage, lead times and unit costs.
                          </span>
                        ) : (
                          <span>No buffer increase is recommended here at a 95% service level. This part is already covered against normal demand and lead-time variability.</span>
                        ))}
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[11px] mt-4" style={{ color: "#475569" }}>
        {fromNetwork
          ? <>ACT: Today has a decision on the part, or it trips both alert percentages. WATCH: it trips one, or sits at or under its target. DOH is days on hand: stock divided by average daily usage.
              {!previous && " Change needs two inventory dates in your file; this one has one."}</>
          : <>WATCH at more than a {WATCH_DROP_PCT}% drop in days on hand, ACT at more than {ACT_DROP_PCT}% or under the floor, ESCALATE at both. One reading compared with the one before, so a single large receipt or usage day can trigger an alert.</>}
      </p>
      {ssTouring && <PageTour steps={TOUR_SAFETY_STOCK} onFinish={endSsTour} onSkip={endSsTour} />}
    </div>
  );
}
