#!/usr/bin/env node
//
// Print a self-test slip on the thermal printer.
//
//     npm run print-test            print it
//     npm run print-test -- --dry   build the job, print nothing
//
// Run this ON THE MACHINE THE PRINTER IS PLUGGED INTO (the shop's
// laptop), from the project folder.
//
// WHY THIS EXISTS:
//   The ESC/POS byte encoding is covered by unit tests, and the bridge is
//   covered by its own exercise, but neither can prove the last and least
//   testable link: that the Windows spooler accepts a RAW job from this
//   code and the head actually burns it. That link was written on macOS
//   against a printer on a Windows laptop, and the first live print is
//   its first real test.
//
//   This command makes that test cheap and isolated. It involves no
//   browser, no rasterisation, no app and no database — just a bitmap
//   generated here, the real encoder, and the real transport. So:
//
//     - If this prints, the printer, the driver, the queue detection,
//       the RAW pass-through, the raster command and the cutter are all
//       working, and any remaining problem is in the browser half.
//     - If this does NOT print, nothing about the app is implicated and
//       the failure is somewhere in those five things — and the output
//       below says which one.
//
// The slip is drawn programmatically rather than rendered, so it depends
// on nothing: solid bars prove dot geometry and polarity, a dot ruler
// proves the 576-dot width is really 72mm on paper, and a grey ramp shows
// how the head handles the dithering the real photos rely on.
import process from "node:process";

const DRY_RUN = process.argv.includes("--dry");

const { PRINTABLE_DOTS, BYTES_PER_ROW, encodeRasterJob } = await import("../src/lib/print/escpos.ts");
const { rgbaToRaster } = await import("../src/lib/print/dither.ts");
const { sendRawToPrinter, resolvePrinterName, listPrinters } = await import("../src/lib/print/raw-printer.ts");

const WIDTH = PRINTABLE_DOTS;
const HEIGHT = 320;

// --- Draw the test pattern into an RGBA buffer ------------------------
// White paper to start: 0xff everywhere, fully opaque.
const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(0xff);

function setPixel(x, y, value) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
  const i = (y * WIDTH + x) * 4;
  rgba[i] = rgba[i + 1] = rgba[i + 2] = value;
  rgba[i + 3] = 255;
}

function fillRect(x0, y0, w, h, value) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) setPixel(x, y, value);
}

function strokeRect(x0, y0, w, h, thickness, value) {
  fillRect(x0, y0, w, thickness, value);
  fillRect(x0, y0 + h - thickness, w, thickness, value);
  fillRect(x0, y0, thickness, h, value);
  fillRect(x0 + w - thickness, y0, thickness, h, value);
}

// 1. Full-width border. If either vertical edge is missing on paper, the
//    printable width is narrower than 72mm and the content is clipped.
strokeRect(0, 0, WIDTH, HEIGHT, 3, 0);

// 2. Solid bar. Proves polarity: this must come out BLACK. If the slip
//    prints inverted (black background, white bar) the bit sense is
//    wrong somewhere.
fillRect(24, 24, WIDTH - 48, 36, 0);

// 3. Dot ruler: a tick every 8 dots (1mm at 203dpi), taller every 80
//    dots (10mm). Hold a ruler against it — the last tall tick should sit
//    at 70mm and the pattern should end at exactly 72mm. This is how you
//    confirm the printer's real printable width without guessing.
const rulerY = 80;
for (let x = 0; x < WIDTH; x += 8) {
  const tall = x % 80 === 0;
  fillRect(x, rulerY, 1, tall ? 24 : 12, 0);
}
fillRect(0, rulerY + 28, WIDTH, 2, 0);

// 4. Horizontal line pairs at 1, 2 and 3 dots thick. Thin lines are the
//    first thing a misconfigured driver loses, and the Work Order's
//    measurement rules are 1-2 dots.
let y = rulerY + 44;
for (const thickness of [1, 2, 3]) {
  fillRect(24, y, WIDTH - 48, thickness, 0);
  y += thickness + 10;
}

// 5. Grey ramp, dithered. The design photos survive or die by this: each
//    block is a flat grey that the Atkinson dither turns into a dot
//    pattern. On paper they should read as distinct shades from light to
//    dark. If they all come out solid black or all blank, the contrast
//    the photos need is not there.
const rampY = y + 12;
const blockWidth = Math.floor((WIDTH - 48) / 8);
for (let i = 0; i < 8; i++) {
  const level = Math.round(255 - (i * 255) / 8);
  fillRect(24 + i * blockWidth, rampY, blockWidth, 44, level);
}

