// Thermal printing Route Handler — the server half of the ESC/POS path.
//
// The client rasterises each Work Order slip to a 576-dot 1-bit bitmap
// (the BC-86AC's printable width) and POSTs the bitmaps here; this route
// encodes them into one ESC/POS job and hands the bytes to the OS
// spooler as a RAW pass-through job. The printer is attached to the same
// machine that runs this server — the shop's Windows laptop — which is
// why no separate bridge service is needed.
//
// Why the client does not send finished ESC/POS bytes: it would make this
// endpoint an arbitrary-bytes-to-the-printer channel for anyone with a
// session. Accepting only bitmaps means the only thing that can ever
// reach the printer is dots in a known geometry plus the cut commands
// this server adds.
//
// Authentication: getSession() (not requireSession(), which redirects —
// wrong for a JSON API), the same pattern /api/sync/* already uses.
// Unauthenticated -> 401 JSON.
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { PRINTABLE_DOTS, encodeRasterJob, type RasterBitmap } from "@/lib/print/escpos";
import { trimTrailingBlank } from "@/lib/print/dither";
import { sendRawToPrinter, resolvePrinterName, forgetDetectedPrinter, RawPrintError } from "@/lib/print/raw-printer";

export const dynamic = "force-dynamic";

/**
 * Hard ceiling on one slip's height in dot rows. 4000 rows is 500mm of
 * paper for a single slip — far beyond any real Work Order, and the
 * point past which a malformed or runaway request stops being a bug and
 * starts being a roll of wasted paper on the shop floor.
 */
const MAX_SLIP_ROWS = 4000;
/** No order in this app has anything like this many suits; the cap exists so one request cannot occupy the printer indefinitely. */
const MAX_SLIPS = 24;

interface ThermalPrintBody {
  slips?: unknown;
  cut?: unknown;
  feedDotsBeforeCut?: unknown;
}

function badRequest(message: string) {
  return NextResponse.json({ ok: false, error: message }, { status: 400 });
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  }

  let body: ThermalPrintBody;
  try {
    body = await request.json();
  } catch {
    return badRequest("Body must be JSON.");
  }

  if (!Array.isArray(body.slips) || body.slips.length === 0) {
    return badRequest("No slips to print.");
  }
  if (body.slips.length > MAX_SLIPS) {
    return badRequest(`Too many slips in one job (${body.slips.length}, limit ${MAX_SLIPS}).`);
  }

  const bitmaps: RasterBitmap[] = [];
  for (const [index, raw] of body.slips.entries()) {
    const slip = raw as { height?: unknown; data?: unknown };

    if (typeof slip.height !== "number" || !Number.isInteger(slip.height) || slip.height < 1 || slip.height > MAX_SLIP_ROWS) {
      return badRequest(`Slip ${index + 1}: height must be an integer between 1 and ${MAX_SLIP_ROWS} dot rows.`);
    }
    if (typeof slip.data !== "string") {
      return badRequest(`Slip ${index + 1}: data must be a base64 string.`);
    }

    let data: Buffer;
    try {
      data = Buffer.from(slip.data, "base64");
    } catch {
      return badRequest(`Slip ${index + 1}: data is not valid base64.`);
    }

    // The width is fixed by the hardware, never taken from the client —
    // a mismatched width is how a raster prints as diagonal garbage.
    const expected = (PRINTABLE_DOTS / 8) * slip.height;
    if (data.length !== expected) {
      return badRequest(
        `Slip ${index + 1}: expected ${expected} bytes for ${PRINTABLE_DOTS}x${slip.height}, got ${data.length}.`,
      );
    }

    // Trim blank tail per slip. This is the direct replacement for the
    // browser path's reliance on the driver's "Blank space at page's
    // end: Do not print" checkbox — here the job simply contains no
    // blank tail to skip, so no driver setting can get it wrong.
    bitmaps.push(trimTrailingBlank({ width: PRINTABLE_DOTS, height: slip.height, data: new Uint8Array(data) }));
  }

  const cut = body.cut === "full" || body.cut === "none" ? body.cut : "partial";
  const feedDotsBeforeCut =
    typeof body.feedDotsBeforeCut === "number" && Number.isInteger(body.feedDotsBeforeCut) && body.feedDotsBeforeCut >= 0 && body.feedDotsBeforeCut <= 255
      ? body.feedDotsBeforeCut
      : undefined;

  try {
    const job = encodeRasterJob(bitmaps, { cut, ...(feedDotsBeforeCut !== undefined ? { feedDotsBeforeCut } : {}) });
    const printer = await resolvePrinterName();
    await sendRawToPrinter(printer, job);
    return NextResponse.json({ ok: true, printer, slips: bitmaps.length, bytes: job.length });
  } catch (error) {
    // A rename between jobs (common right after a driver reinstall) would
    // otherwise keep failing against the cached old name until restart.
    forgetDetectedPrinter();
    if (error instanceof RawPrintError) {
      // The shop needs to see which of the two failure modes this is:
      // "no printer configured / wrong queue name" is something the owner
      // can fix at the counter; anything else is for a technician.
      return NextResponse.json({ ok: false, error: error.message, detail: error.detail }, { status: 503 });
    }
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Printing failed." },
      { status: 500 },
    );
  }
}
