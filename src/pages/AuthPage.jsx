// src/pages/AuthPage.jsx
import React, { useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";

/**
 * AuthPage.jsx
 * - Single-source API base resolution via getApiBase()
 * - No localhost fallback in production (handled in config/apiBase.js)
 * - Tight request/response diagnostics
 * - Persists token/role/plan/userName to localStorage
 * - Keeps UI behavior unchanged
 */

// -----------------------------
// API base (canonical)
// -----------------------------
import { getApiBase } from "../config/apiBase";
import TwoStepSetup from "../components/auth/TwoStepSetup";
import { ForgotPassword, SetNewPassword } from "../components/auth/PasswordReset";

const API_BASE = getApiBase();

// Expose for quick console verification
window.__API_BASE_DEBUG__ = API_BASE;

console.log(
  "AuthPage → API_BASE =",
  API_BASE,
  "| MODE =",
  import.meta.env.MODE,
  "| VITE_API_BASE =",
);

// -----------------------------
// Axios helper with tight diagnostics
// -----------------------------
async function postJson(url, body) {
  try {
    const res = await axios.post(url, body, {
      headers: { "Content-Type": "application/json" },
      // withCredentials: true, // only if you later move to cookie auth
    });
    return res;
  } catch (err) {
    const status = err?.response?.status;
    const data = err?.response?.data;
    const message =
      data?.message ||
      data?.error ||
      err?.message ||
      "Request failed. Check console/server logs.";

    console.error("❌ Auth request failed:", {
      url,
      status,
      data,
      message: err?.message,
    });

    const e = new Error(message);
    e.status = status;
    e.data = data;
    throw e;
  }
}

export default function AuthPage({ onLogin }) {
  const [mode, setMode] = useState("login"); // 'login' | 'signup'

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");

  const [signupName, setSignupName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");

  const [error, setError] = useState("");
  // Two-step sign-in: { kind: "code" | "setup", ticket } after a correct password, when the account needs it.
  const [mfaStep, setMfaStep] = useState(null);
  const [mfaCode, setMfaCode] = useState("");
  const [signupError, setSignupError] = useState("");
  // Password reset (item 52): "forgot" asks for a link; a link opens this page with ?reset=<token>.
  const [resetToken] = useState(() => { try { return new URLSearchParams(window.location.search).get("reset") || ""; } catch { return ""; } });
  const [resetView, setResetView] = useState(() => (resetToken ? "reset" : ""));
  // Sent here by an expired sign-in: say so (Dec 27, 2026).
  const [notice, setNotice] = useState(() => {
    try {
      if (sessionStorage.getItem("forc_session_expired") === "1") {
        sessionStorage.removeItem("forc_session_expired");
        return "Your session expired. Sign in again.";
      }
    } catch { /* storage unavailable */ }
    return "";
  });
  const leaveReset = (msg) => {
    setResetView(""); setError(""); setNotice(msg || "");
    try { if (window.location.search.includes("reset=")) window.history.replaceState(null, "", window.location.pathname); } catch { /* old browser */ }
  };

  const navigate = useNavigate();

  // Build URLs in one place, safely
  const endpoints = useMemo(() => {
    const base = String(API_BASE || "").trim().replace(/\/+$/, "");
    return {
      login: `${base}/auth/login`,
      loginMfa: `${base}/auth/login/mfa`,
      // ✅ Correct backend route
      signup: `${base}/auth/register`,
    };
  }, []);

  // The name given at sign-up on this browser, else the email (shown as its first part).
  const nameFor = (email) => {
    const e = String(email || "").trim();
    try { return localStorage.getItem(`forc_name:${e.toLowerCase()}`) || e; } catch { return e; }
  };

  const saveAuthAndProceed = ({ token, role, plan, emailOrName }) => {
    if (!token) throw new Error("No token returned from server");

    // ✅ Persist auth for gating & API calls
    localStorage.setItem("token", token);
    if (role) localStorage.setItem("role", role);
    if (plan) localStorage.setItem("plan", plan);
    if (emailOrName) localStorage.setItem("userName", emailOrName);
    try { window.dispatchEvent(new Event("forc-auth")); } catch { /* old browser */ }

    try {
      onLogin?.();
    } catch (e) {
      console.warn("onLogin callback threw:", e);
    }

    navigate("/control-tower");
  };

  const handleLogin = async () => {
    setError("");

    const email = loginEmail.trim();
    const password = loginPassword;

    if (!email || !password) {
      setError("Please enter email + password");
      return;
    }

    try {
      console.log("POST →", endpoints.login);

      const res = await postJson(endpoints.login, { email, password });

      if (res.data?.mfa_required || res.data?.mfa_setup_required) {
        setMfaCode("");
        setMfaStep({ kind: res.data.mfa_required ? "code" : "setup", ticket: res.data.mfa_token });
        return;
      }

      // Backend returns: { token, role, plan } (or { access_token })
      const token = res.data?.token || res.data?.access_token;
      const role = res.data?.role;
      const plan = res.data?.plan;

      if (!token) throw new Error(res.data?.message || "Login failed");

      saveAuthAndProceed({
        token,
        role,
        plan,
        emailOrName: nameFor(email),
      });
    } catch (err) {
      setError(err.message || "Login error");
    }
  };

  const handleMfaCode = async () => {
    setError("");
    try {
      const res = await postJson(endpoints.loginMfa, { mfa_token: mfaStep?.ticket, code: mfaCode.trim() });
      const token = res.data?.token || res.data?.access_token;
      if (!token) throw new Error(res.data?.message || "Sign-in failed");
      saveAuthAndProceed({ token, role: res.data?.role, plan: res.data?.plan, emailOrName: nameFor(loginEmail) });
    } catch (err) {
      if (err.status === 401 && /expired/i.test(err.message || "")) setMfaStep(null);
      setError(err.message || "Sign-in failed");
    }
  };

  const handleSignup = async () => {
    setSignupError("");

    const name = signupName.trim();
    const email = signupEmail.trim();
    const password = signupPassword;

    if (!name || !email || !password) {
      setSignupError("Please fill out all fields");
      return;
    }

    try {
      console.log("POST →", endpoints.signup);

      // Backend register
      await postJson(endpoints.signup, { email, password });

      // If register doesn’t return a token, auto-login
      console.log("POST →", endpoints.login);

      const loginRes = await postJson(endpoints.login, { email, password });

      const token = loginRes.data?.token || loginRes.data?.access_token;
      const role = loginRes.data?.role;
      const plan = loginRes.data?.plan;

      if (!token)
        throw new Error(loginRes.data?.message || "Signup/login failed");

      saveAuthAndProceed({
        token,
        role,
        plan,
        emailOrName: name || email,
      });
      try { localStorage.setItem(`forc_name:${email.toLowerCase()}`, name); } catch { /* storage off */ }
    } catch (err) {
      setSignupError(err.message || "Signup error");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0B0F13] px-4">
      <style>{`
        @keyframes blink { 0%, 90%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.1); } }
        .blinking-eye { animation: blink 5s infinite; transform-origin: center; }
      `}</style>

      <div className="bg-[#111B21] border border-[#1f3a2e] text-slate-100 p-10 rounded-lg shadow-xl w-full max-w-md">
        <div className="flex flex-col items-center mb-6 space-y-3">
          <img
            src="/logo-horizontal-dark.png"
            alt="FOR-C Logo"
            className="h-12 w-auto object-contain"
          />
        </div>

        {resetView === "forgot" ? (
          <ForgotPassword apiBase={String(API_BASE || "").trim().replace(/\/+$/, "")} initialEmail={loginEmail} onBack={() => leaveReset("")} />
        ) : resetView === "reset" ? (
          <SetNewPassword apiBase={String(API_BASE || "").trim().replace(/\/+$/, "")} token={resetToken}
                          onDone={(msg) => leaveReset(msg)} onBack={() => leaveReset("")}
                          onNewLink={() => { leaveReset(""); setResetView("forgot"); }} />
        ) : mfaStep ? (
          <div>
            <h2 className="text-2xl font-bold text-center mb-4">
              {mfaStep.kind === "code" ? "Enter your code" : "Set up two-step sign-in"}
            </h2>
            {mfaStep.kind === "code" ? (
              <>
                <div className="text-sm text-slate-400 mb-3">
                  Enter the 6-digit code from your authenticator app, or one of your recovery codes.
                </div>
                <input
                  autoFocus
                  autoComplete="one-time-code"
                  placeholder="123456"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && mfaCode.trim()) handleMfaCode(); }}
                  className="border border-slate-600 bg-slate-900 text-slate-100 placeholder-slate-500 w-full p-2 mb-3 rounded text-center tracking-widest text-lg"
                />
                {error && <div className="text-red-400 text-sm mb-2">{error}</div>}
                <button onClick={handleMfaCode} disabled={!mfaCode.trim()}
                        className="w-full bg-[#9CF700] text-[#020617] font-semibold py-2 rounded hover:brightness-110 disabled:opacity-50">
                  Verify
                </button>
              </>
            ) : (
              <>
                <div className="text-sm text-slate-400 mb-3">
                  Your organization requires two-step sign-in. Set it up once to continue.
                </div>
                <TwoStepSetup
                  apiBase={String(API_BASE || "").trim().replace(/\/+$/, "")}
                  ticket={mfaStep.ticket}
                  onDone={(r) => saveAuthAndProceed({ token: r.token || r.access_token, role: r.role, plan: r.plan, emailOrName: nameFor(loginEmail) })}
                />
              </>
            )}
            <div className="mt-4 text-sm text-center">
              <button className="text-lime-300 hover:underline" onClick={() => { setMfaStep(null); setError(""); }}>
                Back to sign in
              </button>
            </div>
          </div>
        ) : (
        <>
        <h2 className="text-2xl font-bold text-center mb-6">
          {mode === "login" ? "Log In to FOR-C" : "Create Your FOR-C Account"}
        </h2>

        {mode === "signup" && (
          <input
            type="text"
            placeholder="Full Name"
            value={signupName}
            onChange={(e) => setSignupName(e.target.value)}
            className="border border-slate-600 bg-slate-900 text-slate-100 placeholder-slate-500 w-full p-2 mb-3 rounded"
          />
        )}

        <input
          type="email"
          placeholder="Email Address"
          value={mode === "login" ? loginEmail : signupEmail}
          onChange={(e) =>
            mode === "login"
              ? setLoginEmail(e.target.value)
              : setSignupEmail(e.target.value)
          }
          className="border border-slate-600 bg-slate-900 text-slate-100 placeholder-slate-500 w-full p-2 mb-3 rounded"
        />

        <input
          type="password"
          placeholder="Password"
          value={mode === "login" ? loginPassword : signupPassword}
          onChange={(e) =>
            mode === "login"
              ? setLoginPassword(e.target.value)
              : setSignupPassword(e.target.value)
          }
          className="border border-slate-600 bg-slate-900 text-slate-100 placeholder-slate-500 w-full p-2 mb-4 rounded"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              mode === "login" ? handleLogin() : handleSignup();
            }
          }}
        />

        {mode === "login" && notice && !error && (
          <div className="text-emerald-300 text-sm mb-2" data-testid="auth-notice">{notice}</div>
        )}
        {mode === "login" && error && (
          <div className="text-red-400 text-sm mb-2">{error}</div>
        )}
        {mode === "signup" && signupError && (
          <div className="text-red-400 text-sm mb-2">{signupError}</div>
        )}

        <button
          onClick={mode === "login" ? handleLogin : handleSignup}
          className="w-full bg-[#9CF700] text-[#020617] font-semibold py-2 rounded hover:brightness-110"
        >
          {mode === "login" ? "Log In" : "Sign Up"}
        </button>

        {mode === "login" && (
          <div className="mt-3 text-xs text-center text-slate-400">
            <button className="text-lime-300 hover:underline" onClick={() => { setError(""); setNotice(""); setResetView("forgot"); }}>Forgot your password?</button>
          </div>
        )}
        <div className="mt-4 text-sm text-center">
          {mode === "login" ? (
            <>
              Don’t have an account?{" "}
              <button
                className="text-lime-300 hover:underline"
                onClick={() => {
                  setError("");
                  setSignupError("");
                  setMode("signup");
                }}
              >
                Sign up
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button
                className="text-lime-300 hover:underline"
                onClick={() => {
                  setError("");
                  setSignupError("");
                  setMode("login");
                }}
              >
                Log in
              </button>
            </>
          )}
        </div>
        </>
        )}
      </div>
    </div>
  );
}
