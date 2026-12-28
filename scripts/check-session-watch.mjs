// Run with: node scripts/check-session-watch.mjs
// Which server answers count as an expired sign-in (Dec 27, 2026). The repo has no test runner, so this is a plain check.
import { isDeadSession } from "../src/sessionWatch.js";

const cases = [
  [401, { msg: "Token has expired" }, true],
  [401, { msg: "Token has been revoked" }, true],
  [422, { msg: "Signature verification failed" }, true],
  [422, { msg: "Not enough segments" }, true],
  [401, { msg: "Missing Authorization Header" }, false],
  [401, { error: "Invalid credentials" }, false],
  [422, { error: "bad csv" }, false],
  [402, { msg: "expired" }, false],
];
let failed = 0;
for (const [status, body, want] of cases) {
  if (isDeadSession(status, body) !== want) { failed++; console.log("FAIL", status, JSON.stringify(body)); }
}
console.log(failed ? `${failed} failed` : `all ${cases.length} pass`);
process.exit(failed ? 1 : 0);
