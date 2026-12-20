// Phase 3 (offline shell), Group 4 — focused test for matchShellRoute()
// (src/lib/offline/shell-router.ts). Pure pathname -> route matching, no
// Dexie/React/browser APIs involved, so this runs under plain `npx tsx`
// with no database, no server, and no fake-indexeddb needed.
//
// Run via: npx tsx test-upgrade-offline-shell-router.mjs
async function loadDefault(relPath) {
  const mod = await import(relPath);
  return mod.default ?? mod;
}

const shellRouter = await loadDefault("./src/lib/offline/shell-router.ts");
const { matchShellRoute } = shellRouter;

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    failures++;
    console.log(`  FAIL: ${label}`);
  }
}

console.log("1. Fixed top-level routes");
check('"/dashboard" -> search-home (the real online S1 Search/Home page)', matchShellRoute("/dashboard").kind === "search-home");
check('"/overview" -> dashboard (the real online stats page, previously conflated with /dashboard)', matchShellRoute("/overview").kind === "dashboard");
check('"/customers" -> customer-list', matchShellRoute("/customers").kind === "customer-list");
check('"/customers/new" -> customer-new, never mistaken for a customerId "new"', matchShellRoute("/customers/new").kind === "customer-new");
check('"/customers/new/order" -> customer-new-order, never mistaken for a customerId "new"', matchShellRoute("/customers/new/order").kind === "customer-new-order");
check('"/orders" -> order-board', matchShellRoute("/orders").kind === "order-board");
check('"/settings/restore" -> restore-unavailable, not the generic settings view', matchShellRoute("/settings/restore").kind === "restore-unavailable");

console.log("2. Customer sub-routes");
{
  const r = matchShellRoute("/customers/abc123");
  check('"/customers/abc123" -> customer-detail with the right id', r.kind === "customer-detail" && r.customerId === "abc123");
}
{
  const r = matchShellRoute("/customers/abc123/edit");
  check('"/customers/abc123/edit" -> customer-edit, not customer-detail', r.kind === "customer-edit" && r.customerId === "abc123");
}
{
  const r = matchShellRoute("/customers/abc123/measurement/edit");
  check('"/customers/abc123/measurement/edit" -> measurement-edit', r.kind === "measurement-edit" && r.customerId === "abc123");
}
{
  const r = matchShellRoute("/customers/abc123/coat-measurement/edit");
  check('"/customers/abc123/coat-measurement/edit" -> coat-measurement-edit', r.kind === "coat-measurement-edit" && r.customerId === "abc123");
}

console.log("3. Order sub-routes");
{
  const r = matchShellRoute("/customers/abc123/orders/new");
  check('"/customers/abc123/orders/new" -> order-new, never mistaken for an orderId "new"', r.kind === "order-new" && r.customerId === "abc123");
}
{
  const r = matchShellRoute("/customers/abc123/orders/ord456");
  check('"/customers/abc123/orders/ord456" -> order-detail with both ids', r.kind === "order-detail" && r.customerId === "abc123" && r.orderId === "ord456");
}
{
  const r = matchShellRoute("/customers/abc123/orders/ord456/edit");
  check('"/customers/.../ord456/edit" -> order-edit, not order-detail', r.kind === "order-edit" && r.customerId === "abc123" && r.orderId === "ord456");
}

console.log("4. Unmatched paths fall back safely");
check('"/" -> fallback', matchShellRoute("/").kind === "fallback");
check('"/settings" -> settings (Phase 4 — editable offline Settings view)', matchShellRoute("/settings").kind === "settings");
check('"/offline" -> fallback (never routes to itself)', matchShellRoute("/offline").kind === "fallback");
check('empty string -> fallback, never throws', matchShellRoute("").kind === "fallback");

console.log("5. URL-encoded id segments are decoded");
{
  const r = matchShellRoute("/customers/abc%20123");
  check('a space-containing id is decoded, not left percent-encoded', r.kind === "customer-detail" && r.customerId === "abc 123");
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
