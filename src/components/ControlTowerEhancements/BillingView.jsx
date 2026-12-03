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

export default function BillingView() {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [showDebug, setShowDebug] = useState(false);
  const [agents, setAgents] = useState(null);
  const [withAgents, setWithAgents] = useState(false);
  const [routes, setRoutes] = useState([]);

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
    const url = new URL(window.location.href);
    if (url.searchParams.get("success")) {
      setInfo("✅ Billing action completed successfully.");
      url.searchParams.delete("success");
      window.history.replaceState({}, "", url.pathname);
    } else if (url.searchParams.get("canceled")) {
      setError("Payment was canceled.");
      url.searchParams.delete("canceled");
      window.history.replaceState({}, "", url.pathname);
    }
  }, []);

  async function openPortal() {
    setError("");
    setInfo("");
    try {
      setBusy("portal");
      const { url } = await apiFetch("/api/customer-portal", { method: "POST" });
      if (url) window.location.assign(url);
      else throw new Error("No portal URL in response.");
    } catch (e) {
      setError(e?.message || "Failed to open billing portal.");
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
      setError(
        plan === "pro"
          ? "Missing VITE_STRIPE_PRICE_PRO"
          : "Missing VITE_STRIPE_PRICE_ENT"
      );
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
      setError(e?.message || "Failed to start checkout.");
    } finally {
      setBusy("");
    }
  }

  const canSelfServe = true;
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
            {["pro", "enterprise"].includes(currentPlan) && (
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
            <button
              onClick={() => setShowDebug((s) => !s)}
              className="rounded-lg px-4 py-2 text-sm font-semibold border border-slate-800 bg-slate-900/50 hover:bg-slate-900/40 shadow-sm"
            >
              {showDebug ? "Hide Debug" : "Show Debug"}
            </button>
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
              "Run sample simulations",
              "Scenario library (read-only)",
              "Community support",
            ]}
            foot="Use anytime. No credit card required."
          />

          <PricingCard
            name="Pro"
            price="$1,500"
            cta={
              currentPlan === "pro"
                ? busyPortal
                  ? "Opening…"
                  : "Manage subscription"
                : busyPro
                ? "Starting…"
                : "Upgrade to Pro"
            }
            onClick={
              currentPlan === "pro" ? openPortal : () => startCheckout("pro")
            }
            disabled={currentPlan === "pro" ? busyPortal : busyPro}
            highlight={currentPlan === "pro"}
            features={[
              "Up to 10 simulations/month",
              "Networks up to 5 facilities / 15 SKUs",
              "War Room scenario builder",
              "Corridor Risk single-country lookup",
              "Up to 3 executive PDF reports/month",
              "Agents add-on available: +$500/month",
            ]}
            foot="Perfect for teams that need more volume and flexibility."
          />

          <PricingCard
            name="Enterprise"
            price="$5,000"
            cta={
              currentPlan === "enterprise"
                ? busyPortal
                  ? "Opening…"
                  : "Manage subscription"
                : busyEnt
                ? "Starting…"
                : "Upgrade to Enterprise"
            }
            onClick={
              currentPlan === "enterprise"
                ? openPortal
                : () => startCheckout("enterprise")
            }
            disabled={currentPlan === "enterprise" ? busyPortal : busyEnt}
            highlight={currentPlan === "enterprise"}
            features={[
              "Everything in Pro, unlimited",
              "Full Risk Intelligence Suite (Country Watch List, Supplier Screening, Best Place to Buy)",
              "Dedicated success manager",
              "Priority SLA support",
              "Agents add-on available: +$1,500/month",
            ]}
            foot="For organizations with controls, scale, and support needs."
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
