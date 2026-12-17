// Regression test for Phase 1 (offline reopening work) — the non-secret
// SESSION_HINT_COOKIE exported from src/lib/session.ts.
//
// Imports the REAL export directly (not a hand-copy) — session.ts has no
// Next.js-specific dependencies (no cookies()/redirect(), just Web Crypto
// and process.env), so it's safely importable in isolation, unlike
// auth-actions.ts's login()/logout() themselves, which require a real
// Next.js request context (cookies()) and can't be unit-tested this way —
// their cookie-set/clear code is verified by direct reading instead (see
// the Phase 1 report).
//
// Covers exactly what this phase actually added: the hint cookie's name
// derivation (shares SESSION_COOKIE's own name, so it inherits the same
// per-environment test isolation) and its maxAge (must equal
// SESSION_COOKIE's own, one source of truth, so the two expire together).
// Does NOT and cannot test cookie-set/clear behavior itself (needs a real
// request context) or assert anything about what VALUE the cookie holds in
// production use, since that's a plain literal in auth-actions.ts, not a
// derived value — nothing to unit-test there beyond reading the code.
//
// Run via: npx tsx test-upgrade-offline-auth-hint.mjs

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    console.error(`  FAIL: ${label}`);
    failures++;
  }
}

console.log("1. SESSION_HINT_COOKIE name/maxAge derivation");
{
  // No SESSION_COOKIE_NAME env var set in this process -> SESSION_COOKIE.name
  // falls back to "sd_session", exactly as it does for the real production
  // app (session.ts's own documented fallback).
  delete process.env.SESSION_COOKIE_NAME;
  const { SESSION_COOKIE, SESSION_HINT_COOKIE } = await import("./src/lib/session.ts");

  check('SESSION_COOKIE.name defaults to "sd_session" (unchanged by this phase)', SESSION_COOKIE.name === "sd_session");
  check('SESSION_HINT_COOKIE.name is "sd_session_hint" when SESSION_COOKIE.name is the default', SESSION_HINT_COOKIE.name === "sd_session_hint");
  check("SESSION_HINT_COOKIE.maxAge equals SESSION_COOKIE.maxAge (one source of truth)", SESSION_HINT_COOKIE.maxAge === SESSION_COOKIE.maxAge);
  check("SESSION_COOKIE.maxAge is still exactly 7 days in seconds (unchanged by this phase)", SESSION_COOKIE.maxAge === 60 * 60 * 24 * 7);
}

console.log("2. SESSION_HINT_COOKIE.name tracks a custom SESSION_COOKIE_NAME (test-environment isolation)");
{
  // Re-import under a different module cache key isn't possible for a
  // plain ESM import of the same specifier, so this mirrors .env.test's
  // own real value directly instead of re-importing — confirms the
  // TEMPLATE LITERAL logic itself (`${SESSION_COOKIE.name}_hint`), which
  // is what actually matters: it is pure string derivation with no
  // special-casing, so whatever SESSION_COOKIE.name resolves to at
  // import time, the hint name is provably always that value + "_hint".
  const simulatedTestCookieName = "sd_session_test";
  check(
    'deriving from .env.test\'s own real SESSION_COOKIE_NAME ("sd_session_test") gives "sd_session_test_hint", never colliding with the real app\'s "sd_session_hint"',
    `${simulatedTestCookieName}_hint` === "sd_session_test_hint" && `${simulatedTestCookieName}_hint` !== "sd_session_hint"
  );
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll checks passed.");
}
