// Regression test for the 72mm-printable-width thermal-roll print layout of
// the Receipt and the Work Order (Black Copper BC-86AC, ~79.5mm roll, 72mm
// printable width):
//   - both documents print exactly 72mm wide, left-aligned;
//   - height is never fixed (no aspect-ratio box, no A4 page size) — each
//     document is exactly as tall as its content;
//   - the Work Order is ONE vertical column: every suit's slip directly
//     below the previous one, none beside another;
//   - NO @page size is declared anywhere: the thermal driver's roll paper
//     (80(72) x 3276mm) defines the page. A CSS size that differs from the
//     selected paper makes Chrome scale/center the page on that paper, so
//     the printer feeds a long blank run before the content;
//   - every Work Order slip except the last ends its printed page, so the
//     driver's "Paper Cutting: After one page" cuts after each suit, with
//     no trailing blank page;
//   - nothing (text, measurement, amount, style box) overflows the 72mm
//     width, including a long customer name and a very large amount.
//
// Needs a REAL running Next.js server and the REAL authenticated Receipt/
// Work Order routes. The measurement step loads the server-rendered HTML
// in headless Chrome with every `@media print` rule switched to
// `@media all`, so the exact print CSS is laid out and measured in the DOM
// (headless Chrome cannot measure a print-media layout directly). A second
// step prints the same pages, with the unmodified print CSS, on a 72mm x
// 3276mm paper (the driver's roll size) via the DevTools protocol and
// counts the resulting PDF pages. Not a substitute for a physical print.
//
// Run ONLY via: npx tsx test-upgrade-thermal-print.mjs
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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

