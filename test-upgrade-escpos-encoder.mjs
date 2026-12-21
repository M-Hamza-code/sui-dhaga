// Regression test for the ESC/POS print path's two pure halves:
//   src/lib/print/escpos.ts  — RasterBitmap[] -> ESC/POS byte stream
//   src/lib/print/dither.ts  — RGBA pixels    -> packed 1bpp RasterBitmap
//
// These are the parts that can be verified away from the hardware, and
// they are deliberately the parts that carry the real risk: a wrong byte
// in a GS v 0 header makes a POS printer emit garbage or hang, and a
// wrong bit order prints the slip mirrored. Everything the printer is
// actually told to do is asserted here byte by byte.
//
// What this test CANNOT prove: that the bytes reach the BC-86AC and burn
// correct dots. That needs the shop's Windows laptop and the printer.
// See BC-86AC print notes / PROJECT_HANDOFF for the hardware-side steps.
//
// No database, no server, no browser — pure functions only.
// Run: npx tsx test-upgrade-escpos-encoder.mjs
// Dynamic import: Node's ESM linker cannot statically verify named
// exports of a .ts module that tsx transpiles on the fly, so a plain
// `import { x } from "./foo.ts"` fails to link even when the export
// exists. Same pattern the other test files in this repo already use.
const { PRINTABLE_DOTS, BYTES_PER_ROW, initialise, feedLines, feedAndCut, rasterBand, encodeRasterJob } = await import(
  "./src/lib/print/escpos.ts"
);
const { rgbaToRaster, trailingBlankRows, trimTrailingBlank } = await import("./src/lib/print/dither.ts");
const { choosePrinter, isVirtualQueue, isDuplicateQueueName, listPrinters, resolvePrinterName, parseWindowsPrinterList, parseCupsPrinterList } =
  await import("./src/lib/print/raw-printer.ts");

let passed = 0;
let failed = 0;

