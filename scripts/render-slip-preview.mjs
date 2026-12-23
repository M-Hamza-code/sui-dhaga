#!/usr/bin/env node
//
// Dev tool: render the real Work Order slip at its true 72mm print width
// and save it as a PNG you can actually look at.
//
//     npx tsx scripts/render-slip-preview.mjs
//
// Not a test — it asserts nothing. It exists because the print layout was
// being changed without anyone ever seeing the result at the size it
// actually prints at. Measurements ("nothing overflows 72mm") tell you
// the slip fits; they tell you nothing about whether it is readable.
//
// Seeds a realistic order into the TEST database, serves the real route,
// renders it with the print CSS active, and writes a PNG at 3x so the
// 8px type is legible on screen.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url)).replace(/[\\/]scripts$/, "");
process.loadEnvFile(path.join(PROJECT_ROOT, ".env.test"));
const { assertTestDatabase } = await import(path.join(PROJECT_ROOT, "scripts/lib/test-db-guard.mjs"));
assertTestDatabase(process.env.DATABASE_URL);

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
// Multi-tenancy — every fixture below belongs to the test
// database's one shop. Resolved once here rather than repeated at
// each create; see scripts/lib/test-shop.mjs.
const { getTestShopId } = await import("./lib/test-shop.mjs");
const TEST_SHOP_ID = await getTestShopId(prisma);

const sessionMod = await import(path.join(PROJECT_ROOT, "src/lib/session.ts"));
const { createSessionToken, SESSION_COOKIE } = sessionMod;

const PORT = 3097;
const BASE = `http://localhost:${PORT}`;
const OUT_DIR = path.join(PROJECT_ROOT, "tmp-print-preview");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "slip-preview-"));

const CHROME = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
].find((p) => fs.existsSync(p));
if (!CHROME) throw new Error("No Chrome found for rendering.");

/** 72mm at 96 CSS dpi — the exact width the slip prints at. */
const SLIP_CSS_PX = Math.round((72 / 25.4) * 96);
const SCALE = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUntilReady(timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if ((await fetch(`${BASE}/login`)).status === 200) return true;
    } catch {
      /* not up yet */
    }
    await sleep(1000);
  }
  return false;
}

/** Inline every stylesheet and flip `@media print` to `@media all`, so the print layout is what gets rendered. Headless Chrome cannot screenshot a print-media layout directly. */
async function buildPrintHtml(rawHtml) {
  let html = rawHtml.replace(/<script[^>]*\bsrc=[^>]*>[\s\S]*?<\/script>/g, "");
  let css = "";
  for (const link of [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)]) {
    const href = /href="([^"]+)"/.exec(link[0])?.[1];
    if (!href) continue;
    css += (await (await fetch(href.startsWith("http") ? href : `${BASE}${href}`)).text()) + "\n";
    html = html.replace(link[0], "");
  }
  css = css.replace(/@media\s+print/g, "@media all");
  // Strip the on-screen chrome so the capture is only the printable
  // document, exactly as the paper would see it, on white.
  css += `
    body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
    [data-thermal-slip] { margin: 0 0 12px 0 !important; }
  `;
  return html
    .replace("<head>", `<head><base href="${BASE}/">`)
    .replace("</head>", `<style>${css}</style></head>`);
}

function cdp(file, outPng) {
  return new Promise(async (resolve, reject) => {
    const profile = fs.mkdtempSync(path.join(TMP, "profile-"));
    const proc = spawn(
      CHROME,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--hide-scrollbars",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        `--window-size=${SLIP_CSS_PX},2000`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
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
      await new Promise((res, rej) => {
        ws.onopen = res;
        ws.onerror = rej;
      });
      let nextId = 0;
      const pending = new Map();
      let loaded = false;
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && pending.has(msg.id)) {
          pending.get(msg.id)(msg);
          pending.delete(msg.id);
        } else if (msg.method === "Page.loadEventFired") loaded = true;
      };
      const send = (method, params = {}) =>
        new Promise((res) => {
          const id = ++nextId;
          pending.set(id, res);
          ws.send(JSON.stringify({ id, method, params }));
        });

      await send("Page.enable");
      // Render at exactly 72mm of CSS pixels, captured at 3x so the type
      // is legible when reviewed on a screen.
      await send("Emulation.setDeviceMetricsOverride", {
        width: SLIP_CSS_PX,
        height: 2000,
        deviceScaleFactor: SCALE,
        mobile: false,
      });
      await send("Page.navigate", { url: pathToFileURL(file).href });
      const t0 = Date.now();
      while (!loaded) {
        if (Date.now() - t0 > 30000) throw new Error("page never loaded");
        await sleep(100);
      }
      await send("Runtime.evaluate", { expression: "document.fonts.ready.then(()=>true)", awaitPromise: true });
      await sleep(800);

      const metrics = await send("Page.getLayoutMetrics");
      const h = Math.ceil(metrics.result.cssContentSize.height);
      await send("Emulation.setDeviceMetricsOverride", {
        width: SLIP_CSS_PX,
        height: h,
        deviceScaleFactor: SCALE,
        mobile: false,
      });
      await sleep(300);
      const shot = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
      fs.writeFileSync(outPng, Buffer.from(shot.result.data, "base64"));
      resolve({ cssHeight: h });
    } catch (error) {
      reject(error);
    } finally {
      ws?.close();
      try {
        process.kill(proc.pid, "SIGTERM");
      } catch {
        /* already gone */
      }
    }
  });
}

