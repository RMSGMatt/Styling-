/**
 * Decision briefs on the Control Tower: the recent briefs, where each stands (preparing, ready, accepted, dismissed),
 * and the month's manual allowance.
 */
import React, { useState } from "react";
import { useBriefs } from "./briefStore";
import BriefView from "./BriefView";
import BriefCostSettings from "./BriefCostSettings";

const LIME = "#9FD63A";
const MUTED = "#94A3B8";
const DIM = "#64748B";
const TEXT = "#E2E8F0";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// A timestamp (has a time part, stored in UTC) is shown as the user's local date; a plain date is shown as written.
const localIso = (iso) => {
  if (!iso || String(iso).length <= 10) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const day = (raw) => { const iso = localIso(raw); return (iso && iso.length >= 10 ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}` : ""); };
const pretty = (s) => String(s || "").replace(/_/g, " ");

function badge(b) {
  if (b.status === "running") return ["Preparing", MUTED, "transparent"];
  if (b.status === "error") return ["Failed", "#FCA5A5", "transparent"];
  if (b.decision?.decision === "accepted") return ["Accepted", "#0B0F13", LIME];
  if (b.decision?.decision === "dismissed") return ["Dismissed", "#0B0F13", "#94A3B8"];
  if (b.outcome === "absorbed") return ["No action needed", "#86EFAC", "transparent"];
  if (b.outcome === "no_exposure") return ["Not exposed", DIM, "transparent"];
  if (b.other_network) return ["Earlier network", DIM, "transparent"];
  return ["Needs decision", "#0B0F13", "#F4A742"];
}

// Briefs that ask for a decision: a response pays back, or none does and someone should say so.
const needsDecision = (b) => b.status === "done" && !b.decision && !b.other_network && (b.outcome === "action" || b.outcome === "no_payback");

// asStressTests (Today view, Dec 23, 2026): the same briefs named as what they are next to Today's rows, scenario
// simulations, so "Needs decision" does not compete with the decision list. The Dashboard passes nothing; unchanged.
export default function BriefsCard({ onOpenRun, asStressTests = false }) {
  const { briefs, usage, loaded } = useBriefs();
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const [costs, setCosts] = useState(false);
  // A failed attempt is noise once a later brief for the same trigger worked or is running.
  const list = briefs.filter((b, i) => b.status !== "error" ||
    !briefs.slice(0, i).some((x) => x.status !== "error" && (x.trigger || {}).scenario === (b.trigger || {}).scenario));
  if (!loaded || !usage || !(usage.limit > 0)) return null;
  // A brief is superseded when a newer finished brief exists for the same trigger (a manual and an automatic one, or
  // a rerun): only the newest is shown and counted. Older ones stay under "Show all". Briefs come newest first.
  const key = (b) => (b.trigger || {}).scenario || b.id;
  const superseded = (b, i) => list.slice(0, i).some((x) => x.status === "done" && key(x) === key(b));
  // "Not exposed", failed and superseded briefs stay in the full list but out of the first view.
  const primary = list.filter((b, i) => b.outcome !== "no_exposure" && b.status !== "error" && !superseded(b, i));
  const shown = all ? list : primary.slice(0, 5);
  const pending = primary.filter(needsDecision).length;

  return (
    <section className="mb-6 rounded-xl" style={{ background: "#111B21", border: "1px solid #1f3a2e", padding: 14 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: "#E8F2EC" }}>{asStressTests ? "Stress tests" : "Decision briefs"}</div>
        <div style={{ fontSize: 12.5, color: MUTED }}>{!list.length ? "" : asStressTests
          ? `Simulations of a disruption scenario, each dated. Your decisions and their dates are in the table above.${pending ? ` ${pending} suggest an action.` : ""}`
          : pending ? `${pending} waiting for a decision` : "Nothing waiting for a decision"}</div>
        <div style={{ marginLeft: "auto", fontSize: 11.5, color: DIM }}>{usage.used} of {usage.limit} manual briefs this month · automatic briefs are free</div>
        <button type="button" onClick={() => setCosts(true)} style={{ fontSize: 12, fontWeight: 600, color: LIME, background: "transparent", border: "1px solid rgba(159,214,58,0.35)", borderRadius: 8, padding: "3px 10px", cursor: "pointer" }}>
          Cost settings
        </button>
      </div>
      {!list.length && (
        <div style={{ fontSize: 12.5, color: MUTED }}>No briefs yet. One starts on its own when a trigger fires, or generate one from a trigger.</div>
      )}
      {/* minmax(0, 1fr): the one-line titles are nowrap, and an auto track grew to their full width (Open cut off). */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6 }}>
        {shown.map((b) => {
          const [label0, color, bg] = badge(b);
          const label = asStressTests && label0 === "Needs decision" ? "Suggests action" : label0;
          const tr = b.trigger || {};
          return (
            <button key={b.id} type="button" onClick={() => b.status !== "running" && setOpen(b.id)}
                    style={{ textAlign: "left", cursor: b.status === "running" ? "default" : "pointer", background: "rgba(2,6,23,0.45)", border: "1px solid rgba(148,163,184,0.18)", borderRadius: 10, padding: "8px 12px", display: "flex", gap: 10, alignItems: "center", width: "100%", minWidth: 0 }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color, background: bg, border: bg === "transparent" ? `1px solid ${color}66` : 0, borderRadius: 20, padding: "2px 8px", whiteSpace: "nowrap", flexShrink: 0 }}>{label}</span>
              <span style={{ minWidth: 0, flex: 1 }}>
                <span title={b.status === "error" ? b.message || "" : ""} style={{ display: "block", fontSize: 13, color: TEXT, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {b.status === "running" ? `${tr.label || pretty(tr.scenario)}: ${b.progress || "starting"}` : b.status === "error" ? `${tr.label || pretty(tr.scenario)}: the brief did not finish. Generate it again from the trigger.` : b.headline}
                </span>
                <span style={{ display: "block", fontSize: 11, color: DIM }}>{tr.label || pretty(tr.scenario)} · {day(b.created_at)}{b.auto ? " · automatic" : ""}</span>
              </span>
              {b.status === "done" && <span style={{ fontSize: 12, color: LIME, flexShrink: 0 }}>Open</span>}
            </button>
          );
        })}
      </div>
      {!all && !primary.length && list.length > 0 && (
        <div style={{ fontSize: 12.5, color: MUTED }}>No brief needs attention. {list.length} found no exposure or did not finish.</div>
      )}
      {list.length > shown.length || all ? (
        <button type="button" onClick={() => setAll((x) => !x)} style={{ marginTop: 8, fontSize: 12, color: MUTED, background: "transparent", border: 0, cursor: "pointer" }}>
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      ) : null}
      {costs && <BriefCostSettings onClose={() => setCosts(false)} />}
      {open && <BriefView briefId={open} onClose={() => setOpen(null)} onOpenRun={onOpenRun ? (id) => { setOpen(null); onOpenRun(id); } : null} />}
    </section>
  );
}
