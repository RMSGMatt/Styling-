/**
 * Short guided tours, one per screen (2026-11-30). Each plays once the first time someone opens that screen and can
 * be replayed from a "Tour this page" link. Steps point at elements by id; a step whose element is missing or empty
 * (no network loaded, nothing proposed yet) is skipped.
 */
import React, { useEffect, useState } from "react";

const doneKey = (key) => `forc_tour_${key}_v1_done`;
const visible = (id) => {
  const el = id ? document.getElementById(id) : null;
  return !!el && el.offsetHeight > 0;
};

/** [active, start, finish] for the tour of one screen. Starts by itself once, after the screen has had time to load. */
export function usePageTour(key, { auto = false, delay = 1200 } = {}) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!auto) return undefined;
    let done = true;
    try { done = localStorage.getItem(doneKey(key)) === "true"; } catch { /* storage unavailable */ }
    if (done) return undefined;
    const t = setTimeout(() => setActive(true), delay);
    return () => clearTimeout(t);
  }, [key, auto, delay]);
  const finish = () => {
    try { localStorage.setItem(doneKey(key), "true"); } catch { /* storage unavailable */ }
    setActive(false);
  };
  return [active, () => setActive(true), finish];
}

export function TourLink({ onClick, style }) {
  return (
    <button type="button" onClick={onClick}
      style={{ background: "transparent", border: 0, color: "#94A3B8", fontSize: 12, textDecoration: "underline", cursor: "pointer", padding: 0, ...style }}>
      Tour this page
    </button>
  );
}

export default function PageTour({ steps: allSteps, onFinish, onSkip, background = "#0a2e22" }) {
  // Checked on every render, so steps appear once their section has loaded.
  const steps = allSteps.filter((s) => !s.target || visible(s.target));
  const [step, setStep] = useState(0);
  const [pos, setPos] = useState({ top: 80, left: 80 });
  const current = steps[Math.min(step, steps.length - 1)];

  useEffect(() => {
    if (!current?.target) return undefined;
    const el = document.getElementById(current.target);
    if (!el) return undefined;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    // The card is position: fixed, so it is placed in viewport coordinates, measured again once the smooth scroll has
    // settled, and kept inside the window. Re-placed on scroll and resize.
    const place = () => {
      const rect = el.getBoundingClientRect();
      const H = 200, W = 320, M = 12;
      let top = current.position === "bottom" ? rect.bottom + M : rect.top - H - M;
      if (top < M) top = Math.min(rect.bottom + M, window.innerHeight - H - M);
      if (top + H > window.innerHeight - M) top = Math.max(M, rect.top - H - M);
      top = Math.max(M, Math.min(top, window.innerHeight - H - M));
      const left = Math.max(16, Math.min(rect.left, window.innerWidth - W - 16));
      setPos({ top, left });
    };
    place();
    const t = setTimeout(place, 450);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    const prev = { outline: el.style.outline, outlineOffset: el.style.outlineOffset };
    el.style.outline = "2px solid #9FD63A";
    el.style.outlineOffset = "4px";
    return () => {
      clearTimeout(t);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      el.style.outline = prev.outline;
      el.style.outlineOffset = prev.outlineOffset;
    };
  }, [step, current]);

  useEffect(() => {
    const k = (e) => e.key === "Escape" && onSkip();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onSkip]);

  if (!current) return null;
  const n = Math.min(step, steps.length - 1);
  return (
    <div className="fixed z-[100] w-80 rounded-2xl shadow-2xl p-5" role="dialog" aria-label="Guided tour"
         style={{ top: pos.top, left: pos.left, background, border: "1px solid rgba(159,214,58,0.4)" }}>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] uppercase tracking-widest" style={{ color: "#9FD63A" }}>FOR-C Tour · Step {n + 1} of {steps.length}</p>
        <button type="button" onClick={onSkip} className="text-gray-500 hover:text-white text-xs">Skip</button>
      </div>
      <h3 className="text-white font-bold text-sm mb-1">{current.title}</h3>
      <p className="text-gray-300 text-xs leading-relaxed mb-4">{current.body}</p>
      <div className="flex items-center justify-between">
        <button type="button" onClick={() => setStep(Math.max(0, n - 1))} disabled={n === 0}
          className="text-xs px-3 py-1.5 rounded-lg border border-gray-600 text-gray-400 disabled:opacity-30">← Back</button>
        {n < steps.length - 1 ? (
          <button type="button" onClick={() => setStep(n + 1)} className="text-xs px-4 py-1.5 rounded-lg font-bold" style={{ background: "#9FD63A", color: "#020617" }}>Next →</button>
        ) : (
          <button type="button" onClick={onFinish} className="text-xs px-4 py-1.5 rounded-lg font-bold" style={{ background: "#9FD63A", color: "#020617" }}>Done ✓</button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the tours
export const TOUR_EARLY_WARNING = [
  { target: "tour-ew-together", position: "bottom", title: "Run them together",
    body: "When two or more triggers fire at once, simulate them together. Overlapping disruptions usually cost more than the sum of each one alone." },
  { target: "tour-ew-watch", position: "bottom", title: "Watch log",
    body: "Every 4 hours FOR-C checks hazard alerts and supply chain news for events near your sites, naming your suppliers, or in the commodities your parts use." },
  { target: "tour-ew-incidents", position: "top", title: "Incident log",
    body: "Dated events at supplier sites and how each one reaches you. LIKELY: it hits your parts through a supplier you use. MARKET: you do not buy there, but supply of that part will tighten." },
  { target: "tour-ew-chains", position: "top", title: "Upstream supply chains",
    body: "Shortages forming upstream, the date they reach component lead times, which of your parts are in the path, and what each response costs. Act means decide now." },
];

export const TOUR_SIMULATE = [
  { target: "tour-tab-verdict", position: "bottom", title: "Verdict",
    body: "When the disruption starts, when your customers first feel it, and the revenue at risk. The gap between the two dates is your window to act." },
  { target: "decision-clock", position: "top", title: "Decision clock",
    body: "The order-by date for each response, worked back from the first shortage. A struck-through date has already passed." },
  { target: "tour-tab-options", position: "bottom", title: "Options",
    body: "Prices each response with your Cost settings and replays the scenario to find the last date each one still works." },
  { target: "tour-tab-layered", position: "bottom", title: "Layered disruptions",
    body: "Run two or more disruptions together to see what the overlap costs and the cheapest buffer that covers it. The buffer goes to Safety Stock for you to accept." },
  { target: "tour-presentation", position: "bottom", title: "Presentation Mode",
    body: "Hides the inputs for a clean view when you show results to others." },
];

export const TOUR_SAFETY_STOCK = [
  { target: "tour-ss-proposals", position: "bottom", title: "Proposed by simulation",
    body: "Buffers that Layered disruptions found worth holding: how many days, on which parts and sites, what they cost to carry and what they protect. Show parts lists each line." },
  { target: "tour-ss-summary", position: "bottom", title: "Risk buffers in effect",
    body: "What the buffers you accepted hold in stock, cost a month to carry and protect, and when the first one steps down." },
  { target: "tour-ss-table", position: "top", title: "Inventory against target",
    body: "Every part at every site against its floor. BUILD means stock is above your old floor but below a target you accepted, with the units still to build. Problems sort to the top." },
];