let server;
const cleanup = { orderId: null, customerId: null, optionIds: [], snapshotIds: [] };

try {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const admin = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  if (!admin) throw new Error("No ADMIN in sui_dhaga_test — run `npm run test:db:setup`.");
  const cookie = `${SESSION_COOKIE.name}=${await createSessionToken({ sub: admin.id, email: admin.email, shopId: admin.shopId })}`;

  const suffix = Date.now();
  const pocket = await prisma.designOption.create({
    data: { shopId: TEST_SHOP_ID, category: "POCKET", code: `PREVIEW_POCKET_${suffix}`, label: "Pocket A", sortOrder: 900, isActive: true },
  });
  const patti = await prisma.designOption.create({
    data: { shopId: TEST_SHOP_ID, category: "PATTI", code: `PREVIEW_PATTI_${suffix}`, label: "Chorous Patti", sortOrder: 900, isActive: true },
  });
  const pancha = await prisma.designOption.create({
    data: { shopId: TEST_SHOP_ID, category: "PANCHA", code: `PREVIEW_PANCHA_${suffix}`, label: "Sada Pancha", sortOrder: 900, isActive: true },
  });
  cleanup.optionIds.push(pocket.id, patti.id, pancha.id);

  const snapshot = await prisma.measurementSnapshot.create({
    data: {
      shopId: TEST_SHOP_ID,
      length: "42.5", shoulder: "18.25", sleeve: "24.5", neck: "15.75", chest: "40.5",
      waist: "38.0", hem: "22.5", armHole: "10.5", kohni: "9.5",
      shalwarLength: "40.0", pancha: "9.5", shalwarPocket: true, shalwarGheraReady: "24.5",
    },
  });
  cleanup.snapshotIds.push(snapshot.id);

  const customer = await prisma.customer.create({
    data: { shopId: TEST_SHOP_ID, customerCode: `SD-PREVIEW-${suffix}`, name: "Muhammad Imran", phonePrimary: "03001112233" },
  });
  cleanup.customerId = customer.id;

  const order = await prisma.order.create({
    data: {
      shopId: TEST_SHOP_ID,
      orderNumber: `ORD-000${String(suffix).slice(-3)}`,
      customerId: customer.id,
      orderDate: new Date(),
      deliveryDate: new Date(Date.now() + 7 * 86400000),
      measurementMode: "KAMEEZ_SHALWAR",
      suitType: "DESIGNING",
      collarType: "POINT",
      cuffType: "NOK_DAR",
      gheraType: "SEEDHA",
      pocketOptionId: pocket.id,
      pattiOptionId: patti.id,
      panchaOptionId: pancha.id,
      defaultMeasurementSnapshotId: snapshot.id,
      totalAmount: "4500.00",
      advanceAmount: "2000.00",
      balanceAmount: "2500.00",
      items: { create: [{ shop: { connect: { id: TEST_SHOP_ID } }, position: 1 }] },
    },
  });
  cleanup.orderId = order.id;

  console.log(`Starting preview server on ${BASE} ...`);
  server = spawn(`npx next dev -p ${PORT}`, {
    cwd: PROJECT_ROOT,
    env: { ...process.env, NEXT_DIST_DIR: ".next-test-preview" },
    stdio: "ignore",
    shell: true,
  });
  if (!(await waitUntilReady())) throw new Error("Preview server never became ready.");
  console.log("Server ready.\n");

  const orderPath = `/customers/${customer.id}/orders/${order.id}`;
  for (const [name, route] of [
    ["work-order", `${orderPath}/work-order`],
    ["receipt", `${orderPath}/receipt`],
  ]) {
    const res = await fetch(`${BASE}${route}`, { headers: { Cookie: cookie } });
    if (res.status !== 200) {
      console.error(`  ${name}: HTTP ${res.status} — skipped`);
      continue;
    }
    const htmlFile = path.join(TMP, `${name}.html`);
    fs.writeFileSync(htmlFile, await buildPrintHtml(await res.text()));
    const png = path.join(OUT_DIR, `${name}-72mm.png`);
    const { cssHeight } = await cdp(htmlFile, png);
    const mm = ((cssHeight / 96) * 25.4).toFixed(0);
    console.log(`  ${name}: ${png}`);
    console.log(`            ${SLIP_CSS_PX}x${cssHeight} CSS px  =  72mm x ${mm}mm of paper`);
  }

  console.log(`\nPNGs written to ${OUT_DIR}`);
} finally {
  if (server) {
    try {
      if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(-server.pid, "SIGTERM");
    } catch {
      try {
        server.kill("SIGTERM");
      } catch {
        /* gone */
      }
    }
  }
  if (cleanup.orderId) await prisma.orderItem.deleteMany({ where: { orderId: cleanup.orderId } }).catch(() => {});
  if (cleanup.orderId) await prisma.order.delete({ where: { id: cleanup.orderId } }).catch(() => {});
  if (cleanup.customerId) await prisma.customer.delete({ where: { id: cleanup.customerId } }).catch(() => {});
  for (const id of cleanup.snapshotIds) await prisma.measurementSnapshot.delete({ where: { id } }).catch(() => {});
  for (const id of cleanup.optionIds) await prisma.designOption.delete({ where: { id } }).catch(() => {});
  await prisma.$disconnect();
  fs.rmSync(TMP, { recursive: true, force: true });
}
