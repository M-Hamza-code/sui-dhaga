#!/usr/bin/env node
//
// Sui Dhaga print bridge — runs on the SHOP'S LAPTOP, not the server.
//
// Why this exists:
//   The app is hosted at stichhub.co. The BC-86AC is plugged into the
//   shop's laptop by USB. A server cannot reach a USB printer on someone
//   else's machine, so /api/print/thermal (which does the same job for a
//   same-machine install) can never work for this deployment — it reports
//   "No printers are installed on this machine", because on the server
//   that is literally true.
//
//   This bridge closes that gap. The browser already rasterises each Work
//   Order slip to a 576-dot bitmap locally; instead of posting it to the
//   server it posts to this process on 127.0.0.1, which encodes the
//   ESC/POS job and hands it to the Windows spooler as RAW.
//
//   Nothing about the slip's appearance changes — the same escpos.ts and
//   the same raw-printer.ts are reused unchanged. Only the transport moves
//   from the server to the counter.
//
// Why the browser is allowed to call it:
//   Chrome treats http://127.0.0.1 as a potentially-trustworthy origin,
//   so an https:// page may call it without mixed-content blocking. Two
//   things still have to be answered correctly, and both are below:
//   ordinary CORS, and Private Network Access (Chrome requires a
//   public -> private request to be granted explicitly).
//
// Run it on the laptop, from the project folder:
//     npm run print-bridge
//
// Then leave it running. See scripts/README.md for starting it at login.
import http from "node:http";

const PORT = Number(process.env.PRINT_BRIDGE_PORT ?? 9123);
// Only these origins may print. A bridge that accepted any origin would
// let any website the shop happens to open drive the printer.
const ALLOWED_ORIGINS = (process.env.PRINT_BRIDGE_ORIGINS ?? "https://stichhub.co,http://localhost:3000")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const { PRINTABLE_DOTS, encodeRasterJob } = await import("../src/lib/print/escpos.ts");
const { trimTrailingBlank } = await import("../src/lib/print/dither.ts");
const { sendRawToPrinter, resolvePrinterName, forgetDetectedPrinter, listPrinters, RawPrintError } = await import(
  "../src/lib/print/raw-printer.ts"
);

/** Same ceilings the server route uses — one request must not be able to occupy the printer or eat a roll of paper. */
const MAX_SLIP_ROWS = 4000;
const MAX_SLIPS = 24;
/** A 576-dot slip is ~72 bytes a row; 24 slips of 4000 rows is ~7MB of raster, ~9.2MB base64. 16MB leaves headroom without letting a bad request buffer without limit. */
const MAX_BODY_BYTES = 16 * 1024 * 1024;

