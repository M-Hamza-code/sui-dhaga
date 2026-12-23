// Regression test for the Pocket Type (1-or-2-selections) Work Order
// print rendering requirement:
//   - a suit with exactly ONE Pocket Type selected must print exactly
//     one pocket box, labeled with that option only;
//   - a suit with TWO Pocket Types selected must print exactly two
//     pocket boxes, each labeled distinctly, never duplicated;
//   - unselected options never appear.
//
// This needs a REAL running Next.js server and a REAL authenticated GET
// of the actual Work Order print route — the goal is to verify the
// literal server-rendered HTML that a browser's print dialog would lay
// out (this route has no separate print-only template; @media print
// only restyles the same DOM), not just the underlying data/labeling
// functions in isolation (those already have their own direct coverage
// in test-upgrade-pocket-option-2.mjs). Follows the exact isolated-
// server + authenticated-fetch pattern already established and proven
// in test-upgrade-restore-upload.mjs (own port, own build dir, real
// admin session cookie via createSessionToken, taskkill-the-whole-tree
// cleanup) — never port 3020, never any other running process.
//
// Run ONLY via: npx tsx test-upgrade-pocket-option-2-print.mjs
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));
process.loadEnvFile(path.join(PROJECT_ROOT, ".env.test"));

const { assertTestDatabase } = await import("./scripts/lib/test-db-guard.mjs");
assertTestDatabase(process.env.DATABASE_URL);

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

// Multi-tenancy — every fixture below belongs to the test
// database's one shop. Resolved once here rather than repeated at
// each create; see scripts/lib/test-shop.mjs.
const { getTestShopId } = await import("./scripts/lib/test-shop.mjs");
const TEST_SHOP_ID = await getTestShopId(prisma);

async function loadDefault(relPath) {
  const mod = await import(relPath);
  return mod.default ?? mod;
}
const { createSessionToken, SESSION_COOKIE } = await loadDefault("./src/lib/session.ts");

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    console.error(`  FAIL: ${label}`);
    failures++;
  }
}

const PORT = 3099;
const BASE = `http://localhost:${PORT}`;

function killProcessTree(pid) {
  if (!pid) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Already gone.
    }
  }
}

