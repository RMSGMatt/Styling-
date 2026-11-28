// Early Warning scenarios as War Room layers.
// The backend turns a scenario (MCU allocation, AI capacity squeeze ...) into disruption rows and lane delays on the
// network loaded here; layers stack, so two disruptions can run at once and the summary can call them out as layered.
import { SCENARIO_CONFIG } from "./ControlTowerEhancements/RiskIntelligence/scenarioConfig";

const token = () => { try { return localStorage.getItem("token") || localStorage.getItem("access_token") || ""; } catch { return ""; } };

export const layerLabel = (key) => SCENARIO_CONFIG[key]?.label || String(key || "").replace(/_/g, " ");
export const isTriggerScenario = (key) => !!SCENARIO_CONFIG[key];

// files: the War Room's File objects. Returns { ok, layer } or { ok: false, message }.
export async function buildLayer({ key, params, startDate, files, apiBase }) {
  const fd = new FormData();
  fd.append("scenario", key);
  fd.append("params", JSON.stringify(params || SCENARIO_CONFIG[key]?.defaultParams || {}));
  if (startDate) fd.append("start_date", startDate);
  [["lanes", files?.lanes], ["processes", files?.processes], ["locations", files?.locations], ["demand", files?.demand], ["bom", files?.bom]]
    .forEach(([k, f]) => { if (f) fd.append(k, f, `${k}.csv`); });
  let j = null;
  try {
    const r = await fetch(`${apiBase}/api/scenario/from-trigger`, { method: "POST", headers: { Authorization: `Bearer ${token()}` }, body: fd });
    j = await r.json();
  } catch { return { ok: false, message: "Could not reach the server to build this scenario." }; }
  if (!j?.ok) return { ok: false, message: j?.message || "This scenario does not reach any part of the network." };
  const rows = (j.disruptions || []).map((d) => ({
    facility: d.facility, sku: d.sku, startDate: d.start_date, endDate: d.end_date,
    severity: d.severity, production_impact: d.production_impact, shipping_impact: d.shipping_impact, _layer: key,
  }));
  const lanes = (j.lane_delays || []).map((l) => ({ from_facility: l.from_facility, to_facility: "", sku: l.sku, additional_lead_days: l.additional_lead_days, _layer: key }));
  return { ok: true, layer: { key, label: layerLabel(key), parts: j.parts || [], suppliers: j.suppliers || [], window: j.window || {}, assumptions: j.assumptions || [], rows, lanes } };
}

export const layeredName = (layers) => (layers || []).map((l) => l.label).join(" + ");

// mode "replace" starts over with this layer; "add" stacks it on the layers already there. snapshot: the last run's
// results, kept as the base for the added impact only when that run had exactly the current layers.
export function mergeLayer(prev, layer, mode, snapshot) {
  const p = prev || {};
  const old = mode === "add" ? (p.layers || []).filter((l) => l.key !== layer.key) : [];
  const layers = [...old, layer];
  const manualRows = (p.disruptionScenarios || []).filter((r) => !r._layer);
  const manualLanes = (p.laneAdjustments || []).filter((r) => !r._layer);
  const prevKeys = (p.layers || []).map((l) => l.key).join("|");
  const ranPrev = mode === "add" && prevKeys && p.lastRunLayers === prevKeys;
  const name = layers.length > 1 ? `Layered disruptions: ${layeredName(layers)}` : layer.label;
  try { localStorage.setItem("currentScenarioName", name); } catch { /* storage unavailable */ }
  return {
    ...p,
    name,
    layers,
    disruptionScenarios: [...manualRows, ...layers.flatMap((l) => l.rows)],
    laneAdjustments: [...manualLanes, ...layers.flatMap((l) => l.lanes)],
    layerBase: ranPrev && snapshot ? { ...snapshot, label: layeredName(p.layers) } : null,
  };
}

export function clearLayers(prev) {
  const p = prev || {};
  return {
    ...p,
    name: (p.disruptionScenarios || []).some((r) => !r._layer) ? p.name : "",
    layers: [],
    disruptionScenarios: (p.disruptionScenarios || []).filter((r) => !r._layer),
    laneAdjustments: (p.laneAdjustments || []).filter((r) => !r._layer),
    layerBase: null,
    lastRunLayers: "",
  };
}
