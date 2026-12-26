/**
 * Admin: the UFLPA Entity List check (Dec 26, 2026). The server reads the DHS page once a day; a change waits here
 * until an admin approves it, and screening keeps using the list in use until then.
 */
import React, { useEffect, useState } from "react";
import { getApiBase } from "../../../config/apiBase";

const auth = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || localStorage.getItem("access_token") || ""}` });
async function call(path, opts = {}) {
  const r = await fetch(`${getApiBase()}${path}`, { ...opts, headers: { ...auth(), ...(opts.body ? { "Content-Type": "application/json" } : {}) } });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || b.message || `HTTP ${r.status}`);
  return b;
}
const day = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "unknown");
const when = (iso) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");
const STATUS = {
  same: ["No change on the DHS page", "text-emerald-700"],
  same_as_rejected: ["The page still shows the change you rejected", "text-gray-600"],
  update: ["A new list is waiting for review", "text-amber-700"],
  held: ["Held: the page read wrong, nothing changed", "text-red-700"],
  notice: ["DHS page not read; a newer Federal Register notice exists", "text-amber-700"],
  unreachable: ["Neither the DHS page nor the Federal Register answered", "text-red-700"],
};
const btn = "text-sm rounded-xl px-3 py-1.5 border bg-white text-gray-700 border-[#E5ECE7] hover:bg-[#F9FAF9] disabled:opacity-40";

function Names({ title, rows, render }) {
  if (!rows || !rows.length) return null;
  return (
    <div className="mt-3">
      <div className="text-sm font-semibold text-gray-800">{title} ({rows.length})</div>
      <ul className="mt-1 text-sm text-gray-700 list-disc pl-5 max-h-64 overflow-auto">{rows.map((r, i) => <li key={i}>{render(r)}</li>)}</ul>
    </div>
  );
}

export default function UflpaReview() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const load = () => call("/api/admin/uflpa-update").then((b) => { setD(b); setErr(""); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const act = async (label, fn) => { setBusy(label); try { await fn(); await load(); } catch (e) { setErr(e.message); } finally { setBusy(""); } };

  if (!d) return <div className="text-sm text-gray-500">{err || "Loading…"}</div>;
  const { current, last_check: last, pending, rejected_last: rej } = d;
  const [label, tone] = STATUS[last?.status] || ["Not checked yet", "text-gray-600"];
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-[#E5ECE7] bg-white p-4">
        <h3 className="text-base font-semibold text-gray-900">List in use</h3>
        <p className="text-sm text-gray-700 mt-1">
          DHS UFLPA Entity List as of <b>{day(current.as_of)}</b>, {current.entries} entities
          {current.page_last_updated ? ` (DHS page last updated ${day(current.page_last_updated)})` : ""}.
          {current.approved ? ` Approved by ${current.approved.by} on ${day(current.approved.at)}.` : " The list bundled with the code."}
        </p>
        <p className="text-sm mt-2">
          Last check {when(last?.at)}: <span className={`font-semibold ${tone}`}>{label}</span>
          {last?.source === "dhs" && last?.found ? ` (page: ${last.found.entries} entities as of ${day(last.found.as_of)})` : ""}
        </p>
        {last?.reason && <p className="text-sm text-red-700 mt-1">{last.reason}</p>}
        {last?.error && <p className="text-xs text-gray-500 mt-1">DHS page: {last.error}</p>}
        {last?.notice && (
          <p className="text-sm mt-1">Newest Federal Register notice: <a className="underline" href={last.notice.url} target="_blank" rel="noopener noreferrer">{last.notice.title}</a> ({day(last.notice.date)}).
            {last.status === "notice" ? " Refresh the list by hand with uflpa_refresh.py." : ""}</p>
        )}
        <div className="mt-3 flex gap-2 items-center">
          <button className={btn} disabled={!!busy} onClick={() => act("check", () => call("/api/admin/uflpa-update/check", { method: "POST" }))}>
            {busy === "check" ? "Checking…" : "Check now"}
          </button>
          <span className="text-xs text-gray-500">Runs once a day with the scheduler tick. Nothing changes until you approve.</span>
        </div>
        {err && <p className="text-sm text-red-700 mt-2">{err}</p>}
      </section>

      {pending && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
          <h3 className="text-base font-semibold text-gray-900">Waiting for review</h3>
          <p className="text-sm text-gray-700 mt-1">
            Found {when(pending.found_at)}: {pending.list.entity_count} entities as of {day(pending.list.as_of)}
            {pending.page_last_updated ? `, DHS page last updated ${day(pending.page_last_updated)}` : ""}.
            Check the names against the <a className="underline" href="https://www.dhs.gov/uflpa-entity-list" target="_blank" rel="noopener noreferrer">DHS page</a> before approving.
          </p>
          <Names title="Added" rows={pending.diff.added} render={(r) => <>{r.name}{r.effective ? `, effective ${day(r.effective)}` : ""}{r.aliases?.length ? <span className="text-gray-500"> (also {r.aliases.join("; ")})</span> : null}</>} />
          <Names title="Renamed" rows={pending.diff.renamed} render={(r) => <>{r.from} → {r.to}</>} />
          <Names title="Removed" rows={pending.diff.removed} render={(r) => <span className="text-red-700">{r.name}</span>} />
          {pending.diff.removed?.length > 0 && <p className="text-sm text-red-700 mt-2">Removals are rare. Confirm each one on the DHS page or in the Federal Register notice.</p>}
          <div className="mt-3 flex flex-wrap gap-2 items-center">
            <button className={btn} disabled={!!busy} onClick={() => act("approve", () => call(`/api/admin/uflpa-update/${pending.id}/review`, { method: "POST", body: JSON.stringify({ action: "approve" }) }))}>
              {busy === "approve" ? "Approving…" : "Approve and use this list"}
            </button>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (why rejected)" aria-label="Rejection note" className="text-sm border border-[#E5ECE7] rounded-xl px-3 py-1.5" />
            <button className={btn} disabled={!!busy} onClick={() => act("reject", () => call(`/api/admin/uflpa-update/${pending.id}/review`, { method: "POST", body: JSON.stringify({ action: "reject", note }) }))}>
              {busy === "reject" ? "Rejecting…" : "Reject"}
            </button>
          </div>
        </section>
      )}
      {!pending && rej && <p className="text-xs text-gray-500">Last rejected: {when(rej.at)} by {rej.by}{rej.note ? `: ${rej.note}` : ""}.</p>}
    </div>
  );
}
