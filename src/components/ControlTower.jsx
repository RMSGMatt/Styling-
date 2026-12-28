import React, { useEffect, useMemo, useRef, useState } from "react";
import MapView from "./MapView";
import Select from "react-select";
import { Line, Bar } from "react-chartjs-2";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from "chart.js";

import AdminPanel from "./ControlTowerEhancements/AdminPanel.jsx";
import ScenarioLibrary from "./ControlTowerEhancements/ScenarioLibrary.jsx";
import BillingView from "./ControlTowerEhancements/BillingView.jsx";
import Reports from "../Reports";
import RiskIntelligenceView from "./ControlTowerEhancements/RiskIntelligence/RiskIntelligenceView";
import { useRiskTriggers } from "./ControlTowerEhancements/RiskIntelligence/useRiskTriggers";
import { SCENARIO_CONFIG } from "./ControlTowerEhancements/RiskIntelligence/scenarioConfig";
import { getApiBase } from "../config/apiBase";
import IngestKeysCard from "./ControlTowerEhancements/IngestKeysCard";
import CompareRuns from "./CompareRuns";
import PartsAtRiskCard from "./ControlTowerEhancements/PartsAtRiskCard";
import AskNetworkCard from "./ControlTowerEhancements/AskNetworkCard";
import BriefButton from "./ControlTowerEhancements/briefs/BriefButton";
import BriefView from "./ControlTowerEhancements/briefs/BriefView";
import WatchLogCard from "./ControlTowerEhancements/watch/WatchLogCard";
import BriefsCard from "./ControlTowerEhancements/briefs/BriefsCard";
import DecisionInbox, { AlertBand, useDecisionItems } from "./ControlTowerEhancements/DecisionInbox";
import NetworkFlow from "./ControlTowerEhancements/network/NetworkFlow";
import PageTour from "./ControlTowerEhancements/tour/PageTour";
import { EarlyWarningView } from "./ControlTowerEhancements/RiskIntelligence/EarlyWarning";
import SafetyStockView from "./ControlTowerEhancements/SafetyStock/SafetyStockView";
import TodayView, { useTodayCheck, useTodayHeadline, useTodayDigest } from "./ControlTowerEhancements/today/TodayView";
import { readLanding } from "./ControlTowerEhancements/today/TeamView";
import ChainBriefNote from "./ControlTowerEhancements/today/ChainBriefNote";
import { BackToToday } from "./ControlTowerEhancements/today/returnToRow";
import { useSafetyStockAlerts } from "./ControlTowerEhancements/SafetyStock/useSafetyStockAlerts";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend
);

const normalizePlan = (p) => (p || "").toString().trim().toLowerCase();
const isProPlusPlan = (p) => ["pro", "enterprise", "admin"].includes(normalizePlan(p));