// 6. Checkerboard at the foot — a 1-dot alternating pattern. A head or
//    driver that is halving the resolution turns this into flat grey
//    instead of a visible grid.
const checkY = rampY + 56;
for (let yy = checkY; yy < checkY + 24; yy++) {
  for (let x = 24; x < WIDTH - 24; x++) {
    if ((x + yy) % 2 === 0) setPixel(x, yy, 0);
  }
}

// Threshold, not dither, for the pattern as a whole: every element above
// is already pure black or a deliberate flat grey, and the grey ramp
// carries its own dithering by being mid-tone. Using the dither here too
// would soften the solid bars the test depends on.
const bitmap = rgbaToRaster(rgba, WIDTH, HEIGHT, { mode: "atkinson" });

// --- Report, then send -------------------------------------------------
console.log("Sui Dhaga — thermal printer self-test\n");
console.log(`  Platform        ${process.platform}`);
console.log(`  Raster          ${WIDTH} x ${HEIGHT} dots (${(WIDTH / 8).toFixed(0)}mm x ${(HEIGHT / 8).toFixed(0)}mm at 203dpi)`);
console.log(`  Bytes per row   ${BYTES_PER_ROW}`);

let printers = [];
try {
  printers = await listPrinters();
} catch (error) {
  console.log(`\n  Could not list printers: ${error.message}`);
}

if (printers.length === 0) {
  console.log("\n  Printers found: none");
} else {
  console.log("\n  Printers found:");
  for (const p of printers) {
    const bits = [p.portName, p.workOffline === true ? "OFFLINE" : p.workOffline === false ? "online" : null].filter(Boolean);
    console.log(`    - ${p.name}${bits.length ? `  (${bits.join(", ")})` : ""}`);
  }
}

let target = null;
let selectionError = null;
try {
  target = await resolvePrinterName();
  console.log(`\n  Will print to:  ${target}`);
} catch (error) {
  selectionError = error;
  // Only fatal when actually printing: --dry must stay runnable on a
  // machine with no printer, which is where the job-building half gets
  // checked before anyone carries a laptop to the shop.
  console.log(`\n  Printer selection: ${error.message}`);
}

if (!DRY_RUN && selectionError) {
  console.error("\n  FAILED. Nothing was sent. Fix the printer selection first:");
  console.error("    - Is the BC-86AC plugged in and powered on?");
  console.error("    - Does it appear in Settings > Printers & scanners?");
  console.error("    - If several queues exist, set THERMAL_PRINTER_NAME in .env to the right one.");
  process.exit(1);
}

const job = encodeRasterJob([bitmap], { cut: "partial" });
console.log(`  Job size:       ${job.length} bytes`);

if (DRY_RUN) {
  const head = [...job.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join(" ");
  const tail = [...job.slice(-4)].map((b) => b.toString(16).padStart(2, "0")).join(" ");
  console.log(`  First bytes:    ${head} ...   (1b 40 = initialise, 1d 76 30 = raster)`);
  console.log(`  Last bytes:     ${tail}        (1d 56 42 = feed and partial cut)`);
  console.log("\n  --dry given: nothing was sent to the printer.");
  process.exit(0);
}

try {
  await sendRawToPrinter(target, job);
} catch (error) {
  console.error(`\n  FAILED to send: ${error.message}`);
  if (error.detail) console.error(`  Detail: ${error.detail}`);
  console.error("\n  The job was built correctly but the spooler rejected it. Check:");
  console.error("    - The queue name is exactly right (see the list above).");
  console.error("    - The printer is not paused or offline in Windows.");
  console.error("    - You can print a Windows test page to the same queue.");
  process.exit(1);
}

console.log("\n  Sent. Check the paper:\n");
console.log("    [ ] Both LEFT and RIGHT borders printed   -> full 72mm width is being used");
console.log("    [ ] The top bar is BLACK, not inverted    -> bit polarity is correct");
console.log("    [ ] The ruler's last tall tick is at 70mm -> the dot pitch is 203dpi as assumed");
console.log("    [ ] All three thin lines are visible      -> fine rules will survive");
console.log("    [ ] The grey blocks look like 8 shades    -> the photos will be legible");
console.log("    [ ] The checkerboard is a grid, not grey  -> full resolution, no halving");
console.log("    [ ] The paper CUT after the slip          -> the cutter command works");
console.log("    [ ] No long blank feed before or after    -> no page model involved\n");
console.log("  If every box is ticked, the printing half is sound and anything still");
console.log("  wrong is in the browser rasterisation, not the printer path.\n");
