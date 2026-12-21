// ESC/POS command encoding for the shop's Black Copper BC-86AC thermal
// receipt printer (label: "Command Support: POS", "Auto Cutter: Yes",
// "Paper Width: 79.5 ±0.5mm", USB, 220mm/sec).
//
// WHY THIS EXISTS, given the browser can already print:
// A receipt printer is a stream device, not a page device. Driving it
// through Chrome's print pipeline means declaring a CSS page, which the
// driver then reconciles against its roll paper (80(72) x 3276mm) — and
// every blank-feed, scaling and clipping symptom this project has fought
// through six commits comes out of that reconciliation. ESC/POS has no
// page model at all: you send dots, then you send "cut". Nothing can feed
// a 3.2-metre blank page because there is no page.
//
// This module is PURE — it builds a byte stream and nothing else. It does
// no I/O, touches no DOM, and knows nothing about how the bytes reach the
// printer (see print/windows-printer.ts for that half). That is what
// makes it testable away from the hardware, which matters because the
// printer is on the shop's Windows laptop and this code is not written
// there.
//
// Reference: ESC/POS is Epson's de-facto standard; the BC-86AC implements
// the usual 80mm-class subset. Only four commands are used here, all of
// them in that subset:
//   ESC @        1B 40                       initialise
//   GS v 0       1D 76 30 m xL xH yL yH ...  print raster bit image
//   ESC d n      1B 64 n                     feed n lines
//   GS V m n     1D 56 m n                   feed and cut

/** The printable width in dots. 72mm of printable area on a 79.5mm roll, at the 203dpi (8 dots/mm) these heads use: 72 x 8 = 576. This is the standard 80mm-class raster width. */
export const PRINTABLE_DOTS = 576;

/** Bytes per raster row at PRINTABLE_DOTS, 1 bit per dot. */
export const BYTES_PER_ROW = PRINTABLE_DOTS / 8;

/**
 * A packed 1-bit-per-pixel bitmap, the only image format `GS v 0` takes.
 * Row-major, MSB first within each byte, **1 = burn a dot (black)**.
 * `width` must be a multiple of 8 so rows are whole bytes.
 */
export interface RasterBitmap {
  width: number;
  height: number;
  /** Exactly `(width / 8) * height` bytes. */
  data: Uint8Array;
}

export interface EscPosJobOptions {
  /**
   * Rows per `GS v 0` command. The command's own height field is 16-bit,
   * but printer input buffers are far smaller than that, and a single
   * oversized raster is the classic way to make a cheap POS printer drop
   * data or lock up mid-slip. Banding keeps each command small enough to
   * be consumed as it arrives. 128 rows = 9216 bytes per band at 576
   * dots, comfortably inside any 80mm-class buffer.
   */
  bandHeight?: number;
  /**
   * Dots to feed between the end of a slip and the cut.
   *
   * This is NOT cosmetic. On every 80mm-class printer the blade sits
   * physically above the print head, so cutting immediately after the
   * last dot row slices through the content. The feed moves the printed
   * area past the blade first.
   *
   * 120 dots = 15mm at 203dpi, the usual head-to-cutter distance for this
   * form factor. If the shop's slips come out with the delivery date
   * sheared off, raise this; if there is a wasteful blank tail on every
   * slip, lower it. It is the one number to tune and it is tuned here,
   * once, not per call site.
   */
  feedDotsBeforeCut?: number;
  /**
   * How to cut between slips. "partial" leaves a small uncut bridge so
   * the slip stays attached until torn — the default on POS hardware,
   * because a fully cut slip can fall behind the counter. "none" is for
   * the diagnostic path only.
   */
  cut?: "full" | "partial" | "none";
  /**
   * Cut after the LAST slip too. True matches what the shop wants from
   * the counter (take the stack, walk away). False leaves the final slip
   * attached to the roll.
   */
  cutAfterLast?: boolean;
}

const ESC = 0x1b;
const GS = 0x1d;

const DEFAULTS = {
  bandHeight: 128,
  feedDotsBeforeCut: 120,
  cut: "partial" as const,
  cutAfterLast: true,
};

