import React, { useEffect, useMemo, useState, useRef } from "react";
import MapView from "./MapView";
import ScenarioBuilder from "./ScenarioBuilder";
import ScenarioLayers from "./ScenarioLayers";
import { buildLayer, mergeLayer, isTriggerScenario } from "./scenarioLayers";
import { Line } from "react-chartjs-2";
import Select from "react-select";
import Papa from "papaparse";
import DecisionNarrativePanel from "./DecisionNarrativePanel";
import CostOfWaiting from "./CostOfWaiting";
import RunActions from "./RunActions";
import OptimizeRun from "./OptimizeRun";
import KpiScorecard from "./KpiScorecard";
import DecisionClock, { DEFAULT_LEVERS, computeClock, clockDate, startingLevers } from "./DecisionClock";
import { buildCsv, buildReportHtml, downloadText, openReport } from "./verdictExport";

const HIGH_RISK_MIN_DAYS = 2;

// ── Folder drag-and-drop → auto-match CSVs to input slots ───────────────────
// Longest/most-specific aliases are checked first so e.g. "location_materials.csv"
// matches locationMaterials before the shorter "location" alias (for the
// locations slot) gets a chance to steal it.
const SIM_INPUT_ALIASES = [
  { key: "locationMaterials", aliases: ["locationmaterials", "location_materials", "locmaterials"] },
  { key: "unitCosts",         aliases: ["unitcosts", "unit_costs", "unitcost"] },
  { key: "disruptions",       aliases: ["disruptions", "disruption"] },
  { key: "processes",         aliases: ["processes", "process"] },
  { key: "locations",         aliases: ["locations", "location"] },
  { key: "demand",            aliases: ["demand"] },
  { key: "lanes",             aliases: ["lanes", "lane"] },
  { key: "bom",               aliases: ["bom", "billofmaterials", "bill_of_materials"] },
];

const SIM_INPUT_LABELS = {
  demand: "Demand", disruptions: "Disruptions", locations: "Locations", processes: "Processes",
  bom: "BOM", locationMaterials: "Location Materials", lanes: "Lanes", unitCosts: "Unit Costs",
};

function normalizeFileBaseName(filename) {
  return (filename || "")
    .replace(/\.[^/.]+$/, "")       // strip extension
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");     // strip separators/spaces
}

// Matches a single File to the closest simulation-input key by filename.
// Returns the key, or null if nothing matched closely enough.
function matchFileToSimInputKey(filename) {
  const norm = normalizeFileBaseName(filename);
  if (!norm) return null;
  const allAliasPairs = SIM_INPUT_ALIASES
    .flatMap(({ key, aliases }) => aliases.map((alias) => ({ key, alias })))
    .sort((a, b) => b.alias.length - a.alias.length);
  for (const { key, alias } of allAliasPairs) {
    if (norm.includes(alias)) return key;
  }
  return null;
}

// Recursively reads a dropped folder (webkitGetAsEntry) into a flat array of
// File objects. Falls back gracefully if the browser only gives flat files
// (e.g. dragging individual files rather than a folder).
function readEntryFilesRecursive(entry) {
  return new Promise((resolve) => {
    if (!entry) return resolve([]);
    if (entry.isFile) {
      entry.file((file) => resolve([file]), () => resolve([]));
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const allEntries = [];
      const readBatch = () => {
        reader.readEntries(async (batch) => {
          if (!batch.length) {
            const nested = await Promise.all(allEntries.map(readEntryFilesRecursive));
            resolve(nested.flat());
            return;
          }
          allEntries.push(...batch);
          readBatch(); // directory readers only return a batch at a time
        }, () => resolve([]));
      };
      readBatch();
    } else {
      resolve([]);
    }
  });
}

async function collectFilesFromDataTransfer(dataTransfer) {
  const items = dataTransfer?.items;
  if (items && items.length && typeof items[0].webkitGetAsEntry === "function") {
    const entries = Array.from(items).map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
    const nested = await Promise.all(entries.map(readEntryFilesRecursive));
    return nested.flat();
  }
  return Array.from(dataTransfer?.files || []);
}

function classifyFacilitySkuRisk(rows) {
  const groups = new Map();
  for (const r of (rows || [])) {
    const facility = (r.facility || r.Facility || "").toString().trim();
    const sku = (r.sku || r.SKU || "").toString().trim();
    if (!facility) continue;
    const key = `${facility}__${sku}`;
    const level = (r.risk_level || r.RiskLevel || "low").toString().toLowerCase().trim();
    const days = Number(r.days_until_runout ?? 9999);
    let g = groups.get(key);
    if (!g) {
      g = { facility, sku, highDays: 0, mediumDays: 0, lowDays: 0, minDays: days, sampleRow: r };
      groups.set(key, g);
    }
    if (level === "high") g.highDays += 1;
    else if (level === "medium" || level === "med") g.mediumDays += 1;
    else g.lowDays += 1;
    if (days < g.minDays) { g.minDays = days; g.sampleRow = r; }
  }

  const out = [];
  for (const g of groups.values()) {
    let finalLevel;
    if (g.highDays >= HIGH_RISK_MIN_DAYS) finalLevel = "high";
    else if (g.highDays >= 1 || g.mediumDays >= 1) finalLevel = "medium";
    else finalLevel = "low";
    out.push({ ...g.sampleRow, facility: g.facility, sku: g.sku, risk_level: finalLevel, days_until_runout: g.minDays });
  }
  return out;
}
import {
  Chart as ChartJS,
  LineElement,
  CategoryScale,
  LinearScale,
  PointElement,
  Tooltip,
  Legend,
  TimeScale,
} from "chart.js";
import "chartjs-adapter-date-fns";
import {
  listScenarios,
  loadScenario,
  saveScenario,
  runSimulationWithScenario
} from "../apiClient/scenarios.js";
import SupplierNetworkGraph from "./SupplierNetworkGraph";
import PageTour, { usePageTour, TourLink, TOUR_SIMULATE } from "./ControlTowerEhancements/tour/PageTour";


// True while the files in the Simulation inputs came from a sample or the network, not a user upload.
const AUTO_LOADED = { current: false };

ChartJS.register(
  LineElement,
  CategoryScale,
  LinearScale,
  PointElement,
  Tooltip,
  Legend,
  TimeScale
);

