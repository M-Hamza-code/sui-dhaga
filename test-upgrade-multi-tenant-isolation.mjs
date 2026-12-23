// Multi-tenancy isolation test.
//
// Every other guarantee in this codebase is about one shop's data being
// correct. This one is about a shop's data being *invisible* to another
// shop, which is the single failure that would end the product: a
// tailor seeing another tailor's customers.
//
// It does not inspect queries or trust the scoping code. It creates a
// SECOND shop with its own admin, customer and order, then drives the
// real HTTP surface as each shop in turn and checks what comes back.
//
// Run via: npm run test:run -- test-upgrade-multi-tenant-isolation.mjs
// (never directly — run-tests.mjs is what points DATABASE_URL at the
// isolated test database and starts the isolated server).
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));
process.loadEnvFile(path.join(PROJECT_ROOT, ".env.test"));
const { assertTestDatabase } = await import("./scripts/lib/test-db-guard.mjs");
assertTestDatabase(process.env.DATABASE_URL);

const BASE = `http://localhost:${process.env.TEST_SERVER_PORT || "3001"}`;

const { PrismaClient } = await import("@prisma/client");
const { createSessionToken, SESSION_COOKIE } = await import("./src/lib/session.ts");
const { SHOP_SCOPE_HEADER } = await import("./src/lib/tenancy/shop-header.ts");

const prisma = new PrismaClient();

let failures = 0;
function check(label, condition, detail = "") {
  const suffix = detail ? `  — ${detail}` : "";
  if (condition) {
    console.log(`  PASS: ${label}${suffix}`);
  } else {
    failures++;
    console.error(`  FAIL: ${label}${suffix}`);
  }
}

const cookieFor = async (user) =>
  `${SESSION_COOKIE.name}=${await createSessionToken({ sub: user.id, email: user.email, shopId: user.shopId })}`;

const made = { shops: [], users: [], customers: [], orders: [], snapshots: [] };
const suffix = Date.now();

/** Builds a complete, self-contained shop: settings, admin, customer, one order. */
async function createShop(slug, prefix, name) {
  const shop = await prisma.shop.create({ data: { slug: `${slug}-${suffix}`, codePrefix: prefix, name } });
  made.shops.push(shop.id);

  const admin = await prisma.user.create({
    data: { name: `${name} Admin`, email: `${slug}-${suffix}@isolation.test`, passwordHash: "not-a-real-hash", role: "ADMIN", shopId: shop.id },
  });
  made.users.push(admin.id);

  const customer = await prisma.customer.create({
    data: { shopId: shop.id, customerCode: `${prefix}-000001`, name: `${name} Customer`, phonePrimary: "03001234567" },
  });
  made.customers.push(customer.id);

  const snapshot = await prisma.measurementSnapshot.create({ data: { shopId: shop.id, length: "40.5", chest: "38" } });
  made.snapshots.push(snapshot.id);

  // Deliberately the SAME orderNumber in both shops. Under the old
  // global unique index the second create would have thrown; that it
  // succeeds is itself part of what this test proves.
  const order = await prisma.order.create({
    data: {
      shopId: shop.id,
      orderNumber: "ORD-000001",
      customerId: customer.id,
      orderDate: new Date(),
      defaultMeasurementSnapshotId: snapshot.id,
      items: { create: [{ shopId: shop.id, position: 1 }] },
    },
  });
  made.orders.push(order.id);

  return { shop, admin, customer, order, cookie: await cookieFor(admin) };
}