/** `ESC @` — reset the printer to its power-on state, clearing any line spacing, emphasis or alignment a previous job left behind. Always the first bytes of a job. */
export function initialise(): number[] {
  return [ESC, 0x40];
}

/** `ESC d n` — feed n lines (not dots). Kept for the diagnostic path; the normal slip flow feeds through `GS V m n` instead, which feeds and cuts in one command. */
export function feedLines(lines: number): number[] {
  if (!Number.isInteger(lines) || lines < 0 || lines > 255) {
    throw new RangeError(`feedLines: n must be an integer 0-255, got ${lines}`);
  }
  return [ESC, 0x64, lines];
}

/**
 * `GS V m n` — feed `dots` then cut.
 *
 * m=66 is "feed and partial cut", m=65 "feed and full cut". The
 * feed-and-cut forms are used rather than a bare `GS V 0`/`GS V 1`
 * precisely so the feed and the cut cannot be separated by accident —
 * see feedDotsBeforeCut's own note on why cutting without feeding
 * destroys the bottom of the slip.
 */
export function feedAndCut(mode: "full" | "partial", dots: number): number[] {
  if (!Number.isInteger(dots) || dots < 0 || dots > 255) {
    throw new RangeError(`feedAndCut: feed must be an integer 0-255 dots, got ${dots}`);
  }
  return [GS, 0x56, mode === "full" ? 65 : 66, dots];
}

/**
 * `GS v 0` — one raster band.
 *
 * Header is `1D 76 30 m xL xH yL yH`, where m=0 is normal (no
 * double-width/height scaling), x is the row width **in bytes**, and y is
 * the band height **in rows**. Both are little-endian 16-bit.
 */
export function rasterBand(widthBytes: number, heightRows: number, data: Uint8Array): number[] {
  if (data.length !== widthBytes * heightRows) {
    throw new RangeError(`rasterBand: expected ${widthBytes * heightRows} bytes, got ${data.length}`);
  }
  return [
    GS,
    0x76,
    0x30,
    0x00,
    widthBytes & 0xff,
    (widthBytes >> 8) & 0xff,
    heightRows & 0xff,
    (heightRows >> 8) & 0xff,
    ...data,
  ];
}

/**
 * Encode one or more slips as a single print job.
 *
 * Each slip becomes a run of `GS v 0` bands followed by a feed-and-cut,
 * so the shop gets one physical slip per suit with the cut made by an
 * explicit command — not by a driver checkbox ("Paper Cutting: After one
 * page") reacting to a CSS page break, which is what it depends on today
 * and what a driver reinstall silently reset.
 */
export function encodeRasterJob(slips: RasterBitmap[], options: EscPosJobOptions = {}): Uint8Array {
  const { bandHeight, feedDotsBeforeCut, cut, cutAfterLast } = { ...DEFAULTS, ...options };

  if (!Number.isInteger(bandHeight) || bandHeight < 1 || bandHeight > 255) {
    throw new RangeError(`encodeRasterJob: bandHeight must be an integer 1-255 rows, got ${bandHeight}`);
  }

  const out: number[] = [...initialise()];

  slips.forEach((slip, index) => {
    if (slip.width % 8 !== 0) {
      throw new RangeError(`encodeRasterJob: slip ${index} width must be a multiple of 8 dots, got ${slip.width}`);
    }
    const widthBytes = slip.width / 8;
    if (slip.data.length !== widthBytes * slip.height) {
      throw new RangeError(
        `encodeRasterJob: slip ${index} expected ${widthBytes * slip.height} bytes for ${slip.width}x${slip.height}, got ${slip.data.length}`,
      );
    }

    // Band the slip so no single command outruns the printer's buffer.
    // The final band is whatever rows remain, never padded — padding
    // would print a blank strip the shop would have to tear off.
    for (let row = 0; row < slip.height; row += bandHeight) {
      const rows = Math.min(bandHeight, slip.height - row);
      out.push(...rasterBand(widthBytes, rows, slip.data.subarray(row * widthBytes, (row + rows) * widthBytes)));
    }

    const isLast = index === slips.length - 1;
    if (cut !== "none" && (!isLast || cutAfterLast)) {
      out.push(...feedAndCut(cut, feedDotsBeforeCut));
    }
  });

  return Uint8Array.from(out);
}