function UpgradeCtaCard({ plan, onUpgrade }) {
  return (
    <div
      style={{
        border: "1px solid rgba(159,214,58,0.2)",
        borderRadius: 18,
        padding: 18,
        background: "rgba(9,25,19,0.6)",
      }}
    >
      <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6, color: "#E2E8F0" }}>
        🔒 Simulation History is Pro+
      </div>
      <div style={{ color: "#94A3B8", lineHeight: 1.4, marginBottom: 12 }}>
        Upgrade to view past runs, download outputs, and access reporting features.
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button
          onClick={onUpgrade}
          style={{
            background: "linear-gradient(90deg,#9CF700,#22c55e)",
            color: "#020617",
            border: "none",
            padding: "10px 14px",
            borderRadius: 12,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Upgrade to Pro →
        </button>
        <button
          onClick={onUpgrade}
          style={{
            background: "transparent",
            color: "#9FD63A",
            border: "1px solid rgba(159,214,58,0.35)",
            padding: "10px 14px",
            borderRadius: 12,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          See plans
        </button>
      </div>
      <div style={{ marginTop: 10, fontSize: 12, color: "#64748B" }}>
        Current plan: <b style={{ color: "#94A3B8" }}>{normalizePlan(plan) || "free"}</b>
      </div>
    </div>
  );
}

const GLOBAL_LOCATIONS_URL =
  "https://supply-chain-simulation-files.s3.us-east-2.amazonaws.com/locations.csv";

function KpiCard({ value, label, risk, trend, deltaText, hint, onClick }) {
  const trendLabels = { up: "Better", down: "Worse", neutral: "Flat" };
  const trendColors = {
    up: "bg-emerald-500/15 text-emerald-300",
    down: "bg-amber-500/15 text-amber-300",
    neutral: "bg-slate-500/15 text-slate-300",
  };
  const accentColor = risk === "high" ? "#EF4444" : risk === "medium" ? "#F59E0B" : "#9FD63A";

  const iconMap = {
    shipments: "📦",
    "backorder volume": "📉",
    "service level": "📊",
    "disruption %": "🚧",
    "capacity utilization": "🏭",
    "avg lead time (days)": "⏱️",
    "order cycle time (days)": "🔁",
    "total facilities": "🏢",
  };
  const icon = iconMap[label?.toLowerCase?.()] || "📈";

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border p-3.5 transition duration-200 ease-in-out transform ${onClick ? "hover:-translate-y-1 cursor-pointer" : ""}`}
      style={{ background: "linear-gradient(145deg, rgba(13,31,24,0.85), rgba(6,37,26,0.75))", borderColor: "rgba(148,163,184,0.15)" }}
      // Only cards that open something say so; the rest explain the measure (Dec 19, 2026 UI pass, item 17).
      title={onClick ? `${label}: click to see each supplier` : (hint || label)}
      onClick={onClick}
      role={onClick ? "button" : undefined}
    >
      <div className="absolute top-0 left-0 right-0 h-[2px]" style={{ background: accentColor }} />
      <div className="text-[2.25rem] leading-none font-extrabold" style={{ color: "#E2E8F0" }} title={`Current value: ${value}`}>
        {value}
      </div>
      <div className="text-[13px] flex items-center gap-1 mt-1" style={{ color: "#94A3B8" }} title={`Metric: ${label}`}>
        <span>{icon}</span>
        <span>{label}</span>
      </div>
      {deltaText && (
        <div className="mt-1.5 text-[11px] font-medium" style={{ color: "#64748B" }}>{deltaText}</div>
      )}
      {onClick && <div className="mt-1 text-[11px] underline" style={{ color: "#9FD63A" }}>By supplier</div>}
      {trend && trendColors[trend] && (
        <div
          className={`absolute top-2 right-2 text-xs px-2 py-0.5 rounded-full ${trendColors[trend]}`}
          title={`Trend: ${trendLabels[trend]}`}
        >
          {trendLabels[trend]}
        </div>
      )}
      {risk === "high" && (
        <div className="absolute top-8 right-2 text-red-400 animate-pulse" title="High Risk KPI">
          ⚠️
        </div>
      )}
    </div>
  );
}

const SITE_TYPE_LABEL = { supplier: "Supplier site", plant: "Plant", dc: "Distribution center", customer: "Customer site" };

function FacilityDrawer({ facility, snapshot, exposure, risk, siteParts, onOpenRisk, onSimulate, onClose }) {
  const name = String(facility || "");
  const siteInfo = (exposure?.sites || []).find((x) => x.name === facility);
  const exps = (exposure?.exposures || []).filter((e) => e.site === facility);
  const fStat = snapshot?.sites?.facilities?.[facility];
  const sStat = snapshot?.sites?.suppliers?.[facility];
  const pastDue = Number(fStat?.past_due_units || 0);
  const overduePos = Number(sStat?.overdue_pos || 0);
  const hasData = !!snapshot;
  const siteRisk = (risk?.sites || []).find((x) => x.name === facility);
  const countryRisk = siteRisk ? (risk?.countries || []).find((x) => x.code === siteRisk.code) : null;
  let status = "No data for this site yet", statusColor = "#64748B";
  if (exps.length) { status = "Exposed to a live hazard"; statusColor = exps.some((e) => e.severity === "high") ? "#EF4444" : "#F59E0B"; }
  else if (pastDue > 0 || overduePos > 0) { status = "Open issues in your data"; statusColor = "#F59E0B"; }
  // Thin cover is an issue too: the site summary must not say "no open issues" beside parts with days of cover left.
  else if ((fStat?.min_cover_days != null && fStat.min_cover_days < 14) || Number(fStat?.below_safety || 0) > 0) {
    status = fStat?.min_cover_days != null && fStat.min_cover_days < 14 ? `Thin cover: lowest part has ${fStat.min_cover_days} days` : "Parts below safety stock";
    statusColor = fStat?.min_cover_days != null && fStat.min_cover_days < 7 ? "#EF4444" : "#F59E0B";
  }
  else if (hasData) { status = "No open issues in your data"; statusColor = "#1D625B"; }
  const isSupplier = siteInfo?.type === "supplier";
  const tiles = [
    ...(isSupplier ? [] : [
      { label: "Past-due units", value: fStat ? Math.round(pastDue).toLocaleString("en-US") : "–" },
      { label: "Late order lines", value: fStat ? Number(fStat.late_lines || 0).toLocaleString("en-US") : "–" },
    ]),
    ...(isSupplier ? [{ label: "Overdue supplier POs", value: sStat ? overduePos : "–" }] : []),
    { label: "Live hazards in range", value: exposure?.status === "ok" ? exps.length : "–" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end" onClick={onClose}>
      <div className="relative w-full max-w-md h-full flex flex-col" style={{ background: "#0B1512" }} onClick={(e) => e.stopPropagation()}>
        <div className="px-6 py-4 border-b flex items-start justify-between" style={{ background: "#0a2e22", borderColor: "#143629" }}>
          <div>
            <p className="text-[10px] uppercase tracking-widest mb-1" style={{ color: "#9FD63A" }}>Site detail</p>
            <h2 className="text-lg font-bold text-white">{name}</h2>
            <p className="text-xs mt-0.5" style={{ color: "#64748B" }}>{SITE_TYPE_LABEL[siteInfo?.type] || "Site"}{hasData && snapshot.source === "sample" ? " in the example network" : ""}</p>
          </div>
          <button onClick={onClose} className="mt-1 text-xl leading-none transition" style={{ color: "#64748B" }}>×</button>
        </div>

        <div className="px-6 py-3 flex items-center gap-2 border-b" style={{ background: "rgba(9,25,19,0.6)", borderColor: "#143629" }}>
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: statusColor }} />
          <span className="text-sm font-semibold" style={{ color: statusColor }}>{status}</span>
        </div>

        <div className="px-6 py-4 grid grid-cols-2 gap-4 border-b" style={{ borderColor: "#143629" }}>
          {tiles.map((kpi) => (
            <div key={kpi.label} className="rounded-xl p-3" style={{ background: "rgba(9,25,19,0.5)" }}>
              <div className="text-[10px] uppercase tracking-wide mb-1" style={{ color: "#64748B" }}>{kpi.label}</div>
              <div className="text-lg font-extrabold" style={{ color: "#9FD63A" }}>{kpi.value}</div>
            </div>
          ))}
        </div>

        <div className="px-6 py-4 space-y-4 flex-1 overflow-y-auto">
          {!hasData && (
            <p className="text-sm" style={{ color: "#94A3B8" }}>Add your orders, purchase orders and inventory on the Control Tower to see operational figures for this site.</p>
          )}
          {siteRisk && countryRisk && (
            <div className="rounded-xl px-4 py-3" style={{ background: "rgba(9,25,19,0.5)", border: "1px solid rgba(148,163,184,0.2)" }}>
              <p className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: riskTone(siteRisk.country_score) }}>
                Country risk: {siteRisk.country} {siteRisk.country_score} ({siteRisk.country_label.toLowerCase()}) <span style={{ color: "#FCD34D" }}>AI-assessed</span>
              </p>
              {countryRisk.top_factor && <p className="text-xs" style={{ color: "#94A3B8" }}>Biggest driver: {FACTOR_LABEL[countryRisk.top_factor] || countryRisk.top_factor}. {countryRisk.reason}</p>}
              {countryRisk.summary && <p className="text-sm mt-2" style={{ color: "#e2e8e0" }}>{countryRisk.summary}</p>}
              {siteRisk.advisory_level >= 3 && <p className="text-xs mt-2" style={{ color: "#FCA5A5" }}>{countryRisk.advisory_label}</p>}
              {siteRisk.uflpa_flagged && <p className="text-xs mt-1" style={{ color: "#FCA5A5" }}>Name matches the UFLPA entity list.</p>}
              {onOpenRisk && <button type="button" onClick={() => { onOpenRisk(); onClose(); }} className="mt-3 text-xs underline" style={{ color: "#9FD63A" }}>Open in Risk Intelligence</button>}
            </div>
          )}
          {(siteParts || []).length > 0 && (
            <div className="rounded-xl px-4 py-3" style={{ background: "rgba(9,25,19,0.5)", border: "1px solid rgba(148,163,184,0.2)" }}>
              <p className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: "#94A3B8" }}>Thin parts on at-risk commodities</p>
              <ul className="space-y-1.5">
                {siteParts.slice(0, 6).map((p) => (
                  <li key={p.sku} className="flex items-center gap-2 text-sm" style={{ color: "#E2E8F0" }}>
                    <span className="text-xs font-bold rounded-md px-1.5 py-0.5" style={{ background: "rgba(239,68,68,0.12)", color: p.below_safety || (p.days_cover != null && p.days_cover < 7) ? "#EF4444" : "#F59E0B" }}>{p.days_cover != null ? `${p.days_cover}d` : "n/a"}</span>
                    <span className="flex-1 min-w-0 truncate">{p.sku}{p.below_safety ? " (below safety)" : ""}</span>
                    <span className="text-xs rounded-md px-1.5 py-0.5 border shrink-0" style={{ color: p.color, borderColor: `${p.color}66` }} title={p.commodity_label}>{p.score}</span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] mt-2" style={{ color: "#64748B" }}>{siteParts[0].commodity_label} and other tracked commodities, from Risk Intelligence.</p>
            </div>
          )}
          {exps.map((e, i) => (
            <div key={i} className="rounded-xl px-4 py-3" style={{ background: "#0d3d2e", border: "1px solid rgba(159,214,58,0.2)" }}>
              <p className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: e.severity === "high" ? "#EF4444" : "#F59E0B" }}>
                {e.hazard_label}{e.example ? " (example)" : ""}
              </p>
              <p className="text-sm" style={{ color: "#e2e8e0" }}>{e.title}</p>
              <p className="text-xs mt-1" style={{ color: "#94A3B8" }}>{e.distance_km} km away, inside the {e.radius_km} km alert radius.</p>
              <button
                onClick={() => { onSimulate && onSimulate(e); onClose(); }}
                className="mt-3 px-3 py-1.5 rounded-lg text-xs font-bold"
                style={{ background: "#9FD63A", color: "#0B1512" }}
              >
                Simulate this exposure →
              </button>
            </div>
          ))}
          {hasData && exposure?.status === "ok" && exps.length === 0 && (
            <p className="text-sm" style={{ color: "#94A3B8" }}>No live hazard is within range of this site right now.</p>
          )}
        </div>

        <div className="px-6 py-4 border-t" style={{ borderColor: "#143629" }}>
          <button onClick={onClose} className="w-full py-2 rounded-xl text-sm font-semibold border transition" style={{ borderColor: "#355e52", color: "#94A3B8", background: "rgba(2,6,23,0.45)" }}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function deriveAlerts(kpis) {
  if (!kpis) return [];
  const alerts = [];
  const svc = parseFloat(kpis.serviceLevel);
  const backorders = parseInt(kpis.backorders?.replace(/,/g, ""));
  const revenue = parseFloat(kpis.revenueAtRisk?.replace(/[$M]/g, ""));
  const incidents = parseInt(kpis.activeIncidents);

  if (svc < 94) alerts.push({ id: "svc-escalate", level: "escalate", kpi: "Service Level", value: kpis.serviceLevel, action: "Escalate to VP Ops, contractual SLA breach imminent." });
  else if (svc < 96) alerts.push({ id: "svc-act", level: "act", kpi: "Service Level", value: kpis.serviceLevel, action: "Review top 5 backorder SKUs and authorize expedite freight." });
  else if (svc < 97) alerts.push({ id: "svc-watch", level: "watch", kpi: "Service Level", value: kpis.serviceLevel, action: "Monitor daily, trending toward threshold." });

  if (backorders > 1500) alerts.push({ id: "bo-escalate", level: "escalate", kpi: "Backorders", value: kpis.backorders, action: "Escalate: backlog at risk of customer cancellations." });
  else if (backorders > 1000) alerts.push({ id: "bo-act", level: "act", kpi: "Backorders", value: kpis.backorders, action: "Authorize overtime or premium freight to clear backlog within 48hrs." });
  else if (backorders > 800) alerts.push({ id: "bo-watch", level: "watch", kpi: "Backorders", value: kpis.backorders, action: "Watch, backlog building toward action threshold." });

  if (revenue > 5) alerts.push({ id: "rev-escalate", level: "escalate", kpi: "Revenue at Risk", value: kpis.revenueAtRisk, action: "Escalate to CFO, exposure exceeds $5M threshold." });
  else if (revenue > 4) alerts.push({ id: "rev-act", level: "act", kpi: "Revenue at Risk", value: kpis.revenueAtRisk, action: "Identify top exposed customer accounts and initiate triage." });
  else if (revenue > 3) alerts.push({ id: "rev-watch", level: "watch", kpi: "Revenue at Risk", value: kpis.revenueAtRisk, action: "Watch, revenue exposure trending upward." });

  if (incidents > 150) alerts.push({ id: "inc-escalate", level: "escalate", kpi: "Active Incidents", value: kpis.activeIncidents, action: "Escalate: incident volume indicates systemic network stress." });
  else if (incidents > 120) alerts.push({ id: "inc-act", level: "act", kpi: "Active Incidents", value: kpis.activeIncidents, action: "Assign incident owners and set 24hr resolution targets." });
  else if (incidents > 100) alerts.push({ id: "inc-watch", level: "watch", kpi: "Active Incidents", value: kpis.activeIncidents, action: "Watch, incident count above normal baseline." });

  return alerts;
}

const ALERT_CONFIG = {
  watch:    { color: "#FCD34D", bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.4)", icon: "🟡", label: "WATCH" },
  act:      { color: "#FCA5A5", bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.4)", icon: "🔴", label: "ACT" },
  escalate: { color: "#fff",    bg: "#7f1d1d", border: "#ef4444", icon: "🚨", label: "ESCALATE" },
};

// ── KPI severity color lookup ────────────────────────────────────────────────
// Network Health Summary's KPI numbers used to have fixed colors (Service
// Level always lime, Revenue always amber, etc.) regardless of the actual
// value, which meant a KPI could read as "fine" in green right above the
// exact same KPI flagged WATCH/ACT in the unified attention panel below it.
// This derives the color from deriveAlerts(), the same function the
// attention panel uses, so both surfaces always agree by construction
// instead of by two people independently picking colors that could drift.
// Prefix matches deriveAlerts()'s own id convention (svc-/bo-/rev-/inc-).
function kpiSeverityColor(kpis, idPrefix) {
  const match = deriveAlerts(kpis).find((a) => a.id.startsWith(idPrefix));
  return match ? ALERT_CONFIG[match.level].color : "#9FD63A"; // no alert = nominal, brand lime
}

// ─────────────────────────────────────────────────────────────────────────────
// UnifiedAttentionPanel
// Replaces what were three separate surfaces, the AI narrative paragraph,
// the KPI-derived AlertStrip, and Risk Intelligence's trigger banner, with
// one panel, one severity vocabulary (reusing ALERT_CONFIG's existing
// watch/act/escalate tiers), and one dismiss/collapse state.
//
// Real constraint worth being explicit about: the narrative paragraph itself
// (ctNarrative) is generated server-side from businessKpis alone via
// POST /api/control-tower/narrative, it cannot be made to also reference
// Risk Intelligence signals without a backend/prompt change. What's unified
// here is everything on the frontend: the discrete alert list below the
// narrative now merges both KPI-derived alerts and forward-looking risk
// triggers into one sorted, source-tagged list instead of two separately
// styled ones.
//
// Severity mapping for risk triggers, since evaluateTriggers() only has two
// non-nominal states: "triggered" -> ACT (actionable now), "watch"/Building
// -> WATCH (early signal). Neither maps to ESCALATE, that tier is currently
// KPI-only, since the risk engine has no "worse than triggered" state.
// ─────────────────────────────────────────────────────────────────────────────
const SEVERITY_ORDER = { escalate: 0, act: 1, watch: 2 };

const ATTENTION_GROUPS = [
  { id: "delivery", label: "Delivery to customers", keys: ["service_level", "otif", "backorder_units", "line_fill"],
    action: "Find the late and short lines by customer, clear the oldest past-due lines first, and reset commitments where needed." },
  { id: "suppliers", label: "Supplier performance", keys: ["supplier_on_time", "supplier_on_time_request", "supplier_lead_time", "overdue_pos", "premium_freight"],
    action: "Chase the overdue orders, escalate with the late suppliers and confirm recovery dates." },
  { id: "inventory", label: "Inventory cover", keys: ["min_days_of_supply", "days_of_supply", "below_safety"],
    action: "Place or expedite orders for the lowest-cover parts first." },
];

// "MCU at KY (3.0 days)": part first, the plant's short name, and days on hand.
function partLabel(p) {
  const nm = (x) => String(x || "").trim();
  const site = nm(p.facility).replace(/^TIER\s*1\s+PLANT\s+/i, "").replace(/^PLANT\s+/i, "");
  const doh = typeof p.current_doh === "number" ? ` (${p.current_doh.toFixed(1)} days)` : "";
  return p.sku ? `${nm(p.sku)} at ${site}${doh}` : nm(p.title);
}

// Health-tile alerts (ids kpi:snap-<key>) grouped by ATTENTION_GROUPS; anything else passes through unchanged.
function groupAttention(kpiItems, safetyItems, onOpenSafetyStock) {
  const keyOf = (it) => (it.id.startsWith("kpi:snap-") ? it.id.slice("kpi:snap-".length) : null);
  const worst = (list) => list.reduce((w, it) => (SEVERITY_ORDER[it.severity] < SEVERITY_ORDER[w] ? it.severity : w), "watch");
  const out = [];
  const used = new Set();
  for (const g of ATTENTION_GROUPS) {
    const members = kpiItems.filter((it) => g.keys.includes(keyOf(it)));
    const parts = g.id === "inventory" ? safetyItems : [];
    if (!members.length && !parts.length) continue;
    members.forEach((m) => used.add(m.id));
    const measures = members.map((m) => m.title).join(" · ");
    const partText = parts.length
      ? ` Below their safety-stock floor: ${parts.slice(0, 4).map(partLabel).join(", ")}${parts.length > 4 ? ` and ${parts.length - 4} more` : ""}.`
      : "";
    const n = members.length + (parts.length && !members.some((m) => keyOf(m) === "below_safety") ? 1 : 0);
    out.push({
      id: `grp:${g.id}`,
      severity: worst([...members, ...parts]),
      title: `${g.label}: ${n} measure${n === 1 ? "" : "s"} need${n === 1 ? "s" : ""} attention`,
      detail: `${measures}${measures ? "." : ""}${partText} ${g.action}`.trim(),
      sourceTag: "Business KPI",
      sourceMock: false,
      onReview: parts.length && onOpenSafetyStock ? () => onOpenSafetyStock() : null,
    });
  }
  return [...out, ...kpiItems.filter((it) => !used.has(it.id)), ...(out.some((o) => o.id === "grp:inventory") ? [] : safetyItems)];
}

// hideList / onItems (Dec 22, 2026): the Today page shows only the written read here and lists the items in its own
// decision table, so nothing appears twice. The Dashboard passes neither and is unchanged.
function UnifiedAttentionPanel({ kpis, alertsOverride, hasKpiData, ctNarrative, narrativeLoading, onOpenRiskIntelligence, onOpenSafetyStock, commodityKeys, simulationHistory, onReloadRun, onRefreshHistory, hideList = false, onItems = null, narrativeLabel = "FOR-C Network Intelligence" }) {
  const [dismissed, setDismissed] = useState([]);
  const [expanded, setExpanded] = useState(false);
  const [openBrief, setOpenBrief] = useState(null);
  const { triggers } = useRiskTriggers(commodityKeys);
  // One automatic decision brief per fired trigger per week, only once a network is loaded.
  // Automatic briefs start on the server (scheduler tick), only for triggers backed by live data.
  const openRun = (runId) => {
    const e = (simulationHistory || []).find((x) => (x.run_id || x.id) === runId);
    if (e && onReloadRun) { setOpenBrief(null); onReloadRun(e); return; }
    if (onRefreshHistory) onRefreshHistory();
  };
  const { alerts: safetyStockAlerts } = useSafetyStockAlerts();

  const kpiItems = (alertsOverride || deriveAlerts(kpis)).map((a) => ({
    id: `kpi:${a.id}`,
    severity: a.level,
    title: `${a.kpi}: ${a.value}`,
    detail: a.action,
    sourceTag: "Business KPI",
    sourceMock: false,
    onReview: null,
  }));

  const riskItems = triggers
    .map((t) => {
      const config = SCENARIO_CONFIG[t.scenario];
      if (!config) return null;
      return {
        id: `risk:${t.commodity}:${t.scenario}`,
        severity: t.status === "triggered" && !config.structural ? "act" : "watch",   // a structural risk is never ACT
        title: `${config.icon} ${config.label}`,
        detail: config.description,
        sourceTag: "Risk Signal",
        sourceMock: t.source === "mock",
        brief: { scenario: t.scenario, commodity: t.commodity, config },
        onReview: () => onOpenRiskIntelligence && onOpenRiskIntelligence({ commodity: t.commodity }),
      };
    })
    .filter(Boolean);

  // Note: sourceMock is deliberately false here even though the data comes
  // from a manual CSV upload. sourceMock drives the "SAMPLE" disclosure,
  // which means "this is placeholder/demo data, don't trust it as real" -
  // that's true of Risk Intelligence's USE_MOCK_DATA signals, but not true
  // here. A user's uploaded inventory CSV is real data, just not
  // continuously synced. The "· CSV" vs "· Live" suffix communicates
  // freshness/method without implying it's fabricated.
  const safetyStockItems = safetyStockAlerts.map((a) => ({
    id: a.id,
    facility: a.facility,
    sku: a.sku,
    current_doh: a.current_doh,
    severity: a.severity,
    title: `${a.facility} · ${a.sku}`,
    detail: a.building
      ? `Building to the new target: ${a.current_doh.toFixed(1)} of ${Math.round(a.floor)} days${a.buildUnits ? `, about ${a.buildUnits.toLocaleString()} more units` : ""}`
      : a.belowFloor
      ? `DOH ${a.current_doh.toFixed(1)} below floor of ${a.floor}${a.dropPct ? ` (down ${a.dropPct.toFixed(0)}% since last snapshot)` : ""}`
      : `DOH down ${a.dropPct.toFixed(0)}% since last snapshot (floor: ${a.floor})`,
    sourceTag: a.source === "csv_upload" ? "Safety Stock · CSV" : "Safety Stock · Live",
    sourceMock: false,
    onReview: () => onOpenSafetyStock && onOpenSafetyStock(),
  }));

  // One item per problem, not per measure: the health tiles already show each number, so related measures
  // are grouped, and the per-part safety-stock alerts fold into the inventory group with their parts listed.
  const items = [...groupAttention(kpiItems, safetyStockItems, onOpenSafetyStock), ...riskItems]
    .filter((item) => !dismissed.includes(item.id))
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  const escalateCount = items.filter((i) => i.severity === "escalate").length;
  const actCount = items.filter((i) => i.severity === "act").length;
  const watchCount = items.filter((i) => i.severity === "watch").length;
  const anyMock = items.some((i) => i.sourceMock);
  const hasNarrative = Boolean(ctNarrative || narrativeLoading);
  const itemsSig = items.map((i) => `${i.id}|${i.severity}|${i.title}|${i.detail}`).join("\n");
  useEffect(() => { if (onItems) onItems(items); }, [itemsSig]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (hideList && !hasNarrative) return null;
  if (items.length === 0 && !hasNarrative) {
    return (
      <div className="rounded-xl px-4 py-2.5 mb-4 flex items-center gap-2 text-sm" style={{ background: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.3)" }}>
        <span>✅</span>
        <span className="font-medium" style={{ color: "#86efac" }}>{hasKpiData ? "All KPIs and risk signals within normal thresholds" : "No active alerts. Connect your network data to monitor KPIs."}</span>
      </div>
    );
  }

  // Summary line, highest severity present drives the header color/label.
  const topSeverity = escalateCount > 0 ? "escalate" : actCount > 0 ? "act" : "watch";
  const topCfg = ALERT_CONFIG[topSeverity];
  const summaryParts = [];
  // Severity words, not "act": "Act" is the decision word used by the alert band and Early Warning (Dec 19, 2026).
  if (escalateCount) summaryParts.push(`${escalateCount} severe`);
  if (actCount) summaryParts.push(`${actCount} elevated`);
  if (watchCount) summaryParts.push(`${watchCount} watch`);

  return (
    <div className="rounded-2xl mb-5 overflow-hidden" style={{ background: "#0d3d2e", border: "1px solid rgba(159,214,58,0.2)" }}>
      {/* Narrative headline, server-generated from business KPIs */}
      {hasNarrative && (
        <div id="tour-narrative" className="px-5 py-4">
          <div className="flex items-start gap-3">
            <span
              className="shrink-0 flex items-center justify-center rounded-full"
              style={{ width: 36, height: 36, background: "#0B0F13", border: "1px solid rgba(159,214,58,0.5)" }}
              title="FOR-C Network Intelligence"
            >
              {/* Custom brain icon, an emoji glyph here rendered as an
                  illegible pink blob depending on the OS/browser's emoji
                  font. This is a simplified two-hemisphere outline (fold
                  detail dropped, it just reads as noise at this size) in
                  the Heroicons stroke style already used elsewhere, on a
                  dark badge for contrast against the card's green background. */}
              <svg viewBox="0 0 24 24" fill="none" stroke="#9FD63A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="21" height="21">
                <path d="M9.5 4.5c-1.8 0-3.2 1.3-3.4 3-1.5.4-2.6 1.8-2.6 3.4 0 .9.4 1.8 1 2.4-.3.5-.5 1.1-.5 1.7 0 1.9 1.5 3.4 3.4 3.5.4 1.3 1.6 2.3 3.1 2.3.6 0 1.1-.1 1.5-.4V6.5C11.3 5.3 10.5 4.5 9.5 4.5Z" />
                <path d="M14.5 4.5c1.8 0 3.2 1.3 3.4 3 1.5.4 2.6 1.8 2.6 3.4 0 .9-.4 1.8-1 2.4.3.5.5 1.1.5 1.7 0 1.9-1.5 3.4-3.4 3.5-.4 1.3-1.6 2.3-3.1 2.3-.6 0-1.1-.1-1.5-.4V6.5c0-1.2.8-2 1.5-2Z" />
                <path d="M12 6.5v14" />
              </svg>
            </span>
            <div>
              <p className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: "#9FD63A" }}>
                {narrativeLabel}
              </p>
              {narrativeLoading ? (
                <p className="text-sm animate-pulse" style={{ color: "#e2e8e0" }}>Analyzing network conditions...</p>
              ) : (
                <p className="text-sm leading-relaxed" style={{ color: "#e2e8e0" }}>{ctNarrative}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Merged alert list, collapsed to one summary row by default */}
      {items.length > 0 && !hideList && (
        <div id="tour-alerts" style={{ borderTop: hasNarrative ? "1px solid rgba(159,214,58,0.15)" : "none" }}>
          <button
            onClick={() => setExpanded((e) => !e)}
            className="w-full flex items-center justify-between gap-3 px-5 py-3"
            style={{ background: topCfg.bg, cursor: "pointer" }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-base">{topCfg.icon}</span>
              <span className="text-sm font-semibold truncate" style={{ color: topCfg.color }}>
                {items.length} KPI and risk signal{items.length > 1 ? "s" : ""} behind this summary{summaryParts.length ? ` (${summaryParts.join(", ")})` : ""}
              </span>
              {anyMock && (
                <span
                  className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full"
                  style={{ background: "transparent", color: "#eab308", border: "1px solid rgba(234,179,8,0.5)" }}
                >
                  SAMPLE
                </span>
              )}
            </div>
            <span className="shrink-0 text-xs" style={{ color: "#94A3B8" }}>
              {expanded ? "Hide ▲" : "Show ▼"}
            </span>
          </button>

          {expanded && (
            <div className="px-5 pb-4 space-y-2">
              {items.map((item) => {
                const cfg = ALERT_CONFIG[item.severity];
                return (
                  <div
                    key={item.id}
                    className="rounded-xl px-4 py-3 flex items-start justify-between gap-3"
                    style={{ background: cfg.bg, border: `1px solid ${cfg.border}` }}
                  >
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      <span className="text-base mt-0.5">{cfg.icon}</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                          <span className="text-[10px] font-bold tracking-widest" style={{ color: cfg.color }}>{cfg.label}</span>
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded" style={{ color: cfg.color, background: "rgba(255,255,255,0.06)" }}>
                            {item.sourceTag}
                          </span>
                          <span className="text-xs font-semibold" style={{ color: cfg.color }}>{item.title}</span>
                        </div>
                        <p className="text-xs" style={{ color: cfg.color }}>{item.detail}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {item.brief && (
                        <BriefButton compact scenario={item.brief.scenario} commodity={item.brief.commodity} config={item.brief.config}
                                     onOpen={(id) => { setOpenBrief(id); if (onRefreshHistory) onRefreshHistory(); }} />
                      )}
                      {item.onReview && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            item.onReview();
                          }}
                          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg"
                          style={{ background: "rgba(159,214,58,0.15)", color: "#9FD63A", border: "1px solid rgba(159,214,58,0.4)" }}
                        >
                          Review →
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDismissed((d) => [...d, item.id]);
                        }}
                        className="text-xs opacity-50 hover:opacity-100 shrink-0"
                        style={{ color: cfg.color, background: "none", border: "none", cursor: "pointer" }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {openBrief && <BriefView briefId={openBrief} onClose={() => setOpenBrief(null)} onOpenRun={onReloadRun ? openRun : null} />}
    </div>
  );
}

// Tour of the Control Tower (rewritten 2026-11-30 to follow the demo: what needs a decision, the network, its health,
// the read on it, the feed, the decisions, Ask, the map, then where to go deeper). Steps whose element is not on the
// page (no network loaded, no agents plan) are skipped.
// Tour of the Today page (Dec 23, 2026): what needs you, the plan, a row, Start, tracking, where, ask. Steps whose
// element is not on the page (no decisions, nothing in progress) are skipped.
const TOUR_STEPS_TODAY = [
  { id: "headline", target: "today-headline", position: "bottom", title: "What needs you today",
    body: "How many decisions are open, how many are late, and the likely revenue at risk on the largest one, with the upper bound (nothing arrives at all) beside it." },
  { id: "plan", target: "today-plan", position: "bottom", title: "Today's plan",
    body: "The decisions in a few sentences: what runs short, when, and the fix that still works." },
  { id: "table", target: "today-table", position: "top", title: "One row per decision",
    body: "When it runs short, what waiting costs, the best fix and the date to act by. Click a row to open its panel: why, which plants run short, every option with its cost, and a what-if to ask." },
  { id: "start", target: "today-start", position: "top", title: "Start",
    body: "Opens a ready draft of the best fix: a request for quote, an expedite request or PO lines, filled from your data. You send it from your own email or ERP." },
  { id: "progress", target: "today-inprogress", position: "top", title: "In progress",
    body: "What you have acted on waits here, with its owner and expected date. It closes by itself when your next upload shows the PO or the dates." },
  { id: "where", target: "today-map", position: "top", title: "Where",
    body: "Your sites and live incidents sorted by how close they are. Open a row and the map shows its suppliers and plants." },
  { id: "ask", target: "today-ask", position: "top", title: "Ask your network",
    body: "Ask in plain words, such as what happens if a supplier is down for six weeks. FOR-C runs it and answers with dates and revenue." },
  // The tabbed layout (Dec 25, 2026): these show only when the tabs are on, and the steps above that sit inside a tab are skipped.
  { id: "tabs", target: "today-tabs", position: "top", title: "More about your network",
    body: "Under the decisions: what is happening near your sites, network health, country risk, and the tabs below." },
  { id: "activity", target: "today-tab-activity", position: "top", title: "Activity",
    body: "What you have acted on waits here with its owner and expected date, and closes by itself when your next upload shows it done. Weekly status turns the week into one page to send on." },
  { id: "supply", target: "today-tab-supply", position: "top", title: "Supply base",
    body: "For the quarters ahead: single sources, chokepoints and buffers at their floor, with the moves that fix them." },
  { id: "tabask", target: "today-tab-ask", position: "top", title: "Ask your network",
    body: "Ask in plain words, such as what happens if lead times slip four more weeks. FOR-C runs it and answers with dates and revenue." },
];

const TOUR_STEPS_CONTROL_TOWER = [
  { id: "band", target: "tour-band", position: "bottom", title: "What needs a decision today",
    body: "Everything waiting on you in one line: supply chains at Act, decision briefs, KPIs in the red. A teal chip is a risk you have already covered with a buffer." },
  { id: "network", target: "tour-network", position: "bottom", title: "Your network",
    body: "Suppliers, plants and customers, coloured by your own data. Open it to trace a supplier to the parts and plants it feeds." },
  { id: "health", target: "tour-health", position: "top", title: "Network health",
    body: "Fill rate, on time in full, backorders and supplier performance from your exports, compared with the period before. Switch between 7, 30 and 90 days." },
  { id: "narrative", target: "tour-narrative", position: "top", title: "What it means",
    body: "A short read of the numbers: what moved, which supplier or site is behind it, and the call to make now." },
  { id: "ticker", target: "tour-ticker", position: "bottom", title: "Live intel",
    body: "Supply chain, freight and trade news as it breaks. Hover to pause and click a headline to read it." },
  { id: "inbox", target: "decision-inbox", position: "top", title: "Needs your decision",
    body: "Decision briefs priced with your cost settings, early warnings by commodity and KPI flags. Open one to see the options and the last date each still works." },
  { id: "ask", target: "tour-ask", position: "top", title: "Ask your network",
    body: "Ask in plain English, such as how long a plant can run without a part. FOR-C runs the simulator and answers with dates, units and revenue at risk." },
  { id: "map", target: "tour-map", position: "top", title: "Where the risk is",
    body: "Your sites on a live map with hazards near them, lanes coloured by trouble, and country risk beside it." },
  { id: "deeper", target: "tour-nav-deeper", position: "bottom", title: "Go deeper",
    body: "Early Warning shows shortages forming upstream. Simulate tests a disruption, prices your options and layers disruptions together. Safety Stock holds the buffers you accept. Each screen has its own short tour." },
];

const SampleChip = () => (
  <span className="ml-2 align-middle rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide whitespace-nowrap inline-block" style={{ borderColor: "rgba(245,158,11,0.5)", color: "#FCD34D", background: "rgba(245,158,11,0.1)" }}>SAMPLE DATA</span>
);

// "Dry Run Test" stays as typed; an email becomes "Matt" from matt.loy@...
function displayName(raw) {
  const s = String(raw || "").trim();
  return s.includes("@") ? friendlyName(s) : s;
}

function initials(raw) {
  const s = displayName(raw);
  const parts = s.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "U";
}

function friendlyName(raw) {
  const base = String(raw || "").split("@")[0].split(/[._-]+/).filter(Boolean)[0] || "";
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : "";
}

const vcLong = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
function vcValue(v, unit, row) {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  const n = (x) => Math.round(Number(x) || 0).toLocaleString("en-US");
  switch (unit) {
    case "%": return `${Number(v).toFixed(Number(v) % 1 === 0 ? 0 : 1)}%`;
    case "days": return `${n(v)} days`;
    case "hours": return `${n(v)} hrs`;
    case "$": return `$${n(v)}`;
    case "count": return row?.of ? `${n(v)} of ${n(row.of)}` : n(v);
    default: return n(v);
  }
}
const VC_DOT = { good: "#34d399", watch: "#fbbf24", bad: "#fb7185", info: "#64748b", na: "#475569" };

// ── Network snapshot (the data behind the KPIs) ─────────────────────────────
const SNAP_COLOR = { good: "#9FD63A", watch: "#FCD34D", bad: "#FCA5A5", info: "#E2E8F0", na: "#E2E8F0" };
const SNAP_ACTIONS = {
  service_level: "Review the largest short orders and decide on expedites or allocation.",
  otif: "Find the late lines by customer and reset delivery commitments where needed.",
  backorder_units: "Clear the oldest and largest past-due lines first.",
  supplier_on_time: "Escalate with the late suppliers and confirm recovery dates.",
  supplier_lead_time: "Check whether lead times have moved and update planning parameters.",
  overdue_pos: "Chase the overdue purchase orders today.",
  supplier_on_time_request: "Compare promised dates with the dates you asked for and reset expectations with the suppliers that promise late.",
  premium_freight: "Review what drove the premium freight and whether an earlier order would have avoided it.",
  line_fill: "Look at which order lines are missing in full, even when unit volume looks fine.",
  min_days_of_supply: "Place or expedite orders for the lowest-cover parts first.",
  days_of_supply: "Review parts with the lowest cover and place or expedite orders.",
  below_safety: "Review the parts under safety stock and expedite replenishment.",
};
function snapFmt(v, unit) {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  if (unit === "%") return `${Number(v).toFixed(1)}%`;
  if (unit === "days") return `${Number(v).toFixed(1)} days`;
  if (unit === "x") return `${Number(v).toFixed(1)}x`;
  if (unit === "$") return `$${Math.round(v).toLocaleString("en-US")}`;
  return Math.round(v).toLocaleString("en-US");
}
function snapDelta(k, windowDays) {
  if (k.delta === null || k.delta === undefined) return k.n ? `${k.n} ${k.n_unit || "records"}${k.low_volume ? " · low volume" : ""}` : "";
  const abs = Math.abs(k.delta);
  const mag = k.unit === "%" ? `${abs.toFixed(1)} pts` : k.unit === "days" ? `${abs.toFixed(1)} days` : k.unit === "x" ? `${abs.toFixed(1)}x` : k.unit === "$" ? `$${Math.round(abs).toLocaleString("en-US")}` : Math.round(abs).toLocaleString("en-US");
  const base = k.trend === "flat" ? `Flat vs previous ${windowDays} days` : `${k.delta > 0 ? "↑" : "↓"} ${mag} vs previous ${windowDays} days`;
  return `${base}${k.n ? ` · ${k.n} ${k.n_unit || "records"}` : ""}${k.low_volume ? " · low volume" : ""}`;
}
function snapshotAlerts(snap) {
  if (!snap?.kpis) return [];
  return snap.kpis
    .filter((k) => k.status === "bad" || k.status === "watch")
    .map((k) => ({
      id: `snap-${k.key}`,
      level: k.status === "bad" ? "act" : "watch",
      kpi: k.label,
      value: snapFmt(k.value, k.unit),
      action: SNAP_ACTIONS[k.key] || k.hint,
    }));
}
const SourceChip = ({ snapshot }) => {
  if (!snapshot) return null;
  const sample = snapshot.source === "sample";
  return (
    <span className="ml-2 align-middle rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide whitespace-nowrap inline-block"
      style={sample ? { borderColor: "rgba(245,158,11,0.5)", color: "#FCD34D", background: "rgba(245,158,11,0.1)" } : { borderColor: "rgba(159,214,58,0.4)", color: "#9FD63A", background: "rgba(159,214,58,0.08)" }}>
      {sample ? "EXAMPLE NETWORK" : `AS OF ${snapshot.as_of}`}
    </span>
  );
};

function exposureAlerts(exposure) {
  if (exposure?.status !== "ok") return [];
  return (exposure.exposures || []).slice(0, 5).map((e) => ({
    id: `exp-${e.site}-${e.hazard_type}-${e.example ? "ex" : "live"}`,
    level: e.severity === "high" ? "act" : "watch",
    kpi: e.example ? "Exposure (example)" : "Exposure",
    value: e.site,
    action: `${e.hazard_label} ${e.distance_km} km away${e.past_due_units > 0 ? `, and the site already has ${Math.round(e.past_due_units).toLocaleString("en-US")} past-due units` : ""}${e.overdue_pos > 0 ? `, with ${e.overdue_pos} overdue supplier orders` : ""}. Check inventory cover and open orders.`,
  }));
}

const riskTone = (score) => (score >= 80 ? "#EF4444" : score >= 60 ? "#F97316" : score >= 35 ? "#EAB308" : "#22C55E");
const FACTOR_LABEL = { geopolitical: "geopolitics", political_stability: "political stability", natural_disaster: "natural disasters", chokepoint: "shipping chokepoints", infrastructure: "infrastructure" };

// Country risk for the sites in the network, ranked with how each site is doing. Country scores are AI-assessed.
const RiskTag = ({ children, tone }) => (
  <span className="ml-2 align-middle text-[10px] font-semibold px-1.5 py-0.5 rounded-full border" style={{ color: tone, borderColor: `${tone}66`, background: `${tone}14` }}>{children}</span>
);

function NetworkRiskCard({ risk, state, onSelectSite, onOpenRisk }) {
  const box = { borderColor: "rgba(148,163,184,0.15)", background: "rgba(9,25,19,0.5)" };
  if (state === "loading") {
    return (
      <section className="mb-6 rounded-2xl border px-5 py-4" style={box} data-testid="network-risk-block">
        <h2 className="text-xl font-semibold" style={{ color: "#9FD63A" }}>Network risk</h2>
        <div className="text-sm mt-1" style={{ color: "#64748B" }}>Assessing country risk for your sites. The first run can take up to half a minute.</div>
      </section>
    );
  }
  if (state !== "ready" || !risk?.sites?.length) return null;
  const top = risk.sites.slice(0, 5);
  return (
    <section className="mb-6 rounded-2xl border px-5 py-4" style={box} data-testid="network-risk-block">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold" style={{ color: "#9FD63A" }}>Network risk <span className="ml-2 align-middle text-[10px] px-2 py-0.5 rounded-full border font-semibold" style={{ color: "#FCD34D", borderColor: "rgba(252,211,77,0.4)" }}>AI-assessed</span></h2>
          <div className="text-sm" style={{ color: "#64748B" }}>Where country risk and open issues in your data meet. {risk.countries.length} countr{risk.countries.length === 1 ? "y" : "ies"} assessed.</div>
        </div>
        {onOpenRisk && <button type="button" onClick={onOpenRisk} className="px-3 py-1.5 rounded-lg text-xs font-semibold border" style={{ borderColor: "rgba(159,214,58,0.35)", color: "#9FD63A" }}>Open Risk Intelligence</button>}
      </div>
      <ul className="mt-3 space-y-2">
        {top.map((r) => (
          <li key={r.name} className="rounded-xl px-3 py-2 flex items-start gap-3 cursor-pointer" style={{ background: "rgba(2,6,23,0.35)" }} onClick={() => onSelectSite && onSelectSite(r.name)}>
            <span className="mt-0.5 shrink-0 text-xs font-bold rounded-md px-2 py-0.5" style={{ background: `${riskTone(r.country_score)}22`, color: riskTone(r.country_score) }} title={`Country risk ${r.country_label}`}>{r.country_score}</span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold" style={{ color: "#E2E8F0" }}>{r.name} <span className="font-normal" style={{ color: "#64748B" }}>{r.country}</span>
                {r.live_hazard && <RiskTag tone="#F59E0B">Live hazard</RiskTag>}
                {(r.status === "bad" || r.status === "watch") && <RiskTag tone={r.status === "bad" ? "#EF4444" : "#F59E0B"}>Open issues</RiskTag>}
                {r.advisory_level >= 3 && <RiskTag tone="#EF4444">Advisory L{r.advisory_level}</RiskTag>}
                {r.uflpa_flagged && <RiskTag tone="#EF4444">UFLPA</RiskTag>}
              </span>
              <span className="block text-xs" style={{ color: "#94A3B8" }}>{r.reason}</span>
            </span>
          </li>
        ))}
      </ul>
      {(risk.not_scored?.length > 0 || risk.skipped?.length > 0) && (
        <p className="mt-2 text-[11px]" style={{ color: "#FCD34D" }}>
          {risk.not_scored?.length > 0 && `Could not assess: ${risk.not_scored.map((x) => x.country).join(", ")}. `}
          {risk.skipped?.length > 0 && `Country not recognized for: ${risk.skipped.join(", ")}.`}
        </p>
      )}
      <p className="mt-2 text-[11px]" style={{ color: "#64748B" }}>Country scores are AI-assessed and cached for 24 hours. State Department advisories and the UFLPA entity check are not AI.</p>
    </section>
  );
}

function ExposureBlock({ exposure, state, example, setExample, onAddLocations, onSimulate }) {
  const sevColor = { high: "#FCA5A5", medium: "#FCD34D" };
  const box = { borderColor: "rgba(148,163,184,0.15)", background: "rgba(9,25,19,0.5)" };
  return (
    <section className="mb-6 rounded-2xl border px-5 py-4" style={box} data-testid="exposure-block">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold" style={{ color: "#9FD63A" }}>Exposure now</h2>
          <div className="text-sm" style={{ color: "#64748B" }}>Live hazards within range of your sites. Near means within range, not damaged.</div>
        </div>
        {state !== "loading" && (
          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: "#94A3B8" }}>
            <input type="checkbox" checked={example} onChange={(e) => setExample(e.target.checked)} /> Show example hazard
          </label>
        )}
      </div>
      {state === "loading" && <p className="mt-3 text-sm" style={{ color: "#94A3B8" }}>Checking live hazards…</p>}
      {state === "no_locations" && (
        <p className="mt-3 text-sm" style={{ color: "#94A3B8" }}>
          Add a locations file to see which of your sites and suppliers are near live hazards.{" "}
          <button type="button" onClick={onAddLocations} className="underline" style={{ color: "#9FD63A" }}>Add locations</button>
        </p>
      )}
      {state === "error" && <p className="mt-3 text-sm" style={{ color: "#FCD34D" }}>Could not check live hazards right now.</p>}
      {state === "none" && (
        <p className="mt-3 text-sm" style={{ color: "#FCD34D" }}>
          The exposure check is not available yet. Restart the backend, then use Update data and Load example network.{" "}
          <button type="button" onClick={onAddLocations} className="underline" style={{ color: "#9FD63A" }}>Update data</button>
        </p>
      )}
      {state === "ready" && exposure.exposures.length === 0 && (
        <p className="mt-3 text-sm" style={{ color: "#86efac" }}>
          No active hazards within range of your {exposure.sites_checked} sites. Checked {exposure.hazards_considered} current events.
        </p>
      )}
      {state === "ready" && exposure.exposures.length > 0 && (
        <ul className="mt-3 space-y-2">
          {exposure.exposures.map((e, i) => (
            <li key={`${e.site}-${e.hazard_type}-${i}`} className="rounded-xl border px-3 py-2 flex flex-wrap items-center justify-between gap-3" style={{ borderColor: "rgba(148,163,184,0.15)", background: "rgba(2,6,23,0.35)" }}>
              <div className="min-w-0">
                <div className="text-sm font-semibold" style={{ color: "#E2E8F0" }}>
                  <span className="inline-block h-2 w-2 rounded-full mr-2" style={{ background: sevColor[e.severity] || "#64748B" }} />
                  {e.site}{e.site_type ? <span className="text-xs font-normal" style={{ color: "#64748B" }}> ({e.site_type})</span> : null}
                  {e.example && <span className="ml-2 rounded-full border px-2 py-0.5 text-[10px]" style={{ borderColor: "rgba(245,158,11,0.5)", color: "#FCD34D" }}>EXAMPLE</span>}
                </div>
                <div className="text-xs" style={{ color: "#94A3B8" }}>
                  {e.title} · {e.distance_km} km away (range {e.radius_km} km) · {e.source}
                </div>
                {(e.past_due_units > 0 || e.overdue_pos > 0) && (
                  <div className="text-xs mt-0.5" style={{ color: "#FCA5A5" }}>
                    {e.past_due_units > 0 ? `${Math.round(e.past_due_units).toLocaleString("en-US")} past-due units, ${e.late_lines} late lines` : ""}
                    {e.overdue_pos > 0 ? `${e.overdue_pos} overdue supplier orders` : ""}
                  </div>
                )}
              </div>
              <button type="button" onClick={() => onSimulate(e)} className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold" style={{ background: "#9CF700", color: "#020617" }}>Simulate this exposure →</button>
            </li>
          ))}
        </ul>
      )}
      {state === "ready" && exposure.feeds && (!exposure.feeds.usgs || !exposure.feeds.gdacs) && (
        <p className="mt-2 text-[11px]" style={{ color: "#FCD34D" }}>
          {!exposure.feeds.usgs && !exposure.feeds.gdacs ? "Hazard feeds are unreachable, so this check is incomplete." : `The ${!exposure.feeds.usgs ? "earthquake" : "storm, flood and wildfire"} feed is unreachable, so this check is incomplete.`}
        </p>
      )}
    </section>
  );
}

function SnapshotDataCard({ apiBase, onLoaded, onCancel }) {
  const [files, setFiles] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState([]);
  const [warn, setWarn] = useState([]);
  const [profile, setProfile] = useState(null);
  const [modelFiles, setModelFiles] = useState({});
  const [modelHave, setModelHave] = useState(null); // { bom: bool, processes: bool } once known
  const [modelMsg, setModelMsg] = useState(null);   // { ok: bool, text }
  const headers = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || localStorage.getItem("access_token") || ""}` });
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(`${apiBase}/api/network-profile`, { headers: headers() });
        const body = await res.json().catch(() => ({}));
        if (live && body && body.status === "ok" && body.profile && body.profile.source !== "sample") setProfile(body.profile);
      } catch { /* the card still works as a first upload */ }
    })();
    return () => { live = false; };
  }, [apiBase]);
  const loadModelStatus = async () => {
    try {
      const res = await fetch(`${apiBase}/api/network-snapshot/sim-inputs`, { headers: headers() });
      const body = await res.json().catch(() => ({}));
      setModelHave(body && body.model ? body.model : null);
    } catch { /* status is a hint only */ }
  };
  useEffect(() => { loadModelStatus(); }, [apiBase]); // eslint-disable-line react-hooks/exhaustive-deps
  // Bill of materials and process capacities: the simulator needs them, and they cannot be derived from orders.
  const saveModel = async () => {
    const picked = Object.entries(modelFiles).filter(([, f]) => f);
    if (!picked.length) { setModelMsg({ ok: false, text: "Choose bom.csv, processes.csv or both." }); return false; }
    try {
      const fd = new FormData();
      picked.forEach(([k, f]) => fd.append(k, f, f.name));
      const res = await fetch(`${apiBase}/api/network-model`, { method: "PUT", headers: headers(), body: fd });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.status === "ok") {
        setModelMsg({ ok: true, text: `Saved ${body.saved.map((k) => `${k}.csv`).join(" and ")}. Simulations now run on your network.` });
        setModelFiles({});
        loadModelStatus();
        return true;
      }
      setModelMsg({ ok: false, text: (body.errors || ["Could not save the model files."]).join(" ") });
    } catch { setModelMsg({ ok: false, text: "Could not reach the server." }); }
    return false;
  };
  const anyModelPicked = Object.values(modelFiles).some(Boolean);
  const ago = (iso) => {
    const t = Date.parse(iso || "");
    if (!t) return "";
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return "just now";
    if (m < 60) return `${m} min ago`;
    if (m < 1440) return `${Math.round(m / 60)} h ago`;
    return `${Math.round(m / 1440)} d ago`;
  };
  const refreshMode = !!profile;
  const finish = async (res) => {
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.status === "ok") {
      setErr([]); setWarn(body.warnings || []);
      if (Object.values(modelFiles).some(Boolean)) await saveModel();
      onLoaded(body);
    }
    else { setErr(body.errors || [body.message || "That did not work. Check the files and try again."]); setWarn(body.warnings || []); }
  };
  const upload = async () => {
    if (!files.customer_orders) { setErr(["Choose customer_orders.csv first. The other two files are optional."]); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(files).forEach(([k, f]) => { if (f) fd.append(k, f, f.name); });
      await finish(await fetch(`${apiBase}/api/network-snapshot`, { method: "POST", headers: headers(), body: fd }));
    } catch { setErr(["Could not reach the server."]); } finally { setBusy(false); }
  };
  const refresh = async () => {
    const picked = Object.entries(files).filter(([, f]) => f);
    if (!picked.length) {
      if (anyModelPicked) { setBusy(true); try { await saveModel(); } finally { setBusy(false); } return; }
      setErr(["Choose at least one file to refresh. Files you leave out keep their last data."]); return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      picked.forEach(([k, f]) => fd.append(k, f, f.name));
      await finish(await fetch(`${apiBase}/api/network-snapshot/refresh`, { method: "POST", headers: headers(), body: fd }));
    } catch { setErr(["Could not reach the server."]); } finally { setBusy(false); }
  };
  const loadSample = async () => {
    setBusy(true);
    try { await finish(await fetch(`${apiBase}/api/network-snapshot/sample`, { method: "POST", headers: headers() })); }
    catch { setErr(["Could not reach the server."]); } finally { setBusy(false); }
  };
  const inputs = [
    ["customer_orders", "customer_orders.csv", "Required"],
    ["supplier_pos", "supplier_pos.csv", "Adds supplier measures"],
    ["inventory", "inventory.csv", "Adds days of supply"],
    ["locations", "locations.csv", "Enables hazard exposure"],
  ];
  return (
    <section className="rounded-2xl border px-5 py-4 mb-6" style={{ background: "linear-gradient(150deg, rgba(4,22,17,0.98), rgba(5,34,26,0.98))", borderColor: "rgba(159,214,58,0.3)" }} data-testid="snapshot-card">
      <h2 className="text-lg font-bold" style={{ color: "#9FD63A" }}>{refreshMode ? "Refresh your network data" : "Connect your network data"}</h2>
      <p className="text-sm mt-1" style={{ color: "#94A3B8" }}>{refreshMode ? "Choose only the files that changed. The others keep their last data, and your delivery-window settings carry over." : "Upload exports from your ERP to see live service, supplier and inventory KPIs with real changes. Orders alone is enough to start."}</p>
      {!refreshMode && <p className="text-xs mt-1" style={{ color: "#64748B" }} data-testid="empty-preview">Once your data is in, this page shows what needs a decision, network health, the parts closest to running out, and live hazards near your sites.</p>}
      <div className="mt-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {inputs.map(([key, label, note]) => (
          <label key={key} className="rounded-xl border p-3 text-xs cursor-pointer" style={{ borderColor: "rgba(148,163,184,0.2)", background: "rgba(2,6,23,0.35)", color: "#94A3B8" }}>
            <span className="block font-semibold" style={{ color: "#E2E8F0" }}>{label}</span>
            <span className="block mb-2">{refreshMode && profile.files && profile.files[key] ? `Last updated ${ago(profile.files[key].updated_at)}` : note}</span>
            <input type="file" accept=".csv,text/csv" onChange={(e) => setFiles((f) => ({ ...f, [key]: e.target.files?.[0] || null }))} className="block w-full text-[11px]" />
            {files[key] && <span className="block mt-1" style={{ color: "#9FD63A" }}>{files[key].name}</span>}
          </label>
        ))}
      </div>
      <div className="mt-4 rounded-xl border p-3" style={{ borderColor: "rgba(148,163,184,0.2)", background: "rgba(2,6,23,0.25)" }} data-testid="model-upload">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-semibold" style={{ color: "#E2E8F0" }}>Simulation model <span className="font-normal text-xs" style={{ color: "#64748B" }}>(optional: a manufacturer needs these to simulate its own network; a distributor simulates without them)</span></span>
          {modelHave && (
            <span className="text-[11px]" style={{ color: modelHave.bom && modelHave.processes ? "#9FD63A" : "#FCD34D" }}>
              {modelHave.bom && modelHave.processes ? "Both files on file" : `On file: ${[modelHave.bom && "bom", modelHave.processes && "processes"].filter(Boolean).join(", ") || "none"}`}
            </span>
          )}
        </div>
        <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-3">
          {[["bom", "bom.csv", "Which components go into each part, and how many"], ["processes", "processes.csv", "What each plant makes and its daily capacity"]].map(([key, label, note]) => (
            <label key={key} className="rounded-xl border p-3 text-xs cursor-pointer" style={{ borderColor: "rgba(148,163,184,0.2)", background: "rgba(2,6,23,0.35)", color: "#94A3B8" }}>
              <span className="block font-semibold" style={{ color: "#E2E8F0" }}>{label}</span>
              <span className="block mb-2">{note}</span>
              <input type="file" accept=".csv,text/csv" onChange={(e) => { setModelMsg(null); setModelFiles((f) => ({ ...f, [key]: e.target.files?.[0] || null })); }} className="block w-full text-[11px]" />
              {modelFiles[key] && <span className="block mt-1" style={{ color: "#9FD63A" }}>{modelFiles[key].name}</span>}
            </label>
          ))}
        </div>
        {/* One save for everything: these files go up with the button below (Dec 20, 2026 UI pass, item 2). */}
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className="text-[11px]" style={{ color: "#64748B" }}>Saved with your other files when you click {refreshMode ? "Refresh with these files" : "Upload and calculate"}.</span>
          {modelMsg && <span className="text-xs" style={{ color: modelMsg.ok ? "#9FD63A" : "#FCA5A5" }}>{modelMsg.text}</span>}
        </div>
      </div>
      {err.length > 0 && <ul className="mt-3 text-sm" style={{ color: "#FCA5A5" }}>{err.map((e, i) => <li key={i}>{e}</li>)}</ul>}
      {warn.length > 0 && <ul className="mt-2 text-xs" style={{ color: "#FCD34D" }}>{warn.map((e, i) => <li key={i}>{e}</li>)}</ul>}
      <div className="mt-3 flex flex-wrap gap-2">
        {refreshMode && <button onClick={refresh} disabled={busy} className="px-4 py-2 rounded-lg text-sm font-bold" style={{ background: "#9CF700", color: "#020617", opacity: busy ? 0.6 : 1 }}>{busy ? "Working…" : "Refresh with these files"}</button>}
        <button onClick={upload} disabled={busy} className={refreshMode ? "px-4 py-2 rounded-lg text-sm font-semibold border" : "px-4 py-2 rounded-lg text-sm font-bold"} style={refreshMode ? { borderColor: "rgba(159,214,58,0.35)", color: "#9FD63A", opacity: busy ? 0.6 : 1 } : { background: "#9CF700", color: "#020617", opacity: busy ? 0.6 : 1 }}>{refreshMode ? "Replace everything" : (busy ? "Working…" : "Upload and calculate")}</button>
        <button onClick={loadSample} disabled={busy} className="px-4 py-2 rounded-lg text-sm font-semibold border" style={{ borderColor: "rgba(159,214,58,0.35)", color: "#9FD63A" }}>Load example network</button>
        {onCancel && <button onClick={onCancel} className="px-4 py-2 rounded-lg text-sm" style={{ color: "#94A3B8" }}>Cancel</button>}
      </div>
      <p className="mt-3 text-[11px]" style={{ color: "#64748B" }}>Not sure of the columns? <a href="/forc-network-template.zip" download className="underline" style={{ color: "#9FD63A" }}>Download example files</a> with a column guide. Supplier, site and customer names are masked before they are stored.</p>
    </section>
  );
}