const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const log = (...args) => console.log(`[${stamp()}]`, ...args);

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    return true;
  }
  // A request with no Origin header is not a browser fetch (curl, a
  // health probe) — allowed, since it cannot be a cross-site attack.
  return !origin;
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error(`Request body exceeds ${Math.round(MAX_BODY_BYTES / 1024 / 1024)}MB.`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** Validate and decode the posted slips. Identical rules to the server route: bitmaps only, never raw ESC/POS bytes, and the width is fixed by the hardware rather than taken from the request. */
function decodeSlips(body) {
  if (!Array.isArray(body.slips) || body.slips.length === 0) throw new Error("No slips to print.");
  if (body.slips.length > MAX_SLIPS) throw new Error(`Too many slips in one job (${body.slips.length}, limit ${MAX_SLIPS}).`);

  return body.slips.map((slip, index) => {
    const n = index + 1;
    if (!Number.isInteger(slip?.height) || slip.height < 1 || slip.height > MAX_SLIP_ROWS) {
      throw new Error(`Slip ${n}: height must be an integer between 1 and ${MAX_SLIP_ROWS} dot rows.`);
    }
    if (typeof slip.data !== "string") throw new Error(`Slip ${n}: data must be a base64 string.`);

    const data = Buffer.from(slip.data, "base64");
    const expected = (PRINTABLE_DOTS / 8) * slip.height;
    if (data.length !== expected) {
      throw new Error(`Slip ${n}: expected ${expected} bytes for ${PRINTABLE_DOTS}x${slip.height}, got ${data.length}.`);
    }
    // Trim the blank tail here rather than feeding paper past content
    // that does not exist — the direct replacement for the browser print
    // path's reliance on a driver checkbox.
    return trimTrailingBlank({ width: PRINTABLE_DOTS, height: slip.height, data: new Uint8Array(data) });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (!applyCors(req, res)) {
    log(`refused origin: ${req.headers.origin}`);
    return sendJson(res, 403, {
      ok: false,
      error: `Origin ${req.headers.origin} is not allowed to print. Set PRINT_BRIDGE_ORIGINS if this is expected.`,
    });
  }

  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
    // Chrome's Private Network Access: an https:// page on the public
    // internet calling a loopback address must be granted explicitly, or
    // the preflight fails and the fetch never happens.
    if (req.headers["access-control-request-private-network"] === "true") {
      res.setHeader("Access-Control-Allow-Private-Network", "true");
    }
    res.writeHead(204);
    return res.end();
  }

  // Health/diagnostics. The app calls this to tell "bridge not running"
  // apart from "bridge running but the printer is wrong", which are very
  // different things to a person standing at a counter.
  if (req.method === "GET" && url.pathname === "/health") {
    try {
      const printers = await listPrinters();
      let selected = null;
      let selectionError = null;
      try {
        selected = await resolvePrinterName();
      } catch (error) {
        selectionError = error.message;
      }
      return sendJson(res, 200, {
        ok: true,
        service: "sui-dhaga-print-bridge",
        platform: process.platform,
        printer: selected,
        selectionError,
        available: printers,
      });
    } catch (error) {
      return sendJson(res, 200, { ok: false, service: "sui-dhaga-print-bridge", error: error.message });
    }
  }

  if (req.method === "POST" && url.pathname === "/print") {
    let body;
    try {
      body = JSON.parse((await readBody(req)).toString("utf8"));
    } catch (error) {
      return sendJson(res, 400, { ok: false, error: `Body must be JSON. ${error.message}` });
    }

    let bitmaps;
    try {
      bitmaps = decodeSlips(body);
    } catch (error) {
      return sendJson(res, 400, { ok: false, error: error.message });
    }

    try {
      const cut = body.cut === "full" || body.cut === "none" ? body.cut : "partial";
      const job = encodeRasterJob(bitmaps, {
        cut,
        ...(Number.isInteger(body.feedDotsBeforeCut) && body.feedDotsBeforeCut >= 0 && body.feedDotsBeforeCut <= 255
          ? { feedDotsBeforeCut: body.feedDotsBeforeCut }
          : {}),
      });
      const printer = await resolvePrinterName();
      await sendRawToPrinter(printer, job);
      log(`printed ${bitmaps.length} slip(s), ${job.length} bytes -> ${printer}`);
      return sendJson(res, 200, { ok: true, printer, slips: bitmaps.length, bytes: job.length });
    } catch (error) {
      // A queue renamed between jobs (common right after a driver
      // reinstall) would otherwise keep failing against the cached name.
      forgetDetectedPrinter();
      log(`print failed: ${error.message}`);
      return sendJson(res, error instanceof RawPrintError ? 503 : 500, {
        ok: false,
        error: error.message,
        detail: error.detail,
      });
    }
  }

  sendJson(res, 404, { ok: false, error: `No route for ${req.method} ${url.pathname}` });
});

// Loopback only. The bridge must never be reachable from the shop's
// network, let alone the internet — it drives a physical device.
server.listen(PORT, "127.0.0.1", async () => {
  log(`Sui Dhaga print bridge listening on http://127.0.0.1:${PORT}`);
  log(`Allowed origins: ${ALLOWED_ORIGINS.join(", ")}`);
  try {
    const printers = await listPrinters();
    if (printers.length === 0) {
      log("WARNING: no printers found on this machine. Is the BC-86AC plugged in and installed?");
    } else {
      log(`Printers found: ${printers.map((p) => p.name).join(", ")}`);
      try {
        log(`Will print to: ${await resolvePrinterName()}`);
      } catch (error) {
        log(`WARNING: ${error.message}`);
      }
    }
  } catch (error) {
    log(`WARNING: could not list printers — ${error.message}`);
  }
  log("Leave this window open while the shop is using the app.");
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use — the bridge may already be running.`);
    process.exit(1);
  }
  throw error;
});