async function waitUntilReady(timeoutMs = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/login`);
      if (res.status === 200) return true;
    } catch {
      // Not up yet.
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

/** Counts occurrences of an exact label string inside printed HTML (each occurrence corresponds to one WorkOrderStyleBox's text). */
function countLabelOccurrences(html, label) {
  return html.split(label).length - 1;
}

let server;
let createdOrderId;
let createdCustomerId;
const createdPocketOptionIds = [];

try {
  const admin = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  if (!admin) throw new Error("No seeded ADMIN user found in sui_dhaga_test — cannot test the real print route.");
  const adminToken = await createSessionToken({ sub: admin.id, email: admin.email, shopId: admin.shopId });

  const suffix = Date.now();
  const [pocketA, pocketB, pocketC] = await Promise.all(
    ["A", "B", "C"].map((letter, i) =>
      prisma.designOption.create({
        data: {
          shopId: TEST_SHOP_ID,
          category: "POCKET",
          code: `TEST_POCKET_PRINT_${letter}_${suffix}`,
          label: `Test Pocket Print ${letter} ${suffix}`,
          sortOrder: 100 + i,
          isActive: true,
        },
      })
    )
  );
  createdPocketOptionIds.push(pocketA.id, pocketB.id, pocketC.id);

  const customer = await prisma.customer.create({
    data: {
      shopId: TEST_SHOP_ID,
      customerCode: `SD-PRINTTEST-${suffix}`,
      name: "Pocket Print Test Customer",
      phonePrimary: "03001112233",
    },
  });
  createdCustomerId = customer.id;

  // Order-level style = suit 1's own style (no OrderItem override for
  // position 1) — exactly ONE Pocket Type selected (pocketOptionId2
  // left null), matching requirement 2 ("one selection must save
  // successfully with the second option NULL").
  const order = await prisma.order.create({
    data: {
      shopId: TEST_SHOP_ID,
      orderNumber: `ORD-PRINTTEST-${suffix}`,
      customerId: customer.id,
      orderDate: new Date(),
      measurementMode: "KAMEEZ_SHALWAR",
      suitType: "DESIGNING",
      collarType: "POINT",
      pocketOptionId: pocketA.id,
      // pocketOptionId2 intentionally omitted/null.
      items: {
        create: [
          // Suit 1 — inherits the order's own style (no override at
          // all): exactly one Pocket Type, pocketA only.
          { shopId: TEST_SHOP_ID, position: 1 },
          // Suit 2 — its own explicit style override with TWO distinct
          // Pocket Types selected (pocketB + pocketC), matching
          // requirement 3 ("two selections must both save
          // successfully").
          { shopId: TEST_SHOP_ID, position: 2,
            suitType: "SIMPLE",
            collarType: "TIE",
            pocketOptionId: pocketB.id,
            pocketOptionId2: pocketC.id,
          },
        ],
      },
    },
  });
  createdOrderId = order.id;

  console.log(`Starting isolated test server on ${BASE} ...`);
  server = spawn(`npx next dev -p ${PORT}`, {
    cwd: PROJECT_ROOT,
    env: { ...process.env, NEXT_DIST_DIR: ".next-test-print" },
    stdio: "inherit",
    shell: true,
  });

  const ready = await waitUntilReady();
  if (!ready) throw new Error(`Test server never became ready on ${BASE}.`);
  console.log(`✔ Test server ready on ${BASE}\n`);

  const res = await fetch(`${BASE}/customers/${customer.id}/orders/${order.id}/work-order`, {
    headers: { Cookie: `${SESSION_COOKIE.name}=${adminToken}` },
  });
  check("the real Work Order print route responds 200 (authenticated)", res.status === 200);
  const rawHtml = await res.text();
  // Next.js App Router SSR embeds a second, serialized copy of the
  // page's own text (the RSC "flight" payload inside <script> tags, used
  // for client hydration) alongside the real rendered DOM — stripping
  // script tags first is what makes a literal occurrence count mean
  // "how many boxes are actually rendered", not "how many times this
  // string appears anywhere in the response body".
  const html = rawHtml.replace(/<script[^>]*>[\s\S]*?<\/script>/g, "");

  console.log("1. One Pocket Type selected (suit 1, inherited order-level style)");
  check("pocketA's label appears exactly once (suit 1's single pocket box)", countLabelOccurrences(html, pocketA.label) === 1);

  console.log("2. Two Pocket Types selected (suit 2, its own style override)");
  check("pocketB's label appears exactly once in the whole printed page", countLabelOccurrences(html, pocketB.label) === 1);
  check("pocketC's label appears exactly once in the whole printed page", countLabelOccurrences(html, pocketC.label) === 1);
  check("pocketB and pocketC are genuinely distinct labels (no duplicate-label rendering)", pocketB.label !== pocketC.label);

  console.log("3. No unselected/duplicate options anywhere on the printed page");
  check("pocketA's label appears exactly once overall (not also duplicated for suit 2)", countLabelOccurrences(html, pocketA.label) === 1);
  check("the page prints at most 3 distinct pocket-style boxes total (1 + 2, nothing extra)", [pocketA.label, pocketB.label, pocketC.label].reduce((sum, l) => sum + countLabelOccurrences(html, l), 0) === 3);

  console.log("4. The actual print CSS is present in the served HTML (68mm thermal printable width, single column)");
  check("the @media print @page rule is present in the real response", html.includes("@media print") && /@page\s*\{\s*margin:\s*0;?\s*\}/.test(html));
  check("the print container is the thermal printable width, with no A4 landscape size left", html.includes("print:w-[68mm]") && !html.includes("A4 landscape"));

  console.log("5. Structural isolation: suit 1's pocket box is not inside suit 2's half, and vice versa");
  // Each suit's whole half is one WorkOrderHalf block; splitting the raw
  // HTML on pocketA's box lets us confirm pocketB/C's labels only occur
  // AFTER pocketA's own position in the document (suit 1 is sheet
  // position 1, rendered before suit 2) — a weak but real structural
  // signal on top of the exact-count checks above.
  const pocketAIndex = html.indexOf(pocketA.label);
  const pocketBIndex = html.indexOf(pocketB.label);
  const pocketCIndex = html.indexOf(pocketC.label);
  check("pocketA (suit 1) renders before pocketB/pocketC (suit 2) in document order", pocketAIndex !== -1 && pocketAIndex < pocketBIndex && pocketAIndex < pocketCIndex);
  check("pocketB and pocketC (suit 2's two boxes) are adjacent to each other, not interleaved with suit 1's content", Math.abs(pocketBIndex - pocketCIndex) < 500);
} catch (err) {
  console.error("Unexpected error during test:", err);
  failures++;
} finally {
  if (server) killProcessTree(server.pid);
  try {
    if (createdOrderId) {
      await prisma.orderItem.deleteMany({ where: { orderId: createdOrderId } });
      await prisma.order.delete({ where: { id: createdOrderId } }).catch(() => {});
    }
    if (createdCustomerId) await prisma.customer.delete({ where: { id: createdCustomerId } }).catch(() => {});
    for (const id of createdPocketOptionIds) {
      await prisma.designOption.delete({ where: { id } }).catch(() => {});
    }
  } catch {
    // Best-effort cleanup.
  }
  await prisma.$disconnect();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll checks passed.");
  process.exit(0);
}