function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`  PASS: ${name}`);
  } else {
    failed++;
    console.log(`  FAIL: ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function throws(name, fn) {
  try {
    fn();
    check(name, false, "expected a throw, got none");
  } catch {
    check(name, true);
  }
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(" ");

/** A solid-black bitmap of the given size — every dot burned. */
function solid(width, height) {
  return { width, height, data: new Uint8Array((width / 8) * height).fill(0xff) };
}

/** A fully blank bitmap — no dot burned. */
function blank(width, height) {
  return { width, height, data: new Uint8Array((width / 8) * height) };
}

/** Flat RGBA buffer of one solid colour. */
function rgbaFill(width, height, [r, g, b, a]) {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = a;
  }
  return buf;
}

console.log("1. Geometry constants match the BC-86AC's 72mm printable width at 203dpi");
check(`printable width is 576 dots (got ${PRINTABLE_DOTS})`, PRINTABLE_DOTS === 576);
check(`72mm x 8 dots/mm = 576`, 72 * 8 === PRINTABLE_DOTS);
check(`bytes per row is 72 (got ${BYTES_PER_ROW})`, BYTES_PER_ROW === 72);

console.log("\n2. Individual commands are the documented ESC/POS byte sequences");
check(`ESC @ initialise is 1b 40 (got ${hex(initialise())})`, hex(initialise()) === "1b 40");
check(`ESC d 3 feed is 1b 64 03 (got ${hex(feedLines(3))})`, hex(feedLines(3)) === "1b 64 03");
check(
  `GS V 66 n partial feed-and-cut is 1d 56 42 78 (got ${hex(feedAndCut("partial", 120))})`,
  hex(feedAndCut("partial", 120)) === "1d 56 42 78",
);
check(
  `GS V 65 n full feed-and-cut is 1d 56 41 78 (got ${hex(feedAndCut("full", 120))})`,
  hex(feedAndCut("full", 120)) === "1d 56 41 78",
);
throws("feedLines rejects n > 255 (would silently wrap into a different command)", () => feedLines(256));
throws("feedAndCut rejects a negative feed", () => feedAndCut("partial", -1));

console.log("\n3. GS v 0 raster header: little-endian width-in-BYTES and height-in-ROWS");
{
  const band = rasterBand(BYTES_PER_ROW, 2, new Uint8Array(BYTES_PER_ROW * 2));
  const header = hex(band.slice(0, 8));
  check(`header is 1d 76 30 00 48 00 02 00 (got ${header})`, header === "1d 76 30 00 48 00 02 00");
  check("0x48 == 72 bytes per row", band[4] === 72 && band[5] === 0);
  check("height 2 rows encoded little-endian", band[6] === 2 && band[7] === 0);
  check(`payload is the full band (${band.length - 8} bytes)`, band.length - 8 === BYTES_PER_ROW * 2);
}
{
  // A height above 255 must spill into the high byte, not wrap to zero —
  // the bug that would silently truncate every tall slip to nothing.
  const band = rasterBand(BYTES_PER_ROW, 300, new Uint8Array(BYTES_PER_ROW * 300));
  check(`height 300 encodes as yL=44 yH=1 (got yL=${band[6]} yH=${band[7]})`, band[6] === 44 && band[7] === 1);
}
throws("rasterBand rejects a payload that does not match its declared size", () =>
  rasterBand(BYTES_PER_ROW, 10, new Uint8Array(5)),
);

console.log("\n4. A one-slip job: init, raster, feed-and-cut — in that order, nothing else");
{
  const job = encodeRasterJob([solid(PRINTABLE_DOTS, 10)]);
  check(`job starts with ESC @ (got ${hex(job.slice(0, 2))})`, job[0] === 0x1b && job[1] === 0x40);
  check(`job ends with a partial feed-and-cut (got ${hex(job.slice(-4))})`, hex(job.slice(-4)) === "1d 56 42 78");
  const expected = 2 + (8 + BYTES_PER_ROW * 10) + 4;
  check(`job is exactly ${expected} bytes, no padding (got ${job.length})`, job.length === expected);
}

console.log("\n5. Banding keeps every GS v 0 inside the printer's input buffer");
{
  // 300 rows at the default 128-row band = 128 + 128 + 44.
  const job = encodeRasterJob([solid(PRINTABLE_DOTS, 300)]);
  const heights = [];
  for (let i = 0; i < job.length - 7; i++) {
    if (job[i] === 0x1d && job[i + 1] === 0x76 && job[i + 2] === 0x30) {
      heights.push(job[i + 6] + job[i + 7] * 256);
      i += 7 + BYTES_PER_ROW * (job[i + 6] + job[i + 7] * 256);
    }
  }
  check(`300 rows split into bands [128, 128, 44] (got [${heights}])`, JSON.stringify(heights) === "[128,128,44]");
  check("every band is at most the 128-row default", heights.every((h) => h <= 128));
  check(`the bands sum back to 300 rows (got ${heights.reduce((a, b) => a + b, 0)})`, heights.reduce((a, b) => a + b, 0) === 300);
  check("the final band is NOT padded out to a full 128 rows", heights[heights.length - 1] === 44);
}

console.log("\n6. One cut per suit — the whole point of leaving the browser's page model behind");
{
  const threeSuits = [solid(PRINTABLE_DOTS, 8), solid(PRINTABLE_DOTS, 8), solid(PRINTABLE_DOTS, 8)];
  const countCuts = (job) => {
    let n = 0;
    for (let i = 0; i < job.length - 3; i++) {
      if (job[i] === 0x1d && job[i + 1] === 0x56) n++;
    }
    return n;
  };
  check(`3 suits produce 3 cuts (got ${countCuts(encodeRasterJob(threeSuits))})`, countCuts(encodeRasterJob(threeSuits)) === 3);
  check(
    `cutAfterLast:false produces 2 cuts for 3 suits (got ${countCuts(encodeRasterJob(threeSuits, { cutAfterLast: false }))})`,
    countCuts(encodeRasterJob(threeSuits, { cutAfterLast: false })) === 2,
  );
  check(`cut:"none" produces 0 cuts (got ${countCuts(encodeRasterJob(threeSuits, { cut: "none" }))})`, countCuts(encodeRasterJob(threeSuits, { cut: "none" })) === 0);
  check("only ONE ESC @ for the whole job, not one per suit", hex(encodeRasterJob(threeSuits)).split("1b 40").length - 1 === 1);
}

console.log("\n7. The feed-before-cut is present and tunable (cutting without it shears the slip)");
{
  const job = encodeRasterJob([solid(PRINTABLE_DOTS, 8)]);
  check(`default feed is 120 dots = 15mm at 203dpi (got ${job[job.length - 1]})`, job[job.length - 1] === 120);
  const custom = encodeRasterJob([solid(PRINTABLE_DOTS, 8)], { feedDotsBeforeCut: 200 });
  check(`feedDotsBeforeCut:200 is honoured (got ${custom[custom.length - 1]})`, custom[custom.length - 1] === 200);
}

console.log("\n8. Malformed input is rejected loudly, never sent to the printer as garbage");
throws("a width that is not a multiple of 8 is rejected", () => encodeRasterJob([{ width: 100, height: 4, data: new Uint8Array(50) }]));
throws("a data buffer that disagrees with width*height is rejected", () =>
  encodeRasterJob([{ width: PRINTABLE_DOTS, height: 10, data: new Uint8Array(5) }]),
);
throws("a bandHeight above 255 is rejected", () => encodeRasterJob([solid(PRINTABLE_DOTS, 8)], { bandHeight: 300 }));

console.log("\n9. Dithering: bit order, polarity, and the transparent-pixel trap");
{
  const black = rgbaToRaster(rgbaFill(8, 1, [0, 0, 0, 255]), 8, 1, { mode: "threshold" });
  check(`solid black burns every dot (got 0x${black.data[0].toString(16)})`, black.data[0] === 0xff);

  const white = rgbaToRaster(rgbaFill(8, 1, [255, 255, 255, 255]), 8, 1, { mode: "threshold" });
  check(`solid white burns nothing (got 0x${white.data[0].toString(16)})`, white.data[0] === 0x00);

  // The trap: a fully transparent pixel is PAPER, not ink. Getting this
  // inverted prints a solid black slab wherever the canvas was untouched.
  const clear = rgbaToRaster(rgbaFill(8, 1, [0, 0, 0, 0]), 8, 1, { mode: "threshold" });
  check(`fully transparent is treated as paper, not black (got 0x${clear.data[0].toString(16)})`, clear.data[0] === 0x00);

  // MSB-first: the leftmost dot of a row must be bit 7 of byte 0.
  const oneDot = new Uint8ClampedArray(8 * 1 * 4);
  for (let i = 0; i < 8; i++) {
    oneDot[i * 4 + 3] = 255;
    oneDot[i * 4] = oneDot[i * 4 + 1] = oneDot[i * 4 + 2] = i === 0 ? 0 : 255;
  }
  const left = rgbaToRaster(oneDot, 8, 1, { mode: "threshold" });
  check(`leftmost dot sets bit 7, i.e. 0x80 (got 0x${left.data[0].toString(16)}) — otherwise the slip prints mirrored`, left.data[0] === 0x80);
}

console.log("\n10. Dithering: mode behaviour on a midtone, where the two modes must differ");
{
  const midGrey = rgbaFill(64, 64, [128, 128, 128, 255]);
  const thresholded = rgbaToRaster(midGrey, 64, 64, { mode: "threshold", threshold: 128 });
  const dithered = rgbaToRaster(midGrey, 64, 64, { mode: "atkinson" });
  const countBits = (bmp) => [...bmp.data].reduce((n, b) => n + b.toString(2).split("1").length - 1, 0);
  const ditheredDots = countBits(dithered);
  check(`threshold turns a flat midtone into a solid block (got ${countBits(thresholded)} of 4096 dots)`, countBits(thresholded) === 4096);
  check(`atkinson turns the same midtone into a dot pattern, not a block (got ${ditheredDots} of 4096)`, ditheredDots > 0 && ditheredDots < 4096);
  check("atkinson is the default mode (photos are the common case)", countBits(rgbaToRaster(midGrey, 64, 64)) === ditheredDots);
}

console.log("\n11. Blank-tail trimming — the browser path's blank feed, solved at the source");
{
  const bmp = { width: 16, height: 10, data: new Uint8Array(2 * 10) };
  bmp.data[0] = 0xff; // one burned row at the very top, 9 blank rows after it
  check(`9 trailing blank rows detected (got ${trailingBlankRows(bmp)})`, trailingBlankRows(bmp) === 9);
  const trimmed = trimTrailingBlank(bmp);
  check(`trimmed to 1 row (got ${trimmed.height})`, trimmed.height === 1);
  check(`trimmed data is 2 bytes (got ${trimmed.data.length})`, trimmed.data.length === 2);
  check("trimming preserves the burned content", trimmed.data[0] === 0xff);

  check("a fully blank bitmap trims to 1 row, never 0 (still a valid raster)", trimTrailingBlank(blank(16, 10)).height === 1);
  const solidBmp = solid(16, 10);
  check("a bitmap with no blank tail is returned unchanged", trimTrailingBlank(solidBmp).height === 10);

  // End to end: trimming must actually shorten the job that is sent.
  const untrimmedJob = encodeRasterJob([bmp]);
  const trimmedJob = encodeRasterJob([trimTrailingBlank(bmp)]);
  check(
    `trimming shortens the real job (${untrimmedJob.length} -> ${trimmedJob.length} bytes)`,
    trimmedJob.length < untrimmedJob.length,
  );
}

console.log("\n12. Printer auto-detection: picking the thermal queue out of a real machine's list");
{
  check("'Microsoft Print to PDF' is recognised as virtual", isVirtualQueue("Microsoft Print to PDF"));
  check("'OneNote (Desktop)' is recognised as virtual", isVirtualQueue("OneNote (Desktop)"));
  check("'Fax' is recognised as virtual", isVirtualQueue("Fax"));
  check("'Black Copper 80 V1.1' is NOT virtual", !isVirtualQueue("Black Copper 80 V1.1"));

  // The realistic Windows list for the shop's laptop.
  const shopQueues = ["Fax", "Microsoft Print to PDF", "Microsoft XPS Document Writer", "OneNote (Desktop)", "Black Copper 80 V1.1"];
  check(
    `picks "Black Copper 80 V1.1" out of a full Windows queue list (got "${choosePrinter(shopQueues)}")`,
    choosePrinter(shopQueues) === "Black Copper 80 V1.1",
  );

  // The exact scenario the override exists to survive: a driver
  // reinstall renames the queue.
  const afterReinstall = ["Microsoft Print to PDF", "Black Copper 80 V1.1 (Copy 1)"];
  check(
    `still finds it after a reinstall renames it to "(Copy 1)" (got "${choosePrinter(afterReinstall)}")`,
    choosePrinter(afterReinstall) === "Black Copper 80 V1.1 (Copy 1)",
  );

  check(`matches a generic "POS-80" thermal name`, choosePrinter(["Microsoft Print to PDF", "POS-80"]) === "POS-80");
  check(`matches a generic "XP-58 Thermal Receipt" name`, choosePrinter(["Fax", "XP-58 Thermal Receipt"]) === "XP-58 Thermal Receipt");
  check(
    `prefers Black Copper over another thermal printer when both exist`,
    choosePrinter(["POS-80 Thermal", "Black Copper 80 V1.1"]) === "Black Copper 80 V1.1",
  );
  check(
    `falls back to the only physical printer when nothing matches by name`,
    choosePrinter(["Microsoft Print to PDF", "HP DeskJet 2700"]) === "HP DeskJet 2700",
  );

  throws("refuses to guess between two unrecognised physical printers", () =>
    choosePrinter(["HP DeskJet 2700", "Canon LBP2900"]),
  );
  throws("errors clearly when only virtual queues are installed", () => choosePrinter(["Microsoft Print to PDF", "Fax"]));
  throws("errors clearly when no printers are installed at all", () => choosePrinter([]));

  // Error text must name what it found — a bare "could not detect" on a
  // shop counter is a phone call.
  try {
    choosePrinter(["HP DeskJet 2700", "Canon LBP2900"]);
    check("ambiguous-detection error names the candidates", false, "did not throw");
  } catch (error) {
    check(
      `ambiguous-detection error names the candidates (got: ${error.message})`,
      error.message.includes("HP DeskJet 2700") && error.message.includes("Canon LBP2900") && error.message.includes("THERMAL_PRINTER_NAME"),
    );
  }
}

console.log("\n13. Parsing real OS output (verbatim samples — this is what enumeration actually reads)");
{
  // Verbatim `Get-CimInstance Win32_Printer | % { $_.Name }` output from a
  // typical Windows laptop, CRLF line endings and a trailing blank line.
  const windowsSample = "Fax\r\nMicrosoft Print to PDF\r\nMicrosoft XPS Document Writer\r\nOneNote (Desktop)\r\nBlack Copper 80 V1.1\r\n";
  const windowsNames = parseWindowsPrinterList(windowsSample);
  check(`Windows output parses to 5 queues (got ${windowsNames.length})`, windowsNames.length === 5);
  check("CRLF and the trailing blank line are handled", windowsNames[4].name === "Black Copper 80 V1.1");
  check(
    `end to end, the Windows sample selects the thermal printer (got "${choosePrinter(windowsNames)}")`,
    choosePrinter(windowsNames) === "Black Copper 80 V1.1",
  );

  // Verbatim `lpstat -a` output, including a name containing no spaces
  // and the "since <date>" tail that must be stripped.
  const cupsSample = "Black_Copper_80 accepting requests since Sun 21 Dec 2026 07:12:04 PM PKT\nHP_DeskJet accepting requests since Mon 01 Dec 2026 09:00:00 AM PKT\n";
  const cupsNames = parseCupsPrinterList(cupsSample);
  check(`CUPS output parses to 2 queues (got [${cupsNames.map((c) => c.name).join(", ")}])`, cupsNames.length === 2 && cupsNames[0].name === "Black_Copper_80");
  check("the 'accepting requests since ...' tail is stripped", !cupsNames[0].name.includes("accepting"));
  check(
    `end to end, the CUPS sample selects the thermal printer (got "${choosePrinter(cupsNames)}")`,
    choosePrinter(cupsNames) === "Black_Copper_80",
  );

  // This machine's own real state: macOS with no printers added. CUPS
  // exits 1 and prints "lpstat: No destinations added." — that is an
  // empty list, not an error, or the shop sees a cryptic exit code.
  check(`"lpstat: No destinations added." parses to an empty list (got ${parseCupsPrinterList("lpstat: No destinations added.").length})`,
    parseCupsPrinterList("lpstat: No destinations added.").length === 0);

  const printers = await listPrinters();
  check(`listPrinters() ran against this real machine and returned an array (got ${printers.length} queue(s))`, Array.isArray(printers));
  check("no entry is blank or untrimmed", printers.every((c) => typeof c.name === "string" && c.name.length > 0 && c.name === c.name.trim()));
  if (printers.length === 0) {
    // Which is the correct state for this Mac — and must give the shop a
    // readable message rather than a spawn error.
    try {
      choosePrinter(printers);
      check("an empty machine produces a readable 'no printers' error", false, "did not throw");
    } catch (error) {
      check(`an empty machine produces a readable 'no printers' error (got: ${error.message})`, /no printers are installed/i.test(error.message));
    }
  }

  // The override must win without touching the OS at all.
  process.env.THERMAL_PRINTER_NAME = "Explicitly Named Printer";
  check(
    `THERMAL_PRINTER_NAME override is used verbatim (got "${await resolvePrinterName()}")`,
    (await resolvePrinterName()) === "Explicitly Named Printer",
  );
  process.env.THERMAL_PRINTER_NAME = "bad`name;rm";
  try {
    await resolvePrinterName();
    check("an override containing shell metacharacters is rejected", false, "did not throw");
  } catch (error) {
    check("an override containing shell metacharacters is rejected", error.name === "RawPrintError");
  }
  delete process.env.THERMAL_PRINTER_NAME;
}

console.log("\n14. Duplicate queues after a driver reinstall — the shop's actual situation");
{
  check('"Black Copper 80 V1.1 (Copy 1)" is recognised as a duplicate', isDuplicateQueueName("Black Copper 80 V1.1 (Copy 1)"));
  check('"Black Copper 80 V1.1 (Copy 2)" is recognised as a duplicate', isDuplicateQueueName("Black Copper 80 V1.1 (Copy 2)"));
  check('"Black Copper 80 V1.1 - Copy" is recognised as a duplicate', isDuplicateQueueName("Black Copper 80 V1.1 - Copy"));
  check('plain "Black Copper 80 V1.1" is NOT a duplicate', !isDuplicateQueueName("Black Copper 80 V1.1"));

  // Verbatim shape of what the shop's laptop now reports: the original
  // is a dead orphan on a stale port, and the live device landed on a
  // "(Copy 2)" queue. Name alone would pick the orphan and print nothing.
  const afterReinstall = parseWindowsPrinterList(
    "Microsoft Print to PDF\tPORTPROMPT:\tFalse\r\n" +
    "Black Copper 80 V1.1\tUSB001\tTrue\r\n" +
    "Black Copper 80 V1.1 (Copy 1)\tUSB002\tTrue\r\n" +
    "Black Copper 80 V1.1 (Copy 2)\tUSB003\tFalse\r\n"
  );
  check(`parses port and offline flag (got ${afterReinstall.length} queues)`, afterReinstall.length === 4);
  check("WorkOffline 'True'/'False' parse to booleans", afterReinstall[1].workOffline === true && afterReinstall[3].workOffline === false);
  check("PortName is captured", afterReinstall[3].portName === "USB003");
  check(
    `picks the ONLINE copy over the offline original (got "${choosePrinter(afterReinstall)}")`,
    choosePrinter(afterReinstall) === "Black Copper 80 V1.1 (Copy 2)",
  );

  // When all copies look equally healthy, prefer the non-copy original.
  const allOnline = parseWindowsPrinterList(
    "Black Copper 80 V1.1 (Copy 2)\tUSB003\tFalse\r\n" +
    "Black Copper 80 V1.1\tUSB001\tFalse\r\n"
  );
  check(
    `with all copies online, prefers the original (got "${choosePrinter(allOnline)}")`,
    choosePrinter(allOnline) === "Black Copper 80 V1.1",
  );

  // A USB port outranks the "not a copy" preference: being wired to the
  // device matters more than being first-named.
  const copyOnUsb = parseWindowsPrinterList(
    "Black Copper 80 V1.1\tPORTPROMPT:\tFalse\r\n" +
    "Black Copper 80 V1.1 (Copy 1)\tUSB001\tFalse\r\n"
  );
  check(
    `prefers the USB-attached copy over a non-USB original (got "${choosePrinter(copyOnUsb)}")`,
    choosePrinter(copyOnUsb) === "Black Copper 80 V1.1 (Copy 1)",
  );

  // Everything offline is still better than refusing to print.
  const allOffline = parseWindowsPrinterList("Black Copper 80 V1.1\tUSB001\tTrue\r\n");
  check(`an all-offline machine still resolves a printer (got "${choosePrinter(allOffline)}")`, choosePrinter(allOffline) === "Black Copper 80 V1.1");

  // Plain name strings must still work (CUPS path, and the old shape).
  check("plain string input is still accepted", choosePrinter(["Fax", "Black Copper 80 V1.1"]) === "Black Copper 80 V1.1");
}

console.log(`\n${failed === 0 ? "All checks passed." : `${failed} CHECK(S) FAILED.`} (${passed} passed, ${failed} failed)`);
process.exit(failed === 0 ? 0 : 1);
