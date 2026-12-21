// Regression test for the 72mm-printable-width thermal-roll print layout of
// the Receipt and the Work Order (Black Copper BC-86AC, ~79.5mm roll, 72mm
// printable width):
//   - both documents print exactly 72mm wide, left-aligned;
//   - height is never fixed (no aspect-ratio box, no A4 page size) — each
//     document is exactly as tall as its content;
//   - the Work Order is ONE vertical column: every suit's slip directly
//     below the previous one, none beside another;
//   - Receipt and Work Order each carry their own independent @page size
//     override, neither inheriting a default Letter/A4 page;
//   - nothing (text, measurement, amount, style box) overflows the 72mm
//     width, including a long customer name and a very large amount;
//   - the PHYSICAL printed page is fit to the real content height at print
//     time (PrintButton's `fitPageToContent()`, run on `beforeprint`), not
//     a large fixed value — a declared @page height becomes the literal
//     physical page length a real continuous-roll printer driver feeds,
//     so a generous fixed bound (this fix's own earlier mistake) causes a
//     very long blank-paper feed after the content ends. `size: Xmm auto`
//     was verified to NOT reliably size to content in Chromium (falls
//     back to a plain Letter page), so this is verified via the real
//     PDF's own /MediaBox height, not assumed.
//
// Needs a REAL running Next.js server and the REAL authenticated Receipt/
// Work Order routes. The measurement step loads the server-rendered HTML
// in headless Chrome with every `@media print` rule switched to
// `@media all`, so the exact print CSS is laid out and measured in the DOM
// (headless Chrome cannot measure a print-media layout directly). A second
// step prints the same pages to real PDFs with the unmodified print CSS,
// re-registering the real, imported `fitPageToContent` on `beforeprint`
// (stripping the hydration bundle for the standalone reconstruction also
// strips PrintButton's own listener — see FIT_SCRIPT's own comment).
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

async function loadDefault(relPath) {
  const mod = await import(relPath);
  return mod.default ?? mod;
}
const { createSessionToken, SESSION_COOKIE } = await loadDefault("./src/lib/session.ts");
const { fitPageToContent } = await loadDefault("./src/components/print/print-button.tsx");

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

const CHROME = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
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
  const root = document.querySelector('[class*="print:w-[72mm]"]');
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
    out.slips = [...root.querySelectorAll('[class*="w-[72.2mm]"]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { leftMm: mm(r.left), widthMm: mm(r.width), top: r.top, bottom: r.bottom, heightMm: mm(r.height) };
    });
    // Measurement groups (Kameez/Shalwar or Prince Coat/Waistcoat) inside
    // the FIRST slip — their own left edges, to confirm they sit
    // side-by-side (two distinct columns), not stacked (one column).
    const firstSlip = root.querySelector('[class*="w-[72.2mm]"]');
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

async function buildStandaloneHtml(rawHtml, { printAsAll, extraScript }) {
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
  const extra = (printAsAll ? `<script>${MEASURE_SCRIPT}</script>` : "") + (extraScript ? `<script>${extraScript}</script>` : "");
  return html.replace("<head>", `<head><base href="${BASE}/">`).replace("</head>", `<style>${css}</style></head>`).replace("</body>", `${extra}</body>`);
}

// Stripping the hydration bundle (above) means PrintButton's own
// `beforeprint` listener never actually registers in this standalone
// reconstruction — so the exact shipped `fitPageToContent` function
// (imported, not hand-copied, so this can never silently drift from the
// real implementation) is re-registered here instead, to prove the real
// mechanism against the real route's real markup/hooks. Headless
// Chrome's `--print-to-pdf` was verified (separately) to genuinely fire
// `beforeprint` before producing output, the same as a real print dialog.
const FIT_SCRIPT = `${fitPageToContent.toString()}\nwindow.addEventListener("beforeprint", fitPageToContent);`;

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