// Revenue at risk per run, read from the same scorecard that Compare and the PDF use.
// (The figure saved with a run can be stale, so the repository chips do not use it.)
// Saved runs do not change, so the answers are kept in the browser: a run with no saved scorecard is not asked
// for again for a week (which used to fill the console with 404s on every page load).
const REPO_REVENUE_KEY = "forc_repo_summary_v2";   // v2: a summary per run (revenue, on-time, first shortage), not revenue alone
const REPO_REVENUE_MISS_MS = 7 * 864e5;
const REPO_REVENUE_STORE = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(REPO_REVENUE_KEY) || "{}") || {};
    const now = Date.now();
    return Object.fromEntries(Object.entries(raw).filter(([, e]) => e && (e.v != null || now - (e.t || 0) < REPO_REVENUE_MISS_MS)));
  } catch { return {}; }
})();
const REPO_REVENUE_CACHE = Object.fromEntries(Object.entries(REPO_REVENUE_STORE).map(([id, e]) => [id, e.v]));
function rememberRepoRevenue(id, v) {
  REPO_REVENUE_CACHE[id] = v;
  REPO_REVENUE_STORE[id] = { v, t: Date.now() };
  try {
    const ids = Object.keys(REPO_REVENUE_STORE);
    if (ids.length > 500) ids.sort((a, b) => REPO_REVENUE_STORE[a].t - REPO_REVENUE_STORE[b].t).slice(0, ids.length - 500).forEach((k) => delete REPO_REVENUE_STORE[k]);
    localStorage.setItem(REPO_REVENUE_KEY, JSON.stringify(REPO_REVENUE_STORE));
  } catch { /* fine without it */ }
}
function useRepoRevenue(history) {
  const [vals, setVals] = useState({ ...REPO_REVENUE_CACHE });
  useEffect(() => {
    let cancelled = false;
    const ids = (Array.isArray(history) ? history : [])
      .map(runIdOf)
      .filter((id) => id && /^\d{8}_\d{6}_[0-9a-f]{6,}$/.test(id) && !(id in REPO_REVENUE_CACHE));
    if (!ids.length) return undefined;
    const base = getApiBase();
    let token = "";
    try { token = localStorage.getItem("token") || localStorage.getItem("access_token") || ""; } catch { token = ""; }
    let next = 0;
    const worker = async () => {
      while (!cancelled && next < ids.length) {
        const id = ids[next++];
        try {
          const res = await fetch(`${base}/api/run-kpis/${id}`, { headers: { Authorization: `Bearer ${token}` } });
          const body = await res.json().catch(() => ({}));
          if (res.ok && body?.scorecard?.ok) {
            const sc = body.scorecard;
            const onTime = (sc.groups || []).flatMap((g) => g.rows || []).find((x) => x.key === "fill_rate");
            // What the history row shows: the same numbers as the run's Verdict (Dec 20, 2026 UI pass, item 41).
            rememberRepoRevenue(id, {
              rev: typeof sc.revenue_at_risk === "number" ? sc.revenue_at_risk : null,
              onTime: typeof onTime?.overall === "number" ? onTime.overall : (typeof onTime?.during === "number" ? onTime.during : null),
              first: sc.first_shortage_date || null, firstSku: sc.first_shortage_sku || null, firstAt: sc.first_shortage_facility || null,
              scenario: !!sc.disruption_start,
            });
          } else if (res.status === 404) {
            rememberRepoRevenue(id, null);
          }
        } catch {
          /* leave it unset and try again next time */
        }
        if (!cancelled) setVals({ ...REPO_REVENUE_CACHE });
      }
    };
    Promise.all([worker(), worker(), worker()]);
    return () => { cancelled = true; };
  }, [history]);
  return vals;
}

