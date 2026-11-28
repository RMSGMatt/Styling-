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
  let old = mode === "add" ? (p.layers || []).filter((l) => l.key !== layer.key) : [];
  let manualRows = (p.disruptionScenarios || []).filter((r) => !r._layer);
  let manualLanes = (p.laneAdjustments || []).filter((r) => !r._layer);
  // Adding a layer to a scenario that is not a layer yet (an event replay, a hand-built disruption): it becomes layer 1.
  if (mode === "add" && !old.length && (manualRows.length || manualLanes.length)) {
    old = [baseLayer(p, manualRows, manualLanes)];
    manualRows = []; manualLanes = [];
  }
  // Starting fresh drops every disruption and lane delay, not just earlier layers.
  if (mode !== "add") { manualRows = []; manualLanes = []; }
  const layers = [...old, layer];
  const prevKeys = (p.layers?.length ? p.layers : old).map((l) => l.key).join("|");
  // A replay or hand-built scenario that becomes layer 1 was the run on screen, so its results are the base.
  const fromActive = !p.layers?.length && old.length === 1 && old[0].key === "base";
  const ranPrev = mode === "add" && prevKeys && (p.lastRunLayers === prevKeys || fromActive);
  const name = layers.length > 1 ? `Layered disruptions: ${layeredName(layers)}` : layer.label;
  try { localStorage.setItem("currentScenarioName", name); } catch { /* storage unavailable */ }
  return {
    ...p,
    name,
    layers,
    disruptionScenarios: [...manualRows, ...layers.flatMap((l) => l.rows)],
    laneAdjustments: [...manualLanes, ...layers.flatMap((l) => l.lanes)],
    layerBase: ranPrev && snapshot ? { ...snapshot, label: layeredName(old) } : null,
  };
}

// The active scenario as a layer, so a replay or a hand-built disruption can be layered on.
function baseLayer(p, rows, lanes) {
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  const starts = rows.map((r) => r.startDate || r.start_date).filter(Boolean).sort();
  const ends = rows.map((r) => r.endDate || r.end_date).filter(Boolean).sort();
  const key = "base";
  return {
    key, label: p.name || "Current scenario",
    parts: uniq(rows.map((r) => r.sku)).length ? uniq(rows.map((r) => r.sku)) : ["all parts at the site"],
    suppliers: uniq(rows.map((r) => r.facility)),
    window: { start: starts[0] || "", end: ends[ends.length - 1] || "" },
    assumptions: [],
    rows: rows.map((r) => ({ ...r, _layer: key })),
    lanes: lanes.map((r) => ({ ...r, _layer: key })),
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

// An event replay (laminate plant fire, Thailand flood, AI allocation squeeze ...) as a layer.
export function layerFromReplay(b) {
  const key = `replay_${b.key || b.name}`;
  const rows = (b.disruptions || []).map((d) => {
    const end = new Date(d.startDate); end.setDate(end.getDate() + Number(d.duration || 0));
    return { facility: d.facility, ...(d.sku ? { sku: d.sku } : {}), startDate: d.startDate, endDate: end.toISOString().slice(0, 10),
             severity: d.productionImpact / 100, production_impact: d.productionImpact / 100, shipping_impact: d.shippingImpact / 100, _layer: key };
  });
  const lanes = (b.laneDelays || []).map((l) => ({ from_facility: l.fromFacility, to_facility: l.toFacility, ...(l.sku ? { sku: l.sku } : {}),
                                                   additional_lead_days: l.delayDays, _layer: key }));
  const uniq = (a) => [...new Set(a.filter(Boolean))];
  const parts = uniq(rows.map((r) => r.sku));
  return { key, label: b.title || b.name, parts: parts.length ? parts : ["all parts at the site"], suppliers: uniq(rows.map((r) => r.facility)),
           window: { start: b.start || rows[0]?.startDate || "", end: b.end || "" }, assumptions: [b.variant_label].filter(Boolean), rows, lanes };
}