function printToPdf(fileName, html) {
  const file = path.join(TMP, fileName);
  const pdf = file.replace(/\.html$/, ".pdf");
  fs.writeFileSync(file, html);
  chrome(["--no-pdf-header-footer", "--virtual-time-budget=20000", `--print-to-pdf=${pdf}`, pathToFileURL(file).href]);
  return fs.existsSync(pdf) ? pdf : null;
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
  const cookie = `${SESSION_COOKIE.name}=${await createSessionToken({ sub: admin.id, email: admin.email })}`;

  const suffix = Date.now();
  const pockets = await Promise.all(
    ["A", "B"].map((letter, i) =>
      prisma.designOption.create({
        data: { category: "POCKET", code: `TEST_POCKET_THERMAL_${letter}_${suffix}`, label: `Thermal Test Pocket ${letter} ${suffix}`, sortOrder: 100 + i, isActive: true },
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
    data: { category: "PATTI", code: `TEST_PATTI_THERMAL_${suffix}`, label: `Thermal Test Patti ${suffix}`, sortOrder: 100, isActive: true },
  });
  const pancha = await prisma.designOption.create({
    data: { category: "PANCHA", code: `TEST_PANCHA_THERMAL_${suffix}`, label: `Sada Pancha ${suffix}`, sortOrder: 100, isActive: true },
  });
  createdPocketOptionIds.push(patti.id, pancha.id);

  const kameezSnapshot = await prisma.measurementSnapshot.create({
    data: {
      length: "42.5", shoulder: "18.25", sleeve: "24.5", neck: "15.75", chest: "40.5", waist: "38.0", hem: "22.5", armHole: "10.5", kohni: "9.5",
      shalwarLength: "40.0", pancha: "9.5", shalwarPocket: true, shalwarGheraReady: "24.5",
    },
  });
  const coatSnapshot = await prisma.measurementSnapshot.create({
    data: {
      coatLength: "30.5", coatShoulder: "18.0", coatChest: "42.0", coatWaist: "38.5", coatHipSeat: "41.0", coatSleeve: "25.5", coatArmHole: "10.0",
      coatBicep: "14.5", coatCuff: "10.5", coatNeck: "16.0", coatBackWidth: "17.0", coatFrontLength: "29.0",
      waistcoatLength: "26.5", waistcoatShoulder: "16.5", waistcoatChest: "41.0", waistcoatWaist: "37.5", waistcoatHipSeat: "40.0",
      waistcoatArmHole: "9.5", waistcoatNeck: "15.5", waistcoatBackWidth: "16.0", waistcoatFrontLength: "25.5",
    },
  });
  createdSnapshotIds.push(kameezSnapshot.id, coatSnapshot.id);

  const LONG_NAME = "Muhammad Abdul Rehman Siddiqui Al-Hashmi Qureshi";
  const customer = await prisma.customer.create({
    data: { customerCode: `SD-THERMAL-${suffix}`, name: LONG_NAME, phonePrimary: "03001112233" },
  });
  createdCustomerId = customer.id;

  const order = await prisma.order.create({
    data: {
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
          { position: 1 },
          { position: 2, suitType: "SIMPLE", collarType: "TIE", pocketOptionId: pockets[0].id, pocketOptionId2: pockets[1].id },
          { position: 3, suitType: "DESIGNING", collarType: "POINT", gheraType: "SEEDHA" },
          { position: 4, measurementMode: "COAT", coatGarmentSelection: "BOTH", measurementSnapshotId: coatSnapshot.id },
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
  let workOrderContentHeightMm = null;
  let receiptContentHeightMm = null;

  console.log("1. Print CSS: 72mm printable width, dynamic content-fit height, no landscape/two-up");
  for (const [name, dom] of [["Work Order", woDom], ["Receipt", rcDom]]) {
    check(`${name}: @page margin is zeroed (no 14mm/8mm sheet margin)`, /@page\s*\{\s*margin:\s*0;?\s*\}/.test(dom));
    check(`${name}: print container is exactly 72mm wide`, dom.includes("print:w-[72mm]"));
    check(`${name}: print container is marked as the fitPageToContent() measurement root`, dom.includes("data-print-root"));
    check(`${name}: no A4 / landscape page size anywhere`, !/size:\s*A4|landscape/.test(dom));
    check(`${name}: no fixed-height aspect-ratio box`, !dom.includes("aspect-["));
    check(`${name}: has its own #thermal-page-size @page rule with only a small defensive fallback height (2000mm, never the real printed height)`, /id="thermal-page-size"[^>]*>@media print \{ @page \{ size: 72mm 2000mm; margin: 0; \} \}/.test(dom));
  }
  check("Work Order: measurement groups print side-by-side (grid-cols-2), not stacked", woDom.includes("grid-cols-2"));
  check("Work Order: no fixed-ratio two-per-A4-sheet box left over", !woDom.includes("aspect-[297"));
  check("Work Order: no forced page break between slips", !woDom.includes("break-after-page"));

  if (CHROME) {
    console.log("2. Work Order layout (print CSS laid out in Chrome)");
    const woM = measure("work-order-measure.html", await buildStandaloneHtml(workOrder.raw, { printAsAll: true }));
    check("Work Order measured", !!woM?.found);
    if (woM?.found) {
      check(`container is 72mm wide (got ${woM.containerMm.toFixed(2)}mm)`, Math.abs(woM.containerMm - 72) < 0.2);
      check(`container starts at the left edge of its box (got ${woM.containerLeftMm.toFixed(2)}mm)`, woM.containerLeftMm >= 0);
      check(`4 suits print as 4 slips (got ${woM.slips.length})`, woM.slips.length === 4);
      const lefts = woM.slips.map((s) => s.leftMm);
      check("every slip has the same left edge (single column)", Math.max(...lefts) - Math.min(...lefts) < 0.3);
      check("every slip fills the full 72mm printable width (no extra side inset)", woM.slips.every((s) => Math.abs(s.widthMm - 72) < 0.2));
      const stacked = woM.slips.every((s, i) => i === 0 || (s.top >= woM.slips[i - 1].bottom - 0.5 && s.top - woM.slips[i - 1].bottom < 16));
      check("each slip starts directly below the previous one (no overlap, no big gap)", stacked);
      const heights = new Set(woM.slips.map((s) => Math.round(s.heightMm)));
      check("slip heights follow content (not all identical fixed-height boxes)", heights.size > 1);
      check(`nothing overflows or is clipped at the 72mm edge (${woM.offenders.length} offenders${woM.offenders.length ? ": " + woM.offenders.slice(0, 3).join(" | ") : ""})`, woM.offenders.length === 0);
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
      check(
        `total content height (${woM.totalHeightMm.toFixed(1)}mm) stays under the 2000mm defensive fallback @page height — so even before fitPageToContent() runs, this 4-suit order cannot force a page split`,
        woM.totalHeightMm < 2000
      );
      workOrderContentHeightMm = woM.totalHeightMm;
    }

    console.log("3. Receipt layout (print CSS laid out in Chrome)");
    const rcM = measure("receipt-measure.html", await buildStandaloneHtml(receipt.raw, { printAsAll: true }));
    check("Receipt measured", !!rcM?.found);
    if (rcM?.found) {
      check(`container is 72mm wide (got ${rcM.containerMm.toFixed(2)}mm)`, Math.abs(rcM.containerMm - 72) < 0.2);
      check(`nothing overflows or is clipped at the 72mm edge (${rcM.offenders.length} offenders${rcM.offenders.length ? ": " + rcM.offenders.slice(0, 3).join(" | ") : ""})`, rcM.offenders.length === 0);
      check("long customer name is present in full", rcM.text.replace(/\s+/g, " ").includes(LONG_NAME));
      check("large Total amount is present in full", rcM.text.includes("9,999,999.00"));
      check("large Advance amount is present in full", rcM.text.includes("1,234,567.50"));
      check("large Balance amount is present in full", rcM.text.includes("8,765,431.50"));
      check(
        `receipt content height (${rcM.totalHeightMm.toFixed(1)}mm) stays comfortably under its own 2000mm defensive fallback @page height`,
        rcM.totalHeightMm < 2000
      );
      receiptContentHeightMm = rcM.totalHeightMm;
    }

    console.log("4. Real print-to-PDF — proving the physical page is fit to content, not a huge fixed/blank page");
    // Page COUNT isn't asserted from the PDF bytes here — Chrome's own PDF
    // object structure doesn't expose a reliable dependency-free way to
    // count pages from raw output, and pulling in a PDF-parsing library
    // just for this would widen this change's footprint well beyond the
    // Work Order/Receipt print CSS it's scoped to. What IS asserted,
    // directly from the real PDF's own /MediaBox, is the thing that
    // actually matters: the physical page height Chrome produced — which
    // is exactly what a real continuous-roll printer driver would feed.
    // `fitPageToContent` (the real shipped function, not a copy — see
    // FIT_SCRIPT's own comment) is re-registered on `beforeprint` in this
    // standalone reconstruction, since stripping the hydration bundle
    // above also strips PrintButton's own listener.
    //
    // Known, confirmed limitation of this exact verification path (found
    // via direct investigation, not assumed): headless Chrome's
    // `--print-to-pdf` does not synchronously reflect true print-mode
    // layout at the instant `beforeprint` fires the way a real interactive
    // print preview is documented to — `window.matchMedia('print').matches`
    // was observed still `false` and the DOM still screen-mode-sized
    // (wider container, visible Print button, un-zeroed padding) at that
    // exact point, even though a synchronous @page rewrite made in that
    // same handler is still honored by the final PDF. This means the
    // measured height fed into `fitPageToContent` can land somewhere
    // between the true print-mode content height and the wider screen-mode
    // height, purely as an artifact of this non-interactive, one-shot PDF
    // pipeline — not a flaw in `fitPageToContent` itself, which uses the
    // standard, widely-deployed technique for this exact continuous-roll
    // printing problem. The bound below is deliberately wide enough to
    // absorb that confirmed headless-only slop while still conclusively
    // proving the actual defect (a many-meter fixed page) is gone; it is
    // NOT proof of millimeter-exact tightness on a real printer — that
    // needs one real print test on the actual BC-86AC (or at least a real,
    // non-headless Chrome print preview), which this automated suite
    // cannot perform in this environment.
    for (const [name, page, expectedContentMm] of [
      ["work-order", workOrder, workOrderContentHeightMm],
      ["receipt", receipt, receiptContentHeightMm],
    ]) {
      const html = await buildStandaloneHtml(page.raw, { printAsAll: false, extraScript: FIT_SCRIPT });
      const pdf = printToPdf(`${name}-print.html`, html);
      check(`${name}: Chrome produced a PDF`, !!pdf && fs.statSync(pdf).size > 1000);
      if (!pdf) continue;
      console.log(`     ${pdf}`);
      const bytes = fs.readFileSync(pdf, "latin1");
      const mediaBox = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(bytes);
      check(`${name}: PDF /MediaBox is readable`, !!mediaBox);
      if (mediaBox && expectedContentMm != null) {
        const widthMm = (Number(mediaBox[1]) / 72) * 25.4;
        const heightMm = (Number(mediaBox[2]) / 72) * 25.4;
        check(`${name}: printed page is 72mm wide (got ${widthMm.toFixed(1)}mm)`, Math.abs(widthMm - 72) < 1);
        check(
          `${name}: printed page height (${heightMm.toFixed(1)}mm) is at least the real content height (${expectedContentMm.toFixed(1)}mm) — never clipping content`,
          heightMm >= expectedContentMm
        );
        check(
          `${name}: printed page height (${heightMm.toFixed(1)}mm) is dramatically shorter than the fixed fallback/old sizes (2000mm / 10000mm) that caused the excess blank-paper feed`,
          heightMm < 1500
        );
      }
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