function runIdOf(run) {
  if (!run) return null;
  if (run.run_id && /^\d{8}_\d{6}_/.test(run.run_id)) return run.run_id;
  for (const v of Object.values(run)) {
    const m = typeof v === "string" ? v.match(/(\d{8}_\d{6}_[0-9a-f]{6,})/) : null;
    if (m) return m[1];
  }
  return null;
}

// Latest-run verdict at the top of the Control Tower: the one sentence that matters,
// four headline measures, and a way in. Reads the saved run through /api/run-kpis.
// Headlines that match a supply word only by accident (a drug-boat strike, a port director suspended, an interview).
const OFF_TOPIC_NEWS = /\b(drug|smuggl|survivor|survive|missing captain|whistleblower|suspends director|interview|envoy|peace|lawmaker|election|minister says|football|soccer|murder|court case)/i;
// Words that mark a headline as about supply, trade, transport or a hazard to production (Live Intel filter).
const SUPPLY_NEWS = /\b(supply|supplier|shortage|port congestion|port closure|port of|ports|shipping|shipyard|freight|cargo|container|vessel|tanker|carrier|logistic|rail|trucking|airfreight|air cargo|strait|canal|tariff|export|import|sanction|embargo|customs|trade|semiconductor|chip|chips|fab|factory|plant|manufactur|production|automaker|carmaker|automotive|mining|rare earth|lithium|steel|aluminum|copper|tungsten|gallium|labor strike|dock strike|port strike|blockade|earthquake|typhoon|hurricane|flood|wildfire|factory fire|plant fire|outage|cyberattack|regulation|bis)/i;