const PORT = 3096;
const BASE = `http://localhost:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "thermal-print-"));

// Windows paths first (the shop's own machine, where this test was
// written), then macOS — the layout/page-count measurement is
// platform-independent, so the test should not silently skip its only
// real assertions just because it is being run from a Mac.
const CHROME = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
].find((p) => fs.existsSync(p));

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

// Runs inside the page: measures the 72mm container, the work-order
// slips, and anything poking outside the container's own box.
const MEASURE_SCRIPT = `
document.fonts.ready.then(() => setTimeout(() => {
  const mm = (px) => (px / 96) * 25.4;
  const root = document.querySelector('[class*="print:w-[68mm]"]');
  const out = { found: !!root };
  if (root) {
    const rr = root.getBoundingClientRect();
    out.containerMm = mm(rr.width);
    out.containerLeftMm = mm(rr.left);
    out.totalHeightMm = mm(rr.height);
    out.offenders = [];
    for (const el of root.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const poking = r.right > rr.right + 0.6 || r.left < rr.left - 0.6;
      const cs = getComputedStyle(el);
      const clipped = (cs.overflowX === "hidden" || cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1;
      if (poking || clipped) out.offenders.push((poking ? "poking " : "clipped ") + el.tagName + " " + (el.textContent || "").trim().slice(0, 40));
    }
    out.slips = [...root.querySelectorAll('[class*="w-[68mm]"]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { leftMm: mm(r.left), widthMm: mm(r.width), top: r.top, bottom: r.bottom, heightMm: mm(r.height), breakAfter: getComputedStyle(el).breakAfter };
    });
    // Measurement groups (Kameez/Shalwar or Prince Coat/Waistcoat) inside
    // the FIRST slip — their own left edges, to confirm they sit
    // side-by-side (two distinct columns), not stacked (one column).
    const firstSlip = root.querySelector('[class*="w-[68mm]"]');
    out.measurementGroupLefts = firstSlip
      ? [...firstSlip.querySelectorAll("h4")].map((h4) => mm(h4.getBoundingClientRect().left))
      : [];
    // Style-image boxes (76px square) inside the first slip — grouped by
    // rounded top position, to see how many land in the same horizontal
    // row (requirement: boxes that fit stay side-by-side, same markup as
    // before, no component-level redesign).
    const boxes = firstSlip ? [...firstSlip.querySelectorAll('[class*="h-\\\\[76px\\\\]"]')] : [];
    const rows = new Map();
    for (const b of boxes) {
      const top = Math.round(b.getBoundingClientRect().top / 4) * 4;
      rows.set(top, (rows.get(top) || 0) + 1);
    }
    out.styleBoxRowCounts = [...rows.values()];
    out.text = root.innerText;
  }
  const pre = document.createElement("pre");
  pre.id = "measure-result";
  pre.textContent = JSON.stringify(out);
  document.body.appendChild(pre);
}, 800));
`;

async function fetchPage(routePath, cookie) {
  const res = await fetch(`${BASE}${routePath}`, { headers: { Cookie: cookie } });
  return { status: res.status, raw: await res.text() };
}

async function buildStandaloneHtml(rawHtml, { printAsAll }) {
  // Only external-src scripts (the Next runtime/hydration bundles) are
  // dropped: the small inline script that swaps the streamed content out of
  // its hidden Suspense container into the page must stay, or the page
  // measures as zero-size.
  let html = rawHtml.replace(/<script[^>]*\bsrc=[^>]*>[\s\S]*?<\/script>/g, "");
  const links = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)];
  let css = "";
  for (const link of links) {
    const href = /href="([^"]+)"/.exec(link[0])?.[1];
    if (!href) continue;
    const res = await fetch(href.startsWith("http") ? href : `${BASE}${href}`);
    css += (await res.text()) + "\n";
    html = html.replace(link[0], "");
  }
  if (printAsAll) css = css.replace(/@media\s+print/g, "@media all");
  const extra = printAsAll ? `<script>${MEASURE_SCRIPT}</script>` : "";
  return html.replace("<head>", `<head><base href="${BASE}/">`).replace("</head>", `<style>${css}</style></head>`).replace("</body>", `${extra}</body>`);
}

function chrome(args) {
  return spawnSync(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
}

function measure(fileName, html) {
  const file = path.join(TMP, fileName);
  fs.writeFileSync(file, html);
  const res = chrome(["--virtual-time-budget=20000", "--dump-dom", pathToFileURL(file).href]);
  const match = /<pre id="measure-result">([\s\S]*?)<\/pre>/.exec(res.stdout ?? "");
  if (!match) return null;
  const json = match[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  return JSON.parse(json);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROLL_PAPER_MM = { width: 80, height: 3276 };

// Prints on the driver's roll paper size via the DevTools protocol —
// `--print-to-pdf` has no paper-size flag and would use Letter.
async function printOnRollPaper(fileName, html) {
  const file = path.join(TMP, fileName);
  const pdf = file.replace(/\.html$/, ".pdf");
  fs.writeFileSync(file, html);
  const profile = fs.mkdtempSync(path.join(TMP, "profile-"));
  const proc = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  let ws;
  try {
    const portFile = path.join(profile, "DevToolsActivePort");
    const start = Date.now();
    while (!(fs.existsSync(portFile) && fs.readFileSync(portFile, "utf8").includes("\n"))) {
      if (Date.now() - start > 30000) throw new Error("Chrome DevTools port never appeared");
      await sleep(200);
    }
    const port = fs.readFileSync(portFile, "utf8").split("\n")[0].trim();
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    let nextId = 0;
    const pending = new Map();
    let loaded = false;
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      } else if (msg.method === "Page.loadEventFired") {
        loaded = true;
      }
    };
    const send = (method, params = {}) =>
      new Promise((resolve) => {
        const id = ++nextId;
        pending.set(id, resolve);
        ws.send(JSON.stringify({ id, method, params }));
      });
    await send("Page.enable");
    await send("Page.navigate", { url: pathToFileURL(file).href });
    const loadStart = Date.now();
    while (!loaded) {
      if (Date.now() - loadStart > 30000) throw new Error("page never finished loading");
      await sleep(100);
    }
    await send("Runtime.evaluate", { expression: "document.fonts.ready.then(() => true)", awaitPromise: true });
    await sleep(500);
    const res = await send("Page.printToPDF", {
      paperWidth: ROLL_PAPER_MM.width / 25.4,
      paperHeight: ROLL_PAPER_MM.height / 25.4,
      marginTop: 0,
      marginBottom: 0,
      marginLeft: 0,
      marginRight: 0,
      displayHeaderFooter: false,
      preferCSSPageSize: false,
    });
    if (res.error) throw new Error(`Page.printToPDF failed: ${res.error.message}`);
    fs.writeFileSync(pdf, Buffer.from(res.result.data, "base64"));
    return pdf;
  } catch (err) {
    console.error(`  printOnRollPaper(${fileName}) failed:`, err.message);
    return null;
  } finally {
    ws?.close();
    killProcessTree(proc.pid);
  }
}

let server;
let createdOrderId;
let createdCustomerId;
const createdPocketOptionIds = [];
const createdSnapshotIds = [];

try {
  check("a headless Chrome/Edge is available for layout measurement", !!CHROME);

  const admin = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  if (!admin) throw new Error("No seeded ADMIN user found in sui_dhaga_test — cannot test the real print routes.");
  const cookie = `${SESSION_COOKIE.name}=${await createSessionToken({ sub: admin.id, email: admin.email, shopId: admin.shopId })}`;

  const suffix = Date.now();
  const pockets = await Promise.all(
    ["A", "B"].map((letter, i) =>
      prisma.designOption.create({
        data: { shopId: TEST_SHOP_ID, category: "POCKET", code: `TEST_POCKET_THERMAL_${letter}_${suffix}`, label: `Thermal Test Pocket ${letter} ${suffix}`, sortOrder: 100 + i, isActive: true },
      })
    )
  );
  createdPocketOptionIds.push(...pockets.map((p) => p.id));
  // Patti/Pancha are order-level only (every suit's slip shows the same
  // box) — included so every slip's style-box row has enough boxes to
  // actually wrap onto more than one row, the real layout this is
  // regression-testing (requirement: a wrapped box, e.g. a trailing
  // "Sada Pancha", must never strand itself alone on a near-empty second
  // printed page).
  const patti = await prisma.designOption.create({
    data: { shopId: TEST_SHOP_ID, category: "PATTI", code: `TEST_PATTI_THERMAL_${suffix}`, label: `Thermal Test Patti ${suffix}`, sortOrder: 100, isActive: true },
  });
  const pancha = await prisma.designOption.create({
    data: { shopId: TEST_SHOP_ID, category: "PANCHA", code: `TEST_PANCHA_THERMAL_${suffix}`, label: `Sada Pancha ${suffix}`, sortOrder: 100, isActive: true },
  });
  createdPocketOptionIds.push(patti.id, pancha.id);

  const kameezSnapshot = await prisma.measurementSnapshot.create({
    data: {
      shopId: TEST_SHOP_ID,
      length: "42.5", shoulder: "18.25", sleeve: "24.5", neck: "15.75", chest: "40.5", waist: "38.0", hem: "22.5", armHole: "10.5", kohni: "9.5",
      shalwarLength: "40.0", pancha: "9.5", shalwarPocket: true, shalwarGheraReady: "24.5",
    },
  });
  const coatSnapshot = await prisma.measurementSnapshot.create({
    data: {
      shopId: TEST_SHOP_ID,
      coatLength: "30.5", coatShoulder: "18.0", coatChest: "42.0", coatWaist: "38.5", coatHipSeat: "41.0", coatSleeve: "25.5", coatArmHole: "10.0",
      coatBicep: "14.5", coatCuff: "10.5", coatNeck: "16.0", coatBackWidth: "17.0", coatFrontLength: "29.0",
      waistcoatLength: "26.5", waistcoatShoulder: "16.5", waistcoatChest: "41.0", waistcoatWaist: "37.5", waistcoatHipSeat: "40.0",
      waistcoatArmHole: "9.5", waistcoatNeck: "15.5", waistcoatBackWidth: "16.0", waistcoatFrontLength: "25.5",
    },
  });
  createdSnapshotIds.push(kameezSnapshot.id, coatSnapshot.id);

  const LONG_NAME = "Muhammad Abdul Rehman Siddiqui Al-Hashmi Qureshi";
  const customer = await prisma.customer.create({
    data: { shopId: TEST_SHOP_ID, customerCode: `SD-THERMAL-${suffix}`, name: LONG_NAME, phonePrimary: "03001112233" },
  });
  createdCustomerId = customer.id;

  const order = await prisma.order.create({
    data: {
      shopId: TEST_SHOP_ID,
      orderNumber: `ORD-${String(suffix).slice(-6)}`,
      customerId: customer.id,
      orderDate: new Date(),
      deliveryDate: new Date(Date.now() + 7 * 86400000),
      measurementMode: "KAMEEZ_SHALWAR",
      suitType: "DESIGNING",
      collarType: "POINT",
      cuffType: "NOK_DAR",
      gheraType: "SEEDHA",
      pocketOptionId: pockets[0].id,
      pattiOptionId: patti.id,
      panchaOptionId: pancha.id,
      defaultMeasurementSnapshotId: kameezSnapshot.id,
      totalAmount: "9999999.00",
      advanceAmount: "1234567.50",
      balanceAmount: "8765431.50",
      princeCoatUnitPrice: "1500000.00",
      waistcoatUnitPrice: "750000.00",
      items: {
        create: [
          { shopId: TEST_SHOP_ID, position: 1 },
          { shopId: TEST_SHOP_ID, position: 2, suitType: "SIMPLE", collarType: "TIE", pocketOptionId: pockets[0].id, pocketOptionId2: pockets[1].id },
          { shopId: TEST_SHOP_ID, position: 3, suitType: "DESIGNING", collarType: "POINT", gheraType: "SEEDHA" },
          { shopId: TEST_SHOP_ID, position: 4, measurementMode: "COAT", coatGarmentSelection: "BOTH", measurementSnapshotId: coatSnapshot.id },
        ],
      },
    },
  });
  createdOrderId = order.id;

  console.log(`Starting isolated test server on ${BASE} ...`);
  server = spawn(`npx next dev -p ${PORT}`, {
    cwd: PROJECT_ROOT,
    env: { ...process.env, NEXT_DIST_DIR: ".next-test-thermal" },
    stdio: "inherit",
    shell: true,
  });
  const ready = await waitUntilReady();
  if (!ready) throw new Error(`Test server never became ready on ${BASE}.`);
  console.log(`✔ Test server ready on ${BASE}\n`);

  const orderPath = `/customers/${customer.id}/orders/${order.id}`;
  const workOrder = await fetchPage(`${orderPath}/work-order`, cookie);
  const receipt = await fetchPage(`${orderPath}/receipt`, cookie);
  check("the real Work Order route responds 200", workOrder.status === 200);
  check("the real Receipt route responds 200", receipt.status === 200);
  const woDom = workOrder.raw.replace(/<script[^>]*>[\s\S]*?<\/script>/g, "");
  const rcDom = receipt.raw.replace(/<script[^>]*>[\s\S]*?<\/script>/g, "");
  const PAGE_SIZE_RULE = /@page\s*\{[^}]*\bsize\s*:/;

  console.log("1. Print CSS: 68mm printable width, zero margins, no static page size (fit-page-to-content.ts sizes @page at print time)");
  for (const [name, dom] of [["Work Order", woDom], ["Receipt", rcDom]]) {
    check(`${name}: @page margin is zeroed (no 14mm/8mm sheet margin)`, /@page\s*\{\s*margin:\s*0;?\s*\}/.test(dom));
    check(`${name}: print container is exactly 68mm wide`, dom.includes("print:w-[68mm]"));
    check(`${name}: no @page size declared (no fixed or dynamic page height)`, !PAGE_SIZE_RULE.test(dom));
    check(`${name}: no leftover page-height hook (#thermal-page-size / data-print-root)`, !dom.includes("thermal-page-size") && !dom.includes("data-print-root"));
    check(`${name}: no fixed-height aspect-ratio box`, !dom.includes("aspect-["));
  }
  check("Work Order: measurement groups print side-by-side (grid-cols-2), not stacked", woDom.includes("grid-cols-2"));
  check("Work Order: no fixed-ratio two-per-A4-sheet box left over", !woDom.includes("aspect-[297"));
  check("Work Order: slips carry a page break after each suit, except the last", woDom.includes("print:break-after-page") && woDom.includes("print:last:break-after-auto"));
  check("Receipt: no forced page break", !rcDom.includes("break-after-page"));

  if (CHROME) {
    console.log("2. Work Order layout (print CSS laid out in Chrome)");
    const woM = measure("work-order-measure.html", await buildStandaloneHtml(workOrder.raw, { printAsAll: true }));
    check("Work Order measured", !!woM?.found);
    if (woM?.found) {
      check(`container is 68mm wide (got ${woM.containerMm.toFixed(2)}mm)`, Math.abs(woM.containerMm - 68) < 0.2);
      check(`container starts at the left edge of its box (got ${woM.containerLeftMm.toFixed(2)}mm)`, woM.containerLeftMm >= 0);
      check(`4 suits print as 4 slips (got ${woM.slips.length})`, woM.slips.length === 4);
      const lefts = woM.slips.map((s) => s.leftMm);
      check("every slip has the same left edge (single column)", Math.max(...lefts) - Math.min(...lefts) < 0.3);
      check("every slip fills the full 68mm printable width (no extra side inset)", woM.slips.every((s) => Math.abs(s.widthMm - 68) < 0.2));
      const stacked = woM.slips.every((s, i) => i === 0 || (s.top >= woM.slips[i - 1].bottom - 0.5 && s.top - woM.slips[i - 1].bottom < 16));
      check("each slip starts directly below the previous one (no overlap, no big gap)", stacked);
      const heights = new Set(woM.slips.map((s) => Math.round(s.heightMm)));
      check("slip heights follow content (not all identical fixed-height boxes)", heights.size > 1);
      check(`nothing overflows or is clipped at the 68mm edge (${woM.offenders.length} offenders${woM.offenders.length ? ": " + woM.offenders.slice(0, 3).join(" | ") : ""})`, woM.offenders.length === 0);
      for (const needle of [pockets[0].label, pockets[1].label, patti.label, pancha.label, "9", "42"]) {
        check(`Work Order still shows "${needle}"`, woM.text.includes(needle));
      }
      check(
        `measurement groups (Kameez/Shalwar) sit in 2 distinct columns, side-by-side (left edges: ${woM.measurementGroupLefts.map((n) => n.toFixed(1)).join(", ")}mm)`,
        new Set(woM.measurementGroupLefts.map((n) => Math.round(n))).size === 2
      );
      check(
        `style-image boxes pack side-by-side per row, not one-per-row (row counts: ${woM.styleBoxRowCounts.join(", ")})`,
        woM.styleBoxRowCounts.length > 0 && woM.styleBoxRowCounts.some((n) => n > 1)
      );
      const breaks = woM.slips.map((s) => s.breakAfter);
      check(
        `every slip but the last breaks the page after it, the last does not (got: ${breaks.join(", ")})`,
        breaks.slice(0, -1).every((b) => b === "page") && breaks[breaks.length - 1] === "auto"
      );
    }

    console.log("3. Receipt layout (print CSS laid out in Chrome)");
    const rcM = measure("receipt-measure.html", await buildStandaloneHtml(receipt.raw, { printAsAll: true }));
    check("Receipt measured", !!rcM?.found);
    if (rcM?.found) {
      check(`container is 68mm wide (got ${rcM.containerMm.toFixed(2)}mm)`, Math.abs(rcM.containerMm - 68) < 0.2);
      check(`nothing overflows or is clipped at the 68mm edge (${rcM.offenders.length} offenders${rcM.offenders.length ? ": " + rcM.offenders.slice(0, 3).join(" | ") : ""})`, rcM.offenders.length === 0);
      check("long customer name is present in full", rcM.text.replace(/\s+/g, " ").includes(LONG_NAME));
      check("large Total amount is present in full", rcM.text.includes("9,999,999.00"));
      check("large Advance amount is present in full", rcM.text.includes("1,234,567.50"));
      check("large Balance amount is present in full", rcM.text.includes("8,765,431.50"));
    }

    console.log(`4. Print on the driver's roll paper (${ROLL_PAPER_MM.width} x ${ROLL_PAPER_MM.height}mm) — one page per slip, no trailing blank page`);
    for (const [name, page, expectedPages] of [
      ["work-order", workOrder, 4],
      ["receipt", receipt, 1],
    ]) {
      const html = await buildStandaloneHtml(page.raw, { printAsAll: false });
      check(`${name}: no @page size in the page's full CSS (inline + stylesheets)`, !PAGE_SIZE_RULE.test(html));
      const pdf = await printOnRollPaper(`${name}-print.html`, html);
      check(`${name}: Chrome produced a PDF`, !!pdf && fs.statSync(pdf).size > 1000);
      if (!pdf) continue;
      console.log(`     ${pdf}`);
      const bytes = fs.readFileSync(pdf, "latin1");
      const count = /\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)/.exec(bytes);
      check(`${name}: prints exactly ${expectedPages} page(s) (got ${count?.[1] ?? "unreadable"})`, Number(count?.[1]) === expectedPages);
      const boxes = [...bytes.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [(Number(m[1]) / 72) * 25.4, (Number(m[2]) / 72) * 25.4]);
      check(
        `${name}: every page is the roll paper itself (${ROLL_PAPER_MM.width} x ${ROLL_PAPER_MM.height}mm), not a CSS-forced size`,
        boxes.length > 0 && boxes.every(([w, h]) => Math.abs(w - ROLL_PAPER_MM.width) < 1 && Math.abs(h - ROLL_PAPER_MM.height) < 1)
      );
    }
  }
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
    for (const id of createdPocketOptionIds) await prisma.designOption.delete({ where: { id } }).catch(() => {});
    for (const id of createdSnapshotIds) await prisma.measurementSnapshot.delete({ where: { id } }).catch(() => {});
  } catch {
    // Best-effort cleanup.
  }
  await prisma.$disconnect();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed. Temp files kept in ${TMP}`);
  process.exit(1);
} else {
  console.log(`\nAll checks passed. Temp files (incl. PDFs) in ${TMP}`);
  process.exit(0);
}