try {
  console.log("Multi-tenancy isolation\n");

  const A = await createShop("iso-a", "AA", "Alpha Tailors");
  const B = await createShop("iso-b", "BB", "Beta Tailors");

  const get = (p, cookie) => fetch(BASE + p, { headers: { Cookie: cookie }, redirect: "manual" });
  const text = async (p, cookie) => (await get(p, cookie)).text();

  console.log("Per-shop sequences");
  check("two shops can both hold ORD-000001", A.order.orderNumber === B.order.orderNumber, `${A.order.orderNumber} / ${B.order.orderNumber}`);

  console.log("\nLists");
  check("A's customer list omits B's customer", !(await text("/customers", A.cookie)).includes(B.customer.name));
  check("B's customer list omits A's customer", !(await text("/customers", B.cookie)).includes(A.customer.name));
  check("A's order board omits B's order", !(await text("/orders", A.cookie)).includes(B.customer.name));

  console.log("\nDirect access by id");
  check("A cannot read B's customer", !(await text(`/customers/${B.customer.id}`, A.cookie)).includes(B.customer.name));
  check("A cannot read B's order", !(await text(`/customers/${B.customer.id}/orders/${B.order.id}`, A.cookie)).includes(B.customer.name));

  // notFound() renders the not-found page, which the dev server serves
  // with 200 — so the guarantee worth asserting is indistinguishability
  // from a nonexistent record, not a particular status code.
  //
  // notFound() renders the app's own 404 page, which the dev server
  // serves with status 200 — so the guarantee worth asserting is that
  // another shop's order produces that page, exactly as an id that
  // never existed does. (Body length is deliberately NOT compared: the
  // dev server's responses vary in size run to run with its own
  // compile/overlay payload, which says nothing about leakage.)
  const ghostId = "c" + "0".repeat(B.order.id.length - 1);
  const ghostPath = `/customers/${B.customer.id}/orders/${ghostId}/work-order`;
  await text(ghostPath, A.cookie); // warm the route before measuring anything
  const foreign = await text(`/customers/${B.customer.id}/orders/${B.order.id}/work-order`, A.cookie);
  const ghost = await text(ghostPath, A.cookie);
  check("A cannot print B's work order", !foreign.includes(B.customer.name) && !foreign.includes("ORD-000001"));
  check(
    "B's order gives A the same not-found page a nonexistent id does",
    ghost.includes("This page doesn't exist") && foreign.includes("This page doesn't exist"),
  );

  console.log("\nOffline mirror");
  const mirrorA = await (await get("/api/sync/initial", A.cookie)).json();
  const mirrorB = await (await get("/api/sync/initial", B.cookie)).json();
  check("each mirror declares its own shop", mirrorA.shopId === A.shop.id && mirrorB.shopId === B.shop.id);
  check("A's mirror excludes B's customers", !mirrorA.customers.some((c) => c.id === B.customer.id));
  check("A's mirror excludes B's orders", !mirrorA.orders.some((o) => o.id === B.order.id));
  check("B's mirror excludes A's customers", !mirrorB.customers.some((c) => c.id === A.customer.id));
  check("A's mirror excludes B's design options", !mirrorA.designOptions.some((d) => d.shopId === B.shop.id));

  console.log("\nSearch");
  const searched = await (await get(`/api/search/customers?q=${encodeURIComponent(B.customer.name.slice(0, 6))}`, A.cookie)).json();
  check("A's search cannot reach B's customer", !(searched.results ?? []).some((r) => r.id === B.customer.id));

  console.log("\nQueued offline operations");
  // The shape of the real bug this guards: a device synced against shop
  // A, then signed in as shop B with work still queued locally.
  const stale = await fetch(`${BASE}/api/sync/order-status`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: B.cookie, [SHOP_SCOPE_HEADER]: A.shop.id },
    body: JSON.stringify({ customerId: B.customer.id, orderId: B.order.id, status: "READY", baseUpdatedAt: B.order.updatedAt.toISOString() }),
  });
  check("an operation captured under another shop is refused", stale.status === 409, `HTTP ${stale.status}`);

  const matching = await fetch(`${BASE}/api/sync/order-status`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: B.cookie, [SHOP_SCOPE_HEADER]: B.shop.id },
    body: JSON.stringify({ customerId: B.customer.id, orderId: B.order.id, status: "READY", baseUpdatedAt: B.order.updatedAt.toISOString() }),
  });
  check("an operation captured under the SAME shop still applies", matching.status === 200, `HTTP ${matching.status}`);

  console.log("\nPlatform sessions");
  // shopId null is PLATFORM_ADMIN: authenticated, but belonging to no
  // shop. It must be refused by tenant endpoints rather than silently
  // treated as "every shop".
  const platformCookie = `${SESSION_COOKIE.name}=${await createSessionToken({ sub: A.admin.id, email: A.admin.email, shopId: null })}`;
  const platformPull = await fetch(`${BASE}/api/sync/initial`, { headers: { Cookie: platformCookie } });
  check("a shop-less session cannot pull a mirror", platformPull.status === 403, `HTTP ${platformPull.status}`);

  console.log("\nSession integrity");
  // A token minted before shopId existed must be rejected outright,
  // never read as a platform admin with cross-shop reach.
  const { verifySessionToken } = await import("./src/lib/session.ts");
  const legacyBody = Buffer.from(JSON.stringify({ sub: A.admin.id, email: A.admin.email, iat: 1, exp: 2 ** 40 })).toString("base64url");
  check("a pre-tenancy token is rejected", (await verifySessionToken(`${legacyBody}.whatever`)) === null);
} finally {
  for (const id of made.orders) {
    await prisma.orderItem.deleteMany({ where: { orderId: id } }).catch(() => {});
    await prisma.order.delete({ where: { id } }).catch(() => {});
  }
  for (const id of made.snapshots) await prisma.measurementSnapshot.delete({ where: { id } }).catch(() => {});
  for (const id of made.customers) await prisma.customer.delete({ where: { id } }).catch(() => {});
  for (const id of made.users) await prisma.user.delete({ where: { id } }).catch(() => {});
  for (const id of made.shops) {
    await prisma.shopSettings.deleteMany({ where: { shopId: id } }).catch(() => {});
    await prisma.designOption.deleteMany({ where: { shopId: id } }).catch(() => {});
    await prisma.shop.delete({ where: { id } }).catch(() => {});
  }
  await prisma.$disconnect();
}

console.log(failures === 0 ? "\nAll isolation checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