function LatestRunVerdict({ simulationHistory, switchView }) {
  const latest = Array.isArray(simulationHistory) ? simulationHistory[0] : null;
  const runId = (() => {
    if (!latest) return null;
    if (latest.run_id && /^\d{8}_\d{6}_/.test(latest.run_id)) return latest.run_id;
    for (const v of Object.values(latest)) {
      const m = typeof v === "string" ? v.match(/(\d{8}_\d{6}_[0-9a-f]{6,})/) : null;
      if (m) return m[1];
    }
    return null;
  })();
  const [sc, setSc] = useState(null);
  const [state, setState] = useState("idle");
  useEffect(() => {
    if (!runId) { setSc(null); setState("idle"); return undefined; }
    let cancelled = false;
    setState("loading");
    (async () => {
      try {
        const API_BASE = getApiBase();
        const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
        const res = await fetch(`${API_BASE}/api/run-kpis/${runId}`, { headers: { Authorization: `Bearer ${token}` } });
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && body?.scorecard?.ok) { setSc(body.scorecard); setState("ready"); } else { setState("error"); }
      } catch { if (!cancelled) setState("error"); }
    })();
    return () => { cancelled = true; };
  }, [runId]);

  const runSample = () => {
    try { localStorage.setItem("forc_run_sample", "1"); } catch {}
    try { window.dispatchEvent(new Event("forc-run-sample")); } catch {}
    switchView("simulation");
  };

  const shell = "rounded-2xl mt-6 mb-5 px-5 py-4 border";
  const shellStyle = { background: "linear-gradient(150deg, rgba(4,22,17,0.98), rgba(5,34,26,0.98))", borderColor: "rgba(159,214,58,0.3)" };

  // No run, or a run with no saved result (it failed or was cut off): the getting-started card, not "not available yet"
  // under a run name (Dec 20, 2026 UI pass, item 1).
  if (!runId || state === "error") {
    const lost = runId && (latest?.name || latest?.scenario_name);
    return (
      <section className={shell} style={shellStyle} data-testid="latest-run-verdict">
        <p className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: "#9FD63A" }}>Scenario simulator</p>
        <p className="text-base font-semibold" style={{ color: "#E2E8F0" }}>Test a disruption on your network.</p>
        {lost && <p className="text-xs mt-1" style={{ color: "#FCD34D" }}>Your last run, {lost}, has no saved result. Run it again from Simulate.</p>}
        <p className="text-sm mt-1" style={{ color: "#94A3B8" }}>Run the built-in sample to see the answer, the order-by dates and the KPI scorecard in about a minute. No uploads needed.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={runSample} className="px-4 py-2 rounded-lg text-sm font-bold" style={{ background: "#9CF700", color: "#020617" }}>Run the sample scenario</button>
          <button onClick={() => switchView("simulation")} className="px-4 py-2 rounded-lg text-sm font-semibold border" style={{ borderColor: "rgba(159,214,58,0.35)", color: "#9FD63A" }}>Use my own data</button>
        </div>
      </section>
    );
  }

  const namedRun = latest?.name || latest?.scenario_name || latest?.raw?.scenario_name || null;
  const dateName = (() => {
    const m = String(runId || "").match(/^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})/);
    return m ? `run of ${new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : "";
  })();
  const name = namedRun || dateName;
  const layered = (() => {
    try {
      const l = JSON.parse(localStorage.getItem("forc_last_layered") || "null");
      return l && namedRun && String(namedRun).startsWith(l.name) ? l : null;
    } catch { return null; }
  })();
  const rows = state === "ready" ? sc.groups.flatMap((g) => g.rows).filter((r) => r.headline).slice(0, 4) : [];
  const d0 = sc?.disruption_start;
  const d1 = sc?.first_shortage_date;
  const headline = state === "ready"
    ? (d1 && d0 ? `The disruption starts ${vcLong(d0)}, but customers do not feel it until ${vcLong(d1)}.`
      : sc?.compared_to_copy ? "This scenario adds no customer shortage to what your network already has."
      : d1 ? `Customers first run short on ${vcLong(d1)}, with no disruption in this run.`
      : "No customer shortage in this scenario.")
    : state === "loading" ? "Loading the latest scenario result." : "The latest scenario result is not available yet.";
  return (
    <section className={shell} style={shellStyle} data-testid="latest-run-verdict">
      <p className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: "#9FD63A" }}>Scenario simulator · latest {name ? (namedRun ? `run: ${name}` : name) : "run"}</p>
      <p className="text-base font-semibold" style={{ color: "#E2E8F0" }}>{headline}</p>
      {layered && (
        <div className="mt-2 text-sm" style={{ color: "#CBD5E1" }}>
          <span className="text-[10px] uppercase tracking-widest mr-2" style={{ color: "#F4A742" }}>Layered disruptions</span>{layered.text}
          {layered.best && <p className="mt-1"><span style={{ color: "#9FD63A" }}>Best way through:</span> {layered.best}</p>}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => switchView("simulation")} className="px-4 py-2 rounded-lg text-sm font-bold" style={{ background: "#9CF700", color: "#020617" }}>Open the verdict and decision clock</button>
        {layered ? (
          <button onClick={() => { try { localStorage.setItem("forc_open_tab", "layered"); } catch { /* storage unavailable */ } switchView("simulation"); }}
            className="px-4 py-2 rounded-lg text-sm font-semibold border" style={{ borderColor: "rgba(159,214,58,0.35)", color: "#9FD63A" }}>Open Layered disruptions</button>
        ) : (
          <button onClick={runSample} className="px-4 py-2 rounded-lg text-sm font-semibold border" style={{ borderColor: "rgba(159,214,58,0.35)", color: "#9FD63A" }}>
            {/^sample/i.test(String(namedRun || "")) ? "Run the sample again" : "Try the sample scenario"}
          </button>
        )}
      </div>
    </section>
  );
}

export default function ControlTower({
  switchView,
  view,
  simulationHistory,
  onReloadRun,
  onRefreshHistory,
  onLogout,
  userPlan,
  locationsUrl,
  embedded = null,   // a page shown inside this shell instead of a Control Tower view (Simulate), Dec 20, 2026 item 20
}) {
  const repoRevenue = useRepoRevenue(simulationHistory);
  const [selectedFacility, setSelectedFacility] = useState(null);
  const [tourActive, setTourActive] = useState(() => {
    return localStorage.getItem("forc_tour_v2_done") !== "true";
  });

  function finishTour() {
    localStorage.setItem("forc_tour_v2_done", "true");
    setTourActive(false);
  }
  // The Today page's own tour, once per browser, the first time Today is shown (Dec 23, 2026).
  const [todayTour, setTodayTour] = useState(() => localStorage.getItem("forc_tour_today_v1_done") !== "true");
  function finishTodayTour() {
    localStorage.setItem("forc_tour_today_v1_done", "true");
    setTodayTour(false);
  }

  const handleFacilitySelect = React.useCallback((facility) => {
    setSelectedFacility(facility);
  }, []);

  const [userName, setUserName] = useState("");
  const [newsHeadlines, setNewsHeadlines] = useState([]);

  useEffect(() => {
    const fetchNews = async () => {
      try {
        const API_BASE = getApiBase();
        const res = await fetch(`${API_BASE}/api/news-feed`);
        const data = await res.json();
        if (data.status === "success" && data.headlines?.length) {
          // Supply-relevant headlines only: the feeds also carry crime, sport and politics (Dec 20, 2026 UI pass, item 5).
          const relevant = data.headlines.filter((h) => SUPPLY_NEWS.test(String(h.title || "")) && !OFF_TOPIC_NEWS.test(String(h.title || "")));
          setNewsHeadlines(relevant.length >= 4 ? relevant : data.headlines);
        }
      } catch (e) {
        console.error("❌ News feed failed:", e);
      }
    };
    fetchNews();
    const interval = setInterval(fetchNews, 60 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const [scenario, setScenario] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("currentScenario") || "{}");
    } catch {
      return {};
    }
  });
  const [scenarioName, setScenarioName] = useState(
    localStorage.getItem("currentScenarioName") || ""
  );

  function syncScenarioFromLocal() {
    try {
      const raw = localStorage.getItem("currentScenario");
      const name = localStorage.getItem("currentScenarioName") || "";
      setScenario(raw ? JSON.parse(raw) : {});
      setScenarioName(name);
    } catch {}
  }

  // Re-read the name when someone signs in: this page can stay mounted across a logout and a new login.
  useEffect(() => {
    // Fall back to the email inside the sign-in token: sessions from before this change stored no name.
    const fromToken = () => {
      try {
        const t = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
        const p = JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
        const sub = String(p.sub || p.identity || p.email || "");
        return sub.includes("@") ? (localStorage.getItem(`forc_name:${sub.toLowerCase()}`) || sub) : "";
      } catch { return ""; }
    };
    const read = () => setUserName(localStorage.getItem("userName") || fromToken());
    read();
    window.addEventListener("forc-auth", read);
    window.addEventListener("storage", read);
    return () => { window.removeEventListener("forc-auth", read); window.removeEventListener("storage", read); };
  }, []);

  useEffect(() => {
    syncScenarioFromLocal();
    const onStorage = (e) => {
      if (e.key === "currentScenario" || e.key === "currentScenarioName") {
        syncScenarioFromLocal();
      }
    };
    const onFocus = () => syncScenarioFromLocal();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  function applyScenario(data, name = "") {
    let clean = data || {};
    const label = name || clean.name || "Saved scenario";
    const rel = clean?.meta?.relative;
    if (rel && rel.facility) {
      const iso = (d) => d.toISOString().slice(0, 10);
      const start = new Date(Date.now() + (Number(rel.offsetDays) || 0) * 86400000);
      const end = new Date(start.getTime() + (Number(rel.durationDays) || 30) * 86400000);
      const sev = Number(rel.severity ?? 1);
      clean = { ...clean, disruptionScenarios: [{ facility: rel.facility, startDate: iso(start), endDate: iso(end), severity: sev, production_impact: sev, shipping_impact: sev }] };
    }
    const sampleDir = clean?.meta?.sampleDir;
    setScenario(clean);
    setScenarioName(label);
    try {
      const json = JSON.stringify(clean);
      localStorage.setItem("currentScenario", json);
      localStorage.setItem("currentScenarioJSON", json);
      localStorage.setItem("forc_active_scenario", json);
      localStorage.setItem("currentScenarioName", label);
      if (sampleDir) {
        localStorage.setItem("forc_sample_dir", sampleDir);
        localStorage.setItem("forc_sample_label", label);
        localStorage.setItem("forc_run_sample", "1");
      } else {
        localStorage.setItem("forc_exposure_sim", "1");
      }
    } catch {}
    switchView("simulation");
    try { window.dispatchEvent(new Event(sampleDir ? "forc-run-sample" : "forc-exposure-sim")); } catch {}
  }

  const resolvedPlan =
    normalizePlan(userPlan) || normalizePlan(localStorage.getItem("plan")) || "free";
  const proPlus = isProPlusPlan(resolvedPlan);

  const resolvedRole = (localStorage.getItem("role") || "").toString().trim().toLowerCase();
  const isAdmin = resolvedRole === "admin";

  const [activeView, setActiveViewRaw] = useState(() => {
    // Another screen (Layered disruptions) can ask to open a Control Tower view once.
    try { const v = localStorage.getItem("forc_ct_view"); if (v) { localStorage.removeItem("forc_ct_view"); return v; } } catch { /* storage unavailable */ }
    return view === "reports" ? "reports" : "dashboard";
  });
  // Landing (Dec 23, 2026, decided with the owner): an account with the Today switch on opens on Today, unless another
  // screen asked for a view or the user already picked one. The Dashboard stays one click away and is unchanged.
  const landedOnDefaultRef = useRef(activeView === "dashboard" && view !== "reports");
  const pickedViewRef = useRef(false);
  // Back from Simulate with this instance kept: take the view the sidebar link asked for.
  useEffect(() => {
    if (embedded) return;
    try { const v = localStorage.getItem("forc_ct_view"); if (v) { localStorage.removeItem("forc_ct_view"); setActiveViewRaw(v); } } catch { /* storage unavailable */ }
  }, [embedded]); // eslint-disable-line react-hooks/exhaustive-deps
  // Each page opens at its top: the content panel is shared, so its scroll position used to carry over.
  useEffect(() => { try { document.getElementById("ct-scroll")?.scrollTo(0, 0); } catch { /* old browsers */ } }, [activeView, !!embedded]);
  // The page the sidebar highlights: Simulate when it is shown inside this shell.
  const shownView = embedded ? "simulate" : activeView;
  // From inside an embedded page (Simulate), a sidebar link leaves that page for the Control Tower view it names.
  // Back from Stripe checkout: open Billing with the outcome (Dec 26, 2026). The query is removed so a refresh does
  // not repeat it.
  const [billingReturn, setBillingReturn] = useState(null);
  useEffect(() => {
    if (embedded) return;
    try {
      const u = new URL(window.location.href);
      const b = u.searchParams.get("billing");
      if (b === "success" || b === "canceled" || b === "done") {
        setBillingReturn(b);
        setActiveView("billing");
        u.searchParams.delete("billing");
        u.searchParams.delete("session_id");
        window.history.replaceState({}, "", u.pathname + (u.search ? u.search : ""));
      }
    } catch { /* old browsers */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Another page asks to move to a view, e.g. Early Warning's "Open in Today" (Dec 25, 2026).
  useEffect(() => {
    const on = (e) => { if (typeof e.detail === "string") setActiveView(e.detail); };
    window.addEventListener("forc:view", on);
    return () => window.removeEventListener("forc:view", on);
  });
  const setActiveView = (v) => {
    pickedViewRef.current = true;
    if (embedded) {
      try { localStorage.setItem("forc_ct_view", typeof v === "function" ? v(activeView) : v); } catch { /* storage unavailable */ }
      switchView && switchView("control");
    }
    setActiveViewRaw(v);
  };
  // Early Warning: which chain to open (from a Dashboard tile) and the unread alert count for the sidebar badge.
  const [earlyFocus, setEarlyFocus] = useState(null);
  const [cpUnseen, setCpUnseen] = useState(0);
  useEffect(() => {
    let live = true;
    const tok = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
    fetch(`${getApiBase()}/api/chokepoints/alerts`, { headers: { Authorization: `Bearer ${tok}` } })
      .then((r) => r.json()).then((b) => { if (live && b?.status === "ok") setCpUnseen(b.unseen || 0); }).catch(() => {});
    const onAlerts = (e) => setCpUnseen(e?.detail?.unseen || 0);
    window.addEventListener("forc-cp-alerts", onAlerts);
    return () => { live = false; window.removeEventListener("forc-cp-alerts", onAlerts); };
  }, []);
  const openEarlyWarning = (chain) => { setEarlyFocus(chain ? { chain, at: Date.now() } : null); setActiveView("early"); };
  // Today view (Dec 22, 2026): an extra page, shown only when the account's switch is on. The Dashboard is unchanged.
  const { on: todayOn, team: todayTeam } = useTodayCheck();
  const todayDigest = useTodayDigest(todayOn);
  useEffect(() => {
    if (!(todayOn && !embedded && landedOnDefaultRef.current && !pickedViewRef.current)) return;
    // With the team lens on, this browser's saved choice of where to open applies (Dec 24, 2026); otherwise Today, as before.
    const land = todayTeam ? readLanding() : "";
    setActiveViewRaw(land === "risk" ? "risk" : land === "dashboard" ? "dashboard" : "today");
  }, [todayOn, todayTeam]); // eslint-disable-line react-hooks/exhaustive-deps
  const todayHead = useTodayHeadline(todayOn && activeView === "dashboard");
  const [compareIds, setCompareIds] = useState([]);
  const [showCompare, setShowCompare] = useState(false);
  // Set when the unified attention panel's "Review in Risk Intelligence" is
  // clicked, so
  // RiskIntelligenceView mounts on the correct commodity/tab instead of
  // always defaulting to semiconductors/forward regardless of which trigger
  // the user actually clicked through on.
  const [riskIntelFocus, setRiskIntelFocus] = useState(null); // { commodity } | null

  const [kpiRange, setKpiRange] = useState("month");
  const [businessKpis, setBusinessKpis] = useState(null);

  const [kpiSectionVisibility, setKpiSectionVisibility] = useState({
    fulfillment: false,
    production: false,
    cost: false,
  });
  const toggleKpiSection = (section) =>
    setKpiSectionVisibility((prev) => ({ ...prev, [section]: !prev[section] }));

  const [chartType1, setChartType1] = useState("revenue");
  const [chartType2, setChartType2] = useState("onTime");
  const [ctNarrative, setCtNarrative] = useState("");
  const [todaySignals, setTodaySignals] = useState([]);   // the brief panel's items, listed in the Today table
  const [todayBrief, setTodayBrief] = useState(null);     // a brief opened from the Today table
  const [narrativeLoading, setNarrativeLoading] = useState(false);

  const API_BASE_CT = getApiBase();
  const [snapshot, setSnapshot] = useState(null);
  const [snapshotState, setSnapshotState] = useState("loading");
  const [showSnapshotCard, setShowSnapshotCard] = useState(false);
  const [moreMetrics, setMoreMetrics] = useState(false);
  const [showSuppliers, setShowSuppliers] = useState(false); // per-supplier table under Network health
  const [snapshotTry, setSnapshotTry] = useState(0);
  useEffect(() => {
    // Only the server's own "none" means no network. A failed request (server waking or restarting) keeps
    // "Connecting…" and tries again every 5 seconds for 90 seconds, then offers Retry, so an account with data
    // is never shown the upload card by mistake (Dec 25, 2026).
    let cancelled = false, timer = null;
    const started = Date.now();
    setSnapshotState("loading");
    const attempt = async () => {
      let res = null, body = {};
      try {
        const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
        res = await fetch(`${API_BASE_CT}/api/network-snapshot`, { headers: { Authorization: `Bearer ${token}` } });
        body = await res.json().catch(() => ({}));
      } catch { res = null; }
      if (cancelled) return;
      if (res && res.ok && body.status === "ok") { setSnapshot(body); setSnapshotState("ready"); return; }
      if (res && res.ok && body.status === "none") { setSnapshot(null); setSnapshotState("none"); return; }
      if (Date.now() - started < 90000) timer = setTimeout(attempt, 5000);
      else setSnapshotState("unreachable");
    };
    attempt();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [API_BASE_CT, snapshotTry]);
  const removeSnapshot = async () => {
    // Removing the network deletes everything stored with it, not just the data files.
    if (!window.confirm("Remove your network? This also deletes your decision briefs, Safety Stock proposals and accepted targets, Cost settings and part mapping. Your simulation runs stay in Simulation History.")) return;
    try {
      const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
      await fetch(`${API_BASE_CT}/api/network-snapshot`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    } catch {}
    setSnapshot(null); setSnapshotState("none"); setCtNarrative("");
  };
  const resetDemo = async () => {
    // Example network only: undo accepted Safety Stock buffers so the demo can be run again. Nothing else changes.
    if (!window.confirm("Reset the demo? Accepted Safety Stock buffers are cleared and their proposal goes back to waiting for Accept. Simulation runs, briefs and Cost settings stay as they are.")) return;
    try {
      const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
      await fetch(`${API_BASE_CT}/api/stock-targets/all`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "reset_demo" }) });
    } catch { /* network error: the reload shows the current state */ }
    window.location.assign("/control-tower");
  };
  const [exposure, setExposure] = useState(null);
  const [exposureState, setExposureState] = useState("idle");
  const [exposureExample, setExposureExample] = useState(false);
  useEffect(() => {
    if (!snapshot) { setExposure(null); setExposureState("idle"); return undefined; }
    let cancelled = false;
    setExposureState("loading");
    (async () => {
      try {
        const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
        const res = await fetch(`${API_BASE_CT}/api/network-exposure${exposureExample ? "?example=1" : ""}`, { headers: { Authorization: `Bearer ${token}` } });
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        setExposure(body);
        setExposureState(body.status === "ok" ? "ready" : body.status === "no_locations" ? "no_locations" : "none");
      } catch { if (!cancelled) setExposureState("error"); }
    })();
    return () => { cancelled = true; };
  }, [snapshot, exposureExample, API_BASE_CT]);
  const [siteParts, setSiteParts] = useState({});
  const [netCommodities, setNetCommodities] = useState([]);
  const [netRisk, setNetRisk] = useState(null);
  const [netRiskState, setNetRiskState] = useState("idle");
  useEffect(() => {
    if (!snapshot) { setNetRisk(null); setNetRiskState("idle"); return undefined; }
    let cancelled = false;
    setNetRiskState("loading");
    (async () => {
      try {
        const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
        const res = await fetch(`${API_BASE_CT}/api/network-risk`, { headers: { Authorization: `Bearer ${token}` } });
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        setNetRisk(body);
        setNetRiskState(body.status === "ok" ? "ready" : "none");
      } catch { if (!cancelled) setNetRiskState("error"); }
    })();
    return () => { cancelled = true; };
  }, [snapshot?.uploaded_at, snapshot?.source, API_BASE_CT]);
  const changeWindow = async (d) => {
    try {
      const token = localStorage.getItem("token") || localStorage.getItem("access_token") || "";
      const res = await fetch(`${API_BASE_CT}/api/network-snapshot?window_days=${d}`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json().catch(() => ({}));
      if (body && body.status === "ok" && Array.isArray(body.kpis)) setSnapshot(body);
    } catch { /* keep the current view */ }
  };
  const simulateExposure = (e) => {
    try {
      const days = e.hazard_type === "EQ" ? (e.severity === "high" ? 60 : 7) : ({ TC: 7, FL: 14, VO: 14, WF: 10 }[e.hazard_type] || 10);
      const sev = e.severity === "high" ? 1.0 : 0.5;
      const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const start = new Date();
      const end = new Date(start.getTime() + days * 86400000);
      const sc = {
        name: `Exposure: ${e.site}`,
        disruptionScenarios: [{ facility: e.site, startDate: iso(start), endDate: iso(end), severity: sev, production_impact: sev, shipping_impact: sev }],
        demandAdjustments: [], laneAdjustments: [], inventoryPolicies: [],
        meta: { source: "control_tower_exposure", site: e.site, hazard: e.title, distance_km: e.distance_km, notes: `Launched from Control Tower. ${e.hazard_label} ${e.distance_km} km from ${e.site}. Assumed ${days} days at severity ${sev} (illustrative duration, not a forecast).` },
      };
      localStorage.setItem("forc_active_scenario", JSON.stringify(sc));
      localStorage.setItem("currentScenarioJSON", JSON.stringify(sc));
      localStorage.setItem("currentScenarioName", sc.name);
      localStorage.setItem("forc_exposure_sim", "1");
      try { window.dispatchEvent(new Event("forc-exposure-sim")); } catch {}
    } catch (err) { console.warn("Could not pre-populate scenario:", err); }
    switchView("simulation");
  };
  const exposureKey = JSON.stringify((exposure?.exposures || []).filter((x) => !x.example).map((x) => `${x.site}|${x.hazard_type}`));
  const exposedSites = useMemo(() => {
    const coords = Object.fromEntries((exposure?.sites || []).map((x) => [x.name, x]));
    const best = {};
    (exposure?.exposures || []).forEach((e) => {
      const c = coords[e.site];
      if (!c) return;
      if (!best[e.site] || (e.severity === "high" && best[e.site].severity !== "high")) {
        best[e.site] = { name: e.site, lat: c.lat, lng: c.lon, severity: e.severity, label: `${e.hazard_label} ${e.distance_km} km away${e.example ? " (example)" : ""}` };
      }
    });
    return Object.values(best);
  }, [exposure]);
  const mapHealth = useMemo(() => {
    const risk = Object.fromEntries((netRisk?.sites || []).map((r) => [r.name, r]));
    return Object.fromEntries((exposure?.sites || []).filter((x) => x.status).map((x) => {
      const r = risk[x.name];
      const sp = siteParts[x.name];
      const top = sp && sp.length ? sp.reduce((a, b) => (b.score > a.score ? b : a)) : null;
      return [x.name, { status: x.status, reason: x.reason + (r ? `. ${r.country} country risk ${r.country_score} (${r.country_label.toLowerCase()}, AI-assessed)` : "") + (top ? `. ${sp.length} thin part${sp.length > 1 ? "s" : ""} on ${top.commodity_label} risk ${top.score}` : "") }];
    }));
  }, [exposure, netRisk, siteParts]);
  const mapLanes = useMemo(() => exposure?.lanes || [], [exposure]);
  // Starter questions for Ask your network, built from this network's own sites and commodities.
  const askExamples = useMemo(() => {
    const ex = [];
    const sites = exposure?.sites || [];
    const sup = sites.find((s) => s.status === "bad" && !/PLANT|OEM/i.test(s.name)) || sites.find((s) => /SUPPLIER|STERIL|MILL|DISTRIB|VENDOR/i.test(s.name));
    if (sup) ex.push(`What if ${sup.name} is down for six weeks?`);
    const c = netCommodities.find((x) => (x.score ?? 0) >= 55) || netCommodities[0];
    if (c) ex.push(`What happens if ${c.label} supply is cut in half for a month?`);
    ex.push("Which customer gets hit first if our thinnest part runs out?");
    return ex.slice(0, 3);
  }, [exposure, netCommodities]);
  // When a network snapshot is loaded, the map plots that network's own sites, so the map and the cards always describe the same network.
  const snapshotLocationsUrl = useMemo(() => {
    const rows = (exposure?.sites || []).filter((x) => Number.isFinite(Number(x.lat)) && Number.isFinite(Number(x.lon)));
    if (!rows.length) return null;
    const csv = ["Facility,Lat,Lon", ...rows.map((x) => `${String(x.name).replace(/,/g, " ")},${x.lat},${x.lon}`)].join("\n");
    return `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
  }, [exposure]);
  const hazardLinks = useMemo(() => {
    const coords = Object.fromEntries((exposure?.sites || []).map((x) => [x.name, x]));
    return (exposure?.exposures || []).filter((e) => e.hazard_lat != null && e.hazard_lon != null && coords[e.site]).map((e) => ({
      site: e.site, siteLat: coords[e.site].lat, siteLng: coords[e.site].lon, hazLat: e.hazard_lat, hazLng: e.hazard_lon,
      radiusKm: e.radius_km, distanceKm: e.distance_km, severity: e.severity,
    }));
  }, [exposure]);
  const snapAlerts = [...snapshotAlerts(snapshot), ...exposureAlerts(exposure)];
  // The map grows to the height of the site-risk column beside it, so neither leaves a gap.
  const mapCardRef = useRef(null);
  const riskColRef = useRef(null);
  const [mapH, setMapH] = useState(460);
  useEffect(() => {
    const card = mapCardRef.current, col = riskColRef.current;
    if (!card || !col || typeof ResizeObserver === "undefined") return undefined;
    const fit = () => {
      if (window.innerWidth < 1024) { setMapH(460); return; }
      setMapH((cur) => {
        const chrome = card.offsetHeight - cur;
        const want = Math.max(460, Math.round(col.offsetHeight - chrome));
        return Math.abs(want - cur) > 4 ? want : cur;
      });
    };
    const ro = new ResizeObserver(fit);
    ro.observe(col);
    window.addEventListener("resize", fit);
    fit();
    return () => { ro.disconnect(); window.removeEventListener("resize", fit); };
  }, [activeView, Boolean(snapshot)]);

  // What needs the user: shared by the alert band at the top and the decision list.
  const worst = !snapshot ? null : snapshot.kpis.find((k) => k.status === "bad") || snapshot.kpis.find((k) => k.status === "watch");
  const recommended = worst ? {
    short: `${worst.label} ${snapFmt(worst.value, worst.unit)}`,
    status: worst.status,
    title: `${worst.label} is ${snapFmt(worst.value, worst.unit)}${worst.delta ? ` (${snapDelta(worst, snapshot.window_days).split(" · ")[0].toLowerCase()})` : ""}`,
    sub: SNAP_ACTIONS[worst.key] || worst.hint,
    onSimulate: () => {
          try {
            const baselineScenario = {
              name: "Control Tower Baseline", disruptionScenarios: [], demandAdjustments: [], laneAdjustments: [], inventoryPolicies: [],
              meta: { source: "control_tower", serviceLevel: snapFmt(snapByKey.service_level?.value, "%"), backorders: snapFmt(snapByKey.backorder_units?.value, "units"), notes: `Launched from Control Tower. Network snapshot as of ${snapshot.as_of}.` },
            };
            localStorage.setItem("forc_active_scenario", JSON.stringify(baselineScenario));
            localStorage.setItem("currentScenarioJSON", JSON.stringify(baselineScenario));
            localStorage.setItem("currentScenarioName", "Control Tower Baseline");
            localStorage.setItem("forc_exposure_sim", "1");
            try { window.dispatchEvent(new Event("forc-exposure-sim")); } catch (e2) { }
          } catch (e) { console.warn("Could not pre-populate scenario:", e); }
          switchView("simulation");
        },
  } : null;
  const decisionItems = useDecisionItems(API_BASE_CT, snapshot ? netCommodities : [], recommended, activeView);
  const snapByKey = Object.fromEntries((snapshot?.kpis || []).map((k) => [k.key, k]));

  const chartOptions = [
    { value: "shipments",   label: "📦 Outbound Shipments" },
    { value: "utilization", label: "🏭 Facility Utilization" },
    { value: "inventory",   label: "📦 Inventory Levels" },
    { value: "leadTime",    label: "📈 Lead Time Trends" },
    { value: "revenue",     label: "💰 Revenue at Risk" },
    { value: "onTime",      label: "🕒 Supplier On-Time Rate" },
    { value: "expedite",    label: "⚡ Expedited Orders" },
  ];

  const chartMeta = {
    shipments:   { title: "Outbound Throughput Trend",      subtitle: "Network shipment activity across the selected horizon",          footer: "Basis: monitored outbound volume" },
    utilization: { title: "Facility Utilization Trend",     subtitle: "Capacity pressure across key operating regions",                footer: "Basis: blended facility utilization" },
    inventory:   { title: "Inventory Position Trend",       subtitle: "Overall inventory movement across the network",                 footer: "Basis: monitored inventory levels" },
    leadTime:    { title: "Lead Time Trend",                subtitle: "Transit and supplier response timing over time",               footer: "Basis: average end-to-end lead time" },
    revenue:     { title: "Revenue at Risk Trend",          subtitle: "Estimated business exposure from current network conditions",   footer: "Basis: exposure estimate from monitored disruptions" },
    onTime:      { title: "Supplier Reliability Trend",     subtitle: "Inbound supplier on-time performance over time",               footer: "Basis: supplier on-time delivery rate" },
    expedite:    { title: "Expedite Pressure Trend",        subtitle: "Operational stress indicated by expedited order activity",      footer: "Basis: expedited order share" },
  };

  // One AI narrative per distinct network and hazard picture: the effect re-fires on re-renders that change nothing
  // the narrative depends on, and each call costs a model request.
  const narrativeSigRef = useRef("");
  useEffect(() => {
    if (!snapshot) { setCtNarrative(""); narrativeSigRef.current = ""; return; }
    if (exposureState === "loading") return;
    const sig = [snapshot.as_of, snapshot.uploaded_at, snapshot.window_days,
      ...(exposure?.exposures || []).filter((x) => !x.example).slice(0, 3).map((x) => `${x.site}:${x.title}`)].join("|");
    if (sig === narrativeSigRef.current) return;
    narrativeSigRef.current = sig;
    const fetchNarrative = async () => {
      setNarrativeLoading(true);
      try {
        const res = await fetch(`${API_BASE_CT}/api/control-tower/narrative`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token") || localStorage.getItem("access_token") || ""}` },
          body: JSON.stringify({
            snapshot: {
              as_of: snapshot.as_of, window_days: snapshot.window_days, source: snapshot.source,
              kpis: (snapshot.kpis || []).map((k) => ({ label: k.label, value: k.value, prior: k.prior, unit: k.unit, trend: k.trend, status: k.status, n: k.n })),
              worst: snapshot.worst,
              exposures: (exposure?.exposures || []).filter((x) => !x.example).slice(0, 3).map((x) => ({ site: x.site, hazard: x.title, distance_km: x.distance_km, severity: x.severity, past_due_units: x.past_due_units, overdue_pos: x.overdue_pos })),
            },
          }),
        });
        const data = await res.json();
        if (data.status === "success") setCtNarrative(data.narrative);
      } catch (e) {
        console.warn("Control tower narrative failed:", e);
      } finally {
        setNarrativeLoading(false);
      }
    };
    fetchNarrative();
  }, [snapshot, API_BASE_CT, exposureState, exposureKey]);



  const kpiMeta = [
    { key: "totalFacilities",    label: "Network Facilities",      trend: "up",      delta: { day: "Network scope unchanged vs yesterday",    week: "Network scope unchanged vs last week",    month: "Network scope unchanged vs last month",    ytd: "Network scope unchanged vs start of year" } },
    { key: "activeIncidents",    label: "Active Incidents",        trend: "down",    risk: "high", delta: { day: "↓ 3 vs yesterday",          week: "↓ 4 vs last week",          month: "↓ 7 vs last month",          ytd: "↓ 13 vs start of year" } },
    { key: "shipments",          label: "Outbound Shipments",      trend: "neutral", delta: { day: "Flat vs yesterday",                        week: "↑ 4% vs last week",          month: "↑ 7% vs last month",          ytd: "↑ 12% vs start of year" } },
    { key: "disruptionPercent",  label: "Disruption %",            trend: "up",      risk: "high", delta: { day: "↑ 0.1 pts vs yesterday",    week: "Flat vs last week",          month: "↑ 0.2 pts vs last month",    ytd: "↓ 0.3 pts vs start of year" } },
    { key: "serviceLevel",       label: "Service Level",           trend: "up",      delta: { day: "↑ 0.2 pts vs yesterday",                  week: "↑ 0.1 pts vs last week",    month: "↑ 0.4 pts vs last month",    ytd: "↑ 0.9 pts vs start of year" } },
    { key: "avgLeadTime",        label: "Avg Lead Time (days)",    trend: "down",    delta: { day: "↓ 0.1 days vs yesterday",                 week: "↓ 0.1 days vs last week",   month: "↓ 0.3 days vs last month",   ytd: "↓ 0.6 days vs start of year" } },
    { key: "revenueAtRisk",      label: "Revenue at Risk",         trend: "up",      delta: { day: "↓ $0.2M vs yesterday",                    week: "↓ $0.2M vs last week",      month: "↓ $0.5M vs last month",      ytd: "↓ $0.9M vs start of year" } },
    { key: "backorders",         label: "Backorder Volume",        trend: "down",    risk: "high", delta: { day: "↓ 50 vs yesterday",         week: "↓ 80 vs last week",         month: "↓ 130 vs last month",        ytd: "↓ 270 vs start of year" } },
    { key: "capacityUtilization",label: "Capacity Utilization",    trend: "up",      delta: { day: "↑ 0.4 pts vs yesterday",                  week: "↑ 1.5 pts vs last week",    month: "↑ 2.5 pts vs last month",    ytd: "↑ 3.2 pts vs start of year" } },
    { key: "supplierOnTime",     label: "Supplier On-Time Rate",   trend: "up",      delta: { day: "↑ 0.2 pts vs yesterday",                  week: "↑ 0.7 pts vs last week",    month: "↑ 1.1 pts vs last month",    ytd: "↑ 1.9 pts vs start of year" } },
    { key: "expeditedOrders",    label: "Expedited Orders",        trend: "down",    delta: { day: "↓ 0.1 pts vs yesterday",                  week: "↓ 0.2 pts vs last week",    month: "↓ 0.5 pts vs last month",    ytd: "↓ 0.9 pts vs start of year" } },
    { key: "cycleTime",          label: "Order Cycle Time (days)", trend: "neutral", delta: { day: "Flat vs yesterday",                        week: "↓ 0.3 days vs last week",   month: "↓ 0.6 days vs last month",   ytd: "↓ 1.5 days vs start of year" } },
  ];

  const executiveKpiKeys = ["activeIncidents", "serviceLevel", "revenueAtRisk", "backorders", "avgLeadTime", "supplierOnTime"];

  const networkContext = {
    monitoredRegions: 12,
    activeFeeds: ["USGS", "NOAA", "GDACS", "Internal Alerts"],
    refreshCadence: "15 min",
    timezoneLabel: "ET",
  };

  const renderChart = (type) => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug"];
    const chartConfigs = {
      shipments:   { type: Bar,  data: [2, 3, 5, 4, 3, 4, 2, 1], label: "Outbound Shipments", color: "#1D625B" },
      utilization: { type: Line, data: [{ label: "East", data: [61, 74, 92, 86, 81, 96, 98, 108], color: "#1D625B" }, { label: "West", data: [42, 56, 61, 66, 62, 71, 79, 88], color: "#F59E0B" }] },
      inventory:   { type: Bar,  data: [100, 92, 81, 86, 77, 71, 67, 62], label: "Inventory", color: "#3B82F6" },
      leadTime:    { type: Line, data: [6.0, 5.9, 5.7, 5.8, 5.5, 5.4, 5.2, 5.1], label: "Lead Time (days)", color: "#10B981" },
      revenue:     { type: Bar,  data: [4.8, 4.7, 4.5, 4.4, 4.1, 4.0, 3.9, 3.85], label: "Revenue at Risk ($M)", color: "#1D625B" },
      onTime:      { type: Line, data: [91.2, 91.4, 92.0, 92.3, 92.7, 92.9, 93.1, 93.2], label: "On-Time Rate (%)", color: "#6366F1" },
      expedite:    { type: Bar,  data: [5.1, 5.0, 4.85, 4.7, 4.65, 4.45, 4.35, 4.2], label: "Expedited Orders (%)", color: "#F59E0B" },
    };
    const config = chartConfigs[type];
    if (!config) return null;
    const ChartComponent = config.type;
    const dataset = Array.isArray(config.data)
      ? [{ label: config.label, data: config.data, backgroundColor: config.color, borderColor: config.color, fill: false, tension: 0.3 }]
      : config.data.map((d) => ({ ...d, borderColor: d.color, fill: false, tension: 0.3 }));
    return (
      <ChartComponent
        data={{ labels: months, datasets: dataset }}
        options={{ responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "top" } } }}
      />
    );
  };

  const goToBilling = () => setActiveView("billing");
  // Narrow windows (under 900 px): the sidebar hides behind a Menu button and slides in over the page (Dec 26, 2026).
  const [navOpen, setNavOpen] = useState(false);

  return (
    <div className="flex h-screen font-sans overflow-hidden" style={{ background: "radial-gradient(circle at top left, #0B3D2E 0, #020617 40%, #020617 100%)" }}>

      {/* ── Sidebar ── */}
      <style>{`.forc-menu-btn{display:none} @media (max-width: 899px){ .forc-aside{position:fixed;left:0;top:0;z-index:60;transform:translateX(-100%);transition:transform .2s ease;box-shadow:8px 0 24px rgba(0,0,0,.45)} .forc-aside.forc-open{transform:none} .forc-menu-btn{display:inline-flex} .forc-scrim{display:block} } .forc-scrim{display:none}`}</style>
      {navOpen ? <div className="forc-scrim" onClick={() => setNavOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 55, background: "rgba(0,0,0,.4)" }} /> : null}
      <aside className={`forc-aside w-64 bg-[#0a2e22] text-white p-6 space-y-6 h-screen overflow-y-auto${navOpen ? " forc-open" : ""}`}
             onClick={(e) => { if (e.target.closest && e.target.closest("a,button")) setNavOpen(false); }}>
        <div className="flex items-center justify-center mb-4">
          <img src="/logo-horizontal-dark.png" alt="FOR-C Logo" className="h-12 w-auto" />
        </div>

        <div className="flex flex-col items-center space-y-2">
          {/* Initials, not a photo: every account sees its own user here. */}
          <div aria-hidden="true" className="h-20 w-20 rounded-full border-2 border-white/70 shadow-md flex items-center justify-center text-2xl font-semibold"
            style={{ background: "#1E2A33", color: "#9FD63A" }}>
            {initials(userName)}
          </div>
          <div className="text-sm font-semibold text-white">{displayName(userName) || "User"}</div>
          <div className="text-[11px] opacity-80 bg-white/10 rounded px-2 py-0.5">
            {(resolvedPlan || "FREE").toUpperCase()}
          </div>
        </div>

        <div className="space-y-5">

          {/* ── Monitor ── */}
          <div>
            <h2 className="text-xs uppercase tracking-wider text-gray-400 mb-2">Monitor</h2>
            <ul className="space-y-2 text-sm">
              {todayOn && (
                <li>
                  <a
                    onClick={() => setActiveView("today")}
                    className={`block cursor-pointer ${shownView === "today" ? "text-lime-300" : "hover:underline"}`}
                  >
                    ⭐ Today
                    {todayDigest && todayDigest.decisions > 0 && (() => {
                      const urgent = todayDigest.late + todayDigest.overdue;
                      const tip = [`${todayDigest.decisions} decision${todayDigest.decisions === 1 ? "" : "s"} to make`,
                        todayDigest.late ? `${todayDigest.late} late` : "", todayDigest.overdue ? `${todayDigest.overdue} action${todayDigest.overdue === 1 ? "" : "s"} overdue` : "",
                        todayDigest.fresh ? `${todayDigest.fresh} new since ${todayDigest.from}` : "", todayDigest.inProgress ? `${todayDigest.inProgress} in progress` : ""].filter(Boolean).join(" · ");
                      return (
                        <span title={tip} aria-label={tip} style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, borderRadius: 8, padding: "0 6px",
                          color: urgent ? "#0B1418" : "#CBD5E1", background: urgent ? "#F59E8B" : "rgba(148,163,184,0.18)",
                          border: urgent ? "1px solid #F59E8B" : "1px solid rgba(148,163,184,0.35)" }}>
                          {todayDigest.fresh ? `${todayDigest.fresh} new · ` : ""}{todayDigest.decisions}{urgent ? ` · ${urgent} late` : ""}
                        </span>
                      );
                    })()}
                  </a>
                </li>
              )}
              <li>
                <a
                  onClick={() => setActiveView("dashboard")}
                  className={`block cursor-pointer ${shownView === "dashboard" ? "text-lime-300" : "hover:underline"}`}
                >
                  📊 Network health
                </a>
              </li>

              {/* ── Early Warning: the chokepoint and signal-chain loop, one click from anywhere ── */}
              <li>
                <a
                  onClick={() => openEarlyWarning(null)}
                  className={`block cursor-pointer ${shownView === "early" ? "text-lime-300" : "hover:underline"}`}
                  style={shownView === "early" ? {} : { color: "#9FD63A" }}
                >
                  🚨 Early Warning
                  {cpUnseen > 0 && !(snapshot && netCommodities.length > 0 && !netCommodities.some((c) => c.key === "semiconductors_mlcc")) && (
                    // Unread alerts, not decisions: the alert band owns the decision count, so this badge is quiet and says "new" (Dec 19, 2026).
                    <span title={`${cpUnseen} unread alert${cpUnseen === 1 ? "" : "s"}`} style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: "#CBD5E1", background: "rgba(148,163,184,0.18)", border: "1px solid rgba(148,163,184,0.35)", borderRadius: 8, padding: "0 6px" }}>{cpUnseen} new</span>
                  )}
                </a>
              </li>

              {/* ── v3: Risk Intelligence ── */}
              <li>
                <a
                  onClick={() => {
                    setRiskIntelFocus(null); // clear any stale focus from a previous attention-panel click
                    setActiveView("risk");
                  }}
                  className={`block cursor-pointer ${shownView === "risk" ? "text-lime-300" : "hover:underline"}`}
                >
                  🔭 Risk Intelligence
                </a>
              </li>

              <li>
                <a
                  onClick={() => setActiveView("safetystock")}
                  className={`block cursor-pointer ${shownView === "safetystock" ? "text-lime-300" : "hover:underline"}`}
                >
                  🛡️ Safety Stock
                </a>
              </li>
            </ul>
          </div>

          {/* ── Simulate ── */}
          <div id="tour-nav-deeper">
            <h2 className="text-xs uppercase tracking-wider text-gray-400 mb-2">Simulate</h2>
            <ul className="space-y-2 text-sm">
              <li>
                <a onClick={() => switchView("simulation")} className={`block cursor-pointer ${shownView === "simulate" ? "text-lime-300" : "hover:underline"}`}>
                  🚀 Simulate
                </a>
              </li>

              <li>
                <a
                  onClick={() => setActiveView("simulations")}
                  className={`block cursor-pointer ${shownView === "simulations" ? "text-lime-300" : "hover:underline"}`}
                >
                  🧪 Simulation History
                </a>
              </li>

              <li>
                <a
                  onClick={() => { syncScenarioFromLocal(); setActiveView("scenario"); }}
                  className={`block cursor-pointer ${shownView === "scenario" ? "text-lime-300" : "hover:underline"}`}
                >
                  📝 Scenario Library
                </a>
              </li>
            </ul>
          </div>

          {/* ── Account ── */}
          <div>
            <h2 className="text-xs uppercase tracking-wider text-gray-400 mb-2">Account</h2>
            <ul className="space-y-2 text-sm">
              <li>
                <a
                  onClick={() => setActiveView("reports")}
                  className={`block cursor-pointer ${shownView === "reports" ? "text-lime-300" : "hover:underline"}`}
                >
                  📊 Reports
                </a>
              </li>

              <li>
                <a
                  onClick={() => setActiveView("billing")}
                  className={`block cursor-pointer ${shownView === "billing" ? "text-lime-300" : "hover:underline"}`}
                >
                  💸 Billing
                </a>
              </li>

              <li>
                <a onClick={() => switchView("about")} className="hover:underline block cursor-pointer">
                  📘 About FOR-C
                </a>
              </li>

              {isAdmin && (
                <li>
                  <a
                    onClick={() => setActiveView("admin")}
                    className={`block cursor-pointer ${shownView === "admin" ? "text-lime-300" : "hover:underline"}`}
                  >
                    🛠 Admin
                  </a>
                </li>
              )}
            </ul>
          </div>

          {/* ── Utility ── */}
          <div className="pt-3 border-t" style={{ borderColor: "rgba(255,255,255,0.08)" }}>
            <ul className="space-y-2 text-sm pt-3">
              <li>
                <a
                  onClick={() => { if (todayOn) { setTodayTour(true); setActiveView("today"); } else { setTourActive(true); setActiveView("dashboard"); } }}
                  className="block cursor-pointer hover:underline"
                  style={{ color: "#9FD63A" }}
                >
                  🗺 Start Tour
                </a>
              </li>
            </ul>
          </div>

        </div>
      </aside>

      {/* ── Main column ── */}
      <main className="flex-1 min-w-0 min-h-0 flex flex-col">

        {/* Sticky header */}
        <div className="sticky top-0 z-10 border-b backdrop-blur" style={{ background: "rgba(2,6,23,0.85)", borderColor: "#123528" }}>
          <div className="flex items-center justify-between px-6 py-3">
            <button type="button" className="forc-menu-btn items-center rounded-lg border px-2.5 py-1 text-sm mr-3" aria-label="Open the menu"
                    onClick={() => { setNavOpen(true); try { window.dispatchEvent(new Event("forc:nav-open")); } catch { /* old browsers */ } }} style={{ borderColor: "#123528", color: "#E2E8F0" }}>☰ Menu</button>
            <h1 className="text-2xl font-bold" style={{ color: "#9FD63A" }}>{embedded ? "Simulate" : (({ today: "Today", early: "Early Warning", risk: "Risk Intelligence", safetystock: "Safety Stock", dashboard: "Network health", simulations: "Simulation History", scenario: "Scenario Library", reports: "Reports", billing: "Billing", admin: "Admin" })[activeView] || "Control Tower")}</h1>
            <button
              onClick={onLogout || (() => {})}
              className="inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-medium transition"
              style={{ color: "#94A3B8", borderColor: "#355e52", background: "rgba(2,6,23,0.45)" }}
              title="Sign out"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 3h4a2 2 0 0 1 2 2v3" />
                <path d="M10 17l-5-5l5-5" />
                <path d="M21 12H5" />
                <path d="M15 21h4a2 2 0 0 0 2-2v-3" />
              </svg>
              Logout
            </button>
          </div>
        </div>

        {/* Scrollable content */}
        <div id="ct-scroll" className="flex-1 overflow-y-auto p-6">
          {/* Sent from Today's side panel: the way back to the same row (Dec 24, 2026). Nothing shows unless the panel stored a row. */}
          {todayOn && (embedded || activeView !== "today") && <BackToToday onBack={() => setActiveView("today")} />}
          {embedded ? embedded : (<>

          {/* ── v3: Risk Intelligence view ── */}
          {activeView === "risk" && (
            <section className="mt-2">
              <RiskIntelligenceView
                switchView={switchView}
                initialTab={riskIntelFocus ? "triggers" : undefined}
                initialCommodity={riskIntelFocus?.commodity}
              />
            </section>
          )}

          {/* ── Today (behind the account switch) ── */}
          {activeView === "today" && (
            <section className="mt-2">
              <TodayView
                renderMap={(health, focus) => (
                  <MapView
                    focusSites={focus}
                    locationsUrl={snapshotLocationsUrl || locationsUrl || simulationHistory?.[0]?.locations_url || GLOBAL_LOCATIONS_URL}
                    onFacilitySelect={handleFacilitySelect}
                    exposedSites={exposedSites}
                    siteHealth={{ ...mapHealth, ...health }}
                    lanes={mapLanes}
                    hazardLinks={hazardLinks}
                    autoFit
                    fitLeft={120}
                    height="460px"
                  />
                )}
                networkStrip={snapshot ? <NetworkFlow snapshot={snapshot} sites={exposure?.sites} apiBase={API_BASE_CT} /> : null}
                signals={snapshot ? todaySignals : []}
                renderActions={(g) => g.kind === "chain" && g.stage === "act" && g.chain_parts?.length ? (
                  <ChainBriefNote g={g} onOpen={setTodayBrief} />
                ) : null}
                renderSignalActions={(x) => (
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    {x.brief && <BriefButton compact scenario={x.brief.scenario} commodity={x.brief.commodity} config={x.brief.config}
                                             onOpen={(id) => { setTodayBrief(id); if (onRefreshHistory) onRefreshHistory(); }} />}
                    {x.onReview && (
                      <button type="button" onClick={x.onReview} className="text-[12px] font-semibold px-3 py-1.5 rounded-lg"
                              style={{ background: "rgba(159,214,58,0.12)", color: "#9FD63A", border: "1px solid rgba(159,214,58,0.4)" }}>
                        Review
                      </button>
                    )}
                  </div>
                )}
                sections={snapshot ? {
                  brief: (
                    <UnifiedAttentionPanel
                      hideList
                      narrativeLabel="How the network is running · last 30 days"
                      onItems={setTodaySignals}
                      kpis={null}
                      alertsOverride={snapAlerts}
                      hasKpiData={Boolean(snapshot)}
                      ctNarrative={ctNarrative}
                      narrativeLoading={narrativeLoading}
                      onOpenRiskIntelligence={({ commodity } = {}) => { setRiskIntelFocus({ commodity }); setActiveView("risk"); }}
                      onOpenSafetyStock={() => setActiveView("safetystock")}
                      commodityKeys={netCommodities.map((c) => c.key)}
                      simulationHistory={simulationHistory}
                      onReloadRun={onReloadRun}
                      onRefreshHistory={onRefreshHistory}
                    />
                  ),
                  ask: <AskNetworkCard compact apiBase={API_BASE_CT} examples={askExamples} simulationHistory={simulationHistory}
                                       onReloadRun={onReloadRun} onRefreshHistory={onRefreshHistory} />,
                  watchLog: <WatchLogCard compact slim />,
                  briefs: (
                    <BriefsCard asStressTests onOpenRun={(runId) => {
                      const e = (simulationHistory || []).find((x) => (x.run_id || x.id) === runId);
                      if (e && onReloadRun) onReloadRun(e); else if (onRefreshHistory) onRefreshHistory();
                    }} />
                  ),
                  latestRun: <LatestRunVerdict simulationHistory={simulationHistory} switchView={switchView} />,
                  // For the combined layout (Dec 24, 2026): the Dashboard's own panels, unchanged, placed by Today.
                  riskSide: (
                    <>
                      <NetworkRiskCard risk={netRisk} state={netRiskState} onSelectSite={handleFacilitySelect} onOpenRisk={() => { setRiskIntelFocus(null); setActiveView("risk"); }} />
                      <ExposureBlock exposure={exposure} state={exposureState} example={exposureExample} setExample={setExposureExample}
                        onAddLocations={() => setShowSnapshotCard(true)} onSimulate={simulateExposure} />
                    </>
                  ),
                  riskCountries: <NetworkRiskCard risk={netRisk} state={netRiskState} onSelectSite={handleFacilitySelect} onOpenRisk={() => { setRiskIntelFocus(null); setActiveView("risk"); }} />,
                  riskExposure: <ExposureBlock exposure={exposure} state={exposureState} example={exposureExample} setExample={setExposureExample}
                                  onAddLocations={() => setShowSnapshotCard(true)} onSimulate={simulateExposure} />,
                  partsAtRisk: <PartsAtRiskCard onSiteParts={setSiteParts} onCommodities={setNetCommodities} apiBase={API_BASE_CT} refreshKey={`${snapshot?.uploaded_at}|${snapshot?.source}`} onSelectSite={handleFacilitySelect} onOpenRisk={() => { setRiskIntelFocus(null); setActiveView("risk"); }} />,
                  kpiGrid: (() => {
                    const trendMap = { better: "up", worse: "down", flat: "neutral" };
                    const head = (snapshot.kpis || []).filter((k) => k.headline).slice(0, 6);
                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {head.map((k) => (
                          <KpiCard key={k.key} value={snapFmt(k.value, k.unit)} label={k.label} trend={trendMap[k.trend]}
                                   risk={k.status === "bad" ? "high" : k.status === "watch" ? "medium" : undefined} deltaText={snapDelta(k, snapshot.window_days)} />
                        ))}
                      </div>
                    );
                  })(),
                  briefsAll: (
                    <BriefsCard onOpenRun={(runId) => {
                      const e = (simulationHistory || []).find((x) => (x.run_id || x.id) === runId);
                      if (e && onReloadRun) onReloadRun(e); else if (onRefreshHistory) onRefreshHistory();
                    }} />
                  ),
                } : {}}
                headlines={newsHeadlines}
                onOpenChain={(id) => openEarlyWarning(id)}
                onOpenDashboard={() => setActiveView("dashboard")}
                onOpenPlan={switchView ? (g) => {
                  // Test it in Simulate starts from the decision, not a blank baseline (Dec 26, 2026).
                  if (g && g.sim_scenario) applyScenario(g.sim_scenario, g.sim_scenario.name);
                  else switchView("simulation");
                } : undefined}
                onOpenBuffer={() => setActiveView("safetystock")}
                onOpenScreening={() => setActiveView("risk")}
                onOpenBrief={setTodayBrief}
              />
              {todayBrief && <BriefView briefId={todayBrief} onClose={() => setTodayBrief(null)}
                                        onOpenRun={onReloadRun ? (runId) => {
                                          const e = (simulationHistory || []).find((x) => (x.run_id || x.id) === runId);
                                          if (e) { setTodayBrief(null); onReloadRun(e); } else if (onRefreshHistory) onRefreshHistory();
                                        } : null} />}
            </section>
          )}

          {/* ── Early Warning ── */}
          {activeView === "early" && (
            <section className="mt-2">
              <EarlyWarningView switchView={switchView} focus={earlyFocus} commodityKeys={snapshot ? netCommodities.map((c) => c.key) : null}
                {...(snapshot && netCommodities.length > 0 && !netCommodities.some((c) => c.key === "semiconductors_mlcc") ? { preferredEdition: "medtech", hideEditions: ["industrial"] } : {})} />
            </section>
          )}

          {/* ── v3: Safety Stock Monitor ── */}
          {activeView === "safetystock" && (
            <section className="mt-2">
              <SafetyStockView onOpenToday={() => setActiveView("today")} />
            </section>
          )}

          {/* ── Dashboard ── */}
          {activeView === "dashboard" && (
            <>
              <div className="mb-2 text-lg" style={{ color: "#94A3B8" }}>
                {snapshotState === "none" ? "Welcome" : "Welcome back"}, <strong style={{ color: "#E2E8F0" }}>{(displayName(userName) || "there").split(/\s+/)[0]}</strong> 👋
              </div>

              {scenarioName && (
                <div className="mt-1 mb-4 text-sm flex items-center gap-2" style={{ color: "#94A3B8" }}>
                  Active scenario: <span className="font-semibold" style={{ color: "#E2E8F0" }}>{scenarioName}</span>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        localStorage.removeItem("forc_active_scenario");
                        localStorage.removeItem("currentScenarioJSON");
                        localStorage.removeItem("currentScenarioName");
                      } catch {}
                      setScenarioName("");
                    }}
                    className="ml-1 hover:text-red-400 transition text-xs font-bold"
                    style={{ color: "#64748B" }}
                    title="Clear active scenario"
                  >
                    ✕
                  </button>
                </div>
              )}

              {snapshotState === "loading" && (
                <div className="mb-4 rounded-xl px-4 py-3 text-sm animate-pulse" style={{ background: "#111B21", border: "1px solid #1f3a2e", color: "#94A3B8" }}>
                  Connecting to your network data. The server can take up to a minute to wake up.
                </div>
              )}
              {snapshotState === "unreachable" && (
                <div className="mb-4 rounded-xl px-4 py-3 text-sm flex flex-wrap items-center gap-3" style={{ background: "#111B21", border: "1px solid #1f3a2e", color: "#94A3B8" }} data-testid="snapshot-unreachable">
                  Could not reach the server to load your network data. Your data is safe; this is a connection problem.
                  <button type="button" onClick={() => setSnapshotTry((n) => n + 1)} className="px-3 py-1 rounded-lg text-sm font-semibold border" style={{ borderColor: "rgba(159,214,58,0.35)", color: "#9FD63A" }}>Retry</button>
                </div>
              )}
              {(snapshotState === "none" || snapshotState === "ready") && (!snapshot || showSnapshotCard) && (
                <SnapshotDataCard apiBase={API_BASE_CT} onCancel={snapshot ? () => setShowSnapshotCard(false) : null} onLoaded={(body) => {
                  setSnapshot(body); setSnapshotState("ready"); setShowSnapshotCard(false);
                  // Sent here by Today's "Upload your files": back to Today once the data is in (Dec 25, 2026).
                  let back = false;
                  try { back = sessionStorage.getItem("forc_return_today") === "1"; sessionStorage.removeItem("forc_return_today"); } catch { /* storage unavailable */ }
                  if (back && todayOn) setActiveView("today");
                }} />
              )}
              {snapshot && showSnapshotCard && <IngestKeysCard apiBase={API_BASE_CT} />}

              {newsHeadlines.length > 0 && (
                <div id="tour-ticker" className="rounded-xl overflow-hidden mb-4" style={{ background: "#111B21", border: "1px solid #1f3a2e" }}>
                  <div className="flex items-center">
                    <div className="px-3 py-2 text-[10px] font-bold tracking-widest uppercase whitespace-nowrap flex-shrink-0" style={{ background: "#9FD63A", color: "#111B21" }}>
                      LIVE INTEL
                    </div>
                    <div className="overflow-hidden flex-1 relative">
                      {/* Constant reading speed (about 35 px a second) however many headlines there are; hover pauses it so a headline can be read or clicked. */}
                      <div className="forc-ticker flex gap-12 py-2 px-4 whitespace-nowrap" style={{ animation: `ticker-scroll ${Math.max(60, Math.round(newsHeadlines.reduce((n, h) => n + String(h.source || "").length + String(h.title || "").length, 0) * 0.17 + newsHeadlines.length * 1.4))}s linear infinite`, display: "inline-flex" }}>
                        {[...newsHeadlines, ...newsHeadlines].map((h, idx) => (
                          <a key={idx} href={h.link} target="_blank" rel="noreferrer" className="text-[11px] hover:underline flex-shrink-0" style={{ color: "#e2e8e0" }}>
                            <span style={{ color: "#2EC4A6", marginRight: 6 }}>{h.source}</span>
                            {h.title}
                          </a>
                        ))}
                      </div>
                    </div>
                  </div>
                  <style>{`@keyframes ticker-scroll { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } } .forc-ticker:hover { animation-play-state: paused !important; } @media (prefers-reduced-motion: reduce) { .forc-ticker { animation: none !important; } }`}</style>
                </div>
              )}

              {/* 0. How urgent. Only once a network is loaded: before that there is nothing of the user's to decide on. */}
              {/* One count across both pages (Dec 23, 2026): the band lists every signal; Today groups them into decisions. */}
              {snapshot && todayHead && todayHead.decisions != null && (
                <div className="mb-3 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-sm" style={{ background: "#111B21", border: "1px solid #1f3a2e", color: "#E2E8F0" }}>
                  {/* Network health is the review page; decisions are made on Today, so this line carries Today's own
                      numbers and nothing here lists decisions of its own (Dec 26, 2026). */}
                  {(() => {
                    const m = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`);
                    const rv = todayHead.revenue_likely_max != null ? `${m(todayHead.revenue_likely_max)} likely at risk` : todayHead.revenue_at_risk_max != null ? `up to ${m(todayHead.revenue_at_risk_max)} at risk` : "";
                    const ob = todayHead.earliest_order_by ? new Date(`${todayHead.earliest_order_by}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
                    return (
                      <span>
                        <b style={{ color: "#FFFFFF" }}>{todayHead.decisions} decision{todayHead.decisions === 1 ? "" : "s"} to make on Today</b>
                        <span style={{ color: "#94A3B8" }}>{rv ? ` · ${rv}` : ""}{todayHead.passed ? ` · ${todayHead.passed} order-by date${todayHead.passed === 1 ? "" : "s"} passed` : ob ? ` · earliest order-by ${ob}` : ""}</span>
                      </span>
                    );
                  })()}
                  <button type="button" onClick={() => setActiveView("today")} className="text-sm font-semibold px-3 py-1.5 rounded-lg" style={{ background: "#9FD63A", color: "#0B1418" }}>Open Today</button>
                </div>
              )}
              {snapshot && !todayOn && <AlertBand items={decisionItems} recommended={recommended} onOpenChain={openEarlyWarning}
                         onOpenCommodity={(commodity) => { setRiskIntelFocus({ commodity }); setActiveView("risk"); }}
                         onReview={() => document.getElementById("decision-inbox")?.scrollIntoView({ behavior: "smooth", block: "center" })}
                         onOpenKpi={worst ? () => {
                           // The card may sit under "Show more metrics": open that first, then scroll and outline it briefly.
                           const inHead = snapshot.kpis.filter((k) => k.headline).slice(0, 6).some((k) => k.key === worst.key);
                           if (!inHead) setMoreMetrics(true);
                           setTimeout(() => {
                             const el = document.getElementById(`kpi-${worst.key}`);
                             if (!el) return;
                             el.scrollIntoView({ behavior: "smooth", block: "center" });
                             el.style.outline = "2px solid #F87171"; el.style.outlineOffset = "3px"; el.style.borderRadius = "14px";
                             setTimeout(() => { el.style.outline = ""; }, 2500);
                           }, 150);
                         } : undefined}
                         onOpenSafetyStock={() => setActiveView("safetystock")} />}

              {/* 0. What the network is: suppliers, plants, customers and the lanes between them */}
              {snapshot && <NetworkFlow snapshot={snapshot} sites={exposure?.sites} apiBase={API_BASE_CT} />}

              {/* 1. How are we doing */}
              {snapshot && (() => {
                const head = snapshot.kpis.filter((k) => k.headline).slice(0, 6);
                const rest = snapshot.kpis.filter((k) => !head.includes(k));
                const trendMap = { better: "up", worse: "down", flat: "neutral" };
                const supRows = Array.isArray(snapshot.supplier_breakdown) ? snapshot.supplier_breakdown : [];
                const card = (k) => (
                  <div key={k.key} id={`kpi-${k.key}`}>
                    <KpiCard value={snapFmt(k.value, k.unit)} label={k.label} hint={k.hint}
                      trend={trendMap[k.trend]} risk={k.status === "bad" ? "high" : k.status === "watch" ? "medium" : undefined}
                      deltaText={snapDelta(k, snapshot.window_days)}
                      onClick={supRows.length && ["supplier_on_time", "supplier_on_time_request", "supplier_lead_time", "overdue_pos"].includes(k.key)
                        ? () => { setShowSuppliers(true); setTimeout(() => document.getElementById("supplier-breakdown")?.scrollIntoView({ behavior: "smooth", block: "center" }), 120); } : undefined} />
                  </div>
                );
                return (
                    <section className="mb-5" id="tour-health">
                      <div className="flex items-end justify-between mb-3 gap-3">
                        <div>
                          <h2 className="text-xl font-semibold" style={{ color: "#9FD63A" }}>Network health<SourceChip snapshot={snapshot} /></h2>
                          <div className="text-sm" style={{ color: "#64748B" }}>Last {snapshot.window_days} days to {snapshot.as_of}, compared with the {snapshot.window_days} days before.</div>
                          {Array.isArray(snapshot.usage_checks) && snapshot.usage_checks.length === 0 && (
                            <div className="mt-1 text-xs" style={{ color: "#64748B" }}>Data check: daily usage in your inventory file agrees with your orders.</div>
                          )}
                          {Array.isArray(snapshot.usage_checks) && snapshot.usage_checks.length > 0 && (() => {
                            const c = snapshot.usage_checks;
                            const nm = (x) => String(x || "");
                            const top = c[0];
                            return (
                              <details className="mt-1 text-xs" style={{ color: "#FCD34D" }}>
                                <summary className="cursor-pointer">
                                  Data check: daily usage in your inventory file differs from your orders{snapshot.network_type === "distributor" ? "" : " and bill of materials"} for {c.length} part{c.length === 1 ? "" : "s"} (largest: {nm(top.sku)} at {nm(top.facility)}, file {Math.round(top.usage_file).toLocaleString("en-US")} a day, orders {Math.round(top.usage_orders).toLocaleString("en-US")}). Cover uses the order-based figure.
                                </summary>
                                <ul className="mt-1 ml-4 list-disc" style={{ color: "#CBD5E1" }}>
                                  {c.slice(0, 12).map((x) => (
                                    <li key={`${x.facility}-${x.sku}`}>{nm(x.sku)} at {nm(x.facility)}: file {Math.round(x.usage_file).toLocaleString("en-US")} a day, orders {Math.round(x.usage_orders).toLocaleString("en-US")}</li>
                                  ))}
                                  {c.length > 12 && <li>and {c.length - 12} more</li>}
                                </ul>
                              </details>
                            );
                          })()}
                        </div>
                        <div className="flex gap-3 text-sm items-center">
                          <div className="flex rounded-lg overflow-hidden border" style={{ borderColor: "rgba(148,163,184,0.25)" }}>
                            {[7, 30, 90].map((d) => (
                              <button key={d} type="button" onClick={() => changeWindow(d)} className="px-2.5 py-1 text-xs font-semibold"
                                style={{ background: snapshot.window_days === d ? "#9FD63A" : "transparent", color: snapshot.window_days === d ? "#0B1512" : "#94A3B8" }}>
                                {d}d
                              </button>
                            ))}
                          </div>
                          <button type="button" onClick={() => setShowSnapshotCard(true)} className="underline" style={{ color: "#94A3B8" }}>Update data</button>
                          {snapshot.source === "sample" && <button type="button" onClick={resetDemo} className="underline" style={{ color: "#FCD34D" }}>Reset demo</button>}
                          <button type="button" onClick={removeSnapshot} className="underline" style={{ color: "#64748B" }}>Remove</button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">{head.map(card)}</div>
                      {showSuppliers && supRows.length > 0 && (
                        <div id="supplier-breakdown" className="mt-4 rounded-xl border p-4" style={{ borderColor: "rgba(148,163,184,0.2)", background: "rgba(2,6,23,0.35)" }} data-testid="supplier-breakdown">
                          <div className="flex items-center justify-between mb-2">
                            <div className="text-sm font-semibold" style={{ color: "#E2E8F0" }}>By supplier, last {snapshot.window_days} days vs the {snapshot.window_days} before</div>
                            <button type="button" className="text-xs underline" style={{ color: "#94A3B8" }} onClick={() => setShowSuppliers(false)}>Close</button>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs">
                              <thead><tr style={{ color: "#64748B" }} className="text-left">
                                <th className="py-1 pr-3 font-medium">Supplier</th><th className="py-1 pr-3 font-medium">On-time</th><th className="py-1 pr-3 font-medium">Lead time</th><th className="py-1 pr-3 font-medium">Received</th><th className="py-1 font-medium">Overdue now</th>
                              </tr></thead>
                              <tbody>
                                {supRows.map((r) => {
                                  const worse = (a, b, higherIsBetter) => a != null && b != null && (higherIsBetter ? a < b - 0.05 : a > b + 0.05);
                                  return (
                                    <tr key={r.supplier} className="border-t" style={{ borderColor: "rgba(148,163,184,0.1)", color: "#CBD5E1" }}>
                                      <td className="py-1.5 pr-3 font-semibold">{r.supplier}</td>
                                      <td className="py-1.5 pr-3" style={{ color: worse(r.on_time, r.on_time_prior, true) ? "#FCA5A5" : undefined }}>{r.on_time != null ? `${r.on_time}%` : "none received"}{r.on_time_prior != null ? ` (was ${r.on_time_prior}%)` : ""}</td>
                                      <td className="py-1.5 pr-3" style={{ color: worse(r.lead_time, r.lead_time_prior, false) ? "#FCA5A5" : undefined }}>{r.lead_time != null ? `${r.lead_time}d` : "-"}{r.lead_time_prior != null ? ` (was ${r.lead_time_prior}d)` : ""}</td>
                                      <td className="py-1.5 pr-3">{r.received} PO{r.received === 1 ? "" : "s"}</td>
                                      <td className="py-1.5" style={{ color: r.overdue ? "#FCD34D" : undefined }}>{r.overdue}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                          <div className="mt-2 text-[11px]" style={{ color: "#64748B" }}>Red: worse than the period before. Worst on-time first.</div>
                        </div>
                      )}
                    {rest.length > 0 && (
                      <div className="mt-2 text-right">
                        <button type="button" onClick={() => setMoreMetrics(!moreMetrics)} className="text-sm underline" style={{ color: "#94A3B8" }}>
                          {moreMetrics ? "Hide more metrics" : `Show more metrics (${rest.length})`}
                        </button>
                        {moreMetrics && <div className="mt-3 text-left grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">{rest.map(card)}</div>}
                      </div>
                    )}
                      <div className="mt-4">
                        <UnifiedAttentionPanel
                          kpis={null}
                          alertsOverride={snapAlerts}
                          hasKpiData={Boolean(snapshot)}
                          ctNarrative={ctNarrative}
                          narrativeLoading={narrativeLoading}
                          onOpenRiskIntelligence={({ commodity } = {}) => {
                            setRiskIntelFocus({ commodity });
                            setActiveView("risk");
                          }}
                          onOpenSafetyStock={() => setActiveView("safetystock")}
                          commodityKeys={snapshot ? netCommodities.map((c) => c.key) : null}
                          simulationHistory={simulationHistory}
                          onReloadRun={onReloadRun}
                          onRefreshHistory={onRefreshHistory}
                        />
                      </div>
                    </section>
                );
              })()}

              {/* 2. What needs me. With Today on, decisions live there: the inbox here listed the same decisions with
                  other numbers (Dec 26, 2026), so only Ask and the watch log stay. */}
              {snapshot && todayOn && (
                <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
                  <div className="min-w-0" id="tour-ask">
                    <AskNetworkCard compact apiBase={API_BASE_CT} examples={askExamples} simulationHistory={simulationHistory}
                                    onReloadRun={onReloadRun} onRefreshHistory={onRefreshHistory} />
                  </div>
                  <div className="min-w-0"><WatchLogCard compact slim /></div>
                </section>
              )}
              {snapshot && !todayOn && (() => {
                return (
                  <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
                    {/* min-w-0: a grid item will not shrink below its content without it, so long inbox rows pushed the
                        right column over them and the page scrolled sideways (Dec 19, 2026 UI pass). */}
                    <div className="lg:col-span-2 min-w-0">
                      <DecisionInbox items={decisionItems} recommended={recommended}
                                     onOpenChain={openEarlyWarning}
                                     onOpenCommodity={(commodity) => { setRiskIntelFocus({ commodity }); setActiveView("risk"); }}
                                     onShowAllBriefs={() => document.getElementById("all-briefs")?.scrollIntoView({ behavior: "smooth" })}
                                     onOpenRun={(runId) => {
                                       const e = (simulationHistory || []).find((x) => (x.run_id || x.id) === runId);
                                       if (e && onReloadRun) onReloadRun(e); else if (onRefreshHistory) onRefreshHistory();
                                     }} />
                    </div>
                    <div className="flex flex-col gap-4 min-w-0" id="tour-ask">
                      <AskNetworkCard compact apiBase={API_BASE_CT} examples={askExamples} simulationHistory={simulationHistory}
                                      onReloadRun={onReloadRun} onRefreshHistory={onRefreshHistory} />
                      <WatchLogCard compact slim />
                    </div>
                  </section>
                );
              })()}

              {/* 3. Where */}
              <div className="mb-3 mt-2">
                <h2 className="text-xl font-semibold" style={{ color: "#9FD63A" }}>Where the risk is</h2>
                <div className="text-sm" style={{ color: "#64748B" }}>Your sites, live hazards near them, and the parts with the least cover.</div>
              </div>
              <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6 items-start">
                <div id="tour-map" ref={mapCardRef} className="lg:col-span-2 rounded overflow-hidden border" style={{ borderColor: "#123528" }}>
                  <MapView
                    locationsUrl={snapshotLocationsUrl || locationsUrl || simulationHistory?.[0]?.locations_url || GLOBAL_LOCATIONS_URL}
                    onFacilitySelect={handleFacilitySelect}
                    exposedSites={exposedSites}
                    siteHealth={mapHealth}
                    lanes={mapLanes}
                    hazardLinks={hazardLinks}
                    autoFit
                    fitLeft={120}
                    height={`${mapH}px`}
                  />
                </div>
                <div ref={riskColRef} className="flex flex-col gap-4 min-w-0">
                  {snapshot ? (
                    <>
                      <NetworkRiskCard risk={netRisk} state={netRiskState} onSelectSite={handleFacilitySelect} onOpenRisk={() => { setRiskIntelFocus(null); setActiveView("risk"); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
                      <ExposureBlock exposure={exposure} state={exposureState} example={exposureExample} setExample={setExposureExample}
                        onAddLocations={() => setShowSnapshotCard(true)} onSimulate={simulateExposure} />
                    </>
                  ) : (
                    <div className="rounded-xl border p-4 text-sm" style={{ background: "#111B21", borderColor: "#1f3a2e", color: "#64748B" }}>
                      {snapshotState === "loading" ? "Loading your sites…" : snapshotState === "unreachable" ? "Could not reach the server; use Retry above." : "Load the example network or upload your exports to see which sites are at risk."}
                    </div>
                  )}
                </div>
              </section>

              {snapshot && (() => {
                const head = snapshot.kpis.filter((k) => k.headline).slice(0, 6);
                const rest = snapshot.kpis.filter((k) => !head.includes(k));
                const trendMap = { better: "up", worse: "down", flat: "neutral" };
                const card = (k) => (
                  <KpiCard key={k.key} value={snapFmt(k.value, k.unit)} label={k.label}
                    trend={trendMap[k.trend]} risk={k.status === "bad" ? "high" : k.status === "watch" ? "medium" : undefined}
                    deltaText={snapDelta(k, snapshot.window_days)} />
                );
                return (
                  <>
                    {snapshot.worst && (snapshot.worst.facilities?.length > 0 || snapshot.worst.customers?.length > 0 || snapshot.worst.suppliers?.length > 0) && (
                      <div className="mb-6 rounded-xl border px-4 py-3 text-sm" style={{ borderColor: "rgba(148,163,184,0.15)", background: "rgba(9,25,19,0.5)", color: "#94A3B8" }}>
                        <span className="text-[11px] uppercase tracking-widest" style={{ color: "#64748B" }}>Where it hurts</span>
                        {snapshot.worst.facilities?.length > 0 && <div className="mt-1">Facilities with the most past-due units: {snapshot.worst.facilities.map((f) => `${f.name} (${Math.round(f.units).toLocaleString("en-US")})`).join(", ")}</div>}
                        {snapshot.worst.customers?.length > 0 && <div className="mt-1">Customers with the most late lines: {snapshot.worst.customers.map((c) => `${c.name} (${c.lines})`).join(", ")}</div>}
                        {snapshot.worst.suppliers?.length > 0 && <div className="mt-1">Suppliers with overdue orders: {snapshot.worst.suppliers.map((c) => `${c.name} (${c.orders})`).join(", ")}</div>}
                      </div>
                    )}
                    <PartsAtRiskCard onSiteParts={setSiteParts} onCommodities={setNetCommodities} apiBase={API_BASE_CT} refreshKey={`${snapshot?.uploaded_at}|${snapshot?.source}`} onSelectSite={handleFacilitySelect} onOpenRisk={() => { setRiskIntelFocus(null); setActiveView("risk"); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
                  </>
                );
              })()}



              {/* 4. Activity */}
              {snapshot && (
                <div className="mb-3 mt-2">
                  <h2 className="text-xl font-semibold" style={{ color: "#9FD63A" }}>Activity</h2>
                  <div className="text-sm" style={{ color: "#64748B" }}>Every decision brief and your latest simulation run.</div>
                </div>
              )}
              {snapshot && (
                <div id="all-briefs">
                  <BriefsCard onOpenRun={(runId) => {
                    const e = (simulationHistory || []).find((x) => (x.run_id || x.id) === runId);
                    if (e && onReloadRun) onReloadRun(e); else if (onRefreshHistory) onRefreshHistory();
                  }} />
                </div>
              )}
              <LatestRunVerdict simulationHistory={simulationHistory} switchView={switchView} />

              <div className="mb-4 text-xs" style={{ color: "#64748B" }}>
                Live feeds: <span style={{ color: "#94A3B8" }}>{networkContext.activeFeeds.join(" • ")}</span>
              </div>


            </>
          )}

          {/* ── Simulations ── */}
          {activeView === "simulations" && (
            <section className="mt-2">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xl font-semibold" style={{ color: "#9FD63A" }}>🧪 Simulation History</h2>
                {!proPlus && (
                  <button onClick={goToBilling} className="rounded-xl border px-3 py-1.5 text-sm font-semibold transition" style={{ color: "#9FD63A", borderColor: "rgba(159,214,58,0.35)", background: "rgba(9,25,19,0.5)" }}>
                    Upgrade
                  </button>
                )}
              </div>
              {!proPlus ? (
                <div className="rounded-2xl p-5" style={{ background: "linear-gradient(150deg, rgba(4,22,17,0.98), rgba(5,34,26,0.98))", border: "1px solid #143629" }}>
                  <UpgradeCtaCard plan={resolvedPlan} onUpgrade={goToBilling} />
                </div>
              ) : (
                <div className="space-y-3">
                  {Array.isArray(simulationHistory) && simulationHistory.length > 1 && (
                    <div className="flex items-center justify-between gap-3 text-xs" style={{ color: "#94A3B8" }}>
                      <span>Tick 2 or 3 runs to compare them side by side.</span>
                      <button
                        disabled={compareIds.length < 2}
                        onClick={() => setShowCompare(true)}
                        className="rounded-xl border px-3 py-1.5 text-sm font-semibold transition disabled:opacity-40"
                        style={{ color: "#9FD63A", borderColor: "rgba(159,214,58,0.35)", background: "rgba(9,25,19,0.5)" }}
                      >
                        Compare ({compareIds.length})
                      </button>
                    </div>
                  )}
                  {showCompare && compareIds.length >= 2 && (
                    <CompareRuns
                      runs={compareIds.map((id) => {
                        const r = (simulationHistory || []).find((x) => runIdOf(x) === id);
                        const nm = r?.name || r?.raw?.scenario_name || r?.scenario_name || "Baseline Run";
                        const raw = r?.created_at || r?.timestamp || "";
                        let when = "";
                        if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(raw)) { const d = new Date(raw.replace(" ", "T") + "Z"); if (!isNaN(d)) when = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
                        return { id, label: when ? `${nm} (${when})` : nm };
                      })}
                      onClose={() => setShowCompare(false)}
                    />
                  )}
                  {Array.isArray(simulationHistory) && simulationHistory.length > 0 ? (
                    simulationHistory.map((run, idx) => {
                      const sum = repoRevenue[runIdOf(run)] && typeof repoRevenue[runIdOf(run)] === "object" ? repoRevenue[runIdOf(run)] : null;
                      const kpis = run?.kpis || run?.raw?.kpis || {};
                      const svc = Number(kpis?.onTimeFulfillment ?? kpis?.serviceLevelPct ?? 0);
                      const ttr = Number(kpis?.ttrDays ?? kpis?.timeToRecoverDays ?? 0);
                      const rev = typeof sum?.rev === "number" ? sum.rev : 0;
                      const nrs = (() => {
                        if (!svc) return null;
                        const backlog = Number(kpis?.peakBacklogUnits ?? kpis?.peakBacklog ?? 0);
                        const demand = Number(kpis?.serviceTruth?.totalDemand ?? 0);
                        const missed = Number(kpis?.missedServiceDays ?? 0);
                        const backlogPct = demand > 0 ? (backlog / demand) * 100 : 0;
                        const score = 0.55 * svc + 0.20 * (100 - Math.min(backlogPct, 100)) + 0.15 * (100 - Math.min((missed / 90) * 100, 100)) + 0.10 * (100 - Math.min((ttr / 30) * 100, 100));
                        return Math.max(0, Math.min(100, score)).toFixed(0);
                      })();
                      const nrsColor = !nrs ? "#9CA3AF" : nrs >= 90 ? "#16a34a" : nrs >= 72 ? "#d97706" : "#dc2626";
                      const nrsLabel = !nrs ? "No data" : nrs >= 90 ? "Resilient" : nrs >= 72 ? "Watch" : "Stressed";
                      const scenarioName = run?.name || run?.raw?.scenario_name || run?.scenario_name;
                      const runLabel = scenarioName || `Baseline Run`;
                      const runId = (run?.id || run?.run_id || run?.created_at || "").slice(-8);

                      return (
                        <div key={run.id || run.created_at || idx} className="rounded-xl border p-4 transition hover:-translate-y-0.5" style={{ background: "linear-gradient(145deg, rgba(13,31,24,0.85), rgba(6,37,26,0.75))", borderColor: "rgba(148,163,184,0.15)" }}>
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <div className="min-w-0">
                                <div className="font-bold truncate" style={{ color: "#9FD63A" }}>{runLabel}</div>
                                <div className="text-xs" style={{ color: "#64748B" }}>{(() => { const raw = run.created_at || run.timestamp || ""; if (!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(raw)) return raw; const d = new Date(raw.replace(" ", "T") + "Z"); if (isNaN(d)) return raw; const q = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${q(d.getMonth() + 1)}-${q(d.getDate())} ${q(d.getHours())}:${q(d.getMinutes())}:${q(d.getSeconds())}`; })()} {runId && `· ${runId}`}</div>
                              </div>
                            </div>
                            {/* Compare and Open sit together on the right at a fixed width, so they line up on every row. */}
                            <div className="shrink-0 flex items-center gap-4">
                            {runIdOf(run) ? (
                              <label className="w-20 flex items-center gap-1 text-xs cursor-pointer" style={{ color: "#94A3B8" }} title="Select to compare">
                                <input
                                  type="checkbox"
                                  checked={compareIds.includes(runIdOf(run))}
                                  onChange={(e) => {
                                    const id = runIdOf(run);
                                    setShowCompare(false);
                                    setCompareIds((prev) => e.target.checked ? (prev.includes(id) || prev.length >= 3 ? prev : [...prev, id]) : prev.filter((x) => x !== id));
                                  }}
                                />
                                Compare
                              </label>
                            ) : <span className="w-20" />}
                            <button
                              onClick={() => (typeof onReloadRun === "function" ? onReloadRun(run) : switchView?.("simulation"))}
                              className="shrink-0 rounded-xl border px-3 py-1.5 text-sm font-semibold transition"
                              style={{ color: "#9FD63A", borderColor: "rgba(159,214,58,0.35)", background: "rgba(9,25,19,0.5)" }}
                            >
                              Open →
                            </button>
                            </div>
                          </div>

                          {sum ? (
                            <div className="mt-3 flex flex-wrap gap-2" data-testid="history-summary">
                              <span className="px-2 py-1 rounded-lg text-xs font-semibold" style={{ background: "rgba(148,163,184,0.12)", color: "#CBD5E1" }}>{sum.scenario ? "Scenario" : "Baseline"}</span>
                              {typeof sum.onTime === "number" && (
                                <span className={`px-2 py-1 rounded-lg text-xs font-semibold ${sum.onTime >= 97 ? "bg-emerald-500/15 text-emerald-300" : sum.onTime >= 85 ? "bg-amber-500/15 text-amber-300" : "bg-red-500/15 text-red-300"}`}>
                                  On-time delivery {sum.onTime.toFixed(1)}%
                                </span>
                              )}
                              <span className={`px-2 py-1 rounded-lg text-xs font-semibold ${sum.first ? "bg-red-500/15 text-red-300" : "bg-emerald-500/15 text-emerald-300"}`}>
                                {sum.first ? `First shortage ${new Date(`${sum.first}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}${sum.firstSku ? ` (${sum.firstSku}${sum.firstAt ? ` at ${sum.firstAt}` : ""})` : ""}` : "No customer shortage"}
                              </span>
                              {rev > 0 && (
                                <span className="px-2 py-1 rounded-lg text-xs font-semibold bg-orange-500/15 text-orange-300">
                                  {rev >= 1e6 ? `$${(rev / 1e6).toFixed(1)}M` : rev >= 1e3 ? `$${Math.round(rev / 1e3)}K` : `$${Math.round(rev)}`} revenue at risk
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="mt-2 text-xs" style={{ color: "#64748B" }}>{runIdOf(run) && !(runIdOf(run) in repoRevenue) ? "Loading the result..." : "No saved result for this run."}</div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <div className="rounded-xl border p-4" style={{ background: "rgba(9,25,19,0.5)", borderColor: "#143629", color: "#94A3B8" }}>No runs yet.</div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* ── Scenario Library ── */}
          {activeView === "scenario" && (
            <section className="mt-10">
              <ScenarioLibrary
                userPlan={resolvedPlan}
                getCurrentScenario={() => {
                  for (const k of ["currentScenarioJSON", "forc_active_scenario", "currentScenario"]) {
                    try {
                      const v = JSON.parse(localStorage.getItem(k) || "null");
                      if (v && typeof v === "object" && Object.keys(v).length > 0) return v;
                    } catch {}
                  }
                  return scenario;
                }}
                onApplyScenario={(data, meta) => applyScenario(data, meta?.name)}
                networkType={snapshot ? (snapshot.network_type || "manufacturer") : undefined}
              />
            </section>
          )}

          {/* ── Reports ── */}
          {activeView === "reports" && (
            <section className="mt-10">
              <Reports simulationHistory={simulationHistory} switchView={switchView} apiBase={getApiBase()} embedded />
            </section>
          )}

          {/* ── Billing ── */}
          {activeView === "billing" && (
            <section className="mt-10">
              <BillingView switchView={switchView} returned={billingReturn} />
            </section>
          )}

          {/* ── Admin ── */}
          {activeView === "admin" && isAdmin && (
            <section className="mt-10">
              <AdminPanel />
            </section>
          )}
          </>)}

        </div>
      </main>

      {todayTour && !embedded && activeView === "today" && (
        <PageTour steps={TOUR_STEPS_TODAY} onFinish={finishTodayTour} onSkip={finishTodayTour} />
      )}

      {tourActive && !embedded && activeView === "dashboard" && (
        <PageTour
          steps={TOUR_STEPS_CONTROL_TOWER}
          onFinish={finishTour}
          onSkip={finishTour}
        />
      )}

      {selectedFacility && (
        <FacilityDrawer
          facility={selectedFacility}
          snapshot={snapshot}
          exposure={exposure}
          risk={netRisk?.status === "ok" ? netRisk : null}
          siteParts={siteParts[selectedFacility] || []}
          onOpenRisk={() => { setRiskIntelFocus(null); setActiveView("risk"); window.scrollTo({ top: 0, behavior: "smooth" }); }}
          onSimulate={simulateExposure}
          onClose={() => setSelectedFacility(null)}
        />
      )}

    </div>
  );
}
