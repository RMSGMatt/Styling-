/**
 * A chain row's decision brief on the Today page (Dec 23, 2026). The row's numbers come from Early Warning's options
 * (lead times stretching by the quoted weeks); a brief is a separate simulation with its own scenario (a share of supply
 * lost for some weeks). Shown side by side unlabelled they read as two answers to one question, so the brief is shown
 * as what it is: a dated stress test, its scenario in words, and a flag when it is older than a few days.
 */
import React from "react";
import BriefButton from "../briefs/BriefButton";
import { latestBriefFor, useBriefs } from "../briefs/briefStore";

const MUTED = "#94A3B8";
const DIM = "#7F8FA4";   // was #64748B (3.4:1); 4.9:1 or better on every Today background (Dec 23, 2026)
// Internal option codes in a brief's headline read as plain words (Dec 30, 2026): "emergency_buy" was shown as is.
const CODE_WORDS = { emergency_buy: "broker buy", spot_buy: "broker buy", air_freight: "air freight", alt_source: "alternate source", safety_stock: "safety stock" };
const plain = (t) => String(t || "").replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (m) => CODE_WORDS[m] || m.replace(/_/g, " "));
const LIME_SOFT = "#9FD63A";
const AMBER = "#F5C451";
const OLD_DAYS = 3;

const day = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
const ageDays = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? Math.floor((Date.now() - t) / 864e5) : null; };

export function scenarioText(p = {}) {
  const bits = [];
  if (p.supply_reduction_pct != null) bits.push(`${Math.round(Number(p.supply_reduction_pct) * 100)}% of supply lost`);
  if (p.duration_weeks != null) bits.push(`for ${p.duration_weeks} weeks`);
  if (p.lead_time_multiplier != null && Number(p.lead_time_multiplier) !== 1) bits.push(`lead times ${p.lead_time_multiplier}x`);
  return bits.join(", ");
}

export default function ChainBriefNote({ g, onOpen }) {
  const { briefs } = useBriefs();
  const [more, setMore] = React.useState(false);
  const b = latestBriefFor(briefs, "chain_act", g.id);
  // A new brief tests the same lead-time stretch the row uses, so the two stay comparable.
  const weeks = g.stretch?.weeks ? Math.max(4, Math.round(g.stretch.weeks)) : 12;
  const config = {
    label: `${g.name || g.id}: Early Warning at Act`,
    defaultParams: { supply_reduction_pct: 0.3, duration_weeks: weeks, lead_time_multiplier: 1.5, skus: g.chain_parts, chain: g.id },
  };
  const done = b && b.status === "done";
  const age = done ? ageDays(b.created_at) : null;
  const old = age != null && age > OLD_DAYS;
  const p = (b && b.trigger && b.trigger.params) || {};
  // Same question as the row when the brief's stretch matches the row's (within 2 weeks), as the scheduler now asks (Dec 24, 2026).
  const rowWeeks = g.stretch?.weeks ? Math.max(4, Math.round(g.stretch.weeks)) : null;
  const aligned = rowWeeks != null && p.duration_weeks != null && Math.abs(Number(p.duration_weeks) - rowWeeks) < 2;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start", maxWidth: 520, minWidth: 0 }}>
      {done && b.headline ? (
        // One line by default; the scenario and full headline on click, so a row stays short (Dec 23, 2026).
        // width 100%: the one-line headline measures against the note's width, never its own length (Dec 24, 2026).
        <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.45, width: "100%", minWidth: 0 }}>
          <button type="button" onClick={() => setMore(!more)} aria-expanded={more} title={more ? "" : plain(b.headline)}
                  style={{ all: "unset", cursor: "pointer", display: "block", ...(more ? {} : { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }) }}>
            <span style={{ color: old ? AMBER : DIM, fontWeight: 600 }}>Stress test, {day(b.created_at)}{old ? ` (${age}d old)` : ""}:</span> {plain(b.headline)}{more ? null : <span style={{ color: LIME_SOFT }}> More</span>}
          </button>
          {/* Always shown (Dec 24, 2026): the brief's dates and dollars answer a different question than the row's, and
              side by side they read as a contradiction unless that is said. */}
          {aligned
            ? <div style={{ color: DIM }}>Supporting brief: same lead-time assumption as the row ({p.duration_weeks} weeks). Its revenue comes from a full simulation, so today's figure leads.</div>
            : scenarioText(p) ? <div style={{ color: DIM }}>Why its figures differ from today's: it tests {scenarioText(p)}; today's figures use current stock, orders and quotes. A new brief on the row's assumption runs automatically.</div> : null}
        </div>
      ) : null}
      <BriefButton compact scenario="chain_act" chain={g.id} onOpen={onOpen} config={config} />
    </div>
  );
}
