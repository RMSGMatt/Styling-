import React, { useState } from "react";
import { SCENARIO_CONFIG } from "./ControlTowerEhancements/RiskIntelligence/scenarioConfig";
import { buildLayer, mergeLayer, clearLayers } from "./scenarioLayers";

// War Room panel: run an Early Warning scenario on the loaded network, then layer a second one on top.
export default function ScenarioLayers({ files, apiBase, scenarioData, setScenarioData, snapshot, onRun }) {
  const keys = Object.keys(SCENARIO_CONFIG);
  const [key, setKey] = useState(keys.includes("AI_capacity_allocation_squeeze") ? "AI_capacity_allocation_squeeze" : keys[0]);
  const [start, setStart] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const layers = scenarioData?.layers || [];
  const keysNow = layers.map((l) => l.key).join("|");
  const ranNow = keysNow && scenarioData?.lastRunLayers === keysNow;

  async function go(mode) {
    setBusy(true); setMsg("");
    const r = await buildLayer({ key, startDate: start, files, apiBase });
    setBusy(false);
    if (!r.ok) { setMsg(r.message); return; }
    setScenarioData((prev) => mergeLayer(prev, r.layer, mode, snapshot));
    if (mode === "add" && layers.length && !ranNow) setMsg("Layer added. Run the earlier layers on their own first if you want the added impact of this one shown separately.");
  }

  const cfg = SCENARIO_CONFIG[key] || {};
  const p = cfg.defaultParams || {};
  return (
    <div className="bg-slate-800/40 border border-slate-700 rounded-lg p-4 mb-6">
      <p className="text-sm font-semibold text-white">Early Warning scenarios, layered</p>
      <p className="text-xs text-slate-400 mt-1 mb-3">Run a scenario on this network, then add a second one on top to see what the overlap does. A buffer spent on the first disruption is not there for the second.</p>
      <div className="flex flex-wrap gap-2 items-end text-xs">
        <label className="flex flex-col gap-1 text-slate-400">Scenario
          <select value={key} onChange={(e) => setKey(e.target.value)} className="px-2 py-1 rounded-md bg-slate-900 border border-slate-700 text-slate-200" style={{ minWidth: 260 }}>
            {keys.map((k) => <option key={k} value={k}>{SCENARIO_CONFIG[k].label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-slate-400">Starts (blank: two weeks in)
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="px-2 py-1 rounded-md bg-slate-900 border border-slate-700 text-slate-200" />
        </label>
        <button type="button" disabled={busy} onClick={() => go("replace")} className="px-3 py-1.5 rounded-md font-semibold bg-lime-400 hover:bg-lime-300 text-slate-900 disabled:opacity-50">{busy ? "Building..." : "Use this scenario"}</button>
        <button type="button" disabled={busy || !layers.length} onClick={() => go("add")} className="px-3 py-1.5 rounded-md font-semibold border border-lime-400 text-lime-300 hover:bg-lime-400/10 disabled:opacity-40">Add as a layer</button>
      </div>
      {p.supply_reduction_pct != null && (
        <p className="text-[11px] text-slate-500 mt-2">{Math.round(p.supply_reduction_pct * 100)}% of supply lost for {p.duration_weeks} weeks{p.lead_time_multiplier ? `, lead times ${p.lead_time_multiplier}x` : ""}.</p>
      )}
      {msg && <p className="text-xs text-amber-300 mt-2">{msg}</p>}
      {layers.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] uppercase tracking-wide text-slate-500">{layers.length > 1 ? "Layered disruptions" : "Active scenario"}</p>
          {layers.map((l, i) => (
            <div key={l.key} className="text-xs text-slate-300 bg-slate-900/60 border border-slate-700 rounded-md px-3 py-2">
              <span className="font-semibold text-slate-100">{i + 1}. {l.label}</span>
              <span className="text-slate-400"> · {l.parts.join(", ").replace(/_/g, " ")} from {l.suppliers.join(", ").replace(/_/g, " ")} · {l.window.start} to {l.window.end}</span>
            </div>
          ))}
          <div className="flex gap-3 items-center">
            {onRun && <button type="button" onClick={onRun} className="px-3 py-1.5 rounded-md font-semibold bg-lime-400 hover:bg-lime-300 text-slate-900 text-xs">Run {layers.length > 1 ? "layered scenario" : "scenario"}</button>}
            <button type="button" onClick={() => setScenarioData((prev) => clearLayers(prev))} className="text-[11px] text-slate-400 hover:text-slate-200 underline">Clear layers</button>
          </div>
        </div>
      )}
    </div>
  );
}
