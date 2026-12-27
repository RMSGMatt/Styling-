import React, { useEffect, useMemo, useState } from "react";

/**
 * BillingView – polished UI
 * - All logic preserved
 * - Enhanced card design, spacing, hover & brand colors
 */

import { getApiBase } from "../../config/apiBase";
import AgentsAddonPanel from "./AgentsAddonPanel";
import TwoStepPanel from "../auth/TwoStepPanel";

const API_BASE = getApiBase();


const PRICE_PRO = import.meta.env.VITE_STRIPE_PRICE_PRO || "";
const PRICE_ENT =
  import.meta.env.VITE_STRIPE_PRICE_ENT ||
  import.meta.env.VITE_STRIPE_PRICE_ENTERPRISE ||
  "";

function getToken() {
  return localStorage.getItem("token") || "";
}

async function apiFetch(path, opts = {}) {
  const token = getToken();
  const headers = {
    ...(opts.headers || {}),
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const res = await fetch(`${API_BASE}${path}`, { ...opts, headers });
  if (res.status === 204) return null;
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Unexpected response (${res.status}): ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    const msg = body?.message || body?.error || body?.msg || res.statusText;
    const e = new Error(msg);
    e.status = res.status;
    e.body = body;
    throw e;
  }
  return body;
}

function classNames(...xs) {
  return xs.filter(Boolean).join(" ");
}

const Check = () => (
  <span className="inline-block w-4 text-[#9FD63A] font-bold">✔</span>
);
const Dot = () => (
  <span className="inline-block w-2 h-2 rounded-full bg-[#9FD63A]" />
);

function Badge({ children, tone = "info" }) {
  const tones = {
    info: "bg-[#9FD63A]/10 text-[#9FD63A] border border-[#9FD63A]/20",
    warn: "bg-amber-500/10 text-amber-400 border border-amber-500/30",
    err: "bg-red-500/10 text-red-400 border border-red-500/30",
    ok: "bg-[#2EC4A6]/20 text-[#9FD63A] border border-[#2EC4A6]/40",
  };
  return (
    <span
      className={classNames(
        "text-xs px-2 py-0.5 rounded font-semibold",
        tones[tone] || tones.info
      )}
    >
      {children}
    </span>
  );
}

function ErrorBar({ msg, onClose }) {
  if (!msg) return null;
  return (
    <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-400 px-4 py-2 text-sm flex items-start justify-between shadow-sm">
      <div className="pr-3">⚠️ {msg}</div>
      <button
        onClick={onClose}
        className="text-red-400/80 hover:text-red-300 font-semibold"
      >
        Dismiss
      </button>
    </div>
  );
}

function InfoBar({ children }) {
  if (!children) return null;
  return (
    <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 px-4 py-2 text-sm shadow-sm">
      {children}
    </div>
  );
}