function _toNumberLoose(v) {
  if (v === null || v === undefined) return NaN;
  if (typeof v === "number") return v;
  const s = String(v).trim();
  if (!s) return NaN;
  const cleaned = s.replace(/[$,%]/g, "").replace(/,/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

function formatPercent(v, opts) {
  const o = opts || {};
  const zeroIsDash = !!o.zeroIsDash;
  const digits = Number.isFinite(o.digits) ? o.digits : 1;
  if (v === null || v === undefined) return "--";
  if (typeof v === "string" && v.trim().endsWith("%")) {
    const t = v.trim();
    if (t === "%" || t === "0%") return zeroIsDash ? "--" : "0%";
    return t;
  }
  const n = _toNumberLoose(v);
  if (!Number.isFinite(n)) return "--";
  if (zeroIsDash && n === 0) return "--";
  const pct = n <= 1 ? n * 100 : n;
  return pct.toFixed(digits) + "%";
}

function formatNumber(v, opts) {
  const o = opts || {};
  const zeroIsDash = (o.zeroIsDash !== undefined) ? !!o.zeroIsDash : true;
  const digits = Number.isFinite(o.digits) ? o.digits : 0;
  const n = _toNumberLoose(v);
  if (!Number.isFinite(n)) return "--";
  if (zeroIsDash && n === 0) return "--";
  return n.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatCurrency(v, opts) {
  const o = opts || {};
  const zeroIsDash = (o.zeroIsDash !== undefined) ? !!o.zeroIsDash : true;
  const digits = Number.isFinite(o.digits) ? o.digits : 0;
  const n = _toNumberLoose(v);
  if (!Number.isFinite(n)) return "--";
  if (zeroIsDash && n === 0) return "--";
  return "$" + n.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatCurrencyCompact(v, opts) {
  const o = opts || {};
  const zeroIsDash = (o.zeroIsDash !== undefined) ? !!o.zeroIsDash : false;
  const n = _toNumberLoose(v);
  if (!Number.isFinite(n)) return "--";
  if (zeroIsDash && n === 0) return "--";
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function safeArray(input) {
  if (!input) return [];
  if (Array.isArray(input)) return input;
  if (Array.isArray(input.rows)) return input.rows;
  if (Array.isArray(input.data)) return input.data;
  return [input];
}

function pickOutputUrlForType(sim, outputType) {
  const u = sim?.outputUrls || sim?.output_urls || sim?.urls || {};
  if (outputType === "inventory") return u.inventory_output_file_url;
  if (outputType === "production") return u.production_output_file_url;
  if (outputType === "flow") return u.flow_output_file_url;
  if (outputType === "occurrence") return u.occurrence_output_file_url;
  return null;
}

function normalizeDate(val) {
  if (!val) return null;
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function formatRunLabel(sim, idx) {
  if (sim?.name) return `${idx + 1}. ${sim.name}`;
  const raw = sim?.timestamp || sim?.created_at || sim?.run_id || sim?.id || "";
  const s = String(raw).trim();
  const m = s.match(/(\d{8})_(\d{6})/);
  if (m) {
    const d = m[1];
    const t = m[2];
    const dt = new Date(
      Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8)),
      Number(t.slice(0, 2)), Number(t.slice(2, 4)), Number(t.slice(4, 6))
    );
    if (!Number.isNaN(dt.getTime())) return `${idx + 1}. ${dt.toLocaleString()}`;
  }
  const fallback = new Date(s);
  if (!Number.isNaN(fallback.getTime())) return `${idx + 1}. ${fallback.toLocaleString()}`;
  return `${idx + 1}. Run ${idx + 1}`;
}

function buildOverlaySeriesFromCsvText(csvText, { outputType, selectedSkus, selectedFacility, runLabelPrefix, style = {} }) {
  const parsed = Papa.parse(csvText, { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() });
  const rows = parsed.data || [];
  const getSku = (r) => r.sku ?? r.SKU ?? r.Sku ?? r.part ?? r.Part ?? r.item ?? r.Item;
  const getFacility = (r) => r.facility ?? r.Facility ?? r.plant ?? r.Plant ?? r.site ?? r.Site;
  const getDate = (r) => normalizeDate(r.date ?? r.Date ?? r.day ?? r.Day ?? r.timestamp ?? r.Timestamp);
  const getY = (r) => {
    const candidates = [r.value, r.Value, r.qty, r.Qty, r.quantity, r.Quantity, r.amount, r.Amount, r.inventory, r.Inventory, r.production, r.Production, r.flow, r.Flow, r.occurrence, r.Occurrence, r.on_hand, r.onHand, r["initial inventory"], r["Initial Inventory"]];
    for (const c of candidates) {
      if (c === undefined || c === null || c === "") continue;
      const n = typeof c === "string" ? Number(c.replace(/,/g, "")) : Number(c);
      if (Number.isFinite(n)) return n;
    }
    for (const k of Object.keys(r)) {
      const v = r[k];
      if (v === undefined || v === null || v === "") continue;
      const n = typeof v === "string" ? Number(v.replace(/,/g, "")) : Number(v);
      if (Number.isFinite(n)) return n;
    }
    return 0;
  };
  const skuSet = !selectedSkus || selectedSkus === "ALL" ? null : new Set(Array.isArray(selectedSkus) ? selectedSkus : [selectedSkus]);
  const facilityFilter = selectedFacility && selectedFacility !== "All / None Selected" ? String(selectedFacility).trim() : null;
  const map = new Map();
  for (const r of rows) {
    const sku = getSku(r);
    const fac = getFacility(r);
    const date = getDate(r);
    if (!sku || !date) continue;
    if (skuSet && !skuSet.has(String(sku).trim())) continue;
    if (facilityFilter && String((outputType === "flow" ? (r.from ?? fac) : fac) || "").trim() !== facilityFilter) continue;
    if (outputType === "flow") {
      // Same rule as the main chart: every shipment, not production; a picked facility means what leaves it.
      const ft = String(r.flow_type || r.FlowType || r.type || "").trim().toLowerCase();
      if (ft.startsWith("prod")) continue;
    }
    const y = getY(r);
    const key = String(sku).trim();
    if (!map.has(key)) map.set(key, new Map());
    map.get(key).set(date, (map.get(key).get(date) || 0) + y);
  }
  const dateSet = new Set();
  for (const skuMap of map.values()) for (const d of skuMap.keys()) dateSet.add(d);
  const labels = Array.from(dateSet).sort();
  const datasets = [];
  for (const [sku, skuMap] of map.entries()) {
    datasets.push({ label: `${sku}, ${runLabelPrefix}`, data: labels.map((d) => skuMap.get(d) ?? 0), borderWidth: 2, pointRadius: 0, tension: 0.25, ...style });
  }
  return { labels, datasets };
}

const TABS = [
  { id: "verdict", label: "Verdict" },
  { id: "actions", label: "Options" },
  { id: "impact", label: "Details" },
  { id: "warroom", label: "Scenario Builder" },
  { id: "layered", label: "Layered disruptions", alwaysOn: true, badge: "New" },
  { id: "intelligence", label: "Intelligence", advanced: true },
  { id: "analysis", label: "Analysis", advanced: true },
];

function TabNav({ activeTab, setActiveTab, hasRun, showAdvanced, setShowAdvanced }) {
  const visibleTabs = TABS.filter((t) => !t.advanced || showAdvanced || activeTab === t.id);
  return (
    <div className="flex gap-1 flex-wrap border-b mb-6" style={{ borderColor: "#1E2733" }}>
      {visibleTabs.map((tab) => {
        const isActive = activeTab === tab.id;
        const isDisabled = !hasRun && !tab.alwaysOn;
        return (
          <button
            key={tab.id}
            id={`tour-tab-${tab.id}`}
            onClick={() => !isDisabled && setActiveTab(tab.id)}
            className="px-4 py-2.5 text-xs font-semibold transition-all relative"
            style={{
              color: isDisabled ? "#334155" : isActive ? "#9FD63A" : "#94a3b8",
              borderBottom: isActive ? "2px solid #9FD63A" : "2px solid transparent",
              cursor: isDisabled ? "not-allowed" : "pointer",
              background: "transparent",
              marginBottom: "-1px",
            }}
          >
            {tab.label}
            {tab.badge && !isDisabled && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-semibold" style={{ background: "rgba(159,214,58,0.15)", color: "#9FD63A" }}>{tab.badge}</span>
            )}
            {isDisabled && (
              <span className="ml-1.5 text-[9px] text-slate-600">●</span>
            )}
          </button>
        );
      })}
      {hasRun && (
        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="ml-auto px-3 py-2.5 text-[11px] text-slate-500 hover:text-slate-300"
          style={{ background: "transparent" }}
        >
          {showAdvanced ? "Hide more tools" : "More tools"}
        </button>
      )}
    </div>
  );
}

// Transforms the raw uploaded lanes.csv / location_materials.csv rows (as
// parsed by Papa.parse) into the exact shape /api/safety-stock/optimize
// expects. Column names come straight from the app's own sample-data
// template (lanes.csv: from_facility,to_facility,sku,lead_time_days,lane_type;
// location_materials.csv: facility,sku,initial inventory), filtered
// defensively in case of blank trailing rows from CSV parsing.
// Selling prices by SKU from the run's unit_prices file; the optimizer uses them to value what a buffer protects.
let UNIT_PRICES_BY_SKU = {};

export function buildSafetyStockPayload(lanesRows, locationMaterialsRows, demandRows, bomRows, unitCostsRows) {
  // Different CSV exports across runs use inconsistent header casing/naming
  // (confirmed: one file used "facility,sku,initial inventory", another used
  // "Facility,SKU,quantity"). Look up fields case-insensitively across known
  // variants instead of assuming one fixed schema.
  const pickField = (row, candidates) => {
    const keys = Object.keys(row || {});
    for (const candidate of candidates) {
      const match = keys.find((k) => k.toLowerCase().trim() === candidate.toLowerCase());
      if (match !== undefined && row[match] !== undefined && row[match] !== "") return row[match];
    }
    return undefined;
  };

  const lanes = (lanesRows || [])
    .map((r) => ({
      from_facility: pickField(r, ["from_facility", "origin", "from"]),
      to_facility: pickField(r, ["to_facility", "destination", "to"]),
      sku: pickField(r, ["sku", "material", "part_number", "part"]),
      lead_time_days: Number(pickField(r, ["lead_time_days", "lead time (days)", "lead_time", "lead time"])) || 0,
      lane_type: String(pickField(r, ["lane_type", "lane type", "type"]) || "domestic").toLowerCase(),
    }))
    .filter((l) => l.from_facility && l.to_facility && l.sku);

  const inventory = (locationMaterialsRows || [])
    .map((r) => ({
      facility: pickField(r, ["facility", "location", "plant"]),
      sku: pickField(r, ["sku", "material", "part_number", "part"]),
      quantity: Number(pickField(r, ["quantity", "initial inventory", "qty", "on_hand", "inventory"])) || 0,
    }))
    .filter((i) => i.facility && i.sku);

  // demand.csv is a time series (Date, Facility, SKU, Quantity), one row per
  // day/facility/SKU. Build TWO views: a network-wide mean+sigma per SKU
  // (used as a fallback for upstream/BOM-derived SKUs that have no directly
  // measured facility-level demand, e.g. raw components only ever
  // appearing via BOM roll-up), and a facility-specific mean+sigma per
  // (facility, SKU) pair, used preferentially wherever it exists. Without
  // the facility-specific view, every facility carrying a given SKU was
  // silently sized against total network demand instead of its own share:
  // confirmed by two different facilities showing identical days_coverage
  // for the same SKU, which is only possible if both were using the same
  // demand number under the hood.
  const dailyTotalsBySku = {};
  const dailyTotalsByFacilitySku = {};
  for (const r of demandRows || []) {
    const date = pickField(r, ["date"]);
    const sku = pickField(r, ["sku", "material"]);
    const facility = pickField(r, ["facility", "location", "plant"]);
    const qty = Number(pickField(r, ["quantity", "qty"])) || 0;
    if (!date || !sku) continue;
    dailyTotalsBySku[sku] = dailyTotalsBySku[sku] || {};
    dailyTotalsBySku[sku][date] = (dailyTotalsBySku[sku][date] || 0) + qty;
    if (facility) {
      dailyTotalsByFacilitySku[facility] = dailyTotalsByFacilitySku[facility] || {};
      dailyTotalsByFacilitySku[facility][sku] = dailyTotalsByFacilitySku[facility][sku] || {};
      dailyTotalsByFacilitySku[facility][sku][date] = (dailyTotalsByFacilitySku[facility][sku][date] || 0) + qty;
    }
  }
  const demand = {};
  const demand_sigma = {};
  for (const sku of Object.keys(dailyTotalsBySku)) {
    const values = Object.values(dailyTotalsBySku[sku]);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
    demand[sku] = mean;
    demand_sigma[sku] = Math.sqrt(variance);
  }
  const demand_by_facility = {};
  const demand_sigma_by_facility = {};
  for (const facility of Object.keys(dailyTotalsByFacilitySku)) {
    demand_by_facility[facility] = {};
    demand_sigma_by_facility[facility] = {};
    for (const sku of Object.keys(dailyTotalsByFacilitySku[facility])) {
      const values = Object.values(dailyTotalsByFacilitySku[facility][sku]);
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
      demand_by_facility[facility][sku] = mean;
      demand_sigma_by_facility[facility][sku] = Math.sqrt(variance);
    }
  }

  // bom.csv (parent, component, quantity) drives how demand for a finished
  // good rolls up into demand for the raw materials that feed it.
  const bom = (bomRows || [])
    .map((r) => ({
      parent: pickField(r, ["parent"]),
      component: pickField(r, ["component"]),
      quantity: Number(pickField(r, ["quantity", "qty"])) || 1,
    }))
    .filter((b) => b.parent && b.component);

  // Unit Costs, genuinely optional. If not provided, unit_costs is left
  // empty and the backend falls through to its own generic default rather
  // than pretending to have real per-SKU pricing it doesn't have.
  const unit_costs = {};
  for (const r of unitCostsRows || []) {
    const sku = pickField(r, ["sku", "material", "part_number", "part"]);
    const cost = Number(pickField(r, ["unit_cost", "cost", "price", "unit_price"]));
    if (sku && !isNaN(cost) && cost > 0) unit_costs[sku] = cost;
  }

  return { lanes, inventory, demand, demand_sigma, demand_by_facility, demand_sigma_by_facility, bom, unit_costs, unit_prices: UNIT_PRICES_BY_SKU };
}

function SafetyStockPanel({ kpis, apiBase, hasRun, lanesData, locationMaterialsData, demandData, bomData, unitCostsData }) {
  const [targetSL, setTargetSL] = React.useState(95);
  const [result, setResult] = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [dohSku, setDohSku] = React.useState("ALL");
  const [invScope, setInvScope] = React.useState("ALL");
  const [marginStatusFilter, setMarginStatusFilter] = React.useState("UNDER_PROTECTED");
  const [marginSearch, setMarginSearch] = React.useState("");
  const [marginSort, setMarginSort] = React.useState({ col: "gap_pct", dir: "asc" });
  const [dohFloorDays, setDohFloorDays] = React.useState(8);

  const fetchOptimization = React.useCallback(async (sl, dohDays) => {
    if (!hasRun) return;
    const { lanes, inventory, demand, demand_sigma, demand_by_facility, demand_sigma_by_facility, bom, unit_costs, unit_prices } = buildSafetyStockPayload(lanesData, locationMaterialsData, demandData, bomData, unitCostsData);
    if (lanes.length === 0 || inventory.length === 0 || Object.keys(demand).length === 0) {
      setError("Upload lanes.csv, location_materials.csv, and demand.csv for this run to enable safety stock optimization.");
      setResult(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
      const res = await fetch(`${apiBase}/api/safety-stock/optimize`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          target_service_level: sl / 100,
          doh_floor_days: dohDays,
          lanes,
          inventory,
          demand,
          demand_sigma,
          demand_by_facility,
          demand_sigma_by_facility,
          bom,
          unit_costs,
          unit_prices,
        }),
      });
      const data = await res.json();
      if (data.ok) setResult(data);
      else setError(data.error || "Optimization failed");
    } catch (e) {
      setError("Could not reach optimization service");
    } finally {
      setLoading(false);
    }
  }, [hasRun, apiBase, lanesData, locationMaterialsData, demandData, bomData]);

  React.useEffect(() => {
    if (hasRun) fetchOptimization(targetSL, dohFloorDays);
  }, [hasRun, fetchOptimization]);

  if (!hasRun) return null;

  const rec = result?.recommendation;
  const slColors = { 90: "#F59E0B", 92: "#F59E0B", 95: "#2EC4A6", 97: "#2EC4A6", 98: "#9FD63A", 99: "#9FD63A" };
  const slColor = slColors[targetSL] || "#9FD63A";

  return (
    <div className="rounded-2xl border p-4" style={{ background: "linear-gradient(145deg, rgba(19,24,31,0.97), rgba(13,17,22,0.95))", borderColor: "rgba(159,214,58,0.2)" }}>
      <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-lime-400 mb-1">🛡️ Resilience Optimizer</p>
          <p className="text-sm font-semibold text-white">Safety Stock Optimization</p>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed max-w-md">
            Reflects the statistical buffer needed against normal demand and lead-time variability, independent of this run's specific outcome.
          </p>
        </div>
        {rec && (
          <div className="flex items-center gap-3">
            <div className="text-center">
              <p className="text-[10px] text-slate-400">Additional Cost</p>
              <p className="text-lg font-bold text-white">{formatCurrencyCompact(rec.total_additional_cost_usd)}</p>
            </div>
            <div className="text-center">
              <p className="text-[10px] text-slate-400">Revenue Protected</p>
              <p className="text-lg font-bold" style={{ color: slColor }}>{formatCurrencyCompact(rec.revenue_protected_usd)}</p>
            </div>
            <div className="text-center">
              <p className="text-[10px] text-slate-400">ROI</p>
              <p className="text-lg font-bold" style={{ color: slColor }}>
                {rec.roi == null || rec.roi === Infinity || rec.roi > 9999 ? "∞" : `${rec.roi}x`}
              </p>
            </div>
          </div>
        )}
      </div>
      {(kpis?.avgInventoryValueUsd != null || kpis?.totalCarryingCostUsd != null) && (() => {
        const hasScopeData = kpis?.inventoryByScope && Object.keys(kpis.inventoryByScope).length > 0;
        const scopeKey = invScope === "ALL" ? null : invScope;
        const dollarShown = scopeKey && kpis.inventoryByScope[scopeKey]
          ? kpis.inventoryByScope[scopeKey]
          : { avgInventoryValueUsd: kpis?.avgInventoryValueUsd, peakInventoryValueUsd: kpis?.peakInventoryValueUsd, totalCarryingCostUsd: kpis?.totalCarryingCostUsd };
        const dohBucket = scopeKey && kpis?.daysOnHandByScope?.[scopeKey]
          ? kpis.daysOnHandByScope[scopeKey]
          : { avg: kpis?.avgDaysOnHand, peak: kpis?.peakDaysOnHand, low: kpis?.lowDaysOnHand, bySku: kpis?.daysOnHandBySku };

        return (
        <div className="mb-4 rounded-xl border p-3" style={{ borderColor: "rgba(159,214,58,0.15)", background: "rgba(9,13,17,0.5)" }}>
          <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
            <p className="text-[10px] uppercase tracking-widest text-slate-400">Current Inventory Economics</p>
            <div className="flex items-center gap-2">
              {kpis?.inventoryValueUsedRealCosts === false && (
                <p className="text-[9px] text-slate-500 italic">estimated using default $30/unit</p>
              )}
              {hasScopeData && (
                <select
                  value={invScope}
                  onChange={(e) => setInvScope(e.target.value)}
                  className="text-[10px] rounded px-1.5 py-0.5 border"
                  style={{ background: "rgba(2,6,23,0.6)", borderColor: "#2A3542", color: "#E2E8F0" }}
                >
                  <option value="ALL">Whole Network</option>
                  <option value="CLIENT_SITE">At Client Site</option>
                  <option value="OUR_FACILITIES">Our Facilities Only</option>
                </select>
              )}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="text-center">
              <p className="text-[10px] text-slate-400">Avg Investment</p>
              <p className="text-base font-bold text-white">{formatCurrencyCompact(dollarShown.avgInventoryValueUsd)}</p>
            </div>
            <div className="text-center">
              <p className="text-[10px] text-slate-400">Peak Investment</p>
              <p className="text-base font-bold text-white">{formatCurrencyCompact(dollarShown.peakInventoryValueUsd)}</p>
            </div>
            <div className="text-center">
              <p className="text-[10px] text-slate-400">Carrying Cost (this run)</p>
              <p className="text-base font-bold" style={{ color: "#F59E0B" }}>{formatCurrencyCompact(dollarShown.totalCarryingCostUsd)}</p>
            </div>
          </div>
          {dohBucket.avg != null && (() => {
            const skuList = Object.keys(dohBucket.bySku || {}).sort();
            const isAllSku = dohSku === "ALL" || !dohBucket.bySku?.[dohSku];
            const shown = isAllSku
              ? { avg: dohBucket.avg, peak: dohBucket.peak, low: dohBucket.low }
              : dohBucket.bySku[dohSku];
            return (
              <>
                <div className="border-t my-3" style={{ borderColor: "rgba(159,214,58,0.1)" }} />
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] uppercase tracking-widest text-slate-400">Days on Hand</p>
                  {skuList.length > 0 && (
                    <select
                      value={dohSku}
                      onChange={(e) => setDohSku(e.target.value)}
                      className="text-[10px] rounded px-1.5 py-0.5 border"
                      style={{ background: "rgba(2,6,23,0.6)", borderColor: "#2A3542", color: "#E2E8F0" }}
                    >
                      <option value="ALL">All Components (network)</option>
                      {skuList.map((sku) => (
                        <option key={sku} value={sku}>{sku}</option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="text-center">
                    <p className="text-[10px] text-slate-400">Avg</p>
                    <p className="text-base font-bold text-white">{shown.avg}d</p>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] text-slate-400">Peak</p>
                    <p className="text-base font-bold" style={{ color: "#F59E0B" }}>{shown.peak}d</p>
                  </div>
                  <div className="text-center">
                    <p className="text-[10px] text-slate-400">Low</p>
                    <p className="text-base font-bold" style={{ color: "#EF4444" }}>{shown.low}d</p>
                  </div>
                </div>
                <p className="text-[9px] text-slate-500 mt-2 leading-relaxed">
                  {invScope === "CLIENT_SITE"
                    ? "Component stock physically sitting at the client's own site, if this runs thin, that's real exposure even when our own facilities look healthy."
                    : invScope === "OUR_FACILITIES"
                    ? "Component stock at our own upstream facilities, excluding whatever is already at the client's site."
                    : "What's actually being carried right now, from real simulated inventory, distinct from Safety Stock's coverage above, which is a statistical target, not an observed level."}
                </p>
              </>
            );
          })()}
        </div>
        );
      })()}
      <div className="mb-4">
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Target Service Level</p>
          <p className="text-sm font-bold" style={{ color: slColor }}>{targetSL}%</p>
        </div>
        <input
          type="range" min="90" max="99" step="1" value={targetSL}
          onChange={(e) => { const v = Number(e.target.value); setTargetSL(v); fetchOptimization(v, dohFloorDays); }}
          className="w-full h-2 rounded-full appearance-none cursor-pointer"
          style={{ accentColor: slColor }}
        />
        <div className="flex justify-between text-[9px] text-slate-500 mt-1">
          <span>90% Baseline</span><span>95% Target</span><span>99% Premium</span>
        </div>
      </div>
      <div className="mb-4">
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Right-Sizing Floor (Days on Hand)</p>
          <p className="text-sm font-bold text-white">{dohFloorDays}d</p>
        </div>
        <input
          type="range" min="2" max="20" step="1" value={dohFloorDays}
          onChange={(e) => { const v = Number(e.target.value); setDohFloorDays(v); fetchOptimization(targetSL, v); }}
          className="w-full h-2 rounded-full appearance-none cursor-pointer"
          style={{ accentColor: "#9FD63A" }}
        />
        <p className="text-[9px] text-slate-500 mt-1 leading-relaxed">
          Never recommends cutting below this many days of coverage, or below the statistical target above, whichever is higher.
        </p>
      </div>
      {loading && <div className="text-center py-4 text-slate-400 text-sm">Calculating optimal buffer positions...</div>}
      {!loading && result?.tradeoff_summary?.length > 1 && (() => {
        const curve = [...result.tradeoff_summary].sort((a, b) => a.service_level_pct - b.service_level_pct);
        const enhancedSL = 99;
        const currentPoint = curve.find((p) => p.service_level_pct === targetSL);
        const enhancedPoint = curve.find((p) => p.service_level_pct === enhancedSL);
        const chartData = {
          labels: curve.map((p) => `${p.service_level_pct}%`),
          datasets: [{
            label: "Additional Cost",
            data: curve.map((p) => p.total_additional_cost_usd),
            borderColor: "rgba(159,214,58,0.6)",
            backgroundColor: "rgba(159,214,58,0.08)",
            fill: true,
            tension: 0.3,
            pointBackgroundColor: curve.map((p) =>
              p.service_level_pct === targetSL ? "#9FD63A" : p.service_level_pct === enhancedSL ? "#2EC4A6" : "rgba(148,163,184,0.5)"
            ),
            pointBorderColor: curve.map((p) =>
              p.service_level_pct === targetSL || p.service_level_pct === enhancedSL ? "#ffffff" : "rgba(148,163,184,0.5)"
            ),
            pointRadius: curve.map((p) => (p.service_level_pct === targetSL || p.service_level_pct === enhancedSL) ? 6 : 3),
            pointHoverRadius: 7,
          }],
        };
        const chartOpts = {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => `Additional cost: ${formatCurrencyCompact(ctx.parsed.y)}`,
              },
            },
          },
          scales: {
            x: { grid: { color: "rgba(148,163,184,0.08)" }, ticks: { color: "#64748B", font: { size: 10 } } },
            y: { grid: { color: "rgba(148,163,184,0.08)" }, ticks: { color: "#64748B", font: { size: 10 } } },
          },
        };
        return (
          <div className="mb-4 rounded-xl border p-3" style={{ background: "rgba(2,6,23,0.5)", borderColor: "rgba(148,163,184,0.12)" }}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-[10px] uppercase tracking-wide text-slate-400">Cost vs. Service Level</p>
              <div className="flex items-center gap-3 text-[10px]">
                <span className="flex items-center gap-1 text-slate-300"><span className="w-2 h-2 rounded-full inline-block" style={{ background: "#9FD63A" }} />Current ({targetSL}%)</span>
                <span className="flex items-center gap-1 text-slate-300"><span className="w-2 h-2 rounded-full inline-block" style={{ background: "#2EC4A6" }} />Enhanced ({enhancedSL}%)</span>
              </div>
            </div>
            <div style={{ height: 180 }}>
              <Line data={chartData} options={chartOpts} />
            </div>
            {currentPoint && enhancedPoint && targetSL !== enhancedSL && (
              <p className="text-[11px] text-slate-400 mt-2 leading-relaxed">
                Moving from your current {targetSL}% target to an enhanced {enhancedSL}% target would cost an additional{" "}
                <span className="font-semibold text-white">{formatCurrencyCompact(enhancedPoint.total_additional_cost_usd - currentPoint.total_additional_cost_usd)}</span>.
              </p>
            )}
          </div>
        );
      })()}
      {error && <div className="text-center py-3 text-rose-400 text-sm">{error}</div>}
      {!loading && rec && rec.recommendations?.length > 0 && (
        <div className="space-y-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-2">Recommended Buffer Actions</p>
          {rec.recommendations.map((r, i) => (
            <div key={i} className="rounded-xl border px-3 py-2.5 flex items-center justify-between gap-3" style={{ background: "rgba(2,6,23,0.5)", borderColor: "rgba(148,163,184,0.12)" }}>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">{r.action}</p>
                <p className="text-[10px] text-slate-400">{r.days_coverage} days coverage</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs font-bold text-white">${r.additional_cost_usd?.toLocaleString()}</p>
                <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-semibold ${r.priority === "HIGH" ? "bg-rose-500/20 text-rose-300" : r.priority === "MEDIUM" ? "bg-amber-500/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"}`}>{r.priority}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      {!loading && rec && rec.recommendations?.length === 0 && (
        <div className="text-center py-3 text-emerald-400 text-sm">✅ Current inventory is sufficient for {targetSL}% service level</div>
      )}
      {result?.safety_margin_analysis?.by_sku && Object.keys(result.safety_margin_analysis.by_sku).length > 0 && (() => {
        const allRows = Object.values(result.safety_margin_analysis.by_sku).map((s) => {
          const worstFacility = [...s.by_facility].sort((a, b) => a.safety_margin_gap - b.safety_margin_gap)[0];
          return { ...s, worstFacility };
        });

        const counts = {
          UNDER_PROTECTED: allRows.filter((r) => r.status === "UNDER_PROTECTED").length,
          ADEQUATE: allRows.filter((r) => r.status === "ADEQUATE").length,
          OVER_PROTECTED: allRows.filter((r) => r.status === "OVER_PROTECTED").length,
        };

        let rows = marginStatusFilter === "ALL" ? allRows : allRows.filter((r) => r.status === marginStatusFilter);
        if (marginSearch.trim()) {
          const q = marginSearch.trim().toUpperCase();
          rows = rows.filter((r) => r.sku.toUpperCase().includes(q));
        }
        rows = [...rows].sort((a, b) => {
          const dir = marginSort.dir === "asc" ? 1 : -1;
          const av = a[marginSort.col], bv = b[marginSort.col];
          if (typeof av === "string") return av.localeCompare(bv) * dir;
          return (av - bv) * dir;
        });

        const toggleSort = (col) => {
          setMarginSort((prev) => prev.col === col ? { col, dir: prev.dir === "asc" ? "desc" : "asc" } : { col, dir: "asc" });
        };
        const sortArrow = (col) => marginSort.col === col ? (marginSort.dir === "asc" ? " ▲" : " ▼") : "";

        const statusColor = (status) => status === "UNDER_PROTECTED" ? "#EF4444" : status === "OVER_PROTECTED" ? "#F59E0B" : "#22C55E";
        const statusLabel = (status) => status === "UNDER_PROTECTED" ? "UNDER" : status === "OVER_PROTECTED" ? "OVER" : "OK";

        // Exports whatever is currently visible -- respects the active
        // status filter, search, and sort order, since that matches what
        // someone clicking "Export" from a filtered/sorted view would
        // actually expect to get, not a silent full dump regardless of
        // what's on screen. Includes a few columns (Cycle Stock, Actual
        // Margin, gap in raw units) not shown in the compact table view,
        // since CSV export is for deeper analysis, not just a screen copy.
        const exportCsv = () => {
          const headers = ["Component", "Status", "Current Inventory", "Cycle Stock", "Actual Safety Margin", "Recommended Target", "Gap (units)", "Gap %", "Worst Facility", "Worst Facility Gap", "Reducible Units", "One-Time Capital Freed", "Annual Carrying Savings"];
          const csvEscape = (v) => {
            const s = String(v ?? "");
            return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          };
          const lines = [headers.join(",")];
          rows.forEach((s) => {
            lines.push([
              s.sku,
              statusLabel(s.status),
              s.total_current_inventory,
              s.total_cycle_stock,
              s.total_actual_safety_margin,
              s.total_recommended_safety_stock,
              s.total_safety_margin_gap,
              s.gap_pct,
              s.worstFacility && s.by_facility.length > 1 ? s.worstFacility.facility : "",
              s.worstFacility && s.by_facility.length > 1 ? s.worstFacility.safety_margin_gap : "",
              s.total_reducible_units || 0,
              s.one_time_capital_freed_usd || 0,
              s.annual_carrying_savings_usd || 0,
            ].map(csvEscape).join(","));
          });
          const csvContent = lines.join("\n");
          const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          const filterSuffix = marginStatusFilter !== "ALL" ? `-${marginStatusFilter.toLowerCase()}` : "";
          a.href = url;
          a.download = `safety-stock-analysis${filterSuffix}-${new Date().toISOString().slice(0, 10)}.csv`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        };

        return (
        <div className="mt-4">
          <div className="border-t mb-3" style={{ borderColor: "rgba(159,214,58,0.1)" }} />
          <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">Actual Safety Stock by Component</p>
          <p className="text-[9px] text-slate-500 mb-2 leading-relaxed">
            Of what's actually being carried right now, how much is genuine safety margin versus the statistical target, distinct from the buffer recommendations above.
          </p>

          {/* Status summary strip -- click to filter */}
          <div className="flex items-center gap-2 mb-2">
            {[
              ["UNDER_PROTECTED", "Under-Protected", "#EF4444"],
              ["ADEQUATE", "Adequate", "#22C55E"],
              ["OVER_PROTECTED", "Over-Protected", "#F59E0B"],
            ].map(([key, label, color]) => (
              <button
                key={key}
                onClick={() => setMarginStatusFilter(marginStatusFilter === key ? "ALL" : key)}
                className="flex-1 rounded-lg px-2 py-1.5 text-center border transition"
                style={{
                  borderColor: marginStatusFilter === key ? color : "rgba(148,163,184,0.15)",
                  background: marginStatusFilter === key ? `${color}18` : "rgba(2,6,23,0.4)",
                }}
              >
                <p className="text-sm font-bold" style={{ color }}>{counts[key] || 0}</p>
                <p className="text-[9px] text-slate-400">{label}</p>
              </button>
            ))}
          </div>

          {(() => {
            const totalOneTime = allRows.reduce((sum, r) => sum + (r.one_time_capital_freed_usd || 0), 0);
            const totalAnnual = allRows.reduce((sum, r) => sum + (r.annual_carrying_savings_usd || 0), 0);
            const componentsWithExcess = allRows.filter((r) => (r.total_reducible_units || 0) > 0).length;
            if (totalOneTime <= 0) return null;
            return (
              <div className="rounded-xl border px-3 py-2.5 mb-3" style={{ background: "rgba(159,214,58,0.06)", borderColor: "rgba(159,214,58,0.25)" }}>
                <p className="text-[10px] uppercase tracking-wide text-lime-300 mb-1.5">Potential Right-Sizing Opportunity</p>
                <div className="grid grid-cols-2 gap-3 mb-1.5">
                  <div>
                    <p className="text-[9px] text-slate-400">One-Time Capital Freed</p>
                    <p className="text-lg font-bold text-white">{formatCurrencyCompact(totalOneTime)}</p>
                  </div>
                  <div>
                    <p className="text-[9px] text-slate-400">Annual Carrying Savings</p>
                    <p className="text-lg font-bold" style={{ color: "#9FD63A" }}>{formatCurrencyCompact(totalAnnual)}</p>
                  </div>
                </div>
                <p className="text-[9px] text-slate-500 leading-relaxed">
                  Across {componentsWithExcess} component{componentsWithExcess === 1 ? "" : "s"} carrying inventory above both the {dohFloorDays}-day coverage floor and the statistical target, never below either. ⚠ Based on the disruption scenario tested in this run only. Validate against additional disruption types before committing to a reduction.
                </p>
              </div>
            );
          })()}

          <div className="flex items-center justify-between mb-2 gap-2">
            <input
              type="text"
              placeholder="Search component..."
              value={marginSearch}
              onChange={(e) => setMarginSearch(e.target.value)}
              className="text-[11px] rounded px-2 py-1 border flex-1"
              style={{ background: "rgba(2,6,23,0.6)", borderColor: "#2A3542", color: "#E2E8F0" }}
            />
            <button
              onClick={exportCsv}
              disabled={rows.length === 0}
              className="text-[10px] rounded px-2 py-1 border whitespace-nowrap font-semibold disabled:opacity-40"
              style={{ background: "rgba(159,214,58,0.1)", borderColor: "rgba(159,214,58,0.3)", color: "#9FD63A" }}
            >
              ⬇ Export CSV
            </button>
            {marginStatusFilter !== "ALL" && (
              <button
                onClick={() => setMarginStatusFilter("ALL")}
                className="text-[10px] text-slate-400 underline whitespace-nowrap"
              >
                Show all {allRows.length}
              </button>
            )}
          </div>

          {rows.length === 0 ? (
            <p className="text-[11px] text-slate-500 text-center py-4">
              {marginStatusFilter === "UNDER_PROTECTED" ? "✅ No components under-protected" : "No components match this filter"}
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border" style={{ borderColor: "rgba(148,163,184,0.12)" }}>
              <table className="w-full text-[10px]">
                <thead>
                  <tr style={{ background: "rgba(2,6,23,0.6)" }}>
                    <th className="text-left px-2 py-1.5 text-slate-400 cursor-pointer" onClick={() => toggleSort("sku")}>Component{sortArrow("sku")}</th>
                    <th className="text-center px-2 py-1.5 text-slate-400 cursor-pointer" onClick={() => toggleSort("status")}>Status{sortArrow("status")}</th>
                    <th className="text-right px-2 py-1.5 text-slate-400 cursor-pointer" onClick={() => toggleSort("total_current_inventory")}>Current{sortArrow("total_current_inventory")}</th>
                    <th className="text-right px-2 py-1.5 text-slate-400 cursor-pointer" onClick={() => toggleSort("total_recommended_safety_stock")}>Target{sortArrow("total_recommended_safety_stock")}</th>
                    <th className="text-right px-2 py-1.5 text-slate-400 cursor-pointer" onClick={() => toggleSort("gap_pct")}>Gap %{sortArrow("gap_pct")}</th>
                    <th className="text-left px-2 py-1.5 text-slate-400">Worst Facility</th>
                    <th className="text-right px-2 py-1.5 text-slate-400 cursor-pointer" onClick={() => toggleSort("total_reducible_units")}>Reducible{sortArrow("total_reducible_units")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.sku} className="border-t" style={{ borderColor: "rgba(148,163,184,0.08)" }}>
                      <td className="px-2 py-1.5 font-semibold text-white">{s.sku}</td>
                      <td className="px-2 py-1.5 text-center">
                        <span className="px-1.5 py-0.5 rounded-full font-semibold" style={{ background: `${statusColor(s.status)}22`, color: statusColor(s.status) }}>
                          {statusLabel(s.status)}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 text-right text-slate-300">{s.total_current_inventory}</td>
                      <td className="px-2 py-1.5 text-right text-slate-300">{s.total_recommended_safety_stock}</td>
                      <td className="px-2 py-1.5 text-right font-semibold" style={{ color: s.gap_pct < 0 ? "#EF4444" : "#94A3B8" }}>
                        {s.gap_pct > 0 ? "+" : ""}{s.gap_pct}%
                      </td>
                      <td className="px-2 py-1.5 text-slate-400">
                        {s.worstFacility && s.by_facility.length > 1
                          ? `${s.worstFacility.facility} (${s.worstFacility.safety_margin_gap > 0 ? "+" : ""}${s.worstFacility.safety_margin_gap})`
                          : "-"}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        {(s.total_reducible_units || 0) > 0 ? (
                          <>
                            <span className="font-semibold" style={{ color: "#9FD63A" }}>{s.total_reducible_units}</span>
                            <span className="text-slate-500"> / {formatCurrencyCompact(s.annual_carrying_savings_usd)}/yr</span>
                          </>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        );
      })()}
    </div>
  );
}

function SafetyStockSummaryCard({ kpis, apiBase, hasRun, onNavigateToActions, lanesData, locationMaterialsData, demandData, bomData, unitCostsData }) {
  const [result, setResult] = React.useState(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!hasRun) return;
    const { lanes, inventory, demand, demand_sigma, demand_by_facility, demand_sigma_by_facility, bom, unit_costs, unit_prices } = buildSafetyStockPayload(lanesData, locationMaterialsData, demandData, bomData, unitCostsData);
    if (lanes.length === 0 || inventory.length === 0 || Object.keys(demand).length === 0) {
      // Summary card silently stays empty if this run's network data isn't
      // available yet, the Actions tab panel below surfaces the clear message.
      return;
    }
    setLoading(true);
    const fetch95 = async () => {
      try {
        const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
        const res = await fetch(`${apiBase}/api/safety-stock/optimize`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            target_service_level: 0.95,
            lanes,
            inventory,
            demand,
            demand_sigma,
            demand_by_facility,
            demand_sigma_by_facility,
            bom,
            unit_costs,
            unit_prices,
          }),
        });
        const data = await res.json();
        if (data.ok) setResult(data);
      } catch (e) {
        // silent fail, summary card is non-critical
      } finally {
        setLoading(false);
      }
    };
    fetch95();
  }, [hasRun, apiBase, lanesData, locationMaterialsData, demandData, bomData]);

  if (!hasRun) return null;

  const rec = result?.recommendation;

  return (
    <div
      className="rounded-2xl border p-4 cursor-pointer hover:border-lime-400/40 transition-all"
      style={{ background: "linear-gradient(145deg, rgba(19,24,31,0.97), rgba(13,17,22,0.95))", borderColor: "rgba(159,214,58,0.2)" }}
      onClick={onNavigateToActions}
    >
      <div className="flex items-center justify-between mb-3">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-lime-400 mb-0.5">🛡️ Resilience Optimizer</p>
          <p className="text-sm font-semibold text-white">Safety Stock Optimization</p>
        </div>
        <span className="text-[10px] text-slate-400 flex items-center gap-1">
          View full optimizer →
        </span>
      </div>
      <p className="text-[11px] text-slate-500 mb-3 leading-relaxed">
        Reflects the statistical buffer needed against normal demand and lead-time variability, independent of this run's specific outcome above.
      </p>
      {loading && <p className="text-xs text-slate-400">Calculating...</p>}
      {!loading && rec && (
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-slate-900/50 rounded-xl p-3 text-center">
            <p className="text-[10px] text-slate-400 mb-1">Additional Cost</p>
            <p className="text-base font-bold text-white">{formatCurrencyCompact(rec.total_additional_cost_usd)}</p>
          </div>
          <div className="bg-slate-900/50 rounded-xl p-3 text-center">
            <p className="text-[10px] text-slate-400 mb-1">Revenue Protected</p>
            <p className="text-base font-bold" style={{ color: "#2EC4A6" }}>{formatCurrencyCompact(rec.revenue_protected_usd)}</p>
          </div>
          <div className="bg-slate-900/50 rounded-xl p-3 text-center">
            <p className="text-[10px] text-slate-400 mb-1">ROI at 95% SL</p>
            <p className="text-base font-bold" style={{ color: "#9FD63A" }}>
              {rec.roi == null || rec.roi === Infinity || rec.roi > 9999 ? "∞" : `${rec.roi}x`}
            </p>
          </div>
        </div>
      )}
      {!loading && !rec && (
        <p className="text-xs text-slate-400">Click to run optimization analysis →</p>
      )}
    </div>
  );
}

function DisruptionSignalsPanel({ disruptionImpactData, runoutRiskData, executiveKpis, hasNarrativeRun }) {
  const impactRows = safeArray(disruptionImpactData);
  const runoutRows = safeArray(runoutRiskData);
  const exec = executiveKpis || {};
  const execOnTimePct = Number(exec.serviceLevelPct || 0);

  const facilitiesImpacted = new Set(impactRows.map((row) => row.facility || row.Facility).filter((x) => typeof x === "string" && x.trim() !== "")).size;

  const revenueExposureDisplayValue = (() => {
    return typeof exec?.revenueExposure === "number" ? exec.revenueExposure : null;
  })();

  const uniqueRunoutRows = classifyFacilitySkuRisk(runoutRows)
    .sort((a, b) => Number(a.days_until_runout ?? 9999) - Number(b.days_until_runout ?? 9999));

  const highRiskSkus = [...new Set(
    uniqueRunoutRows
      .filter((r) => (r.risk_level || r.RiskLevel || "").toString().toLowerCase().trim() === "high")
      .map((r) => (r.sku || r.SKU || "Unknown SKU").toString().trim())
  )];

  const riskDistribution = uniqueRunoutRows.reduce((acc, row) => {
    const level = (row.risk_level || row.riskLevel || "").toString().toLowerCase().trim();
    if (level === "high") acc.high++;
    else if (level === "medium" || level === "med") acc.medium++;
    else if (level === "low") acc.low++;
    else acc.unknown++;
    return acc;
  }, { high: 0, medium: 0, low: 0, unknown: 0 });

  const firstImpactedFacility = impactRows[0]?.facility || impactRows[0]?.Facility || (impactRows[0] ? "First impacted facility" : "No disruptions recorded");

  return (
    <div className="border rounded-2xl p-5 shadow-lg" style={{ background: "linear-gradient(145deg, rgba(17,22,29,0.96), rgba(11,14,19,0.96))", borderColor: "#1E2733" }}>
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-xl font-bold text-white flex items-center gap-2">
          <span style={{ color: "#FFB200" }}>🔎 Disruption Signals</span>
        </h3>
        <span className="text-xs text-slate-300">Powered by latest simulation run</span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <div className="bg-slate-900/50 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <div className="group relative inline-block">
            <p className="text-[10px] uppercase tracking-widest text-slate-400 cursor-help border-b border-dotted border-slate-600">Service Degradation</p>
            <div className="pointer-events-none invisible group-hover:visible opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute z-20 top-full left-0 mt-2 w-56 rounded-lg border border-lime-400/25 bg-[#0B0F13] px-3 py-2 text-[11px] leading-relaxed text-slate-200 shadow-xl shadow-black/40">
              "pp" = percentage points below 100% on-time fulfillment, not a percent change. E.g. -6.3pp means service level is 6.3 points below full fulfillment.
            </div>
          </div>
          <p className="text-3xl font-bold tracking-tight">
            {(() => {
              const isDegraded = execOnTimePct < 97;
              const hasEarlyRisk = riskDistribution.high > 0 || riskDistribution.medium > 0;
              if (!hasNarrativeRun) {
                return <span className="text-slate-400"><span className="opacity-40">-</span></span>;
              }
              if (isDegraded) {
                return (
                  <span className={execOnTimePct < 80 ? "text-red-400" : "text-yellow-400"}>
                    {`-${(100 - execOnTimePct).toFixed(1)}pp`}
                  </span>
                );
              }
              if (hasEarlyRisk) {
                return <span className="text-amber-400">Early Risk</span>;
              }
              return <span className="text-emerald-400">None</span>;
            })()}
          </p>
        </div>
        <div className="bg-slate-900/50 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <p className="text-[10px] uppercase tracking-widest text-slate-400">Facilities Impacted</p>
          <p className="text-3xl font-bold tracking-tight text-white">{facilitiesImpacted || 0}</p>
        </div>
        <div className="bg-slate-900/50 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <p className="text-[10px] uppercase tracking-widest text-slate-400">Revenue Exposure</p>
          <p className="text-3xl font-bold tracking-tight font-bold" style={{ color: "#9CF700" }}>{revenueExposureDisplayValue === null ? "n/a" : formatCurrencyCompact(revenueExposureDisplayValue, { zeroIsDash: false })}</p>
        </div>
        <div className="bg-slate-900/50 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <div className="group relative inline-block">
            <p className="text-[10px] uppercase tracking-widest text-slate-400 cursor-help border-b border-dotted border-slate-600">High-Risk SKUs</p>
            <div className="pointer-events-none invisible group-hover:visible opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute z-20 top-full right-0 mt-2 w-60 rounded-lg border border-lime-400/25 bg-[#0B0F13] px-3 py-2 text-[11px] leading-relaxed text-slate-200 shadow-xl shadow-black/40">
              SKUs with risk level "High" only. Note: "SKUs at Runout Risk" on the Actions tab uses a broader definition, High + Medium, so the two counts won't match.
            </div>
          </div>
          <p className="text-3xl font-bold tracking-tight text-rose-400">{highRiskSkus.length}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs text-slate-300">
        <div className="bg-slate-900/70 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <p className="font-semibold mb-2 text-slate-50">📍 First Impacted Facility</p>
          <p>{firstImpactedFacility}</p>
        </div>
        <div className="bg-slate-900/70 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <p className="font-semibold mb-2 text-slate-50">📊 Severity Mix</p>
          <p>
            <span className="text-rose-400 font-semibold">High:</span> {riskDistribution.high} &nbsp;|&nbsp;
            <span className="text-amber-400 font-semibold">Med:</span> {riskDistribution.medium} &nbsp;|&nbsp;
            <span className="text-emerald-400 font-semibold">Low:</span> {riskDistribution.low} &nbsp;|&nbsp;
            <span className="text-slate-300 font-semibold">Unk:</span> {riskDistribution.unknown}
          </p>
        </div>
        <div className="bg-slate-900/70 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <p className="font-semibold mb-2 text-slate-50">🎯 High-Risk SKUs (Examples)</p>
          {highRiskSkus.length === 0 ? (
            <p className="text-slate-300">No high-risk SKUs in this scenario.</p>
          ) : (
            <ul className="list-disc list-inside space-y-1">
              {highRiskSkus.slice(0, 3).map((sku) => <li key={sku}>{sku}</li>)}
              {highRiskSkus.length > 3 && <li className="text-slate-300">+{highRiskSkus.length - 3} more...</li>}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function MaterialRiskPanel({ onTimePct, runoutRiskData, countermeasuresData, executiveKpis, kpis, apiBase, hasNarrativeRun, lanesData, locationMaterialsData, demandData, bomData, unitCostsData, outputUrls, simulationHistory, planReady }) {
  const [mraTab, setMraTab] = React.useState("countermeasures");
  const [actionCount, setActionCount] = React.useState(null);
  const unitCosts = React.useMemo(() => {
    try { return buildSafetyStockPayload(lanesData, locationMaterialsData, demandData, bomData, unitCostsData).unit_costs || {}; }
    catch (e) { return {}; }
  }, [lanesData, locationMaterialsData, demandData, bomData, unitCostsData]);
  const runoutRows = safeArray(runoutRiskData);
  const exec = executiveKpis || {};
  const execOnTimePct = Number(exec.serviceLevelPct || 0);

  const uniqueRunoutRows = classifyFacilitySkuRisk(runoutRows)
    .sort((a, b) => {
      const rank = { high: 3, medium: 2, med: 2, low: 1 };
      const aRank = rank[(a.risk_level || "").toLowerCase().trim()] ?? 0;
      const bRank = rank[(b.risk_level || "").toLowerCase().trim()] ?? 0;
      if (bRank !== aRank) return bRank - aRank;
      return Number(a.days_until_runout ?? 9999) - Number(b.days_until_runout ?? 9999);
    });

  const uniqueRunoutRiskSkus = [...new Set(
    uniqueRunoutRows
      .filter((r) => {
        const level = (r.risk_level || r.RiskLevel || "").toString().toLowerCase().trim();
        return level === "high" || level === "medium" || level === "med";
      })
      .map((r) => (r.sku || r.SKU || "").toString().trim())
      .filter(Boolean)
  )];

  return (
    <div className="border rounded-2xl p-5 shadow-lg" style={{ background: "linear-gradient(145deg, rgba(17,22,29,0.96), rgba(11,14,19,0.96))", borderColor: "#1E2733" }}>
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-xl font-bold text-white flex items-center gap-2">
          <span className="text-emerald-300">🛡️ Material Risk & Actions</span>
        </h3>
        <span className="text-xs text-slate-300">Scenario-aware outputs</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        <div className="bg-slate-900/50 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <div className="group relative inline-block">
            <p className="text-[10px] uppercase tracking-widest text-slate-400 cursor-help border-b border-dotted border-slate-600">SKUs at Runout Risk</p>
            <div className="pointer-events-none invisible group-hover:visible opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute z-20 top-full left-0 mt-2 w-60 rounded-lg border border-lime-400/25 bg-[#0B0F13] px-3 py-2 text-[11px] leading-relaxed text-slate-200 shadow-xl shadow-black/40">
              SKUs with risk level High or Medium. Note: "High-Risk SKUs" on the Intelligence tab counts High only, so the two counts won't match.
            </div>
          </div>
          <p className="text-3xl font-bold tracking-tight text-rose-400">{uniqueRunoutRiskSkus.length}</p>
        </div>
        <div className="bg-slate-900/50 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <p className="text-[10px] uppercase tracking-widest text-slate-400">Plants needing action</p>
          <p className="text-3xl font-bold tracking-tight text-emerald-400">{actionCount == null ? "-" : actionCount}</p>
        </div>
        <div className="bg-slate-900/50 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
          <p className="text-[10px] uppercase tracking-widest text-slate-400">On-time delivery</p>
          {/* The Verdict's number (scorecard whole-run on-time), not a second service figure (Dec 19, 2026: 60% vs 66.3%). */}
          <p className="text-3xl font-bold tracking-tight text-sky-400">{formatPercent(onTimePct ?? execOnTimePct, { zeroIsDash: false, digits: 1 })}</p>
        </div>
      </div>

      <div className="flex gap-1 mb-4">
        {[{ id: "countermeasures", label: "✅ Countermeasures" }, { id: "safetystock", label: "🛡️ Safety Stock" }].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setMraTab(tab.id)}
            className="px-3 py-1.5 rounded-lg text-[11px] font-semibold transition"
            style={{
              background: mraTab === tab.id ? "rgba(159,214,58,0.15)" : "rgba(15,23,42,0.5)",
              border: mraTab === tab.id ? "1px solid rgba(159,214,58,0.5)" : "1px solid rgba(71,85,105,0.4)",
              color: mraTab === tab.id ? "#9FD63A" : "#94a3b8",
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {mraTab === "countermeasures" && (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.35fr)] gap-4 text-xs text-slate-300 items-start">
          <div className="bg-slate-900/70 border border-slate-600 hover:border-lime-400/60 hover:bg-slate-800/60 transition rounded-xl p-3">
            <p className="font-semibold mb-2 text-slate-50">🔍 Highest Runout Risk (Top 3)</p>
            {uniqueRunoutRows.length === 0 ? (
              <p className="text-slate-300">No SKUs flagged for runout.</p>
            ) : (
              <ul className="space-y-2 leading-6">
                {uniqueRunoutRows.slice(0, 3).map((row, idx) => (
                  <li key={idx}>
                    <span className="font-semibold">{row.sku || row.SKU || "Unknown SKU"}</span>{" "}
                    @ {row.facility || row.Facility || "Unknown facility"} -{" "}
                    <span className="text-rose-300">{row.risk_level || row.RiskLevel || "High"}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="bg-slate-900/70 border border-slate-600 rounded-xl p-3">
            <p className="font-semibold mb-2 text-slate-50">✅ What to do, plant by plant</p>
            <RunActions apiBase={apiBase} outputUrls={outputUrls} simulationHistory={simulationHistory} unitCosts={unitCosts}
              hasRun={hasNarrativeRun} onCount={setActionCount} planReady={planReady} />
          </div>
        </div>
      )}

      {mraTab === "safetystock" && (
        <SafetyStockPanel kpis={kpis} apiBase={apiBase} hasRun={hasNarrativeRun} lanesData={lanesData} locationMaterialsData={locationMaterialsData} demandData={demandData} bomData={bomData} unitCostsData={unitCostsData} />
      )}
    </div>
  );
}

function ScenarioComparison({ runA, runB }) {
  const [kpisA, setKpisA] = useState(null);
  const [kpisB, setKpisB] = useState(null);
  const [loading, setLoading] = useState(false);

  async function extractKpis(sim) {
    const urls = sim?.outputUrls || sim?.output_urls || sim?.urls || {};
    const flowUrl = urls.flow_output_file_url || urls.flow;
    const inventoryUrl = urls.inventory_output_file_url || urls.inventory;
    const occurrenceUrl = urls.occurrence_output_file_url || urls.occurrence;
    let onTime = "--", backorders = "--", avgInventory = "--", occurrences = "--";
    try {
      if (flowUrl) {
        const res = await fetch(flowUrl);
        const text = await res.text();
        const parsed = Papa.parse(text, { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() });
        const rows = parsed.data || [];
        const customerRows = rows.filter(r => { const ft = String(r.flow_type || r.FlowType || "").toLowerCase(); return ft === "customer_ship" || ft === "customer ship"; });
        const shipped = customerRows.reduce((s, r) => s + (_toNumberLoose(r.shipped || r.flow || 0)), 0);
        const lastBacklog = customerRows.length ? _toNumberLoose(customerRows[customerRows.length - 1].backlog_out || 0) : 0;
        const demand = shipped + lastBacklog;
        onTime = demand > 0 ? ((shipped / demand) * 100).toFixed(1) + "%" : "--";
        backorders = Math.round(lastBacklog).toLocaleString();
      }
    } catch (e) { }
    try {
      if (inventoryUrl) {
        const res = await fetch(inventoryUrl);
        const text = await res.text();
        const parsed = Papa.parse(text, { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() });
        const rows = parsed.data || [];
        const invCol = Object.keys(rows[0] || {}).find(k => k.toLowerCase().includes("inventory"));
        if (invCol) {
          const vals = rows.map(r => _toNumberLoose(r[invCol])).filter(Number.isFinite);
          avgInventory = vals.length ? Math.round(vals.reduce((a, b) => a + b) / vals.length).toLocaleString() : "--";
        }
      }
    } catch (e) { }
    try {
      if (occurrenceUrl) {
        const res = await fetch(occurrenceUrl);
        const text = await res.text();
        const parsed = Papa.parse(text, { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() });
        occurrences = String((parsed.data || []).length);
      }
    } catch (e) { }
    return { onTime, backorders, avgInventory, occurrences };
  }

  async function runComparison() {
    if (!runA || !runB) return;
    setLoading(true); setKpisA(null); setKpisB(null);
    try {
      const [a, b] = await Promise.all([extractKpis(runA), extractKpis(runB)]);
      setKpisA(a); setKpisB(b);
    } finally { setLoading(false); }
  }

  const METRICS = [
    { key: "onTime", label: "On-Time Fulfillment", better: "higher" },
    { key: "backorders", label: "Backorders", better: "lower" },
    { key: "avgInventory", label: "Avg Inventory", better: "higher" },
    { key: "occurrences", label: "Exception Events", better: "lower" },
  ];

  if (!runA || !runB) return (
    <div className="mt-3 flex items-start gap-2 bg-slate-800/50 border border-slate-700/50 rounded-lg px-3 py-2">
      <span className="text-lg">⚖️</span>
      <p className="text-[11px] text-slate-400 leading-relaxed">Select both runs above to generate a KPI scorecard comparison.</p>
    </div>
  );

  return (
    <div className="mt-4">
      <button onClick={runComparison} disabled={loading} className="px-4 py-2 rounded-lg text-xs font-bold mb-4 transition" style={{ background: "#9CF700", color: "#020617", cursor: loading ? "not-allowed" : "pointer", opacity: loading ? 0.7 : 1 }}>
        {loading ? "Comparing..." : "⚖️ Compare KPIs →"}
      </button>
      {kpisA && kpisB && (
        <div className="rounded-xl overflow-hidden border border-slate-700">
          <table className="w-full text-xs">
            <thead>
              <tr style={{ background: "rgba(20,25,32,0.9)" }}>
                <th className="text-left px-4 py-2 text-slate-400 font-semibold uppercase tracking-wider">Metric</th>
                <th className="text-center px-4 py-2 font-semibold" style={{ color: "#9CF700" }}>Baseline</th>
                <th className="text-center px-4 py-2 font-semibold" style={{ color: "#2EC4A6" }}>Comparison</th>
                <th className="text-center px-4 py-2 text-slate-400 font-semibold uppercase tracking-wider">Winner</th>
              </tr>
            </thead>
            <tbody>
              {METRICS.map((m, i) => {
                const a = kpisA[m.key]; const b = kpisB[m.key];
                const na = parseFloat(String(a).replace(/[%,]/g, "")); const nb = parseFloat(String(b).replace(/[%,]/g, ""));
                const aWins = Number.isFinite(na) && Number.isFinite(nb) && (m.better === "higher" ? na > nb : na < nb);
                const bWins = Number.isFinite(na) && Number.isFinite(nb) && (m.better === "higher" ? nb > na : nb < na);
                return (
                  <tr key={m.key} style={{ background: i % 2 === 0 ? "rgba(15,19,25,0.6)" : "rgba(20,25,32,0.4)" }}>
                    <td className="px-4 py-3 text-slate-300 font-medium">{m.label}</td>
                    <td className={`px-4 py-3 text-center font-bold ${aWins ? "text-emerald-400" : "text-slate-300"}`}>{a}</td>
                    <td className={`px-4 py-3 text-center font-bold ${bWins ? "text-emerald-400" : "text-slate-300"}`}>{b}</td>
                    <td className="px-4 py-3 text-center">
                      {aWins ? <span style={{ color: "#9CF700" }}>Baseline ✓</span> : bWins ? <span style={{ color: "#2EC4A6" }}>Comparison ✓</span> : <span className="text-slate-500">Tie</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function RunCard({ sim, globalIdx, svcLevel, ttr, onReloadRun, formatRunLabel }) {
  const [showDownloads, setShowDownloads] = useState(false);
  return (
    <div className="rounded-xl border border-slate-700/60 bg-slate-900/50 p-4">
      <div className="flex items-center justify-between gap-3 mb-2">
        <div>
          <p className="text-sm font-semibold text-slate-100">{sim?.name || `Run ${globalIdx + 1}`}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">{formatRunLabel(sim, globalIdx).replace(/^\d+\.\s/, "")}</p>
        </div>
        <button onClick={() => onReloadRun(sim)} className="px-3 py-1.5 rounded-lg text-xs font-bold transition shrink-0" style={{ background: "linear-gradient(90deg,#9CF700,#22c55e)", color: "#020617" }}>
          🔄 Reload
        </button>
      </div>
      {svcLevel > 0 && (
        <div className="flex items-center gap-4 mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-slate-400 uppercase tracking-wide">Service</span>
            <span className={`text-xs font-bold ${svcLevel >= 97 ? "text-emerald-400" : svcLevel >= 80 ? "text-yellow-400" : "text-red-400"}`}>{svcLevel.toFixed(1)}%</span>
          </div>
          {ttr > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-slate-400 uppercase tracking-wide">TTR</span>
              <span className="text-xs font-bold text-rose-400">{ttr}d</span>
            </div>
          )}
        </div>
      )}
      <button onClick={() => setShowDownloads(p => !p)} className="text-[11px] text-slate-500 hover:text-slate-300 transition">
        {showDownloads ? "▲ Hide outputs" : "▼ Download outputs"}
      </button>
      {showDownloads && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3 text-[11px]">
          <a href={sim.outputUrls?.flow_output_file_url} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">➜ Flow CSV</a>
          <a href={sim.outputUrls?.inventory_output_file_url} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">➜ Inventory CSV</a>
          <a href={sim.outputUrls?.production_output_file_url} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">➜ Production CSV</a>
          <a href={sim.outputUrls?.occurrence_output_file_url} target="_blank" rel="noreferrer" className="text-sky-300 hover:underline">➜ Occurrence CSV</a>
          <a href={sim.outputUrls?.disruption_impact_output_file_url} target="_blank" rel="noreferrer" className="text-rose-300 hover:underline">⚡ Disruption Impact</a>
          <a href={sim.outputUrls?.projected_impact_output_file_url} target="_blank" rel="noreferrer" className="text-amber-300 hover:underline">🔮 Projected Impact</a>
          <a href={sim.outputUrls?.runout_risk_output_file_url} target="_blank" rel="noreferrer" className="text-red-300 hover:underline">🛑 SKU Runout Risk</a>
          <a href={sim.outputUrls?.countermeasures_output_file_url} target="_blank" rel="noreferrer" className="text-emerald-300 hover:underline">🛡️ Countermeasures</a>
          <a href={sim.outputUrls?.locations_output_file_url} target="_blank" rel="noreferrer" className="text-slate-200 hover:underline">📍 Locations CSV</a>
        </div>
      )}
    </div>
  );
}

const TOUR_STEPS_SIMULATION = [
  { id: "scenario-builder", title: "Build a Disruption Scenario", body: "Define what breaks, which facility, how severe, how long. FOR-C simulates the downstream impact across your entire network.", target: "tour-scenario-builder", position: "bottom" },
  { id: "disruption-signals", title: "Disruption Signals", body: "Instant KPI impact from the simulation, service degradation, revenue exposure, facilities impacted, high-risk SKUs.", target: "tour-disruption-signals", position: "bottom" },
  { id: "scenario-comparison", title: "Scenario Comparison", body: "Run two simulations and diff the outcomes. Find the sourcing strategy or mitigation path that wins on every KPI.", target: "tour-scenario-comparison", position: "top" },
];

function SimTour({ steps, onFinish, onSkip }) {
  const [step, setStep] = useState(0);
  const [pos, setPos] = useState({ top: 100, left: 100 });
  const current = steps[step];
  useEffect(() => {
    if (!current?.target) return;
    const el = document.getElementById(current.target);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => {
      const rect = el.getBoundingClientRect();
      const tooltipHeight = 160;
      const rawTop = current.position === "bottom" ? rect.bottom + window.scrollY + 12 : rect.top + window.scrollY - tooltipHeight - 12;
      const maxTop = window.scrollY + window.innerHeight - tooltipHeight - 16;
      const top = Math.min(rawTop, maxTop);
      const left = Math.min(rect.left + window.scrollX, window.innerWidth - 340);
      setPos({ top, left: Math.max(left, 16) });
    }, 400);
    el.style.outline = "2px solid #9FD63A";
    el.style.outlineOffset = "4px";
    el.style.borderRadius = "8px";
    return () => { el.style.outline = ""; el.style.outlineOffset = ""; };
  }, [step, current]);
  return (
    <div className="fixed z-[100] w-80 rounded-2xl shadow-2xl p-5" style={{ top: pos.top, left: pos.left, background: "#141A21", border: "1px solid rgba(159,214,58,0.4)" }}>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] uppercase tracking-widest" style={{ color: "#9FD63A" }}>FOR-C Tour · Step {step + 1} of {steps.length}</p>
        <button onClick={onSkip} className="text-gray-500 hover:text-white text-xs">Skip</button>
      </div>
      <h3 className="text-white font-bold text-sm mb-1">{current.title}</h3>
      <p className="text-gray-300 text-xs leading-relaxed mb-4">{current.body}</p>
      <div className="flex items-center justify-between">
        <button onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0} className="text-xs px-3 py-1.5 rounded-lg border border-gray-600 text-gray-400 disabled:opacity-30">← Back</button>
        {step < steps.length - 1 ? (
          <button onClick={() => setStep((s) => s + 1)} className="text-xs px-4 py-1.5 rounded-lg font-bold" style={{ background: "#9FD63A", color: "#020617" }}>Next →</button>
        ) : (
          <button onClick={onFinish} className="text-xs px-4 py-1.5 rounded-lg font-bold" style={{ background: "#9FD63A", color: "#020617" }}>Done ✓</button>
        )}
      </div>
    </div>
  );
}

export default function SimulationDashboard({
  embedded = false,   // shown inside the Control Tower shell: no own page header (Dec 20, 2026 UI pass, item 20)
  viewedRunId,
  handleFileChange,
  handleSubmit,
  simulationStatus,
  outputUrls,
  skuOptions,
  selectedSku,
  setSelectedSku,
  selectedOutputType,
  setSelectedOutputType,
  chartData,
  summaryStats,
  scenarioImpactSummary,
  simulationHistory,
  files,
  kpis,
  executiveKpis,
  onLogout,
  switchView,
  onReloadRun,
  disruptionImpactData,
  runoutRiskData,
  countermeasuresData,
  locationsUrl,
  scenarioData,
  setScenarioData,
  selectedFacility,
  handleFacilityClick,
  userPlan,
  requirePro,
  openUpgradeGate,
  lastRunScenarioData,
}) {
  const API_BASE = import.meta.env.VITE_API_BASE || "https://supply-chain-simulator-v2.onrender.com";
  const [presentationMode, setPresentationMode] = useState(false);
  const [simTouring, startSimTour, endSimTour] = usePageTour("simulate");
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const asked = localStorage.getItem("forc_open_tab");
      localStorage.removeItem("forc_open_tab");
      return localStorage.getItem("forc_layer_preselect") || asked === "layered" ? "layered" : "verdict";
    } catch { return "verdict"; }
  });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [planReady, setPlanReady] = useState(false);   // the consultant has a confirmed plan for the run on screen
  const [pendingSample, setPendingSample] = useState(false);
  const [pendingSampleLabel, setPendingSampleLabel] = useState("Sample: Taiwan fab disruption");
  const filesRefSim = useRef(files);
  filesRefSim.current = files;
  const autoLoadedRef = AUTO_LOADED; // module-level so it survives leaving and re-entering the Simulation tab
  // With the account's network loaded, the page leads with it: the eight file slots fold away and the first-run card
  // drops the sample and distributor examples to a link (Dec 26, 2026).
  const [netLoaded, setNetLoaded] = useState(() => !!AUTO_LOADED.current);
  const [showFiles, setShowFiles] = useState(false);
  const [showExamples, setShowExamples] = useState(false);
  // The plan this network needs, shown before the Run button rather than after a click (Dec 26, 2026). Pro covers up
  // to 5 facilities and 15 SKUs (PRO_MAX_FACILITIES / PRO_MAX_SKUS in the backend); larger networks need Enterprise.
  const [netSize, setNetSize] = useState(() => { try { return JSON.parse(sessionStorage.getItem("forc_sim_net_size") || "null"); } catch { return null; } });
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleError, setSampleError] = useState("");
  // Runs built from a loaded network start from today's stock and open POs (no warm-up). startInfo is the server's
  // summary of that starting state; null for samples and uploaded files.
  const [startInfo, setStartInfo] = useState(null);
  // The loaded network's own notes from the server (distributor model, data gaps), shown by the Run button.
  const [networkNotes, setNetworkNotes] = useState(null);
  const [startStateOn, setStartStateOn] = useState(true);
  const [healthIssues, setHealthIssues] = useState([]);
  const [runKpis, setRunKpis] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [clockLevers, setClockLevers] = useState(startingLevers);
  const mainRef = useRef(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [baselineRunIndex, setBaselineRunIndex] = useState(null);
  const [compareRunIndex, setCompareRunIndex] = useState(null);
  const [runName, setRunName] = useState("");
  // The run name we filled in ourselves; a typed name replaces it (Dec 19, 2026 UI pass).
  const autoRunNameRef = useRef("");
  // A run with no scenario still applies the disruptions in the network's own disruptions file. Call it Baseline only
  // when that file has none; otherwise name the run after them, so the name matches the story (Dec 21, 2026, item 60).
  const fileDisruptionRowsRef = useRef([]);
  const fileDisruptionSummary = (rows) => {
    const r = (rows || []).filter((x) => String(x.facility || x.Facility || "").trim());
    if (!r.length) return null;
    const sites = [...new Set(r.map((x) => String(x.facility || x.Facility).trim()))];
    const starts = r.map((x) => String(x.start_date || x.startDate || "").slice(0, 10)).filter(Boolean).sort();
    const ends = r.map((x) => String(x.end_date || x.endDate || "").slice(0, 10)).filter(Boolean).sort();
    return { sites, start: starts[0] || "", end: ends[ends.length - 1] || "" };
  };
  const baselineLabel_ = (rows) => {
    const day = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const fd = fileDisruptionSummary(rows ?? fileDisruptionRowsRef.current);
    return fd ? `${fd.sites[0]}${fd.sites.length > 1 ? ` +${fd.sites.length - 1}` : ""} disruption (network file) ${day}` : `Baseline ${day}`;
  };
  // Seconds since the current run started, shown beside the Run button.
  const [runElapsed, setRunElapsed] = useState(0);
  // How many days a run of your network covers; a longer run shows whether service recovers (item 36).
  const [runLength, setRunLength] = useState(() => { try { return Number(localStorage.getItem("forc_run_length")) || 180; } catch { return 180; } });
  // Scroll the results card (tabs) into view: used after a run and by "See response options".
  const scrollToResults = () => setTimeout(() => {
    const el = document.getElementById("sim-results");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, 120);
  const [folderDrag, setFolderDrag] = useState(false);
  const [folderDropSummary, setFolderDropSummary] = useState(null);
  const runsPerPage = 5;
  // Map overlays driven by this run: site health, lanes, and the disrupted site.
  const [simCoords, setSimCoords] = useState({});
  const [simLaneRows, setSimLaneRows] = useState([]);
  useEffect(() => {
    let cancelled = false;
    const f = files?.locations;
    const parse = (text) => Papa.parse(String(text || "").replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, "").trim() }).data;
    (async () => {
      try {
        const text = f && typeof f.text === "function" ? await f.text() : null;
        if (!text) { if (!cancelled) setSimCoords({}); return; }
        const out = {};
        parse(text).forEach((r) => {
          const name = String(r.Facility || r.facility || "").trim();
          const lat = Number(r.Lat ?? r.lat), lon = Number(r.Lon ?? r.lon ?? r.Lng);
          if (name && Number.isFinite(lat) && Number.isFinite(lon)) out[name] = { lat, lon };
        });
        if (!cancelled) setSimCoords(out);
      } catch { if (!cancelled) setSimCoords({}); }
    })();
    return () => { cancelled = true; };
  }, [files?.locations]);
  useEffect(() => {
    let cancelled = false;
    const f = files?.lanes;
    (async () => {
      try {
        const text = f && typeof f.text === "function" ? await f.text() : null;
        if (!text) { if (!cancelled) setSimLaneRows([]); return; }
        const rows = Papa.parse(text.replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, "").trim() }).data;
        if (!cancelled) setSimLaneRows(rows);
      } catch { if (!cancelled) setSimLaneRows([]); }
    })();
    return () => { cancelled = true; };
  }, [files?.lanes]);
  const simMap = useMemo(() => {
    const rows = Array.isArray(runoutRiskData) ? runoutRiskData : [];
    const byFac = new Map();
    for (const r of rows) {
      const fac = String(r.facility || r.Facility || "").trim().toUpperCase();
      if (!fac) continue;
      let g = byFac.get(fac);
      if (!g) { g = { high: 0, med: 0, firstHigh: null, highSku: "", medSku: "", disrupted: false }; byFac.set(fac, g); }
      const lvl = String(r.risk_level || r.RiskLevel || "low").toLowerCase().trim();
      const dt = String(r.date || "").slice(0, 10);
      if (String(r.disrupted).toLowerCase() === "true") g.disrupted = true;
      if (lvl === "high") { g.high += 1; if (!g.firstHigh || (dt && dt < g.firstHigh)) { g.firstHigh = dt; g.highSku = String(r.sku || r.SKU || ""); } }
      else if (lvl === "medium" || lvl === "med") { g.med += 1; if (!g.medSku) g.medSku = String(r.sku || r.SKU || ""); }
    }
    const nameFor = (up) => Object.keys(simCoords).find((n) => n.toUpperCase() === up) || up;
    const health = {};
    const exposed = [];
    byFac.forEach((g, up) => {
      const name = nameFor(up);
      let status = "good", reason = "No shortage in this run";
      if (g.high > 0) { status = "bad"; reason = `Runs short of ${g.highSku || "a part"} from ${g.firstHigh || "during the run"} (${g.high} high-risk days)`; }
      else if (g.med > 0) { status = "watch"; reason = `Thin on ${g.medSku || "a part"} (${g.med} medium-risk days)`; }
      if (g.disrupted) { status = "bad"; reason = "Disrupted directly in this scenario. " + (g.high > 0 ? reason : "No downstream shortage here."); }
      health[name] = { status, reason };
      const c = simCoords[name];
      if (g.disrupted && c) exposed.push({ name, lat: c.lat, lng: c.lon, severity: "high", label: "Disrupted in this scenario" });
    });
    const hasResults = byFac.size > 0;
    const pair = new Map();
    for (const r of simLaneRows) {
      const a = String(r.from_facility || r.from || "").trim(), b = String(r.to_facility || r.to || "").trim();
      const A = Object.keys(simCoords).find((n) => n.toUpperCase() === a.toUpperCase()), B = Object.keys(simCoords).find((n) => n.toUpperCase() === b.toUpperCase());
      if (!A || !B) continue;
      const key = `${A}>${B}`;
      const cur = pair.get(key) || { from: A, to: B, kind: String(r.lane_type || r.type || "supply").toLowerCase(), skus: new Set(), lt: Number(r.lead_time_days || r.lead_time || 0) };
      cur.skus.add(String(r.sku || r.SKU || ""));
      pair.set(key, cur);
    }
    const rank = { bad: 2, watch: 1, good: 0 };
    const lanes = [...pair.values()].map((l) => {
      const sa = health[l.from]?.status || "good", sb = health[l.to]?.status || "good";
      const status = !hasResults ? "good" : (rank[sa] >= rank[sb] ? sa : sb);
      return { from: l.from, to: l.to, kind: l.kind, status, detail: `${l.skus.size} part${l.skus.size === 1 ? "" : "s"}${l.lt ? `, ${l.lt} day lead time` : ""}`,
        path: [[simCoords[l.from].lon, simCoords[l.from].lat], [simCoords[l.to].lon, simCoords[l.to].lat]] };
    });
    return { health, exposed, lanes };
  }, [runoutRiskData, simCoords, simLaneRows]);

  // Shared reset used by both "Clear Active Scenario" (War Room) and
  // "Reset to Uploaded Files" (Simulation Inputs). Previously these two
  // buttons each cleared a different, overlapping subset of scenario state -
  // one skipped the localStorage keys, the other skipped scenarioJson /
  // selectedScenarioId, so a stale scenario could silently survive a
  // "reset" and reappear on next load. This clears everything, always.
  const clearActiveScenario = () => {
    try {
      localStorage.removeItem("forc_active_scenario");
      localStorage.removeItem("currentScenarioJSON");
    } catch { /* localStorage unavailable, nothing to clean up */ }
    setScenarioData(null);
    setScenarioJson(null);
    setSelectedScenarioId("");
  };

  const handleSimInputsDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setFolderDrag(false);

    const allFiles = await collectFilesFromDataTransfer(e.dataTransfer);
    const csvFiles = allFiles.filter((f) => /\.csv$/i.test(f.name));

    const matched = [];
    const claimedKeys = new Set();
    const unmatched = [];

    for (const file of csvFiles) {
      const key = matchFileToSimInputKey(file.name);
      if (key && !claimedKeys.has(key)) {
        claimedKeys.add(key);
        matched.push({ key, label: SIM_INPUT_LABELS[key], filename: file.name });
        autoLoadedRef.current = false;
        handleFileChange(key, file);
      } else if (key && claimedKeys.has(key)) {
        // Another file already claimed this slot, flag as unmatched rather
        // than silently overwrite, since we can't tell which one is intended.
        unmatched.push(file.name);
      } else {
        unmatched.push(file.name);
      }
    }

    if (!csvFiles.length) {
      setFolderDropSummary({ matched: [], unmatched: [], noCsvFound: true });
    } else {
      setFolderDropSummary({ matched, unmatched, noCsvFound: false });
    }
  };

  const exec = executiveKpis || {};
  console.log("[FORC-DEBUG] raw executiveKpis prop:", executiveKpis);
  console.log("[FORC-DEBUG] exec.serviceLevelPct:", exec.serviceLevelPct, "typeof:", typeof exec.serviceLevelPct);
  const execOnTimePct = Number(exec.serviceLevelPct || 0);
  console.log("[FORC-DEBUG] computed execOnTimePct:", execOnTimePct);
  const execLateUnits = Number(exec.demandAtRiskUnits || 0);
  const execPeakBacklog = Number(exec.unfulfilledDemandUnits || 0);
  const execMissedServiceDays = Number(exec.missedServiceDays || 0);
  const execWorstWeeklyPct = Number(runKpis?.worstWeeklyServicePct ?? exec.worstWeeklyServicePct ?? 0);
  const execFalseConfidenceDays = Number(runKpis?.falseConfidenceDays ?? exec.falseConfidenceDays ?? 0);
  const execTtrDays = Number(exec.timeToRecoverDays || 0);
  const execTtsDays = Number(exec.timeToSurviveDays || 0);
  const execRevenueExposure = typeof scorecard?.revenue_at_risk === "number" ? scorecard.revenue_at_risk : 0;

  // The verdict uses the scorecard's whole-run fill rate when it has one, so the headline and the scorecard show the same number.
  const scorecardFill = (() => {
    for (const g of scorecard?.groups || []) for (const r of g.rows || []) if (r.key === "fill_rate" && typeof r.overall === "number") return r.overall;
    return null;
  })();
  const verdictPct = scorecardFill ?? execOnTimePct;
  const hasNarrativeRun = execOnTimePct > 0 || execLateUnits > 0 || execPeakBacklog > 0 || execTtrDays > 0 || execRevenueExposure > 0 || scorecardFill !== null;

  // Opening Simulate with nothing loaded shows the latest run's verdict instead of an empty page, unless something
  // is about to run (the sample, a launched scenario) or the user came here to layer disruptions.
  // Keyed on the run tried, not a single yes/no: the first history to arrive can be the browser's local list, and a
  // reload of an entry from it can come to nothing, so try again when the server's newest run arrives (Dec 20, 2026).
  const lastRunLoadedRef = useRef(null);
  useEffect(() => {
    if (hasNarrativeRun || simulationStatus === "running" || !onReloadRun) return;
    const latest = Array.isArray(simulationHistory) ? simulationHistory[0] : null;
    if (!latest) return;
    const id = latest.run_id || latest.id || latest.timestamp || latest.created_at || "latest";
    if (lastRunLoadedRef.current === id) return;
    try {
      if (["forc_run_sample", "forc_exposure_sim", "forc_layer_preselect"].some((k) => localStorage.getItem(k))) return;
    } catch { /* storage unavailable */ }
    lastRunLoadedRef.current = id;
    onReloadRun(latest);
  }, [hasNarrativeRun, simulationStatus, simulationHistory, onReloadRun]);
  const isHealthy = hasNarrativeRun && verdictPct >= 97;

  // A combined run started from Layered disruptions keeps the user on that tab, with its results in view.
  const stayOnLayeredRef = useRef(false);
  useEffect(() => {
    if (simulationStatus === "done") {
      if (stayOnLayeredRef.current) { stayOnLayeredRef.current = false; return; }
      setActiveTab("verdict");
      scrollToResults();
    }
  }, [simulationStatus]);

  const [aiNarrative, setAiNarrative] = useState(null);
  const [aiNarrativeLoading, setAiNarrativeLoading] = useState(false);
  const [suggestedScenarios, setSuggestedScenarios] = useState([]);
  const [scenariosLoading, setScenariosLoading] = useState(false);

  // The run's KPIs land in stages, and each stage changed a dependency and called the model again. Wait for them to
  // settle, and call once per distinct set of figures.
  const narrativeSigRef = useRef("");
  useEffect(() => {
    if (!hasNarrativeRun) return;
    const sig = [execOnTimePct, execPeakBacklog, execTtrDays, execTtsDays, execLateUnits, execRevenueExposure, runName].join("|");
    if (sig === narrativeSigRef.current) return;
    const generateNarrative = async () => {
      narrativeSigRef.current = sig;
      try {
        setAiNarrativeLoading(true);
        const res = await fetch(`${API_BASE}/api/narrative/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || localStorage.getItem("access_token") || ""}` },
          body: JSON.stringify({ scenario: (layerInfo ? `${scenarioData.name}. ${layerInfo.text} ${layerInfo.best}` : runName) || "Supply chain disruption scenario", kpis: { serviceLevelPct: execOnTimePct, peakBacklogUnits: execPeakBacklog, timeToRecoverDays: execTtrDays, timeToSurviveDays: execTtsDays, demandAtRiskUnits: execLateUnits, facilitiesImpacted: 0, revenueExposure: execRevenueExposure } })
        });
        const data = await res.json();
        if (data.status === "success" && data.narrative) {
          const clean = data.narrative.replace(/\*\*(.*?)\*\*/g, "$1").replace(/\*(.*?)\*/g, "$1").replace(/^#+\s/gm, "").trim();
          setAiNarrative(clean);
        }
      } catch (e) { } finally { setAiNarrativeLoading(false); }
    };
    const t = setTimeout(generateNarrative, 1500);
    return () => clearTimeout(t);
  }, [execOnTimePct, execPeakBacklog, execTtrDays, execTtsDays, execLateUnits, execRevenueExposure, hasNarrativeRun]);

  useEffect(() => {
    if (!hasNarrativeRun) return;
    const fetchSuggestedScenarios = async () => {
      try {
        setScenariosLoading(true);
        const res = await fetch(`${API_BASE}/api/narrative/suggest-scenarios`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || localStorage.getItem("access_token") || ""}` },
          body: JSON.stringify({ lastScenario: runName || "Supply chain disruption scenario", kpis: { serviceLevelPct: execOnTimePct, timeToRecoverDays: execTtrDays }, liveIncidents: [] })
        });
        const data = await res.json();
        if (data.status === "success" && data.scenarios?.length) setSuggestedScenarios(data.scenarios);
      } catch (e) { } finally { setScenariosLoading(false); }
    };
    fetchSuggestedScenarios();
  }, [execOnTimePct, execTtrDays, hasNarrativeRun, runName]);

  const [scenarioJson, setScenarioJson] = useState(null);
  const [savedScenarios, setSavedScenarios] = useState([]);
  const [selectedScenarioId, setSelectedScenarioId] = useState(null);
  const [overlayChartData, setOverlayChartData] = useState(null);
  const [overlayLoading, setOverlayLoading] = useState(false);
  const [overlayError, setOverlayError] = useState(null);
  const [parsedBomData, setParsedBomData] = useState([]);
  const [parsedLocationsData, setParsedLocationsData] = useState([]);
  const [parsedLanesData, setParsedLanesData] = useState([]);
  const [parsedUnitCostsData, setParsedUnitCostsData] = useState([]);
  const [parsedLocationMaterialsData, setParsedLocationMaterialsData] = useState([]);
  const [parsedDemandData, setParsedDemandData] = useState([]);
  const [parsedDisruptionsData, setParsedDisruptionsData] = useState([]);

  useEffect(() => {
    if (!files.disruptions) { setParsedDisruptionsData([]); return; }
    const reader = new FileReader();
    reader.onload = (e) => { const parsed = Papa.parse(e.target.result.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() }); setParsedDisruptionsData(parsed.data || []); fileDisruptionRowsRef.current = parsed.data || []; };
    reader.readAsText(files.disruptions);
  }, [files.disruptions]);

  useEffect(() => {
    if (!files.bom) return;
    const reader = new FileReader();
    reader.onload = (e) => { const parsed = Papa.parse(e.target.result.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() }); setParsedBomData(parsed.data || []); };
    reader.readAsText(files.bom);
  }, [files.bom]);

  useEffect(() => {
    if (!files.demand) { setParsedDemandData([]); return; }
    const reader = new FileReader();
    reader.onload = (e) => { const parsed = Papa.parse(e.target.result.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() }); setParsedDemandData(parsed.data || []); };
    reader.readAsText(files.demand);
  }, [files.demand]);

  useEffect(() => {
    if (!files.locations) return;
    const reader = new FileReader();
    reader.onload = (e) => { const parsed = Papa.parse(e.target.result.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() }); setParsedLocationsData(parsed.data || []); };
    reader.readAsText(files.locations);
  }, [files.locations]);

  useEffect(() => {
    if (!files.lanes) { setParsedLanesData([]); return; }
    const reader = new FileReader();
    reader.onload = (e) => { const parsed = Papa.parse(e.target.result.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() }); setParsedLanesData(parsed.data || []); };
    reader.readAsText(files.lanes);
  }, [files.lanes]);

  // Unit Costs, genuinely optional. Without real per-SKU pricing, the
  // Safety Stock Optimizer's dollar figures were all defaulting to a flat
  // $30/unit regardless of what the SKU actually was (confirmed directly:
  // every recommendation's cost divided out to exactly ~$30.00/unit). This
  // lets a real cost sheet replace that fallback when provided, without
  // requiring it, absence of this file changes nothing about existing
  // behavior, matching how Lanes already works.
  // Selling prices from this run's unit_prices file (sku, unit_price[, facility]); median per SKU.
  useEffect(() => {
    if (!files.unitPrices) { UNIT_PRICES_BY_SKU = {}; return undefined; }
    let cancelled = false;
    const reader = new FileReader();
    reader.onload = (e) => {
      if (cancelled) return;
      const rows = Papa.parse(String(e.target.result || "").replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, "").trim().toLowerCase() }).data || [];
      const by = {};
      for (const r of rows) {
        const sku = String(r.sku ?? "").trim().toUpperCase();
        const price = Number(r.unit_price);
        if (sku && price > 0) (by[sku] = by[sku] || []).push(price);
      }
      const out = {};
      for (const [k, v] of Object.entries(by)) { v.sort((a, b) => a - b); out[k] = v[Math.floor(v.length / 2)]; }
      UNIT_PRICES_BY_SKU = out;
    };
    reader.readAsText(files.unitPrices);
    return () => { cancelled = true; };
  }, [files.unitPrices]);

  useEffect(() => {
    if (!files.unitCosts) { setParsedUnitCostsData([]); return; }
    const reader = new FileReader();
    reader.onload = (e) => { const parsed = Papa.parse(e.target.result.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() }); setParsedUnitCostsData(parsed.data || []); };
    reader.readAsText(files.unitCosts);
  }, [files.unitCosts]);

  useEffect(() => {
    if (!files.locationMaterials) return;
    const reader = new FileReader();
    reader.onload = (e) => { const parsed = Papa.parse(e.target.result.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() }); setParsedLocationMaterialsData(parsed.data || []); };
    reader.readAsText(files.locationMaterials);
  }, [files.locationMaterials]);

  useEffect(() => { if (!scenarioJson) setScenarioJson({}); }, []);
  useEffect(() => { setScenarioJson((prev) => ({ ...(prev || {}), ...scenarioData })); }, [scenarioData]);

  useEffect(() => {
    listScenarios().then((res) => {
      const data = res.data;
      const arr = Array.isArray(data) ? data : Array.isArray(data?.scenarios) ? data.scenarios : [];
      setSavedScenarios(arr);
    }).catch(() => { });
  }, []);

  const isRunning = simulationStatus === "running";
  useEffect(() => {
    if (!isRunning) return undefined;
    setRunElapsed(0);
    const t0 = Date.now();
    const id = setInterval(() => setRunElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, [isRunning]);
  // The scenario the next run will apply. handleRunSimulationWithScenario falls back to the copy kept in storage, so read
  // that too: a scenario must never be applied without showing here (Dec 19, 2026 UI pass, item 51).
  // The run also merges the scenario stored under forc_active_scenario when the one in hand has no disruption rows, so
  // that copy counts too.
  const [scenarioStoreTick, setScenarioStoreTick] = useState(0);
  const nextRunScenario = useMemo(() => {
    const read = (k) => {
      try { const raw = localStorage.getItem(k); const v = raw ? JSON.parse(raw) : null; return v && typeof v === "object" && Object.keys(v).length > 0 ? v : null; }
      catch { return null; }
    };
    const base = scenarioData && typeof scenarioData === "object" && Object.keys(scenarioData).length > 0 ? scenarioData : read("currentScenarioJSON");
    const stored = read("forc_active_scenario");
    if (base && (base.disruptionScenarios?.length || !stored)) return base;
    if (stored && stored.disruptionScenarios?.length) return base ? { ...stored, ...base, name: base.name || stored.name } : stored;
    return base;
  }, [scenarioData, simulationStatus, scenarioStoreTick]);
  const nextRunScenarioName = nextRunScenario ? (nextRunScenario.name || "Custom scenario") : "";
  const statusLabel = simulationStatus === "running" ? "Running..." : simulationStatus === "error" ? "Error, retry" : nextRunScenario ? "Run with this scenario" : "Simulate my network";
  // A name we filled in that does not fit the run: a baseline name on a scenario run, or the reverse, is replaced.
  const effectiveRunName = () => {
    if (runName && runName !== autoRunNameRef.current) return runName;
    const day = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" });
    return nextRunScenario ? `${nextRunScenarioName} ${day}` : (runName || baselineLabel_());
  };

  const outputTypes = [
    { value: "inventory", label: "Inventory Levels" },
    { value: "production", label: "Production Output" },
    { value: "flow", label: "Material Flow" },
    { value: "occurrence", label: "Disruption Occurrences" },
  ];

  const multiSkuOptions = useMemo(() => {
    if (!Array.isArray(skuOptions)) return [];
    return skuOptions.map((item) => {
      if (typeof item === "object" && item !== null) {
        if ("value" in item || "label" in item) return { value: item.value ?? item.sku ?? item.SKU ?? item.label ?? String(item), label: item.label ?? item.value ?? item.sku ?? item.SKU ?? String(item) };
        const val = item.sku ?? item.SKU ?? String(item);
        return { value: val, label: val };
      }
      return { value: String(item), label: String(item) };
    });
  }, [skuOptions]);

  const handleSkuChange = (options) => {
    if (!options || options.length === 0) { setSelectedSku("ALL"); return; }
    setSelectedSku(options.map((opt) => opt.value));
  };

  const isSimulationReady = files.demand && files.disruptions && files.locations && files.processes && files.bom && files.locationMaterials;
  const isSimulateDisabled = !isSimulationReady || isRunning;

  const chartOptions = useMemo(() => ({
    responsive: true, maintainAspectRatio: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { position: "bottom", labels: { color: "#E8FFE8" } },
      tooltip: { callbacks: { label: (context) => `${context.dataset.label || ""}: ${(context.parsed.y ?? 0).toLocaleString()}` } },
    },
    scales: {
      x: { type: "time", time: { unit: "day", tooltipFormat: "yyyy-MM-dd" }, ticks: { color: "#9CA3AF" }, grid: { color: "rgba(148, 163, 184, 0.18)" } },
      y: { ticks: { color: "#9CA3AF" }, grid: { color: "rgba(148, 163, 184, 0.18)" } },
    },
  }), []);

  const isInventoryFlatline = useMemo(() => {
    if (selectedOutputType !== "inventory") return false;
    const datasets = chartData?.datasets || [];
    if (!datasets.length) return false;
    return datasets.every((ds) => Array.isArray(ds.data) && ds.data.every((v) => { const n = Number(v ?? 0); return Number.isFinite(n) && n === 0; }));
  }, [selectedOutputType, chartData]);

  const derivedChartData = useMemo(() => {
    if (!chartData || !Array.isArray(chartData.datasets)) return { labels: [], datasets: [] };
    const labels = chartData.labels || [];
    const palette = ["#9CF700", "#3b82f6", "#FFB200", "#a855f7", "#14b8a6", "#F472B6", "#F87171", "#22D3EE", "#E2E8F0", "#FB923C", "#84CC16", "#818CF8"];   // 12 distinct, so parts do not share a colour
    const datasets = chartData.datasets.map((ds, idx) => ({ ...ds, borderWidth: 2, pointRadius: 0, tension: 0.25, borderColor: ds.borderColor || palette[idx % palette.length], backgroundColor: "transparent" }));
    return { labels, datasets };
  }, [chartData]);

  useEffect(() => {
    const baselineIdx = baselineRunIndex;
    const compareIdx = compareRunIndex;
    if (baselineIdx === null || baselineIdx === undefined || compareIdx === null || compareIdx === undefined || baselineIdx === compareIdx || !Array.isArray(simulationHistory) || simulationHistory.length === 0) {
      setOverlayChartData(null); setOverlayError(null); setOverlayLoading(false); return;
    }
    const baselineSim = simulationHistory[baselineIdx];
    const compareSim = simulationHistory[compareIdx];
    const baselineUrl = pickOutputUrlForType(baselineSim, selectedOutputType);
    const compareUrl = pickOutputUrlForType(compareSim, selectedOutputType);
    if (!baselineUrl || !compareUrl) { setOverlayChartData(null); setOverlayError("Missing output URL(s) for selected run(s)."); setOverlayLoading(false); return; }
    let cancelled = false;
    async function buildOverlay() {
      try {
        setOverlayLoading(true); setOverlayError(null);
        const [baselineText, compareText] = await Promise.all([fetch(baselineUrl).then((r) => r.text()), fetch(compareUrl).then((r) => r.text())]);
        if (cancelled) return;
        if (baselineUrl === compareUrl) { setOverlayChartData(null); setOverlayError("Baseline + Compare point to the same output file URL. Pick two different runs."); setOverlayLoading(false); return; }
        const SKU_COLORS = ["#9CF700", "#60A5FA", "#F59E0B", "#F472B6", "#A78BFA", "#34D399", "#FB7185", "#22D3EE"];
        function colorForSku(sku) { const s = String(sku || "").trim(); let hash = 0; for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0; return SKU_COLORS[hash % SKU_COLORS.length]; }
        // The parts picked in the Product filter (was a fixed list of test SKUs that matched no real network).
        const chainSkus = Array.isArray(selectedSku) && selectedSku.length ? selectedSku : selectedSku && selectedSku !== "ALL" ? [selectedSku] : null;
        const base = buildOverlaySeriesFromCsvText(baselineText, { outputType: selectedOutputType, selectedSkus: chainSkus, selectedFacility, runLabelPrefix: formatRunLabel(baselineSim, baselineIdx) });
        const comp = buildOverlaySeriesFromCsvText(compareText, { outputType: selectedOutputType, selectedSkus: chainSkus, selectedFacility, runLabelPrefix: formatRunLabel(compareSim, compareIdx) });
        const allLabels = Array.from(new Set([...(base.labels || []), ...(comp.labels || [])])).sort();
        const realignAndStyle = (series, mode) => {
          const labels = series.labels || [];
          return (series.datasets || []).map((ds) => {
            const sku = String(ds.label || "").split("-")[0].trim();
            const col = colorForSku(sku);
            const map = new Map(labels.map((l, i) => [l, ds.data?.[i] ?? 0]));
            return { ...ds, data: allLabels.map((l) => map.get(l) ?? 0), borderColor: col, backgroundColor: "transparent", borderWidth: 2, pointRadius: 0, tension: 0.25, borderDash: mode === "compare" ? [6, 4] : [] };
          });
        };
        setOverlayChartData({ labels: allLabels, datasets: [...realignAndStyle(base, "baseline"), ...realignAndStyle(comp, "compare")] });
      } catch (e) { setOverlayChartData(null); setOverlayError("Failed to build overlay (CSV fetch/parse error)."); } finally { setOverlayLoading(false); }
    }
    buildOverlay();
    return () => { cancelled = true; };
  }, [baselineRunIndex, compareRunIndex, simulationHistory, selectedOutputType, selectedSku, selectedFacility]);

  const handleRunSimulationWithScenario = async (scenarioOverride, runLabel) => {
    try {
      const activeScenario = (() => {
        try {
          if (scenarioOverride && typeof scenarioOverride === "object" && Object.keys(scenarioOverride).length > 0) return { ...scenarioOverride };
          if (scenarioData && typeof scenarioData === "object" && Object.keys(scenarioData).length > 0) return scenarioData;
          const raw = localStorage.getItem("currentScenarioJSON");
          if (raw) { const parsed = JSON.parse(raw); if (parsed && typeof parsed === "object" && Object.keys(parsed).length > 0) return parsed; }
        } catch (e) { }
        return {};
      })();
      {
        const scenarioData = activeScenario;
        const readFileAsText = (file) => new Promise((resolve, reject) => { if (!file) return resolve(""); const reader = new FileReader(); reader.onload = (ev) => resolve(ev.target.result || ""); reader.onerror = reject; reader.readAsText(file); });
        const isValidCsvText = (txt) => { if (txt === null || txt === undefined) return false; const t = String(txt).trim(); if (!t) return false; const lower = t.toLowerCase(); if (lower === "null" || lower === "undefined") return false; if (t.startsWith("{") || t.startsWith("[")) return false; const lines = t.split(/\r?\n/).filter((l) => l.trim().length > 0); const firstLine = lines[0] || ""; return t.length > 5 && firstLine.includes(","); };
        const setFormFile = (fd, key, fileOrBlob, filename) => { if (typeof fd.set === "function") { fd.set(key, fileOrBlob, filename); } else { try { if (typeof fd.delete === "function") fd.delete(key); } catch (_) { } fd.append(key, fileOrBlob, filename); } };
        const required = [["demand", files.demand], ["disruptions", files.disruptions], ["locations", files.locations], ["processes", files.processes], ["bom", files.bom], ["location_materials", files.locationMaterials]];
        const missing = required.filter(([, f]) => !f).map(([k]) => k);
        if (missing.length) { alert(`Missing required file(s): ${missing.join(", ")}. Please re-upload and try again.`); return; }
        const formData = new FormData();
        setFormFile(formData, "demand", files.demand, files.demand?.name || "demand.csv");
        setFormFile(formData, "disruptions", files.disruptions, files.disruptions?.name || "disruptions.csv");
        setFormFile(formData, "locations", files.locations, files.locations?.name || "locations.csv");
        setFormFile(formData, "processes", files.processes, files.processes?.name || "processes.csv");
        setFormFile(formData, "bom", files.bom, files.bom?.name || "bom.csv");
        setFormFile(formData, "location_materials", files.locationMaterials, files.locationMaterials?.name || "location_materials.csv");
        if (files.lanes) setFormFile(formData, "lanes", files.lanes, files.lanes?.name || "lanes.csv");
        if (files.unitPrices) setFormFile(formData, "unit_prices", files.unitPrices, "unit_prices.csv");
        if (files.extraReceipts) {
          setFormFile(formData, "extra_receipts", files.extraReceipts, "extra_receipts.csv");
          formData.set("warmup_days", "0");
        }
        // "Run again with the recommended fix" (Dec 31, 2026): the row's broker buy or expedite as stock received on
        // its landing date, held in reserve, added to the start-state receipts.
        const fixRows = Array.isArray(scenarioData?.extraReceipts) ? scenarioData.extraReceipts : [];
        if (fixRows.length) {
          const baseTxt = files.extraReceipts ? String(await new Promise((res) => { const r = new FileReader(); r.onload = (ev) => res(ev.target.result || ""); r.onerror = () => res(""); r.readAsText(files.extraReceipts); })).trim() : "";
          const head = baseTxt ? "" : "date,facility,sku,qty,reserve\n";
          const add = fixRows.map((r) => [r.date, r.facility, r.sku, Math.round(Number(r.qty) || 0), r.reserve === false ? "False" : "True"].join(",")).join("\n");
          setFormFile(formData, "extra_receipts", new Blob([head + (baseTxt ? baseTxt + "\n" : "") + add + "\n"], { type: "text/csv" }), "extra_receipts.csv");
          formData.set("warmup_days", "0");
        }
        const originalDemandText = await readFileAsText(files.demand);
        const originalDisruptionsText = await readFileAsText(files.disruptions);
        const originalLocMaterialsText = await readFileAsText(files.locationMaterials);
        let transformedDemand = originalDemandText;
        let transformedDisruptions = originalDisruptionsText;
        let transformedLocMaterials = originalLocMaterialsText;
        if (isValidCsvText(originalDemandText) && scenarioData?.demandAdjustments?.length) {
          const parsed = Papa.parse(originalDemandText, { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() });
          const rows = parsed.data || [];
          scenarioData.demandAdjustments.forEach((adj) => { rows.forEach((row) => { const sku = row.sku || row.SKU; const facility = row.facility || row.Facility || row.plant || row.Plant; const matchesSku = !adj.sku || sku?.toString().trim() === adj.sku.trim(); const matchesFacility = !adj.facility || facility?.toString().trim() === adj.facility.trim(); if (matchesSku && matchesFacility) { const original = Number(row.demand || row.Demand || 0) || 0; const delta = adj.changeType === "absolute" ? Number(adj.value || 0) : (Number(adj.value || 0) / 100) * original; row.demand = original + delta; } }); });
          transformedDemand = Papa.unparse(rows);
        }
        // An Early Warning launch carries the scenario's parameters but no disruption rows: build them on this network.
        if (!scenarioData?.disruptionScenarios?.length && !scenarioData?.layers?.length && isTriggerScenario(scenarioData?.name)) {
          const built = await buildLayer({ key: scenarioData.name, params: scenarioData.supply_reduction_pct != null ? scenarioData : null, files, apiBase: API_BASE });
          if (!built.ok) { alert(built.message); return; }
          Object.assign(scenarioData, mergeLayer(scenarioData, built.layer, "replace", null));
        }
        if (scenarioData?.layers?.length) {
          const ran = scenarioData.layers.map((l) => l.key).join("|");
          scenarioData.lastRunLayers = ran;
          setScenarioData((prev) => ({ ...(prev && Object.keys(prev).length ? prev : scenarioData), lastRunLayers: ran }));
        }
        if (!scenarioData?.disruptionScenarios?.length) { try { const stored = localStorage.getItem("forc_active_scenario"); if (stored) Object.assign(scenarioData, JSON.parse(stored)); } catch { } }
        if (scenarioData?.disruptionScenarios?.length) {
          const scenarioRows = scenarioData.disruptionScenarios.map((scenario) => ({ start_date: scenario.startDate || scenario.start_date || "2025-01-01", end_date: scenario.endDate || scenario.end_date || "2025-01-10", facility: scenario.facility || "ScenarioFacility", sku: scenario.sku || "", severity: scenario.severity !== undefined && scenario.severity !== null && scenario.severity !== "" ? scenario.severity : 1.0, production_impact: scenario.production_impact !== undefined ? scenario.production_impact : scenario.severity, shipping_impact: scenario.shipping_impact !== undefined ? scenario.shipping_impact : 0.0 }));
          {
            const locText = await readFileAsText(files.locations);
            const known = new Set((Papa.parse(locText, { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, "").trim() }).data || []).map((r) => String(r.Facility ?? r.facility ?? "").trim()).filter(Boolean));
            const unknownSite = scenarioRows.map((r) => r.facility).find((f) => known.size > 0 && f && f !== "ScenarioFacility" && !known.has(f));
            if (unknownSite) { alert(`"${unknownSite}" is not a site in your simulator network, so this disruption cannot be applied. Upload a network that includes it, or change the facility name.`); return; }
          }
          transformedDisruptions = Papa.unparse(scenarioRows, { columns: ["facility", "sku", "start_date", "end_date", "severity", "production_impact", "shipping_impact"] });
        }
        if (isValidCsvText(originalLocMaterialsText) && scenarioData?.inventoryPolicies?.length) {
          const parsed = Papa.parse(originalLocMaterialsText, { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, '').trim() });
          const rows = parsed.data || [];
          scenarioData.inventoryPolicies.forEach((policy) => { rows.forEach((row) => { const sku = row.sku || row.SKU; const facility = row.facility || row.Facility || row.plant || row.Plant; const matchesSku = !policy.sku || sku?.toString().trim() === policy.sku.trim(); const matchesFacility = !policy.facility || facility?.toString().trim() === policy.facility.trim(); if (matchesSku && matchesFacility) { if (policy.reorderPoint !== undefined) row.reorder_point = policy.reorderPoint; if (policy.safetyStock !== undefined) row.safety_stock = policy.safetyStock; } }); });
          transformedLocMaterials = Papa.unparse(rows);
        }
        // Lane delays from the Scenario Builder (and event replays): add the extra days to matching lanes' lead time.
        let transformedLanes = null;
        if (files.lanes && scenarioData?.laneAdjustments?.length) {
          const lanesText = await readFileAsText(files.lanes);
          if (isValidCsvText(lanesText)) {
            const parsed = Papa.parse(lanesText, { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, "").trim() });
            const rows = parsed.data || [];
            const norm = (v) => String(v ?? "").trim().toUpperCase();
            let hit = 0;
            scenarioData.laneAdjustments.forEach((adj) => {
              const add = Number(adj.additional_lead_days) || 0;
              if (!add) return;
              rows.forEach((row) => {
                const from = row.from_facility ?? row.from ?? row.src ?? row.source;
                const to = row.to_facility ?? row.to ?? row.dst ?? row.destination;
                const skuOk = !adj.sku || norm(row.sku ?? row.SKU) === norm(adj.sku);
                if (skuOk && norm(from) === norm(adj.from_facility) && (!adj.to_facility || norm(to) === norm(adj.to_facility))) {
                  const key = ["lead_time_days", "lead_time", "lt"].find((k) => k in row) || "lead_time_days";
                  row[key] = String((Number(row[key]) || 0) + add);
                  // A catch-up above forecast waits the quoted lead, which stretches too (Jan 1, 2027).
                  if (row.quoted_lead_days !== undefined && String(row.quoted_lead_days).trim() !== "") row.quoted_lead_days = String((Number(row.quoted_lead_days) || 0) + add);
                  hit += 1;
                }
              });
            });
            if (hit) transformedLanes = Papa.unparse(rows);
            else console.warn("⚠️ Lane delays set, but no matching lanes in the lanes file");
          }
        }
        const overwriteCsvIfValid = (key, csvText, fallbackName) => { if (!isValidCsvText(csvText)) { console.warn(`⚠️ Skipping overwrite for "${key}"`); return; } const blob = new Blob([csvText], { type: "text/csv" }); setFormFile(formData, key, blob, fallbackName); };
        overwriteCsvIfValid("demand", transformedDemand, files.demand?.name || "demand.csv");
        overwriteCsvIfValid("disruptions", transformedDisruptions, files.disruptions?.name || "disruptions.csv");
        overwriteCsvIfValid("location_materials", transformedLocMaterials, files.locationMaterials?.name || "location_materials.csv");
        if (transformedLanes) overwriteCsvIfValid("lanes", transformedLanes, files.lanes?.name || "lanes.csv");
        // The network's own files, where the scenario changed them: the server runs the network without the scenario
        // and counts only the shortages the scenario adds.
        if (isValidCsvText(transformedDemand) && transformedDemand !== originalDemandText) setFormFile(formData, "base_demand", files.demand, "base_demand.csv");
        if (isValidCsvText(transformedLocMaterials) && transformedLocMaterials !== originalLocMaterialsText) setFormFile(formData, "base_location_materials", files.locationMaterials, "base_location_materials.csv");
        if (transformedLanes && files.lanes) setFormFile(formData, "base_lanes", files.lanes, "base_lanes.csv");
        const effLabel = runLabel || (() => { try { const n = localStorage.getItem("currentScenarioName"); return n ? `${n} (${new Date().toISOString().slice(0, 10)})` : ""; } catch (e) { return ""; } })();
        if (effLabel) formData.append("run_name", effLabel);
        // The scenario's own description, kept under the run's name so the Verdict can explain the run after the
        // scenario itself is cleared (Jan 1, 2027: a stretch run from Today showed the baseline note instead).
        try { if (effLabel && scenarioData?.meta) sessionStorage.setItem(`forc_run_meta:${effLabel}`, JSON.stringify({ ...scenarioData, extraReceipts: undefined })); } catch { /* storage unavailable */ }
        await handleSubmit(formData);
      }
    } catch (err) { alert("Scenario run failed. Check console + backend logs for details."); }
  };

  const selectedSkuValue = useMemo(() => {
    if (!selectedSku || selectedSku === "ALL") return [];
    const values = Array.isArray(selectedSku) ? selectedSku : [selectedSku];
    return multiSkuOptions.filter((opt) => values.includes(opt.value));
  }, [selectedSku, multiSkuOptions]);

  const totalHistoryPages = Math.max(1, Math.ceil((Array.isArray(simulationHistory) ? simulationHistory.length : 0) / runsPerPage));
  const pagedSimulationHistory = (Array.isArray(simulationHistory) ? simulationHistory : []).slice((historyPage - 1) * runsPerPage, historyPage * runsPerPage);

  const narrativeHeadline = hasNarrativeRun ? (isHealthy ? "✅ Network Operating Normally" : "⚠️ Service Breakdown Detected") : "Run a Scenario to Generate Impact";
  const scenarioHadDisruption = (() => { try { const sc = JSON.parse(localStorage.getItem("forc_active_scenario") || "null"); return !!(sc && sc.disruptionScenarios && sc.disruptionScenarios.length); } catch { return false; } })();
  const narrativeSummary = hasNarrativeRun ? (isHealthy ? (scenarioHadDisruption ? `The network absorbed this disruption with no customer shortfall (service level ${execOnTimePct.toFixed(1)}%).${execTtsDays > 0 ? ` Buffer inventory covers about ${Math.round(execTtsDays)} more days at the current burn rate.` : ""} A longer or broader disruption would be needed to expose a gap.` : "The supply network is performing at full capacity with no material disruptions detected.") : `The network fulfilled demand but at a degraded service level of ${execOnTimePct.toFixed(1)}%. Backlog accumulated, recovery will take ${execTtrDays} days, and the network has ${execTtsDays} days of survival buffer remaining.`) : "Run a simulation to generate a live narrative of service impact, backlog risk, and recovery pressure.";
  const narrativeWhyText = hasNarrativeRun ? (isHealthy ? "All customer commitments are being met on time. Inventory levels are healthy and the network has sufficient buffer to absorb minor disruptions." : "Fulfillment masked the problem, service degradation introduced real risk, backlog, and recovery cost.") : "This panel will translate simulation outputs into an executive-ready summary of what changed, why it matters, and what to do next.";

  const selectStyles = {
    control: (base) => ({ ...base, backgroundColor: "#e5e7eb", borderColor: "#cbd5e1", color: "#111827", boxShadow: "none" }),
    menu: (base) => ({ ...base, backgroundColor: "#f8fafc", color: "#111827" }),
    option: (base, state) => ({ ...base, backgroundColor: state.isFocused ? "#e2e8f0" : "#f8fafc", color: "#111827", cursor: "pointer" }),
    singleValue: (base) => ({ ...base, color: "#111827", fontWeight: 600 }),
    placeholder: (base) => ({ ...base, color: "#374151", opacity: 1, fontWeight: 500 }),
    input: (base) => ({ ...base, color: "#111827" }),
    multiValue: (base) => ({ ...base, backgroundColor: "#e5e7eb" }),
    multiValueLabel: (base) => ({ ...base, color: "#111827", fontWeight: 600 }),
    multiValueRemove: (base) => ({ ...base, color: "#6b7280" }),
  };

  console.log("[FORC-DEBUG] SimulationDashboard render, raw kpis prop:", kpis);

  const executiveKpisForPanels = {
    serviceLevelPct: Number(kpis?.serviceLevelPct ?? kpis?.onTimeFulfillment ?? 0),
    demandAtRiskUnits: Number(kpis?.demandAtRiskUnits ?? kpis?.occurrenceUnfulfilledUnits ?? kpis?.unitsAtRisk ?? kpis?.peakBacklogUnits ?? 0),
    unfulfilledDemandUnits: Number(kpis?.peakBacklogUnits ?? kpis?.peakBacklog ?? 0),
    missedServiceDays: Number(kpis?.missedServiceDays ?? 0),
    timeToRecoverDays: Number(kpis?.timeToRecoverDays ?? kpis?.ttrDays ?? 0),
    timeToSurviveDays: Number(kpis?.timeToSurviveDays ?? kpis?.ttsDays ?? 0),
    worstWeeklyServicePct: Number(kpis?.worstWeeklyServicePct ?? 0),
    falseConfidenceDays: Number(kpis?.falseConfidenceDays ?? 0),
    revenueExposure: (typeof scorecard?.revenue_at_risk === "number" ? scorecard.revenue_at_risk : null),
    estimatedRevenueExposure: 0,
    simulationStartDate: kpis?.simulationStartDate ?? null,
    simulationEndDate: kpis?.simulationEndDate ?? null,
    horizonWeeks: kpis?.horizonWeeks ?? null,
    disruptionStartDate: kpis?.disruptionStartDate ?? null,
    firstServiceImpactDate: kpis?.firstServiceImpactDate ?? null,
  };

  // Layered disruptions: the combined run on screen came from the War Room's layered panel; say so, with the overlap effect.
  const layerInfo = (() => {
    const st = scenarioData?.stack;
    if (!st?.verdict || !hasNarrativeRun || !String(scenarioData?.name || "").startsWith("Layered disruptions")) return null;
    return { title: `Layered disruptions: ${st.labels.length} running at once`, labels: st.labels, text: st.verdict.text,
             effect: st.verdict.effect, metric: st.verdict.metric, best: st.response?.text || "" };
  })();
  const layeredCallout = () => layerInfo && (
    <div className="rounded-xl border p-4" style={{ borderColor: "rgba(245,158,11,0.45)", background: "rgba(245,158,11,0.06)" }}>
      <p className="text-[11px] uppercase tracking-[0.18em] text-amber-300/90 mb-1">{layerInfo.title}</p>
      <p className="text-xs text-slate-200 mb-1">{layerInfo.labels.join(" + ")}</p>
      <p className="text-xs text-slate-300">{layerInfo.text}{layerInfo.metric === "revenue" && layerInfo.effect > 0 ? ` Overlap effect: +${formatCurrencyCompact(layerInfo.effect)} of revenue at risk.` : ""}</p>
      {layerInfo.best && <p className="text-xs text-slate-200 mt-1"><span style={{ color: "#9FD63A" }}>Best way through:</span> {layerInfo.best}</p>}
    </div>
  );

  const renderImpactSummary = () => (
    <div className="space-y-6">
      {layeredCallout()}
      <div
        className="rounded-2xl p-5 shadow-xl border"
        style={{
          background: !hasNarrativeRun ? "linear-gradient(160deg, rgba(8,15,24,0.96), rgba(10,18,30,0.96))" : execOnTimePct >= 97 ? "linear-gradient(160deg, rgba(15,22,17,0.96), rgba(13,19,15,0.96))" : execOnTimePct >= 80 ? "linear-gradient(160deg, rgba(22,18,10,0.96), rgba(19,16,9,0.96))" : "linear-gradient(160deg, rgba(22,12,12,0.96), rgba(19,11,11,0.96))",
          borderColor: !hasNarrativeRun ? "rgba(71,85,105,0.55)" : execOnTimePct >= 97 ? "rgba(159,214,58,0.35)" : execOnTimePct >= 80 ? "rgba(245,158,11,0.35)" : "rgba(239,68,68,0.4)",
        }}
      >
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className={`text-[11px] uppercase tracking-[0.22em] mb-1 ${!hasNarrativeRun ? "text-slate-400" : execOnTimePct >= 97 ? "text-emerald-300/80" : execOnTimePct >= 80 ? "text-yellow-400/80" : "text-red-300/80"}`}>
              Decision Narrative
            </p>
            <h3 className={`text-lg tracking-tight font-semibold ${!hasNarrativeRun ? "text-slate-200" : execOnTimePct >= 97 ? "text-emerald-200" : execOnTimePct >= 80 ? "text-yellow-200" : "text-red-200"} ${hasNarrativeRun && !isHealthy ? "animate-pulse" : ""}`}>
              {narrativeHeadline}
            </h3>
          </div>
          <div className="text-right">
            <p className={`text-[11px] uppercase tracking-[0.22em] mb-1 ${!hasNarrativeRun ? "text-slate-400" : execOnTimePct >= 97 ? "text-emerald-300/80" : "text-red-300/80"}`}>Current State</p>
            <p className={`text-xs font-semibold ${!hasNarrativeRun ? "text-slate-300" : execOnTimePct >= 97 ? "text-emerald-300" : execOnTimePct >= 80 ? "text-yellow-400" : "text-red-400"}`}>
              {!hasNarrativeRun ? "Awaiting Simulation" : execOnTimePct >= 97 ? "Stable" : execOnTimePct >= 80 ? "Under Stress" : "High Service Risk"}
            </p>
          </div>
        </div>

        {!hasNarrativeRun ? (
          <div className="flex flex-col items-center justify-center py-12 gap-4">
            <div className="text-5xl">🎯</div>
            <div className="text-center">
              <p className="text-slate-200 font-semibold text-sm mb-1">Upload your files and run a scenario</p>
              <p className="text-slate-400 text-xs max-w-md leading-relaxed">FOR-C will simulate the downstream impact across your supply network and generate an executive-ready narrative of service risk, backlog pressure, and recovery time.</p>
            </div>
            <div className="flex items-center gap-6 mt-2 text-[11px] text-slate-500">
              <span>📂 Upload CSVs</span><span style={{ color: "#9FD63A" }}>→</span>
              <span>▶ Run Simulation</span><span style={{ color: "#9FD63A" }}>→</span>
              <span>📊 See Impact</span>
            </div>
          </div>
        ) : (
          <>
            <p className="text-sm leading-6 text-slate-200 mb-6">{aiNarrativeLoading ? "Generating executive narrative..." : aiNarrative || narrativeSummary}</p>

            <div className="grid grid-cols-2 xl:grid-cols-7 gap-3 mb-6">
              {[
                { label: "Service Level",      value: `${Math.round(execOnTimePct)}%`,                                                                                              color: execOnTimePct < 80 ? "text-red-400" : execOnTimePct < 97 ? "text-yellow-400" : "text-green-400", tip: "Percentage of customer demand fulfilled on time across the full simulation window." },
                { label: "Demand at Risk",      value: Math.round(execLateUnits).toLocaleString(),                                                                                  color: isHealthy ? "text-emerald-300" : "text-orange-300", tip: "Units of customer demand that were not fulfilled on time because of the disruption." },
                { label: "Peak Backlog",        value: Math.round(execPeakBacklog).toLocaleString(),                                                                                color: isHealthy ? "text-emerald-300" : "text-amber-300", tip: "The highest backlog level reached at any point during the disruption, before recovery began." },
                { label: "Time to Recover",     value: `${Math.round(execTtrDays)}d`,                                                                                               color: isHealthy ? "text-emerald-300" : "text-rose-300", tip: "Days from first service impact until the network's backlog returns to normal levels." },
                { label: "Time to Survive",     value: `${Math.round(execTtsDays)}d`,                                                                                               color: isHealthy ? "text-emerald-300" : "text-purple-300", tip: "Days of buffer inventory remaining before the network would fully stock out, at the current burn rate." },
                { label: "Worst Week",          value: (execWorstWeeklyPct > 0 || execFalseConfidenceDays > 0) ? `${Math.round(execWorstWeeklyPct)}%` : "-",                                                         color: isHealthy ? "text-emerald-300" : execWorstWeeklyPct < 50 ? "text-red-400" : "text-orange-300", tip: "Service level during the single worst week of the simulation window, vs. the overall average shown above." },
                { label: "False Confidence",    value: (execFalseConfidenceDays > 0 && execWorstWeeklyPct < 99.5) ? `${Math.round(execFalseConfidenceDays)}d` : "-",                    color: isHealthy ? "text-emerald-300" : "text-orange-300", tip: "Days where the average service level still looked acceptable while backlog was already accumulating underneath it, the gap between 'looks fine on average' and 'is actually degrading.' Higher means the real problem stayed hidden longer." },
              ].map((kpi) => (
                <div key={kpi.label} className={`rounded-xl border bg-black/20 p-3 ${isHealthy ? "border-emerald-900/40" : "border-slate-700/50"}`}>
                  <div className="group relative inline-block">
                    <p className="text-[11px] uppercase tracking-wide text-slate-400 cursor-help border-b border-dotted border-slate-600">{kpi.label}</p>
                    <div className="pointer-events-none invisible group-hover:visible opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute z-20 top-full left-1/2 -translate-x-1/2 mt-2 w-56 rounded-lg border border-lime-400/25 bg-[#0B0F13] px-3 py-2 text-[11px] leading-relaxed text-slate-200 shadow-xl shadow-black/40">
                      {kpi.tip}
                    </div>
                  </div>
                  <p className={`text-2xl font-bold tracking-tight ${kpi.color}`}>{kpi.value}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/45 p-3 mb-6">
              <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-2">Run Context</p>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
                {[
                  { label: "Simulation Start", value: (runKpis?.simulationStartDate ?? kpis?.simulationStartDate) ?? "-" },
                  { label: "Horizon", value: (runKpis?.horizonWeeks ?? kpis?.horizonWeeks) ? `${runKpis?.horizonWeeks ?? kpis?.horizonWeeks}w` : "-" },
                  { label: "Disruption Start", value: (runKpis?.disruptionStartDate ?? kpis?.disruptionStartDate) ?? "-" },
                  { label: "First Service Impact", value: (runKpis?.firstServiceImpactDate ?? kpis?.firstServiceImpactDate) ?? "-" },
                  { label: "Simulation End", value: (runKpis?.simulationEndDate ?? kpis?.simulationEndDate) ?? "-" },
                ].map((item) => (
                  <div key={item.label}>
                    <p className="text-[10px] text-slate-500">{item.label}</p>
                    <p className="text-xs font-medium text-slate-300">{item.value}</p>
                  </div>
                ))}
              </div>
            </div>

            {Array.isArray(kpis?.bridgeInventoryBySku) && kpis.bridgeInventoryBySku.length > 0 && (
              <div className="rounded-2xl border p-4 mb-4" style={{ background: "linear-gradient(145deg, rgba(19,24,31,0.97), rgba(13,17,22,0.95))", borderColor: "rgba(239,68,68,0.25)" }}>
                <p className="text-[10px] uppercase tracking-widest text-rose-400 mb-0.5">🌉 Scenario Bridge Inventory</p>
                <p className="text-sm font-semibold text-white mb-1">What This Disruption Actually Cost You</p>
                <p className="text-[11px] text-slate-500 mb-3 leading-relaxed max-w-xl">
                  Derived directly from this run's simulated shortfall, not a statistical estimate. Unlike Safety Stock Optimization above (which reflects steady-state variability and looks the same for any run), this is zero for a calm baseline and non-zero specifically because this scenario caused real unfulfilled demand.
                </p>
                <div className="space-y-1.5">
                  {kpis.bridgeInventoryBySku.slice(0, 5).map((r) => (
                    <div key={r.sku} className="rounded-lg border px-3 py-2 flex items-center justify-between gap-3" style={{ background: "rgba(2,6,23,0.5)", borderColor: "rgba(148,163,184,0.12)" }}>
                      <p className="text-xs font-semibold text-white truncate">{r.sku}</p>
                      <p className="text-xs font-bold text-rose-300">+{r.bridgeInventoryUnits.toLocaleString()} units needed</p>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500 mt-2">
                  Units required to have fully absorbed this scenario's peak shortfall, per SKU. Dollar costing requires unit costs not yet wired into this run.
                </p>
              </div>
            )}

            <SafetyStockSummaryCard
              kpis={kpis}
              apiBase={API_BASE}
              hasRun={hasNarrativeRun}
              onNavigateToActions={() => setActiveTab("actions")}
              lanesData={parsedLanesData}
              locationMaterialsData={parsedLocationMaterialsData}
              demandData={parsedDemandData}
              bomData={parsedBomData}
              unitCostsData={parsedUnitCostsData}
            />

            <div className="rounded-xl border border-slate-800 bg-slate-950/45 p-4 mt-4">
              <p className="text-[11px] uppercase tracking-[0.18em] text-slate-400 mb-2">Why this matters</p>
              <p className="text-sm leading-6 text-slate-200">{narrativeWhyText}</p>
            </div>

            <div className={`rounded-xl border p-4 mt-4 ${isHealthy ? "border-emerald-700/40 bg-emerald-950/20" : "border-emerald-900/35 bg-emerald-950/20"}`}>
              <p className="text-[11px] uppercase tracking-[0.18em] text-emerald-300/90 mb-2">Recommended action</p>
              <ul className="space-y-2 text-sm text-slate-200">
                {isHealthy ? (
                  <><li>• Keep monitoring risk signals on your most concentrated sources and lanes.</li><li>• Check buffer coverage on the SKUs that built the largest backlog in this run.</li><li>• Run a disruption scenario on your most concentrated source to quantify latent exposure.</li></>
                ) : (
                  <><li>• Prioritize the constrained component path immediately.</li><li>• Protect customer-facing service before backlog accelerates.</li><li>• Expedite the limiting supply node to reduce recovery time.</li></>
                )}
              </ul>

              {(suggestedScenarios.length > 0 || scenariosLoading) && (
                <div className="rounded-xl border border-slate-700/50 bg-slate-950/40 p-4 mt-4">
                  <p className="text-[11px] uppercase tracking-[0.18em] text-lime-400/90 mb-3">🧪 Suggested Next Scenarios</p>
                  {scenariosLoading ? (
                    <p className="text-xs text-slate-400">Analyzing live feed data...</p>
                  ) : (
                    <div className="space-y-3">
                      {suggestedScenarios.map((s, idx) => (
                        <div key={idx} className="rounded-lg border border-slate-700/40 bg-slate-900/50 p-3">
                          <div className="flex items-start justify-between gap-2 mb-1">
                            <p className="text-xs font-semibold text-slate-100">{s.title}</p>
                            <span className="text-[10px] text-slate-400 whitespace-nowrap">Severity {Math.round(s.severity * 100)}%</span>
                          </div>
                          <p className="text-[11px] text-slate-300 mb-1">{s.description}</p>
                          <p className="text-[10px] text-lime-400/70 italic">{s.rationale}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
                      const res = await fetch(`${API_BASE}/api/report/generate`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                        body: JSON.stringify({
                          scenario: runName || "Supply Chain Disruption Scenario",
                          aiNarrative: aiNarrative || narrativeSummary,
                          kpis: { totalDemandUnits: scorecard?.total_demand_units ?? null, serviceLevelPct: execOnTimePct, peakBacklogUnits: execPeakBacklog, timeToRecoverDays: execTtrDays, timeToSurviveDays: (Number.isFinite(execTtsDays) ? execTtsDays : null), demandAtRiskUnits: execLateUnits, revenueExposure: (typeof scorecard?.revenue_at_risk === "number" ? scorecard.revenue_at_risk : null), worstWeeklyServicePct: execWorstWeeklyPct, falseConfidenceDays: execFalseConfidenceDays },
                          suggestedScenarios,
                          disruptionSignals: {
                            facilitiesImpacted: (Array.isArray(disruptionImpactData) ? new Set(disruptionImpactData.map(r => r.facility || r.Facility).filter(Boolean)).size : 0) || null,
                            highRiskSkuCount: (Array.isArray(runoutRiskData) ? new Set(runoutRiskData.filter(r => (r.risk_level || "").toLowerCase().includes("high")).map(r => r.sku || r.SKU)).size : 0) || null,
                            highRiskSkus: Array.isArray(runoutRiskData) ? [...new Set(classifyFacilitySkuRisk(runoutRiskData).filter(r => r.risk_level === "high").map(r => r.sku))].slice(0, 5) : [],
                            occurrenceCount: Array.isArray(disruptionImpactData) ? disruptionImpactData.length : 0,
                            revenueExposure: (typeof scorecard?.revenue_at_risk === "number" ? scorecard.revenue_at_risk : null),
                            severityMix: Array.isArray(runoutRiskData) ? runoutRiskData.reduce((acc, r) => { const l = (r.risk_level || "").toLowerCase(); if (l.includes("high")) acc.high = (acc.high || 0) + 1; else if (l.includes("med")) acc.medium = (acc.medium || 0) + 1; else if (l.includes("low")) acc.low = (acc.low || 0) + 1; return acc; }, {}) : {},
                          },
                          countermeasures: Array.isArray(countermeasuresData) ? countermeasuresData.slice(0, 5) : [],
                          generatedLocal: new Date().toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" }),
                          generatedDateLocal: new Date().toLocaleDateString("en-US", { dateStyle: "long" }),
                          revenueBasis: scorecard?.revenue_basis || "",
                          runMetadata: (() => {
                            // The run open on screen, not the newest one in history.
                            let loadedRunId = "";
                            for (const u of Object.values(outputUrls || {})) {
                              const m = typeof u === "string" ? u.match(/(\d{8}_\d{6}_[0-9a-f]{6,})/) : null;
                              if (m) { loadedRunId = m[1]; break; }
                            }
                            if (!loadedRunId) loadedRunId = viewedRunId || simulationHistory?.[0]?.run_id || "";
                            const loadedRun = (simulationHistory || []).find((r) => (r?.run_id || r?.runId) === loadedRunId) || null;
                            // Stored timestamps carry no time zone and are UTC; read them as UTC so they convert to local time.
                            const asUtc = (t) => {
                              if (!t) return null;
                              const str = String(t);
                              const d = /(Z|[+-]\d{2}:?\d{2})$/.test(str) ? new Date(str) : new Date(str.replace(" ", "T") + "Z");
                              return Number.isNaN(d.getTime()) ? null : d;
                            };
                            const ts = loadedRun?.timestamp || loadedRun?.created_at || "";
                            const idTime = loadedRunId ? `${loadedRunId.slice(0, 4)}-${loadedRunId.slice(4, 6)}-${loadedRunId.slice(6, 8)}T${loadedRunId.slice(9, 11)}:${loadedRunId.slice(11, 13)}:${loadedRunId.slice(13, 15)}` : "";
                            const when = asUtc(ts) || asUtc(idTime);
                            return {
                              runId: loadedRunId || simulationHistory?.[0]?.run_id || "",
                              timestamp: ts || idTime,
                              timestampLocal: when ? when.toLocaleString("en-US", { dateStyle: "short", timeStyle: "medium" }) : "",
                            };
                          })(),
                        })
                      });
                      if (!res.ok) throw new Error("Report generation failed");
                      const blob = await res.blob();
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url; a.download = `forc_report_${Date.now()}.pdf`; a.click();
                      URL.revokeObjectURL(url);
                    } catch (e) { console.error("❌ Report download failed:", e); alert("Report generation failed. Check console."); }
                  }}
                  className="px-4 py-2 rounded-lg text-xs font-semibold transition"
                  style={{ background: "linear-gradient(90deg, #9CF700, #22c55e)", color: "#020617" }}
                >
                  📄 Generate Executive Report
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );

  const renderIntelligence = () => (
    <div className="space-y-6" id="tour-disruption-signals">
      <DisruptionSignalsPanel
        disruptionImpactData={disruptionImpactData}
        runoutRiskData={runoutRiskData}
        executiveKpis={executiveKpisForPanels}
        hasNarrativeRun={hasNarrativeRun}
      />
      <div className="rounded-2xl p-5 shadow-xl border" style={{ background: "linear-gradient(170deg, rgba(18,23,30,0.98), rgba(12,15,20,0.98))", borderColor: "#1E2733" }}>
        <h2 className="text-sm font-semibold text-slate-50 mb-1">🕸️ Supplier Network Graph</h2>
        <p className="text-xs text-slate-300 mb-4">Facility-level supply chain topology derived from your BOM and locations data. Node color indicates risk level from the latest simulation run.</p>
        <SupplierNetworkGraph
          bomData={parsedBomData}
          locationsData={parsedLocationsData}
          locationMaterialsData={parsedLocationMaterialsData}
          lanesData={parsedLanesData}
          runoutRiskData={safeArray(runoutRiskData)}
          scenarioData={lastRunScenarioData || scenarioData}
          disruptionsData={parsedDisruptionsData}
          apiBase={API_BASE}
          kpis={kpis}
        />
      </div>
    </div>
  );

  const renderActions = () => (
    <>
    <OptimizeRun apiBase={API_BASE} outputUrls={outputUrls} simulationHistory={simulationHistory} hasRun={hasNarrativeRun} onResult={setPlanReady} />
    <details className="rounded-xl border border-slate-800 bg-slate-950/45 p-4 mb-4">
      <summary className="cursor-pointer text-sm font-semibold text-slate-100">Cost of waiting: when does acting stop working?</summary>
      <p className="text-xs text-slate-400 mt-2">This replays the scenario many times, so it takes a few minutes the first time and is saved afterwards. Run it ahead of a meeting.</p>
      <CostOfWaiting apiBase={API_BASE} outputUrls={outputUrls} simulationHistory={simulationHistory} hasRun={hasNarrativeRun} sharedLevers={clockLevers} setSharedLevers={setClockLevers} />
    </details>
    <MaterialRiskPanel
      onTimePct={verdictPct}
      runoutRiskData={runoutRiskData}
      countermeasuresData={countermeasuresData}
      executiveKpis={executiveKpisForPanels}
      kpis={kpis}
      apiBase={API_BASE}
      hasNarrativeRun={hasNarrativeRun}
      lanesData={parsedLanesData}
      locationMaterialsData={parsedLocationMaterialsData}
      demandData={parsedDemandData}
      bomData={parsedBomData}
      unitCostsData={parsedUnitCostsData}
      outputUrls={outputUrls}
      simulationHistory={simulationHistory}
      planReady={planReady}
    />
    </>
  );

  const renderAnalysis = () => (
    <div className="space-y-6 simulation-chart-container">
      <style>{`.simulation-chart-container .select__placeholder,.simulation-chart-container .select__single-value{color:#111827!important;opacity:1!important;font-weight:600!important}.simulation-chart-container canvas{color:#eafff4!important}`}</style>

      <div className="rounded-2xl p-5 shadow-xl border" style={{ background: "linear-gradient(160deg, rgba(18,23,30,0.98), rgba(12,15,20,0.98))", borderColor: "#1E2733" }}>
        <h2 className="text-sm font-semibold text-slate-50 mb-1">📈 Operational Performance Trends</h2>
        <p className="text-xs text-slate-300 mb-4">Explore how inventory, production, and service levels evolve across the network.</p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
          <div>
            <p className="text-xs text-white font-semibold mb-1">Product (SKU)</p>
            <Select isMulti options={multiSkuOptions} onChange={handleSkuChange} value={selectedSkuValue} className="text-sm select" classNamePrefix="select" styles={selectStyles} />
          </div>
          <div>
            <p className="text-xs text-white font-semibold mb-1">Performance Metric</p>
            <Select options={outputTypes} onChange={(opt) => setSelectedOutputType(opt?.value || "inventory")} value={outputTypes.find((o) => o.value === selectedOutputType)} className="text-sm select" classNamePrefix="select" styles={selectStyles} />
          </div>
          <div>
            <p className="text-xs text-white font-semibold mb-1">Facility</p>
            <div className="w-full bg-slate-950/60 border border-dashed border-slate-700 rounded-lg text-sm px-2 py-1 flex items-center justify-between gap-2">
              <span className={selectedFacility ? "text-slate-200" : "text-slate-500 italic"}>
                {selectedFacility || "All facilities"}
              </span>
              {selectedFacility && (
                <button type="button" onClick={() => handleFacilityClick(null)} className="text-[11px] text-slate-400 hover:text-slate-200 underline shrink-0">
                  Clear
                </button>
              )}
            </div>
            <p className="text-[10px] text-slate-500 mt-1">Set by clicking a facility on the Network Map, Impact Summary tab.</p>
          </div>
        </div>

        {selectedOutputType === "inventory" && isInventoryFlatline && (
          <div className="rounded-2xl border p-4 mb-6" style={{ background: "rgba(245,158,11,0.10)", borderColor: "rgba(245,158,11,0.30)" }}>
            <div className="flex items-start gap-3">
              <div className="text-2xl">⚠️</div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-amber-300 mb-1">Zero Buffer Exposure</p>
                <p className="text-sm text-slate-100 leading-relaxed">Inventory is flat at zero across the selected period. The network is operating with no visible buffer.</p>
              </div>
            </div>
          </div>
        )}

        <div className="relative h-80 bg-slate-950/60 border border-slate-800 rounded-xl p-4">
          {overlayLoading && <div className="text-xs text-slate-300 mb-2">Building overlay chart…</div>}
          {overlayError && <div className="text-xs text-red-400 mb-2">{overlayError}</div>}
          {(overlayChartData?.datasets?.length > 0 || derivedChartData?.datasets?.length > 0) ? (
            <Line data={overlayChartData?.datasets?.length ? overlayChartData : derivedChartData} options={chartOptions} />
          ) : (
            <div className="flex flex-col items-center justify-center py-10 gap-2">
              <span className="text-3xl">📊</span>
              <p className="text-slate-400 text-sm font-semibold">No data to display</p>
              <p className="text-slate-500 text-xs">
                {!selectedFacility && selectedOutputType === "occurrence"
                  ? "No customer shortages in this run: every order was met in full and on time."
                  : selectedFacility && selectedOutputType === "occurrence"
                  ? `No shortages at ${selectedFacility}. Customer shortages are recorded at the customer sites: pick one, or clear the facility.`
                  : selectedFacility
                  ? `Nothing for this metric at ${selectedFacility} with these products. Clear the facility or pick other products.`
                  : "Select a product and facility, then run a simulation to populate this chart."}
              </p>
            </div>
          )}
        </div>
        <p className="text-[11px] text-slate-500 mt-2">
          {{
            inventory: "Units on hand at the end of each day, by part.",
            production: "Units produced each day, by product.",
            flow: "Units shipped each day, by part: supplier to plant, plant to customer site, and on to customers. With a facility picked, what leaves that facility.",
            occurrence: "Customer demand not met on the day, in units, by product. Zero until the first shortage.",
          }[selectedOutputType] || ""}
        </p>
      </div>

      <div className="rounded-2xl p-5 shadow-xl border" style={{ background: "linear-gradient(160deg, rgba(18,23,30,0.98), rgba(12,15,20,0.98))", borderColor: "#1E2733" }}>
        <h2 className="text-sm font-semibold text-slate-50 mb-4">🔀 Compare Simulation Runs</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
          <div>
            <p className="text-[11px] text-slate-300 mb-1">Baseline Run (Left)</p>
            <Select options={(Array.isArray(simulationHistory) ? simulationHistory : []).map((s, idx) => ({ value: idx, label: formatRunLabel(s, idx) }))} onChange={(opt) => setBaselineRunIndex(opt?.value ?? null)} className="text-sm select" classNamePrefix="select" styles={selectStyles} />
          </div>
          <div>
            <p className="text-[11px] text-slate-300 mb-1">Comparison Run (Right)</p>
            <Select options={(Array.isArray(simulationHistory) ? simulationHistory : []).map((s, idx) => ({ value: idx, label: formatRunLabel(s, idx) }))} onChange={(opt) => setCompareRunIndex(opt?.value ?? null)} className="text-sm select" classNamePrefix="select" styles={selectStyles} />
          </div>
        </div>
        {!overlayChartData && (
          <div className="flex items-start gap-2 bg-slate-800/50 border border-slate-700/50 rounded-lg px-3 py-2 mb-4">
            <span className="text-lg">💡</span>
            <p className="text-[11px] text-slate-400 leading-relaxed">Select any two simulation runs above to generate a side-by-side overlay comparison.</p>
          </div>
        )}
        <div id="tour-scenario-comparison">
          <ScenarioComparison
            runA={baselineRunIndex !== null ? simulationHistory[baselineRunIndex] : null}
            runB={compareRunIndex !== null ? simulationHistory[compareRunIndex] : null}
          />
        </div>
      </div>
    </div>
  );

  const renderLayered = () => (
    <div className="space-y-4">
      <ScenarioLayers
        files={files}
        apiBase={API_BASE}
        onLoadNetwork={() => loadNetwork({ keepScenario: true, noRun: true })}
        onRunCombined={(scen) => {
          setScenarioData(scen);
          try {
            localStorage.setItem("currentScenarioName", scen.name);
            const st = scen.stack || {};
            localStorage.setItem("forc_last_layered", JSON.stringify({ name: scen.name, text: st.verdict?.text || "", best: st.response?.text || "", at: Date.now() }));
          } catch { /* storage unavailable */ }
          stayOnLayeredRef.current = true;
          handleRunSimulationWithScenario(scen, scen.name);
        }}
      />
    </div>
  );

  const renderWarRoom = () => (
    <div className="space-y-6">
      <div className="rounded-2xl p-5 border" style={{ background: "linear-gradient(140deg, rgba(18,23,30,0.98), rgba(12,15,20,0.98))", borderColor: "#1E2733" }}>
        <h2 className="text-sm font-semibold text-slate-50 mb-2">🧪 Scenario Builder</h2>
        <p className="text-xs text-slate-300 mb-4">Configure demand shocks, disruption injections, and inventory policies, then apply them to the next simulation run.</p>

        {scenarioData?.name && (
          <div className="mb-3 px-3 py-2 rounded-md text-xs font-semibold" style={{ backgroundColor: "rgba(156, 247, 0, 0.08)", border: "1px solid #9CF700", color: "#9CF700" }}>
            🧪 Active Scenario: {scenarioData.name}
          </div>
        )}
        {scenarioData?.name && (
          <button onClick={() => clearActiveScenario()} className="mb-3 text-[11px] text-slate-300 hover:text-slate-100 underline">
            🔄 Clear Active Scenario
          </button>
        )}

        <div id="tour-scenario-builder" className="bg-slate-900 border border-slate-700 rounded-xl p-5">
          <div className="mb-5">
            <h2 className="text-xl font-bold text-white">🎯 War Game the Scenario</h2>
            <p className="text-sm text-slate-400 mt-1">Apply disruptions, demand shocks, and policy changes to stress test your network.</p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">
            {[
              { label: "Service Level", value: typeof kpis?.onTimeFulfillment === 'number' ? `${kpis.onTimeFulfillment.toFixed(1)}%` : '-', color: "text-green-400" },
              { label: "Demand at Risk", value: formatNumber(kpis?.demandAtRiskUnits ?? kpis?.occurrenceUnfulfilledUnits ?? kpis?.unitsAtRisk ?? kpis?.peakBacklogUnits ?? 0, { zeroIsDash: true }), color: "text-yellow-400" },
              { label: "Revenue Exposure", value: typeof scorecard?.revenue_at_risk === "number" ? formatCurrencyCompact(scorecard.revenue_at_risk, { zeroIsDash: false }) : "n/a", color: "text-red-400" },
              { label: "Peak Backlog", value: formatNumber(kpis?.peakBacklog ?? 0, { zeroIsDash: true }), color: "text-orange-400" },
              { label: "Time to Recover", value: `${kpis?.timeToRecoverDays ?? '-'}d`, color: "text-blue-400" },
              { label: "Time to Survive", value: `${kpis?.timeToSurviveDays ?? kpis?.ttsDays ?? '-'}d`, color: "text-purple-400" },
              { label: "Status", value: (() => {
                  const curOnTime = Number(kpis?.onTimeFulfillment ?? 100);
                  const curBacklogVal = Number(kpis?.peakBacklogUnits ?? kpis?.peakBacklog ?? 0);
                  if (curOnTime < 99.5 || curBacklogVal > 0) return "Under Stress";
                  return scenarioData?.name ? "Scenario Active" : "Baseline";
                })(), color: "text-slate-300" },
            ].map((item) => (
              <div key={item.label} className="bg-slate-800/70 border border-slate-700 rounded-lg p-3 text-center">
                <p className="text-xs text-slate-400">{item.label}</p>
                <p className={`text-sm font-semibold ${item.color}`}>{item.value}</p>
              </div>
            ))}
          </div>

          <div className="bg-slate-800/30 border border-slate-700/60 rounded-lg p-3 mb-6">
            <p className="text-xs text-slate-500 uppercase tracking-wide mb-2">Run Context</p>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
              {[
                { label: "Simulation Start", value: (runKpis?.simulationStartDate ?? kpis?.simulationStartDate) ?? "-" },
                { label: "Horizon", value: (runKpis?.horizonWeeks ?? kpis?.horizonWeeks) ? `${runKpis?.horizonWeeks ?? kpis?.horizonWeeks}w` : "-" },
                { label: "Disruption Start", value: (runKpis?.disruptionStartDate ?? kpis?.disruptionStartDate) ?? "-" },
                { label: "First Service Impact", value: (runKpis?.firstServiceImpactDate ?? kpis?.firstServiceImpactDate) ?? "-" },
                { label: "Simulation End", value: (runKpis?.simulationEndDate ?? kpis?.simulationEndDate) ?? "-" },
              ].map((item) => (
                <div key={item.label}>
                  <p className="text-[10px] text-slate-500">{item.label}</p>
                  <p className="text-xs font-medium text-slate-300">{item.value}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-slate-800/50 border border-slate-700 rounded-lg p-4 mb-6">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs text-slate-400">Before vs After (Scenario Impact)</p>
              <select
                className="text-xs bg-slate-700 border border-slate-600 text-slate-200 rounded px-2 py-1 focus:outline-none focus:border-lime-400"
                onChange={(e) => setBaselineRunIndex(e.target.value !== "" ? Number(e.target.value) : null)}
                defaultValue=""
              >
                <option value="">Select baseline run...</option>
                {(Array.isArray(simulationHistory) ? simulationHistory : []).map((s, idx) => (
                  <option key={idx} value={idx}>{formatRunLabel(s, idx)}</option>
                ))}
              </select>
            </div>
            {(() => {
              const baselineIdx = baselineRunIndex;
              const baselineRun = (baselineIdx !== null && baselineIdx !== undefined) ? simulationHistory?.[baselineIdx] : null;
              const baseKpis = baselineRun?.kpis || baselineRun?.raw?.kpis || {};
              const hasBaseline = Object.keys(baseKpis).length > 0;
              const baseSvc = (() => { const raw = baseKpis?.onTimeFulfillment ?? baseKpis?.serviceLevelPct ?? 0; const n = typeof raw === "string" ? parseFloat(raw.replace(/[^0-9.]/g, "")) : Number(raw); return Number.isFinite(n) ? n : 0; })();
              const curSvc = Number(kpis?.onTimeFulfillment ?? 0);
              const svcDelta = curSvc - baseSvc;
              const baseRev = Number(baselineRun?.scorecard?.revenue_at_risk ?? baselineRun?.raw?.scorecard?.revenue_at_risk ?? baseKpis?.revenueExposure ?? 0); const curRev = Number(typeof scorecard?.revenue_at_risk === "number" ? scorecard.revenue_at_risk : (kpis?.revenueExposure ?? 0)); const revDelta = curRev - baseRev;
              const baseTtr = Number(baseKpis?.ttrDays ?? baseKpis?.timeToRecoverDays ?? 0); const curTtr = Number(kpis?.ttrDays ?? kpis?.timeToRecoverDays ?? 0); const ttrDelta = curTtr - baseTtr;
              const curBacklog = Number(kpis?.peakBacklogUnits ?? kpis?.peakBacklog ?? 0); const baseBacklog = Number(baseKpis?.peakBacklogUnits ?? 0); const backlogDelta = curBacklog - baseBacklog;
              const curRisk = Number(kpis?.demandAtRiskUnits ?? kpis?.occurrenceUnfulfilledUnits ?? kpis?.peakBacklogUnits ?? 0); const baseRisk = Number(baseKpis?.demandAtRiskUnits ?? baseKpis?.occurrenceUnfulfilledUnits ?? baseKpis?.peakBacklogUnits ?? 0); const riskDelta = curRisk - baseRisk;
              const deltaColor = (val, lowerIsBetter = false) => { if (val === 0) return "text-slate-400"; return (lowerIsBetter ? val > 0 : val < 0) ? "text-red-400" : "text-emerald-400"; };
              const deltaSign = (val) => Number(val) > 0 ? `+${val}` : `${val}`;
              const impactLabel = !hasBaseline ? "Select baseline" : svcDelta < -10 ? "High Impact" : svcDelta < -3 ? "Moderate Impact" : svcDelta < 0 ? "Low Impact" : "No Impact";
              const impactColor = !hasBaseline ? "text-yellow-400" : svcDelta < -10 ? "text-red-400" : svcDelta < -3 ? "text-amber-400" : svcDelta < 0 ? "text-yellow-400" : "text-emerald-400";
              return (
                <>
                  {!hasBaseline && (
                    <p className="text-[11px] text-slate-500 italic mb-2">Select a baseline run above to see deltas for each metric.</p>
                  )}
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 text-center">
                    {[
                      { label: "Service", cur: curSvc > 0 ? `${curSvc.toFixed(1)}%` : '-', delta: hasBaseline ? `${deltaSign(svcDelta.toFixed(1))}%` : null, deltaClass: deltaColor(svcDelta) },
                      { label: "Risk", cur: curRisk > 0 ? formatNumber(curRisk) : '-', delta: hasBaseline ? deltaSign(Math.round(riskDelta)) + " units" : null, deltaClass: deltaColor(riskDelta, true) },
                      { label: "Revenue", cur: formatCurrencyCompact(curRev), delta: hasBaseline ? (revDelta >= 0 ? `+${formatCurrencyCompact(revDelta)}` : formatCurrencyCompact(revDelta)) : null, deltaClass: deltaColor(revDelta, true) },
                      { label: "Backlog", cur: curBacklog > 0 ? formatNumber(curBacklog) : '-', delta: hasBaseline ? deltaSign(Math.round(backlogDelta)) + " units" : null, deltaClass: deltaColor(backlogDelta, true) },
                      { label: "Time to Recover", cur: curTtr > 0 ? `${curTtr}d` : '-', delta: hasBaseline ? deltaSign(ttrDelta) + "d" : null, deltaClass: deltaColor(ttrDelta, true) },
                      { label: "Impact", cur: impactLabel, delta: null, deltaClass: impactColor, curClass: impactColor },
                    ].map((item) => (
                      <div key={item.label}>
                        <p className="text-[10px] text-slate-400">{item.label}</p>
                        <p className={`text-sm font-semibold text-slate-200 ${item.curClass || ""}`}>{item.cur}</p>
                        {item.delta !== null && <p className={`text-xs font-semibold ${item.deltaClass}`}>{item.delta}</p>}
                      </div>
                    ))}
                  </div>
                </>
              );
            })()}
          </div>


          <div className="mb-3">
            <label htmlFor="builder-run-name" className="text-xs text-slate-400 mb-1 block">Name this run (used by Apply &amp; Run)</label>
            <input id="builder-run-name" type="text" value={runName} onChange={(e) => setRunName(e.target.value)} onFocus={(e) => { if (runName && runName === autoRunNameRef.current) e.target.select(); }} placeholder="e.g. FAB Taiwan down 60 days"
              className="w-full px-3 py-2 rounded-lg text-sm bg-slate-800 border border-slate-600 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-lime-400" />
          </div>
          <ScenarioBuilder
            scenarioData={scenarioData}
            setScenarioData={setScenarioData}
            onRun={() => { const nm = effectiveRunName(); if (nm !== runName) setRunName(nm); handleRunSimulationWithScenario(null, nm); }}
            onRunReplay={(label) => loadNetwork({ keepScenario: true, label })}
            locationsFile={files.locations}
            apiBase={API_BASE}
          />
        </div>

        <div className="mt-3">
          {scenarioData?.name ? (
            <div className="px-3 py-2 rounded-md text-xs font-semibold" style={{ backgroundColor: "rgba(156, 247, 0, 0.10)", border: "1px solid #9CF700", color: "#9CF700" }}>✅ Scenario ready for next simulation run</div>
          ) : (
            <div className="text-[11px] text-slate-400">No active scenario applied.</div>
          )}
        </div>

        <div className="mt-4">
          <p className="text-xs text-slate-400 mb-1">Load a saved scenario into the builder <span className="text-slate-500">(save new ones with Save to library above)</span></p>
          <div className="flex flex-wrap gap-2 items-center text-xs">
          <select value={selectedScenarioId || ""} onChange={(e) => setSelectedScenarioId(e.target.value)} className="px-2 py-1 rounded-md bg-slate-900 border border-slate-700 text-slate-200">
            <option value="">Saved...</option>
            {(savedScenarios || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button
            type="button"
            onClick={async () => {
              try {
                if (!selectedScenarioId) { alert("Select a scenario first."); return; }
                const res = await loadScenario(selectedScenarioId);
                const raw = res?.data || {};
                let loaded = raw;
                if (raw?.data && typeof raw.data === "string") { try { loaded = JSON.parse(raw.data); } catch { loaded = raw; } }
                setScenarioJson(loaded); setScenarioData(loaded);
              } catch (err) { alert(`Load failed. ${err?.response?.data?.message || err?.message || ""}`); }
            }}
            className="px-3 py-1.5 rounded-md font-semibold bg-blue-500 hover:bg-blue-400 text-slate-900"
          >📥 Load</button>
          </div>
        </div>
      </div>

      <div className="rounded-2xl p-5 shadow-xl border" style={{ background: "linear-gradient(170deg, rgba(18,23,30,0.98), rgba(12,15,20,0.98))", borderColor: "#1E2733" }}>
        <h2 className="text-sm font-semibold text-slate-50 mb-1">🗂 Simulation History</h2>
        <p className="text-xs text-slate-300 mb-4">Reload previous simulation output files and compare scenarios.</p>
        {(!Array.isArray(simulationHistory) || simulationHistory.length === 0) ? (
          <p className="text-xs text-slate-300">No past simulations yet.</p>
        ) : (
          <div className="space-y-3">
            {pagedSimulationHistory.map((sim, idx) => {
              const globalIdx = (historyPage - 1) * runsPerPage + idx;
              const runKpis = sim?.kpis || sim?.raw?.kpis || {};
              const svcLevel = Number(runKpis?.onTimeFulfillment ?? runKpis?.serviceLevelPct ?? 0);
              const ttr = Number(runKpis?.ttrDays ?? runKpis?.timeToRecoverDays ?? 0);
              return <RunCard key={globalIdx} sim={sim} globalIdx={globalIdx} svcLevel={svcLevel} ttr={ttr} onReloadRun={onReloadRun} formatRunLabel={formatRunLabel} />;
            })}
            <div className="flex items-center justify-between pt-2">
              <button type="button" onClick={() => setHistoryPage((p) => Math.max(1, p - 1))} disabled={historyPage === 1} className="px-3 py-1.5 rounded-lg text-xs font-semibold border transition" style={{ borderColor: historyPage === 1 ? "rgba(71,85,105,0.35)" : "#2A3542", color: historyPage === 1 ? "#64748b" : "#E2E8F0", backgroundColor: "rgba(2,6,23,0.45)", cursor: historyPage === 1 ? "not-allowed" : "pointer" }}>← Previous</button>
              <p className="text-xs text-slate-400">Page {historyPage} of {totalHistoryPages}</p>
              <button type="button" onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))} disabled={historyPage === totalHistoryPages} className="px-3 py-1.5 rounded-lg text-xs font-semibold border transition" style={{ borderColor: historyPage === totalHistoryPages ? "rgba(71,85,105,0.35)" : "#2A3542", color: historyPage === totalHistoryPages ? "#64748b" : "#E2E8F0", backgroundColor: "rgba(2,6,23,0.45)", cursor: historyPage === totalHistoryPages ? "not-allowed" : "pointer" }}>Next →</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/health/deep`);
        const body = await res.json().catch(() => null);
        if (cancelled || !body?.checks) return;
        setHealthIssues(Object.values(body.checks).filter((c) => !c.ok).map((c) => c.message));
      } catch {
        if (!cancelled) setHealthIssues(["Cannot reach the backend. Start it and refresh."]);
      }
    })();
    return () => { cancelled = true; };
  }, [API_BASE]);

  useEffect(() => {
    // False-confidence days and the run dates are computed by the backend and stored with the run.
    // They can arrive after the dashboard first renders, so fetch them for the current run directly.
    setRunKpis(null);
    setScorecard(null);
    // A loaded run's files are enough to fetch its scorecard. Waiting for hasNarrativeRun was circular: a run whose
    // saved KPIs are all zero only counts as open once the scorecard is in (Dec 20, 2026 UI pass, Simulate opening blank).
    if (!outputUrls || !Object.keys(outputUrls).length) return;
    let cancelled = false;
    const urls = Object.values(outputUrls || {});
    let runId = null;
    for (const u of urls) { const m = typeof u === "string" ? u.match(/(\d{8}_\d{6}_[0-9a-f]{6,})/) : null; if (m) { runId = m[1]; break; } }
    // Masked accounts get coded file links with no run id in them: use the run open on screen, else the newest run.
    if (!runId) runId = viewedRunId || simulationHistory?.[0]?.run_id || simulationHistory?.[0]?.runId || null;
    (async () => {
      if (!runId) { if (!cancelled) setScorecard({ ok: false, reason: "Open a completed run to see its scorecard." }); return; }
      for (let i = 0; i < 4 && !cancelled; i++) {
        try {
          const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
          const res = await fetch(`${API_BASE}/api/run-kpis/${runId}`, { headers: { Authorization: `Bearer ${token}` } });
          const body = await res.json().catch(() => ({}));
          const k = body?.kpis;
          if (res.ok && body?.scorecard && !cancelled) setScorecard(body.scorecard);
          if (res.ok && k && (k.falseConfidenceDays !== undefined || k.disruptionStartDate)) { if (!cancelled) { setRunKpis(k); if (!body?.scorecard) setScorecard({ ok: false, reason: "The backend is running an older version without the scorecard. Restart it and run again." }); } return; }
        } catch { /* try again */ }
        await new Promise((r) => setTimeout(r, 3000));
      }
      if (!cancelled) setScorecard((prev) => prev || { ok: false, reason: "The scorecard could not be loaded. Restart the backend so it has the latest version, then run again." });
    })();
    return () => { cancelled = true; };
    // Not keyed on hasNarrativeRun: the scorecard itself makes that true, and re-running here clears the scorecard.
  }, [simulationStatus, outputUrls, API_BASE, viewedRunId, simulationHistory?.[0]?.run_id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadSample = async (opts = {}) => {
    setSampleLoading(true);
    setSampleError("");
    handleFileChange("extraReceipts", null);
    setStartInfo(null);
    setNetworkNotes(null);
    try {
      if (!opts.keepScenario) clearActiveScenario();
      const names = { demand: "demand", disruptions: "disruptions", locations: "locations", processes: "processes", bom: "bom", locationMaterials: "location_materials", lanes: "lanes" };
      // The default sample is built on the server from the same network the Control Tower sample loads, so both give
      // the same numbers. The files in /sample-network stay as a fallback and for other editions.
      let fromServer = false;
      if (!opts.dir) {
        try {
          const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
          const r = await fetch(`${API_BASE}/api/network-snapshot/sample-sim-inputs`, { headers: { Authorization: `Bearer ${token}` } });
          const b = r.ok ? await r.json() : null;
          if (b?.status === "ok" && b.files) {
            for (const [key, file] of Object.entries(names)) {
              if (typeof b.files[file] !== "string") throw new Error(file);
              handleFileChange(key, new File([b.files[file]], `${file}.csv`, { type: "text/csv" }));
            }
            handleFileChange("unitPrices", typeof b.files.unit_prices === "string" ? new File([b.files.unit_prices], "unit_prices.csv", { type: "text/csv" }) : null);
            fromServer = true;
          }
        } catch { fromServer = false; }
      }
      for (const [key, file] of Object.entries(fromServer ? {} : names)) {
        const res = await fetch(`/sample-network/${typeof opts.dir === "string" && opts.dir ? opts.dir + "/" : ""}${file}.csv`);
        if (!res.ok) throw new Error(file);
        const blob = await res.blob();
        handleFileChange(key, new File([blob], `${file}.csv`, { type: "text/csv" }));
      }
      if (!fromServer) try {
        const pr = await fetch(`/sample-network/${typeof opts.dir === "string" && opts.dir ? opts.dir + "/" : ""}unit_prices.csv`);
        const ptxt = pr.ok ? await pr.text() : "";
        handleFileChange("unitPrices", ptxt && !ptxt.trim().startsWith("<") ? new File([ptxt], "unit_prices.csv", { type: "text/csv" }) : null);
      } catch (e) { handleFileChange("unitPrices", null); }
      autoLoadedRef.current = true;
      const sampleLabel = opts.label || "Sample: Taiwan fab disruption";
      setRunName(sampleLabel);
      autoRunNameRef.current = "";
      setPendingSampleLabel(sampleLabel);
      setPendingSample(true);
    } catch (e) {
      setSampleError("Could not load the sample data. Upload your own files instead.");
    } finally {
      setSampleLoading(false);
    }
  };

  // Build the simulator inputs from the network loaded in Control Tower and run it.
  // Returns "ok", "none" (no network loaded) or "blocked" (a message is shown).
  const loadNetwork = async (opts = {}) => {
    setSampleLoading(true);
    setSampleError("");
    try {
      const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
      const useState_ = opts.startState ?? startStateOn;
      const horizon = opts.horizon ?? runLength;
      const res = await fetch(`${API_BASE}/api/network-snapshot/sim-inputs?start_state=${useState_ ? 1 : 0}&horizon_days=${horizon}`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 404) return "none";
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.status !== "ok") {
        const errs = Array.isArray(body.errors) && body.errors.length ? body.errors : ["Could not build the simulation from your network."];
        setSampleError(errs.join(" "));
        return "blocked";
      }
      if (!opts.keepScenario) clearActiveScenario();
      const names = { demand: "demand", disruptions: "disruptions", locations: "locations", processes: "processes", bom: "bom", locationMaterials: "location_materials", lanes: "lanes" };
      for (const [key, file] of Object.entries(names)) {
        const text = body.files?.[file === "location_materials" ? "location_materials" : file];
        if (typeof text !== "string") throw new Error(file);
        handleFileChange(key, new File([text], `${file}.csv`, { type: "text/csv" }));
      }
      handleFileChange("unitPrices", typeof body.files?.unit_prices === "string" ? new File([body.files.unit_prices], "unit_prices.csv", { type: "text/csv" }) : null);
      handleFileChange("extraReceipts", typeof body.files?.extra_receipts === "string" ? new File([body.files.extra_receipts], "extra_receipts.csv", { type: "text/csv" }) : null);
      setStartInfo({ on: !!useState_, ...(body.summary?.start_state || {}) });
      setNetworkNotes({ distributor: body.summary?.distributor || null, warnings: Array.isArray(body.warnings) ? body.warnings : [] });
      autoLoadedRef.current = true;
      setNetLoaded(true);
      if (body.summary && body.summary.facilities != null) {
        const sz = { facilities: Number(body.summary.facilities) || 0, skus: Number(body.summary.skus) || 0 };
        setNetSize(sz);
        try { sessionStorage.setItem("forc_sim_net_size", JSON.stringify(sz)); } catch { /* storage unavailable */ }
      }
      let fileRows;
      try { fileRows = typeof body.files?.disruptions === "string" ? (Papa.parse(body.files.disruptions.replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: true, transformHeader: (h) => h.replace(/^\uFEFF/, "").trim() }).data || []) : undefined; } catch { fileRows = undefined; }
      const label = opts.label || baselineLabel_(fileRows);
      setRunName(label);
      autoRunNameRef.current = opts.label ? "" : label;
      if (!opts.noRun) {
        setPendingSampleLabel(label);
        setPendingSample(true);
      }
      if (Array.isArray(body.warnings) && body.warnings.length) setSampleError(body.warnings.join(" "));
      return "ok";
    } catch (e) {
      setSampleError("Could not build the simulation from your network.");
      return "blocked";
    } finally {
      setSampleLoading(false);
    }
  };

  // The Simulate page runs the network loaded in the Control Tower by default: with no inputs here, load it (without
  // running it), unless the sample or a launched scenario is about to fill them.
  const netLoadTriedRef = useRef(false);
  useEffect(() => {
    if (netLoadTriedRef.current || files?.demand) return;
    try { if (["forc_run_sample", "forc_exposure_sim"].some((k) => localStorage.getItem(k))) return; } catch { /* storage unavailable */ }
    netLoadTriedRef.current = true;
    loadNetwork({ keepScenario: true, noRun: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files?.demand]);

  useEffect(() => {
    if (pendingSample && isSimulationReady && !isRunning) {
      setPendingSample(false);
      handleRunSimulationWithScenario(null, pendingSampleLabel);
    }
  }, [pendingSample, isSimulationReady, isRunning]);

  useEffect(() => {
    const go = () => {
      let dir = "", label = "";
      try {
        localStorage.removeItem("forc_run_sample");
        dir = localStorage.getItem("forc_sample_dir") || "";
        label = localStorage.getItem("forc_sample_label") || "";
        localStorage.removeItem("forc_sample_dir");
        localStorage.removeItem("forc_sample_label");
      } catch {}
      loadSample(dir ? { dir, label: label || undefined } : {});
    };
    const goExposure = () => {
      let label = "";
      try { localStorage.removeItem("forc_exposure_sim"); label = localStorage.getItem("currentScenarioName") || ""; } catch {}
      // Only auto-run on the built-in sample network when the user has not loaded their own files.
      if (!filesRefSim.current?.demand || autoLoadedRef.current) {
        loadNetwork({ keepScenario: true, label: label || "Exposure scenario" }).then((r) => {
          if (r === "none") loadSample({ keepScenario: true, label: label || "Exposure scenario" });
        });
      }
    };
    try { if (localStorage.getItem("forc_exposure_sim") === "1") goExposure(); } catch {}
    window.addEventListener("forc-exposure-sim", goExposure);
    try { if (localStorage.getItem("forc_run_sample") === "1") go(); } catch {}
    window.addEventListener("forc-run-sample", go);
    return () => { window.removeEventListener("forc-run-sample", go); window.removeEventListener("forc-exposure-sim", goExposure); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderVerdict = () => {
    // Same dates as the decision clock and the Dashboard card, so all three agree.
    const d0 = scorecard?.disruption_start ?? runKpis?.disruptionStartDate ?? kpis?.disruptionStartDate;
    // compared_to_copy: the server ran this network without the scenario, so first_shortage_date is the first shortage the
    // scenario adds (null when it adds none) and baseline_shortage is what the network already has.
    const vsCopy = !!scorecard?.compared_to_copy;
    const d1 = vsCopy ? scorecard?.first_shortage_date : (scorecard?.first_shortage_date ?? runKpis?.firstServiceImpactDate ?? kpis?.firstServiceImpactDate);
    const baseShort = vsCopy ? scorecard?.baseline_shortage : null;
    const brokerAdded = vsCopy ? scorecard?.distributor?.vs_copy?.added_spend : null;
    const fcLoaded = runKpis != null || (kpis?.disruptionStartDate != null && kpis?.falseConfidenceDays !== undefined);
    const fcDays = Number(runKpis?.falseConfidenceDays ?? execFalseConfidenceDays ?? 0);
    const worstPct = Number(runKpis?.worstWeeklyServicePct ?? execWorstWeeklyPct ?? 0);
    const lag = d0 && d1 ? Math.round((new Date(`${d1}T00:00:00`) - new Date(`${d0}T00:00:00`)) / 86400000) : null;
    const fmt = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const hidden = lag !== null && lag > 7;
    // A run with no disruption that still buys from the broker is not simply healthy: say what holding service costs.
    const dist = scorecard?.distributor;
    const brokerOnly = !d0 && dist?.broker_units > 0;
    // The inputs fell back to an assumed pipeline (PO file out of date or empty): the result may be rosier than the
    // network really is, so the Verdict says so instead of a plain "holds" (Dec 19, 2026 UI pass).
    const assumedPipeline = !!(startInfo && startInfo.on && (startInfo.stale || !startInfo.used));
    const headline = isHealthy && brokerOnly
      ? "Service holds, but only with broker buys."
      : isHealthy && (scorecard ? !scorecard.disruption_start : !d0)
      ? (assumedPipeline ? "Your network holds, but on an assumed pipeline: your PO file is out of date." : "Your network holds as planned.")
      : isHealthy
      ? "Service holds through this scenario."
      : vsCopy && !d1
        ? "This scenario adds no customer shortage to what your network already has."
      : vsCopy && !d0 && d1
        ? `This scenario adds a customer shortage from ${fmt(d1)}.`   // a lead-time scenario has no disruption dates (Jan 1, 2027)
      : !d0 && d1
        ? `Your network runs short on ${fmt(d1)} without any disruption.`
      : hidden
        ? `The disruption starts ${fmt(d0)}, but customers do not feel it until ${fmt(d1)}.`
        : "This scenario puts customer service at risk.";
    const sub = isHealthy
      ? `${Math.round(verdictPct)}% of demand ships on time.`
      : `${hidden ? `That is ${lag} days of looking fine while exposure builds. ` : ""}${d0 ? "Over the scenario" : "Over the run"}, ${Math.round(verdictPct)}% of demand ships on time (on the day it is due).`;
    const revText = !isHealthy && execRevenueExposure > 0 ? ` About ${execRevenueExposure >= 1e6 ? `$${(execRevenueExposure / 1e6).toFixed(1)}M` : execRevenueExposure >= 1e3 ? `$${Math.round(execRevenueExposure / 1e3)}k` : `$${Math.round(execRevenueExposure)}`} of revenue is at risk.` : "";
    const fmtNumber = (v) => Number(v || 0).toLocaleString("en-US");
    const money = (v) => (Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
    const baseText = baseShort ? ` Without the disruption your network already runs short on ${fmt(baseShort.date)} (${baseShort.sku} at ${baseShort.facility}); that is not counted against this scenario.` : "";
    const brokerText = brokerAdded > 0 ? ` The disruption adds ${money(brokerAdded)} in broker buys.`
      : brokerOnly ? ` To get there the broker market supplies ${fmtNumber(dist.broker_units)} units for ${money(dist.broker_spend)} (${money(dist.broker_premium)} above normal cost), on ${dist.broker_parts?.length || 0} part(s).` : "";
    const pipeText = assumedPipeline ? (startInfo.stale
      ? " Most open PO lines are a month or more past their promise, so this run assumes a normal pipeline instead of your open POs; real cover may be thinner. Upload a current PO file and run again."
      : " Your file has no open POs, so this run assumes a normal pipeline; real cover may be thinner.") : "";
    const subFull = sub + revText + brokerText + baseText + pipeText;
    // Today and this run answer different questions; say so when the account has Today (Dec 26, 2026). Shown on screen,
    // not added to exports.
    const todayNote = (() => {
      let g = null;
      try { g = JSON.parse(sessionStorage.getItem("forc_today_glance") || "null"); } catch { g = null; }
      if (!g || !g.decisions || !scorecard?.ok || d0 || scorecard?.compared_to_copy) return "";   // baselines only: a scenario run has its own comparison
      if (d1 && g.first_short && String(d1).slice(0, 10) < String(g.first_short).slice(0, 10)) return "";   // the run is earlier: nothing to explain
      const usd = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
      const rv = g.likely > 0 ? ` and ${usd(g.likely)} likely at risk` : g.max > 0 ? ` and up to ${usd(g.max)} at risk` : "";
      // Dec 31, 2026: both start from the same supply picture (open POs, then releases after the lead time), so the
      // difference is only what each measures.
      // Jan 1, 2027: the main gap is the lead-time stretch Today prices for tightening chains, which a baseline leaves out.
      return `Why this differs from Today: Today shows plants short${g.first_short ? ` from ${fmt(g.first_short)}` : ""}${rv}, ` +
        `and its dollars assume component lead times stretch as the chains tighten. This baseline has no stretch: only the gap before ` +
        `releases land. Both start from the same stock, open POs and releases and catch up at the quoted lead; this run dates when ` +
        `customers feel it, a few days later, and counts only customer shipments missed on their due day.`;
    })();
    const clock = computeClock(clockLevers, clockDate(scorecard?.first_shortage_date, scorecard?.plant_need_by, scorecard?.disruption_start), scorecard?.disruption_start);
    // Exports are titled with the run on screen, not the Run name box, which holds the name for the NEXT run: a layered
    // run printed as "Baseline Dec 21" because that was in the box (Dec 21, 2026, item 60).
    const shownRun = (simulationHistory || []).find((r) => (r?.run_id || r?.runId) === viewedRunId) || simulationHistory?.[0];
    const shownRunName = shownRun?.name || shownRun?.run_name || shownRun?.scenario_name || runName || "";
    const exportName = (shownRunName || "scenario").replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "scenario";
    const onCsv = () => downloadText(`forc_${exportName}_summary.csv`, buildCsv({ runName: shownRunName, headline, sub: subFull, scorecard, clock, revenue: execRevenueExposure }));
    const onReport = () => {
      const ok = openReport(buildReportHtml({ runName: shownRunName, headline, sub: subFull, scorecard, clock, revenue: execRevenueExposure, firstShortage: scorecard?.first_shortage_date, dateLabel: new Date().toLocaleDateString("en-US"),
        periodStart: runKpis?.simulationStartDate ?? kpis?.simulationStartDate, periodEnd: runKpis?.simulationEndDate ?? kpis?.simulationEndDate,
        assetBase: window.location.origin }));
      if (!ok) alert("Allow pop-ups for this site to open the printable report.");
    };
    return (
      <div className="space-y-5" data-testid="verdict">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400 mb-2">Verdict</p>
          {(() => {
            const shown = (simulationHistory || []).find((r) => (r?.run_id || r?.runId) === viewedRunId) || simulationHistory?.[0];
            if (!shown) return null;
            const t = shown.timestamp || shown.created_at || "";
            const d = t ? (/(Z|[+-]\d{2}:?\d{2})$/.test(String(t)) ? new Date(t) : new Date(String(t).replace(" ", "T") + "Z")) : null;
            const when = d && !Number.isNaN(d.getTime()) ? d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
            const nm = shown.name || shown.run_name || shown.scenario_name || "";
            return (nm || when) ? <p className="text-xs text-slate-500 -mt-1 mb-2" data-testid="verdict-run">Showing run: {nm || "Unnamed run"}{when ? `, ${when}` : ""}</p> : null;
          })()}
          <h3 className="text-2xl font-semibold tracking-tight text-slate-50">{headline}</h3>
          <p className="text-sm text-slate-300 mt-2 max-w-3xl leading-6">{subFull}</p>
          {todayNote ? <p className="text-xs text-slate-400 mt-2 max-w-3xl leading-5" data-testid="verdict-today-note">{todayNote}</p> : null}
          {(() => {
            // A run started from a Today row: say why its numbers are bigger than the row's, and offer the after-picture
            // (Dec 31, 2026, Scene 3: $84M here against $23.8M on Today, with no explanation).
            const sc = (() => {
              // The run on screen's own scenario first (kept when it ran), else the one set for the next run.
              try { const kept = JSON.parse(sessionStorage.getItem(`forc_run_meta:${shownRunName || ""}`) || "null"); if (kept && kept.meta) return kept; } catch { /* none kept */ }
              return nextRunScenario;
            })();
            if (!d0 && !(sc && sc.meta && sc.meta.source === "today_stretch")) return null;   // a stretch run has no disruption dates
            const fromToday = sc && sc.meta && (sc.meta.source === "today_decision" || sc.meta.source === "today_stretch");
            const isStretch = fromToday && sc.meta.source === "today_stretch";
            if (sc && sc.meta && sc.meta.source === "today_allocation") {
              // The allocation test from a To check card (Dec 31, 2026)
              const pct = Math.round((sc.meta.share || 0) * 100);
              return (
                <p className="mt-2 max-w-3xl text-xs text-slate-400 leading-5" data-testid="verdict-scenario-note">
                  {`This run has ${sc.meta.sku} suppliers (${(sc.meta.sources || []).join(", ")}) ship ${pct}% of demand from ${fmt(sc.meta.start)} for ${sc.meta.days} days, the allocation Today's card describes. Open POs arrive in full. A what-if, not a forecast: Today counts releases in full until a supplier announces allocation.`}
                </p>
              );
            }
            const shownName = shownRunName || "";
            const withFix = /\+ fix$/.test(shownName);
            let g = null;
            try { g = JSON.parse(sessionStorage.getItem("forc_today_glance") || "null"); } catch { g = null; }
            const row = fromToday && g && (g.rows || []).find((x) => x.id === sc.meta.decision_id);
            const usd = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
            if (!fromToday) return null;
            const stretchText = isStretch ? (sc.meta.parts || []).map((p) => `${p.sku} ${p.weeks} weeks`).join(", ") : "";
            const note = withFix
              ? `This is the same ${isStretch ? "lead-time stretch" : "full cut"} with the recommended fix applied: ${sc.fix ? `${sc.fix.title}, landing ${fmt(sc.fix.lands)}` : "the row's best fix"}. Compare it with the run without the fix in Simulation History.`
              : isStretch
              ? `This run is the case Today's row prices: from ${fmt(sc.meta.start)}, lead times stretch (${stretchText}) on every supplier lane of those parts, with open POs landing as promised and no response.` +
                (row && row.revenue_at_risk ? ` Today prices it at ${usd(row.revenue_at_risk)}${row.likely ? `, or ${usd(row.likely)} likely if suppliers on allocation keep shipping ${row.share ? `${Math.round(row.share * 100)}%` : "part"} of your volume` : ""}.` : "") +
                " This run dates it by customer shipments missed, which start a few days later."
              : `Why this differs from Today: this run cuts ${sc.meta.sku} completely at ${(sc.meta.sources || []).join(", ")} for ${sc.meta.days} days with no response, and counts every product that uses it.` +
                (row && row.likely ? ` Today's ${row.name} row shows ${usd(row.likely)} likely${row.share ? `, with ${Math.round(row.share * 100)}% of supply still arriving under allocation` : ""}.` : "") +
                " It is the do-nothing test, not a forecast.";
            return (
              <div className="mt-2 max-w-3xl" data-testid="verdict-scenario-note">
                <p className="text-xs text-slate-400 leading-5">{note}</p>
                {!withFix && sc.fix && (sc.fix.extraReceipts || []).length > 0 && (
                  <button type="button" disabled={simulationStatus === "running"}
                          onClick={() => { const nm = `${sc.name || "Test"} + fix`; setRunName(nm); handleRunSimulationWithScenario({ ...sc, name: nm, extraReceipts: sc.fix.extraReceipts }, nm); }}
                          className="mt-2 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-900" style={{ background: "#9FD63A" }} data-testid="run-with-fix">
                    Run again with the recommended fix: {sc.fix.title}, lands {fmt(sc.fix.lands)} ›
                  </button>
                )}
              </div>
            );
          })()}
        </div>
        {scorecard?.ok && (
          <DecisionClock firstShortageDate={scorecard?.first_shortage_date} disruptionStart={scorecard?.disruption_start} sku={scorecard?.first_shortage_sku} facility={scorecard?.first_shortage_facility} levers={clockLevers} setLevers={setClockLevers} plantNeedBy={scorecard?.plant_need_by}
            vsCopy={!!scorecard?.compared_to_copy}
            broker={(() => { const p = (scorecard?.distributor?.broker_parts || []).find((x) => String(x.sku).toUpperCase() === String(scorecard?.first_shortage_sku || "").toUpperCase()); return p && p.first ? { first: p.first, units: p.units } : null; })()} />
        )}
        <KpiScorecard scorecard={scorecard} loading={!scorecard && hasNarrativeRun} revenue={execRevenueExposure} />
        <div className="flex flex-wrap gap-3 text-xs">
          <button type="button" onClick={onCsv} disabled={!scorecard?.ok} className="rounded-md border border-slate-700 px-3 py-2 text-slate-200 hover:border-slate-500 disabled:opacity-40">Download CSV</button>
          <button type="button" onClick={onReport} disabled={!scorecard?.ok} className="rounded-md border border-slate-700 px-3 py-2 text-slate-200 hover:border-slate-500 disabled:opacity-40">Printable report (PDF)</button>
          <button type="button" onClick={() => { setActiveTab("actions"); scrollToResults(); }} className="rounded-md border border-slate-700 px-3 py-2 text-slate-200 hover:border-slate-500">See response options</button>
          <button type="button" onClick={() => setActiveTab("impact")} className="rounded-md border border-slate-700 px-3 py-2 text-slate-200 hover:border-slate-500">Full details</button>
        </div>
        {layerInfo ? layeredCallout() : (
          <div className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3" style={{ borderColor: "rgba(159,214,58,0.35)", background: "rgba(159,214,58,0.05)" }}>
            <div>
              <p className="text-sm font-semibold text-slate-100">What if a second disruption hits while you recover?</p>
              <p className="text-xs text-slate-400 mt-0.5">Disruptions overlap. Layer two or more and see whether they cost more together than apart.</p>
            </div>
            <button type="button" onClick={() => setActiveTab("layered")} className="px-3 py-2 rounded-md font-semibold bg-lime-400 hover:bg-lime-300 text-slate-900 text-xs">Layer disruptions</button>
          </div>
        )}
      </div>
    );
  };

  const renderTabContent = () => {
    if (!hasNarrativeRun && netLoaded && !showExamples) {
      return (
        <div className="flex flex-col items-center justify-center py-20 gap-4" data-testid="first-run-network">
          <div className="text-center">
            <p className="text-slate-200 font-semibold text-base mb-2">Your network is loaded</p>
            <p className="text-slate-400 text-sm max-w-md leading-relaxed">Run it as it is to see where it runs short with no disruption, or open a decision on Today and choose Test it in Simulate to run that decision.</p>
          </div>
          <button type="button" onClick={() => loadNetwork()} disabled={sampleLoading || isRunning}
            className="rounded-md px-5 py-2.5 text-sm font-semibold disabled:opacity-50" style={{ background: "#9FD63A", color: "#0B1220" }}>
            {sampleLoading || isRunning || pendingSample ? "Running" : "Simulate my network"}
          </button>
          <button type="button" onClick={() => setShowExamples(true)} className="text-xs text-slate-400 underline hover:text-slate-200">Try an example network instead</button>
          {sampleError && <p className="text-xs text-amber-300 max-w-md text-center">{sampleError}</p>}
          {healthIssues.map((m) => <p key={m} className="text-xs text-amber-300 max-w-md text-center">{m}</p>)}
        </div>
      );
    }
    if (!hasNarrativeRun) {
      return (
        <div className="flex flex-col items-center justify-center py-24 gap-4">
          <div className="text-6xl">🎯</div>
          <div className="text-center">
            <p className="text-slate-200 font-semibold text-base mb-2">See what a supply disruption does to your customers</p>
            <p className="text-slate-400 text-sm max-w-md leading-relaxed">Start with a ready-made scenario, a fab outage in Taiwan, and get the answer in about a minute. Then bring your own network.</p>
          </div>
          <button type="button" onClick={loadSample} disabled={sampleLoading || isRunning}
            className="rounded-md px-5 py-2.5 text-sm font-semibold disabled:opacity-50" style={{ background: "#9FD63A", color: "#0B1220" }}>
            {sampleLoading || isRunning || pendingSample ? "Running the scenario" : "Run the sample scenario"}
          </button>
          <button type="button" onClick={() => loadNetwork().then((r) => { if (r === "none") setSampleError("Load a network in Control Tower first."); })} disabled={sampleLoading || isRunning}
            className="rounded-md px-5 py-2 text-sm font-semibold disabled:opacity-50 border" style={{ borderColor: "#9FD63A", color: "#9FD63A" }}>
            Simulate my network
          </button>
          <div className="flex flex-col items-center gap-2 max-w-xl">
            <p className="text-xs text-slate-400">Distributor example: franchised lines, three distribution centers, three defense programs</p>
            <div className="flex flex-wrap justify-center gap-2">
              {[
                ["1_baseline", "Baseline"],
                ["2_allocation_cut", "Allocation cut"],
                ["2b_allocation_cut_repositioned", "Allocation cut, repositioned stock"],
                ["3_eol_stock_only", "End of life, stock only"],
                ["4_eol_last_time_buy", "End of life, last-time buy"],
              ].map(([dir, label]) => (
                <button key={dir} type="button" disabled={sampleLoading || isRunning}
                  onClick={() => loadSample({ dir: `distributor/${dir}`, label: `Distributor: ${label}` })}
                  className="rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-50 border" style={{ borderColor: "rgba(159,214,58,0.5)", color: "#9FD63A" }}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {sampleError && <p className="text-xs text-amber-300 max-w-md text-center">{sampleError}</p>}
          {healthIssues.map((m) => <p key={m} className="text-xs text-amber-300 max-w-md text-center">{m}</p>)}
          <p className="text-xs text-slate-500">Or upload your own six CSV files in Simulation Inputs.</p>
        </div>
      );
    }
    switch (activeTab) {
      case "verdict": return renderVerdict();
      case "impact": return renderImpactSummary();
      case "intelligence": return renderIntelligence();
      case "actions": return renderActions();
      case "analysis": return renderAnalysis();
      case "warroom": return renderWarRoom();
      case "layered": return renderLayered();
      default: return renderVerdict();
    }
  };

  return (
    <div className={embedded ? "text-slate-50 flex flex-col min-w-0" : "min-h-screen text-slate-50 flex flex-col"} style={embedded ? undefined : { background: "radial-gradient(circle at top left, #1A2028 0, #0B0F13 40%, #0B0F13 100%)" }}>
      {embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          {!presentationMode && <p className="text-sm text-slate-400">Run scenarios on your network, see the impact and compare responses.</p>}
          <div className="flex items-center gap-3 ml-auto">
            {!presentationMode && <TourLink onClick={startSimTour} />}
            <button type="button" id="tour-presentation" onClick={() => setPresentationMode(p => !p)} className="px-3 py-1.5 rounded-full text-xs border transition font-semibold" style={{ borderColor: "#9CF700", color: "#9CF700", backgroundColor: "rgba(2, 6, 23, 0.6)" }}>
              {presentationMode ? "⬜ Exit Presentation" : "🖥 Presentation Mode"}
            </button>
          </div>
        </div>
      )}
      {!embedded && <header className="border-b shadow-lg" style={{ borderColor: "#1E2733", background: "linear-gradient(90deg, #0B0F13 0%, #161B22 45%, #0B0F13 100%)" }}>
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl xl:text-4xl font-extrabold tracking-tight text-white flex flex-wrap items-center gap-x-2">
              <span className="whitespace-nowrap" style={{ color: "#9CF700" }}>FOR-C</span>
              <span className="whitespace-nowrap text-slate-200">Simulation Dashboard</span>
            </h1>
            {!presentationMode && <p className="text-sm text-slate-400 mt-1">Run digital twin scenarios, analyze disruption impact, and compare mitigation strategies.</p>}
          </div>
          <div className="flex items-center gap-3">
            {!presentationMode && (
              <button type="button" className="px-3 py-1.5 rounded-full text-xs border transition text-slate-200 hover:text-white" style={{ borderColor: "#2A3542", backgroundColor: "rgba(2, 6, 23, 0.6)" }} onClick={() => switchView("control")}>
                ⬅ Back to Control Tower
              </button>
            )}
            {!presentationMode && <TourLink onClick={startSimTour} />}
            <button type="button" id="tour-presentation" onClick={() => setPresentationMode(p => !p)} className="px-3 py-1.5 rounded-full text-xs border transition font-semibold" style={{ borderColor: "#9CF700", color: "#9CF700", backgroundColor: "rgba(2, 6, 23, 0.6)" }}>
              {presentationMode ? "⬜ Exit Presentation" : "🖥 Presentation Mode"}
            </button>
            {!presentationMode && (
              <button type="button" onClick={onLogout} className="px-3 py-1.5 rounded-full text-xs border border-rose-500/80 text-rose-300 hover:bg-rose-500/10 transition">Logout</button>
            )}
          </div>
        </div>
      </header>}

      {simTouring && <PageTour steps={TOUR_SIMULATE} onFinish={endSimTour} onSkip={endSimTour} background="#141A21" />}
      <main ref={mainRef} className={`flex-1 min-w-0 ${embedded ? "w-full" : "max-w-7xl mx-auto px-4 py-4"} space-y-6 ${presentationMode ? "text-lg" : "text-sm"}`}>

        <section className={`grid grid-cols-1 gap-4 ${presentationMode ? "" : embedded ? "xl:grid-cols-5" : "lg:grid-cols-5"}`}>
          {/* The map card stops at the map's height and stays in view while the inputs beside it scroll, instead of
              stretching to the inputs' height with an empty block under the map (Dec 21, 2026 UI pass, item 62). */}
          <div className={`${presentationMode ? "col-span-1" : embedded ? "xl:col-span-3" : "lg:col-span-3"} min-w-0 rounded-2xl p-4 shadow-xl border ${presentationMode ? "" : embedded ? "xl:self-start xl:sticky xl:top-0 xl:z-10" : "lg:self-start lg:sticky lg:top-0 lg:z-10"}`} style={{ background: "linear-gradient(135deg, rgba(18,23,30,0.98), rgba(12,15,20,0.98))", borderColor: "#1E2733" }}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold flex items-center gap-2 text-slate-50"><span style={{ color: "#9CF700" }}>🌐 Network Map</span></h2>
              <div className="text-[11px] text-slate-400">Updated {new Date().toLocaleTimeString()}</div>
            </div>
            <div className="h-[32rem] rounded-2xl overflow-hidden border border-slate-700/70 bg-slate-950/80 shadow-inner">
              <MapView locationsUrl={locationsUrl} selectedFacility={selectedFacility} onFacilityClick={handleFacilityClick} onFacilitySelect={handleFacilityClick} exposedSites={simMap.exposed} siteHealth={simMap.health} lanes={simMap.lanes} boldLanes autoFit height="512px" />
            </div>
          </div>

          {!presentationMode && (
            <div className={`${embedded ? "xl:col-span-2" : "lg:col-span-2"} min-w-0 rounded-2xl p-4 border`} style={{ background: "linear-gradient(150deg, rgba(18,23,30,0.98), rgba(12,15,20,0.98))", borderColor: "#1E2733" }}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-50">📂 Simulation Inputs</h2>
                {netLoaded && !showFiles ? (
                  <button type="button" onClick={() => setShowFiles(true)} className="px-2.5 py-1 rounded-md text-[11px] font-semibold border transition" style={{ borderColor: "#2A3542", color: "#E2E8F0", backgroundColor: "rgba(2, 6, 23, 0.45)" }}>Show files</button>
                ) : (
                  <div className="flex items-center gap-2">
                    {netLoaded && <button type="button" onClick={() => setShowFiles(false)} className="px-2.5 py-1 rounded-md text-[11px] font-semibold border transition" style={{ borderColor: "#2A3542", color: "#E2E8F0", backgroundColor: "rgba(2, 6, 23, 0.45)" }}>Hide files</button>}
                    <button type="button" onClick={() => { autoLoadedRef.current = false; setNetLoaded(false); ["demand", "disruptions", "locations", "processes", "bom", "locationMaterials", "lanes", "unitCosts"].forEach((key) => handleFileChange(key, null)); }} className="px-2.5 py-1 rounded-md text-[11px] font-semibold border transition" style={{ borderColor: "#2A3542", color: "#E2E8F0", backgroundColor: "rgba(2, 6, 23, 0.45)" }}>Clear All</button>
                  </div>
                )}
              </div>
              
              {netLoaded && !showFiles ? (
                <p className="text-xs text-slate-400 mb-1" data-testid="sim-files-folded">Your network from Control Tower is loaded ({["demand", "disruptions", "locations", "processes", "bom", "locationMaterials", "lanes", "unitCosts"].filter((k) => files[k]).length} files). Show files to check or replace them.</p>
              ) : (<>
                <a href="/forc-sample-data.zip" download className="flex items-center justify-center gap-2 w-full py-2 rounded-xl text-xs font-semibold border transition mb-3" style={{ borderColor: "#2EC4A6", color: "#2EC4A6", background: "rgba(46,196,166,0.07)" }}>📦 Download Sample Data</a>

              <div
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setFolderDrag(true); }}
                onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setFolderDrag(false); }}
                onDrop={handleSimInputsDrop}
                className="rounded-xl mb-2 transition"
                style={{
                  border: folderDrag ? "1.5px dashed #9FD63A" : "1.5px dashed transparent",
                  background: folderDrag ? "rgba(159,214,58,0.06)" : "transparent",
                  padding: folderDrag ? "8px" : "0px",
                }}
              >
                <p className="text-[11px] text-slate-500 mb-2 flex items-center gap-1">
                  <span>📁</span> Drag a folder of CSVs here to auto-match by filename, or upload individually below.
                </p>

                {folderDropSummary && (
                  <div className="mb-2 px-3 py-2 rounded-lg text-[11px]" style={{ background: "rgba(2,6,23,0.5)", border: "0.5px solid rgba(148,163,184,0.15)" }}>
                    {folderDropSummary.noCsvFound ? (
                      <p className="text-amber-400">No .csv files found in what was dropped.</p>
                    ) : (
                      <>
                        {folderDropSummary.matched.length > 0 && (
                          <p className="text-lime-400 mb-1">
                            ✓ Matched {folderDropSummary.matched.length}: {folderDropSummary.matched.map((m) => `${m.label} → ${m.filename}`).join(", ")}
                          </p>
                        )}
                        {folderDropSummary.unmatched.length > 0 && (
                          <p className="text-amber-400">
                            Could not match: {folderDropSummary.unmatched.join(", ")}, upload these individually.
                          </p>
                        )}
                      </>
                    )}
                    <button type="button" onClick={() => setFolderDropSummary(null)} className="text-slate-500 hover:text-slate-300 text-[10px] mt-1 underline">Dismiss</button>
                  </div>
                )}

              <div className="divide-y divide-slate-700/40 text-xs">
                {[["Demand", "demand"], ["Disruptions", "disruptions"], ["Locations", "locations"], ["Processes", "processes"], ["BOM", "bom"], ["Location Materials", "locationMaterials"], ["Lanes (Optional)", "lanes"], ["Unit Costs (Optional)", "unitCosts"]].map(([label, key]) => (
                  <div key={key} className="flex items-center justify-between py-2">
                    <div className="flex flex-col">
                      <span className="text-slate-200">{label}</span>
                      <span className="text-[11px]" style={{ color: files[key] ? "#9CF700" : "#94a3b8", fontWeight: files[key] ? "500" : "400" }}>{files[key] ? `✓ ${files[key].name}` : "No file selected"}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <input key={`upload-${key}-${files[key]?.name || "empty"}`} id={`upload-${key}`} type="file" accept=".csv" onChange={(e) => { autoLoadedRef.current = false; setNetLoaded(false); return handleFileChange(key, e.target.files[0]); }} className="hidden" />
                      <label htmlFor={`upload-${key}`} className="cursor-pointer px-3 py-1 rounded-md text-[11px] border text-slate-200 hover:bg-slate-800/70 transition" style={{ borderColor: "#2A3542", backgroundColor: "rgba(2,6,23,0.55)" }}>Upload</label>
                      {files[key] ? <button type="button" onClick={() => handleFileChange(key, null)} className="h-7 w-7 rounded-md text-[12px] font-bold border transition" style={{ borderColor: "rgba(248,113,113,0.45)", color: "#fca5a5", backgroundColor: "rgba(127,29,29,0.18)" }} title={`Clear ${label}`}>×</button> : null}
                    </div>
                  </div>
                ))}
              </div>
              </div>
              </>)}
              <div className="mt-3">
                <label htmlFor="run-name-input" className="text-xs text-slate-400 mb-1 block">Run Name (optional)</label>
                <input id="run-name-input" type="text" value={runName} onChange={(e) => setRunName(e.target.value)} onFocus={(e) => { if (runName && runName === autoRunNameRef.current) e.target.select(); }} placeholder="Name this run (e.g. Taiwan Blockade July)" className="w-full px-3 py-2 rounded-lg text-sm bg-slate-800 border border-slate-600 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-lime-400" />
              </div>
              <div className="mt-3 rounded-lg border px-3 py-2 text-xs flex items-center justify-between gap-2" data-testid="next-run-scenario"
                style={nextRunScenario ? { borderColor: "rgba(251,191,36,0.55)", background: "rgba(120,53,15,0.18)" } : { borderColor: "#2A3542", background: "rgba(2,6,23,0.45)" }}>
                {nextRunScenario ? (
                  <>
                    <span className="text-amber-200 min-w-0" style={{ overflowWrap: "anywhere" }}>Scenario on: <b>{nextRunScenarioName}</b>. The next run applies it.</span>
                    <button type="button" onClick={() => { clearActiveScenario(); setScenarioStoreTick((n) => n + 1); if (runName === autoRunNameRef.current || !runName || runName === nextRunScenarioName) { const b = baselineLabel_(); setRunName(b); autoRunNameRef.current = b; } }}
                      className="shrink-0 px-2 py-1 rounded-md border text-[11px] font-semibold text-slate-200 hover:text-white" style={{ borderColor: "#475569" }}>Clear</button>
                  </>
                ) : (
                  <span className="text-slate-400 min-w-0" style={{ overflowWrap: "anywhere" }}>{(() => {
                    const fd = fileDisruptionSummary(parsedDisruptionsData);
                    return fd
                      ? `No scenario added. The next run includes the disruption in your network file: ${fd.sites.slice(0, 3).join(", ")}${fd.sites.length > 3 ? "..." : ""}${fd.start ? `, ${fd.start}${fd.end ? ` to ${fd.end}` : ""}` : ""}.`
                      : "No scenario: the next run is a baseline of your network as it is.";
                  })()}</span>
                )}
              </div>
              {(() => {
                const plan = String(userPlan || "").toLowerCase();
                const role = (() => { try { return String(localStorage.getItem("role") || "").toLowerCase(); } catch { return ""; } })();
                if (!plan || role === "admin" || !netLoaded) return null;
                const big = !!netSize && (netSize.facilities > 5 || netSize.skus > 15);
                const need = big ? "Enterprise" : "Pro";
                if (!(plan === "free" || (big && plan === "pro"))) return null;
                return (
                  <div className="mt-3 rounded-lg border px-3 py-2 text-xs text-amber-200" data-testid="sim-plan-note" style={{ borderColor: "rgba(251,191,36,0.55)", background: "rgba(120,53,15,0.18)" }}>
                    Running this network needs the {need} plan
                    {big ? ` (${netSize.facilities} facilities and ${netSize.skus} SKUs; Pro covers up to 5 facilities and 15 SKUs)` : ""}.
                    {" "}You are on {plan === "free" ? "Free" : "Pro"}.{" "}
                    <button type="button" onClick={() => { try { window.dispatchEvent(new CustomEvent("forc:view", { detail: "billing" })); } catch { /* ignore */ } }}
                      className="underline font-semibold text-amber-100">See plans</button>
                  </div>
                );
              })()}
              <button
                onClick={() => { const activeScenario = scenarioData && Object.keys(scenarioData).length > 0 ? scenarioData : null; const nm = effectiveRunName(); if (nm !== runName) setRunName(nm); handleRunSimulationWithScenario(activeScenario, nm); }}
                disabled={isSimulateDisabled}
                className="mt-4 w-full py-2.5 rounded-xl text-sm font-semibold transition active:scale-[0.98]"
                style={isSimulateDisabled ? { backgroundColor: "rgba(15,23,42,0.8)", color: "#64748b", cursor: "not-allowed" } : { background: "linear-gradient(90deg,#9CF700,#22c55e)", color: "#020617" }}
              >
                {statusLabel}
              </button>
              {isRunning && <p className="text-[11px] text-slate-400 mt-2" data-testid="run-progress">Running: usually 40 to 60 seconds ({Math.floor(runElapsed / 60)}:{String(runElapsed % 60).padStart(2, "0")}). The results open below when it finishes.</p>}
              {!isSimulationReady && <p className="text-[11px] text-amber-300 mt-2">⚠ Upload all six required files before running the simulation.</p>}
              {!isSimulationReady && sampleError && (
                <p className="text-[11px] text-amber-300 mt-1">Your network could not be loaded into the simulator: {sampleError}</p>
              )}
              {startInfo && (
                <label className="mt-3 flex items-center gap-2 text-xs text-slate-300" data-testid="run-length">
                  Run length
                  <select value={runLength} disabled={sampleLoading || isRunning}
                    onChange={(e) => { const v = Number(e.target.value); setRunLength(v); try { localStorage.setItem("forc_run_length", String(v)); } catch { /* storage unavailable */ } loadNetwork({ keepScenario: true, noRun: true, horizon: v, label: runName || undefined }); }}
                    className="rounded-md bg-slate-800 border border-slate-600 px-2 py-1 text-xs text-slate-200">
                    {[90, 180, 270, 365].map((d) => <option key={d} value={d}>{d} days</option>)}
                  </select>
                  <span className="text-slate-500">Longer shows whether service recovers.</span>
                </label>
              )}
              {startInfo && <StartStateNote info={startInfo} busy={sampleLoading || isRunning}
                onToggle={(on) => { setStartStateOn(on); loadNetwork({ keepScenario: true, noRun: true, startState: on, label: runName || undefined }); }} />}
              {startInfo && networkNotes && <NetworkNotes notes={networkNotes} />}
            </div>
          )}
        </section>

        <div id="sim-results" className="rounded-2xl border p-5 shadow-xl scroll-mt-4" style={{ background: "linear-gradient(160deg, rgba(16,20,26,0.99), rgba(10,13,17,0.99))", borderColor: "#1E2733" }}>
          <TabNav activeTab={activeTab} setActiveTab={setActiveTab} hasRun={hasNarrativeRun} showAdvanced={showAdvanced} setShowAdvanced={setShowAdvanced} />
          {renderTabContent()}
        </div>

      </main>
    </div>
  );
}


// How the simulator reads the loaded network: the distributor model in one line, then the data notes, folded.
function NetworkNotes({ notes }) {
  const d = notes.distributor;
  const st = d?.settings || {};
  const w = notes.warnings || [];
  if (!d && !w.length) return null;
  return (
    <div className="mt-2 text-[11px] text-slate-400 space-y-1" data-testid="network-notes">
      {d && (
        <p className="text-slate-300">
          Distributor network: {d.dcs} DC{d.dcs === 1 ? "" : "s"} buying from {d.vendors} vendor{d.vendors === 1 ? "" : "s"}.
          {st.transfers !== false ? ` A DC that runs short draws on a sister DC (${st.transfer_days ?? 3} days, keeping ${st.transfer_keep_days ?? 14} days for its own customers).` : " Sister-DC transfers are off."}
          {st.broker !== false ? ` Broker market as the last resort (${st.broker_days ?? 14} days, ${st.broker_price_multiple ?? 2}x unit cost).` : " Broker market off."}
        </p>
      )}
      {w.length > 0 && (
        <details>
          <summary className="cursor-pointer">Data notes ({w.length})</summary>
          <ul className="mt-1 ml-4 list-disc space-y-0.5">{w.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

// What the run starts from: today's stock plus open POs, or the assumed steady-state pipeline.
function StartStateNote({ info, busy, onToggle }) {
  const assumed = info.assumed_parts || [];
  const thin = info.thin || [];
  let text;
  if (!info.on) text = "Starts from an assumed steady-state pipeline with a 30-day warm-up.";
  else if (info.stale) text = "Your PO file looks out of date (most open lines are a month or more past their promise), so an assumed pipeline is used. Upload a current PO file to start from today's state.";
  else if (!info.used) text = "No open POs in your file, so an assumed pipeline is used.";
  else text = `Started from today's stock and ${info.open_po_lines} open PO lines.` +
    (info.past_due_lines ? ` ${info.past_due_lines} past-due line${info.past_due_lines === 1 ? "" : "s"} land on the start day, as on Today.` : "") +
    (assumed.length ? ` ${assumed.length} part${assumed.length === 1 ? " has" : "s have"} no open POs: supply starts when a release placed today lands, one lead time out, as on Today.` : "");
  // Ticked but not used: the open POs could not be trusted, so say so beside the box rather than only in the note.
  const notApplied = info.on && (info.stale || !info.used);
  return (
    <div className="mt-3 text-[11px] text-slate-400 space-y-1">
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={!!info.on} disabled={busy} onChange={(e) => onToggle(e.target.checked)} />
        <span className="text-slate-300">Start from today's stock and open POs</span>
        {notApplied && <span className="px-1.5 py-0.5 rounded text-amber-300" style={{ border: "1px solid rgba(252,211,77,0.4)" }}>not applied</span>}
      </label>
      <p>{text}</p>
      {info.on && info.used && thin.length > 0 && (
        <p className="text-amber-300">Thin on order: {thin.slice(0, 6).map((t) => `${t.sku} at ${t.facility} (${t.open_days} of ${t.lead_days} days)`).join(", ")}{thin.length > 6 ? ` and ${thin.length - 6} more` : ""}.</p>
      )}
      {info.on && info.used && assumed.length > 0 && (
        <details><summary className="cursor-pointer">Parts with an assumed pipeline</summary><p>{assumed.slice(0, 30).join(", ")}{assumed.length > 30 ? " ..." : ""}</p></details>
      )}
    </div>
  );
}