function Section({ title, children, right }) {
  return (
    <section className="bg-slate-900/50 border border-slate-800 rounded-2xl shadow-sm hover:shadow-md transition-all p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-xl font-semibold text-[#9FD63A]">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Feature({ children }) {
  return (
    <li className="flex items-start gap-2 text-sm text-slate-300">
      <Check />
      <span>{children}</span>
    </li>
  );
}

function PlanBadge({ plan }) {
  const label = String(plan || "free").toUpperCase();
  const tones = {
    FREE: "bg-slate-800/60 text-slate-300 border border-slate-800",
    PRO: "bg-[#2EC4A6]/20 text-[#9FD63A] border border-[#9FD63A]/20",
    ENTERPRISE:
      "bg-gradient-to-r from-[#9FD63A]/10 to-[#2EC4A6]/10 text-[#9FD63A] border border-[#9FD63A]/20",
  };
  const tone = tones[label] || tones.FREE;
  return (
    <span
      className={classNames(
        "px-2 py-0.5 text-xs rounded font-semibold shadow-sm",
        tone
      )}
    >
      {label}
    </span>
  );
}

function PricingCard({
  name,
  price,
  period = "/mo",
  cta,
  onClick,
  features = [],
  highlight = false,
  disabled = false,
  foot,
}) {
  const gradient =
    name === "Free"
      ? "bg-gradient-to-b from-slate-900/40 to-slate-950"
      : name === "Pro"
      ? "bg-gradient-to-b from-[rgba(159,214,58,0.06)] to-slate-950"
      : "bg-gradient-to-b from-[rgba(46,196,166,0.06)] to-slate-950";

  return (
    <div
      className={classNames(
        "rounded-2xl border p-6 flex flex-col transition-all duration-200",
        gradient,
        highlight
          ? "border-[#9FD63A] ring-2 ring-[#9FD63A]/30 shadow-md"
          : "border-slate-800 shadow-sm hover:shadow-md"
      )}
    >
      <div className="flex items-center justify-between">
        <h4 className="text-2xl font-bold text-[#9FD63A]">{name}</h4>
        {highlight && <Badge tone="ok">Current</Badge>}
      </div>

      <div className="mt-3">
        <div className="text-4xl font-extrabold text-slate-100">
          {price}
          <span className="text-base font-medium text-slate-500">{period}</span>
        </div>
      </div>

      <ul className="mt-5 space-y-2 flex-1">{features.map((f, i) => <Feature key={i}>{f}</Feature>)}</ul>

      <button
        className={classNames(
          "mt-6 w-full rounded-lg px-4 py-2.5 font-semibold shadow-sm transition-all",
          disabled
            ? "bg-slate-800 text-slate-500 cursor-not-allowed"
            : "bg-[#9FD63A] text-[#111B21] hover:bg-[#B8E85C] hover:shadow-md"
        )}
        disabled={disabled}
        onClick={onClick}
        aria-disabled={disabled}
      >
        {cta}
      </button>

      {foot && <div className="mt-4 text-xs text-slate-500">{foot}</div>}
    </div>
  );
}

export default function BillingView({ returned = null }) {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [showDebug, setShowDebug] = useState(false);
  const [agents, setAgents] = useState(null);
  const [withAgents, setWithAgents] = useState(false);
  const [routes, setRoutes] = useState([]);
  // {has_subscription, past_due} from Stripe; null until loaded (Dec 26, 2026).
  const [billing, setBilling] = useState(null);

  const currentPlan = useMemo(() => (me?.plan || "free").toLowerCase(), [me]);
  const isAdmin = useMemo(() => (me?.role || "user") === "admin", [me]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await apiFetch("/auth/me");
        if (alive) setMe(data);
      } catch (e) {
        if (alive) setError(e?.message || "Failed to load your account.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => (alive = false);
  }, []);

  useEffect(() => {
    let alive = true;
    apiFetch("/api/billing/status").then((b) => { if (alive && b?.status === "ok") setBilling(b); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Back from Stripe checkout (Dec 26, 2026). Stripe confirms the plan a few seconds after payment, so wait for it,
  // then reload once so every page reads the new plan.
  useEffect(() => {
    if (returned === "canceled") { setInfo("Checkout canceled. Nothing was charged."); return; }
    if (returned === "done") { setInfo(`Payment received. Your plan is now ${String(me?.plan || "").toUpperCase() || "updated"}.`); return; }
    if (returned !== "success") return;
    let alive = true;
    setInfo("Payment received. Waiting for Stripe to confirm your new plan…");
    (async () => {
      for (let i = 0; i < 12 && alive; i++) {
        try {
          const m = await apiFetch("/auth/me");
          if (["pro", "enterprise"].includes(String(m?.plan || "").toLowerCase())) {
            window.location.href = "/control-tower?billing=done";
            return;
          }
        } catch { /* retry */ }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (alive) setInfo("Payment received. Stripe has not confirmed the new plan yet; refresh this page in a minute.");
    })();
    return () => { alive = false; };
  }, [returned, me?.plan]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openPortal() {
    setError("");
    setInfo("");
    try {
      setBusy("portal");
      const { url } = await apiFetch("/api/customer-portal", { method: "POST" });
      if (url) window.location.assign(url);
      else throw new Error("No portal URL in response.");
    } catch (e) {
      setError("Could not open the billing portal. Please try again in a minute.");
    } finally {
      setBusy("");
    }
  }

  async function startCheckout(plan) {
    setError("");
    setInfo("");
    const priceId =
      plan === "pro"
        ? PRICE_PRO
        : plan === "enterprise"
        ? PRICE_ENT
        : "";
    if (!priceId) {
      setError("Checkout is not available right now. Please try again later.");
      return;
    }
    try {
      setBusy(plan);
      const success_url = window.location.origin + "/billing?success=1";
      const cancel_url = window.location.origin + "/billing?canceled=1";
      const { url } = await apiFetch("/api/create-checkout-session", {
        method: "POST",
        body: JSON.stringify({ priceId, success_url, cancel_url, withAgents }),
      });
      if (!url) throw new Error("No checkout URL returned.");
      window.location.assign(url);
    } catch (e) {
      setError("Could not start checkout. Please try again in a minute.");
    } finally {
      setBusy("");
    }
  }

  const canSelfServe = true;
  const paid = ["pro", "enterprise"].includes(currentPlan);
  // A plan FOR-C set by hand (pilots, test accounts) has no Stripe subscription: the portal would be empty.
  const managed = paid && !isAdmin && billing && billing.has_subscription === false;
  // On a paid plan another plan is a change to the existing subscription, made in the portal; a new checkout would
  // start a second subscription (Dec 26, 2026).
  const cardCta = (plan, label) => {
    if (currentPlan === plan) return managed ? "Your plan" : busyPortal ? "Opening…" : "Manage subscription";
    if (managed) return "Contact FOR-C to change";
    if (paid) return busyPortal ? "Opening…" : plan === "pro" ? "Switch to Pro" : "Move to Enterprise";
    return busy === plan ? "Starting…" : label;
  };
  const cardClick = (plan) => (managed ? () => {} : currentPlan === plan || paid ? openPortal : () => startCheckout(plan));
  const cardDisabled = (plan) => managed || (currentPlan === plan || paid ? busyPortal : busy === plan);
  const busyPortal = busy === "portal";
  const busyPro = busy === "pro";
  const busyEnt = busy === "enterprise";

  if (loading)
    return (
      <div className="p-8">
        <div className="animate-pulse h-6 w-48 bg-slate-800 rounded mb-4" />
        <div className="animate-pulse h-40 rounded bg-slate-800" />
      </div>
    );

  return (
    <div className="p-8 space-y-8 bg-[#0B0F13] min-h-screen">
      {/* Header */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
        <div>
          <h1 className="text-3xl font-bold text-[#9FD63A]">Billing</h1>
          <p className="text-slate-400 mt-1 text-sm">
            Manage your subscription, upgrade plans, and access invoices.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <PlanBadge plan={me?.plan} />
          {isAdmin && <Badge tone="info">Admin</Badge>}
        </div>
      </div>

      <ErrorBar msg={error} onClose={() => setError("")} />
      <InfoBar>{info}</InfoBar>

      {/* Current plan */}
      <Section
        title="Your Subscription"
        right={
          <div className="flex items-center gap-2">
            {paid && !managed && (
              <button
                onClick={openPortal}
                disabled={busyPortal}
                className={classNames(
                  "rounded-lg px-4 py-2 text-sm font-semibold shadow-sm transition-all border",
                  busyPortal
                    ? "bg-slate-800 text-slate-500 cursor-wait"
                    : "bg-[#9FD63A]/10 text-[#9FD63A] border-[#9FD63A]/20 hover:bg-[#9FD63A]/20"
                )}
              >
                {busyPortal ? "Opening…" : "Open Billing Portal"}
              </button>
            )}
            {isAdmin && <button
              onClick={() => setShowDebug((s) => !s)}
              className="rounded-lg px-4 py-2 text-sm font-semibold border border-slate-800 bg-slate-900/50 hover:bg-slate-900/40 shadow-sm"
            >
              {showDebug ? "Hide Debug" : "Show Debug"}
            </button>}
          </div>
        }
      >
        <div className="flex items-center justify-between">
          <div className="text-slate-200">
            <div className="text-sm">Signed in as</div>
            <div className="font-semibold">{me?.email || "unknown"}</div>
          </div>
          <div className="text-right">
            <div className="text-sm text-slate-400">Current plan</div>
            <div className="text-lg font-bold text-[#9FD63A] uppercase">
              {me?.plan || "free"}
            </div>
          </div>
        </div>
        {managed && (
          <p className="mt-4 text-sm text-slate-400" data-testid="plan-managed">
            Your plan is managed by FOR-C, so there is no card or invoice here. To change it, contact your FOR-C contact.
          </p>
        )}
        {billing?.past_due && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 px-4 py-3 text-sm flex flex-wrap items-center justify-between gap-3" data-testid="past-due">
            <span>Your last payment did not go through. Your plan stays on while Stripe retries the card; update it to keep your plan.</span>
            <button onClick={openPortal} disabled={busyPortal} className="rounded-lg px-3 py-1.5 font-semibold bg-amber-400 text-slate-900">
              {busyPortal ? "Opening…" : "Update card"}
            </button>
          </div>
        )}
      </Section>

      <AgentsAddonPanel onStatus={setAgents} />

      <TwoStepPanel apiBase={API_BASE} />

      {/* Plans */}
      <Section
        title="Plans"
        right={
          agents?.entitlement?.required && !["pro", "enterprise"].includes(currentPlan) ? (
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input type="checkbox" checked={withAgents} onChange={(e) => setWithAgents(e.target.checked)} />
              Include the agents add-on (+$500/mo Pro, +$1,500/mo Enterprise)
            </label>
          ) : null
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <PricingCard
            name="Free"
            price="$0"
            cta={currentPlan === "free" ? "Current plan" : "Included"}
            onClick={() => {}}
            disabled
            highlight={currentPlan === "free"}
            features={[
              "Today, Early Warning and Supply base on the example network, to see how it works",
              "Load your own network and see where it stands",
              "Scenario library (view only)",
            ]}
            foot="No credit card required."
          />

          <PricingCard
            name="Pro"
            price="$1,500"
            cta={cardCta("pro", "Upgrade to Pro")}
            onClick={cardClick("pro")}
            disabled={cardDisabled("pro")}
            highlight={currentPlan === "pro"}
            features={[
              "This week: Today's decisions on your own network, with order-by dates and revenue at risk",
              "Next 1 to 6 months: Early Warning and supply chain analysis matched to your parts",
              "Simulate: up to 10 runs a month, networks up to 5 facilities and 15 SKUs",
              "Up to 3 executive PDF reports a month",
              "Agents add-on: +$500 a month (Ask your network, decision briefs, incident watcher, supplier scout)",
            ]}
            foot="For a buyer or a small team running one network."
          />

          <PricingCard
            name="Enterprise"
            price="$5,000"
            cta={cardCta("enterprise", "Upgrade to Enterprise")}
            onClick={cardClick("enterprise")}
            disabled={cardDisabled("enterprise")}
            highlight={currentPlan === "enterprise"}
            features={[
              "Everything in Pro, with no limit on runs, reports or network size",
              "Quarters out: compliance screening of your whole supplier list and the full Risk Intelligence suite",
              "Dedicated success manager and priority support",
              "Agents add-on: +$1,500 a month",
            ]}
            foot="For organizations with larger networks, compliance needs and support needs."
          />
        </div>
      </Section>

      {/* Help cards */}
      <Section title="How billing works">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-sm text-slate-300">
          <div className="bg-slate-900/50 border border-slate-800 rounded-2xl shadow-sm p-5 hover:shadow-md transition-all">
            <div className="font-semibold text-slate-100 mb-2 flex items-center gap-2">
              <Dot /> Payments and invoices
            </div>
            <ul className="space-y-1">
              <li>Card payments are processed by Stripe. FOR-C never sees or stores your card number.</li>
              <li>Plans and the agents add-on bill monthly. Changes mid-period are prorated.</li>
              <li>Invoices and receipts are in the billing portal.</li>
            </ul>
          </div>

          <div className="bg-slate-900/50 border border-slate-800 rounded-2xl shadow-sm p-5 hover:shadow-md transition-all">
            <div className="font-semibold text-slate-100 mb-2 flex items-center gap-2">
              <Dot /> Need to downgrade?
            </div>
            <p>
              You can change plans or cancel anytime via the customer portal. If
              your account is managed by your organization, contact your
              administrator.
            </p>
          </div>
        </div>
      </Section>
    </div>
  );
}
