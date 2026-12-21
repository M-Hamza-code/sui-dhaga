// RGBA pixels -> packed 1-bit dots for the thermal head.
//
// A thermal head has exactly two states per dot: burned or not. There is
// no grey. Everything that reaches the printer must therefore be reduced
// to one bit per dot, and *how* that reduction is done is the difference
// between a readable pocket photo and a grey smear — which is precisely
// the "content missing on paper" symptom, seen from the other side.
//
// Two reductions are offered because the slip carries two kinds of
// content with opposite needs:
//
//   - "threshold" for text and rules. Urdu glyph strokes and 1px borders
//     are thin, already near-black, and must stay solid. Dithering them
//     perforates the strokes and makes Nastaliq mushy at 203dpi.
//   - "atkinson" for photographs. Atkinson (the classic Mac dither)
//     propagates only 3/4 of the error rather than Floyd-Steinberg's
//     full amount, which deliberately blows out highlights and crushes
//     shadows. On a device with no midtones that is a feature: it keeps
//     the *shape* of a collar or pocket legible instead of averaging it
//     to a uniform speckle.
//
// Pure: no DOM, no canvas, no I/O. Takes the raw RGBA bytes a canvas
// hands over and returns the packed bitmap escpos.ts wants, so both ends
// of the pipeline can be tested without a browser or a printer.
import type { RasterBitmap } from "@/lib/print/escpos";

export type DitherMode = "threshold" | "atkinson";

export interface DitherOptions {
  mode?: DitherMode;
  /**
   * Luminance at or below which a dot burns, 0-255. Only used by
   * "threshold". 128 is the neutral midpoint; raising it burns more
   * (darker output), lowering it burns less.
   */
  threshold?: number;
}

/**
 * Perceptual luminance, Rec. 601. Alpha is composited against white
 * first: the slip is drawn on paper, and an unpainted (transparent)
 * pixel is paper, not black — getting this backwards prints a solid
 * black slab wherever the canvas was never drawn on, which on a thermal
 * roll is both unreadable and a good way to overheat the head.
 */
function luminanceOverWhite(r: number, g: number, b: number, a: number): number {
  const alpha = a / 255;
  const rr = r * alpha + 255 * (1 - alpha);
  const gg = g * alpha + 255 * (1 - alpha);
  const bb = b * alpha + 255 * (1 - alpha);
  return 0.299 * rr + 0.587 * gg + 0.114 * bb;
}

/**
 * Reduce RGBA pixels to a packed 1bpp bitmap.
 *
 * @param rgba   Raw canvas bytes, 4 per pixel, length must be width*height*4.
 * @param width  Must be a multiple of 8 — `GS v 0` addresses whole bytes.
 *               Use escpos.ts's PRINTABLE_DOTS (576) for a real slip.
 */
export function rgbaToRaster(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: DitherOptions = {},
): RasterBitmap {
  const { mode = "atkinson", threshold = 128 } = options;

  if (width % 8 !== 0) {
    throw new RangeError(`rgbaToRaster: width must be a multiple of 8 dots, got ${width}`);
  }
  if (rgba.length !== width * height * 4) {
    throw new RangeError(`rgbaToRaster: expected ${width * height * 4} RGBA bytes for ${width}x${height}, got ${rgba.length}`);
  }

  // Work in floating-point luminance so dither error can accumulate
  // across a row without being repeatedly re-quantised.
  const grey = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    grey[i] = luminanceOverWhite(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], rgba[i * 4 + 3]);
  }

  const bytesPerRow = width / 8;
  const data = new Uint8Array(bytesPerRow * height);

  const burn = (x: number, y: number) => {
    // MSB first within each byte: dot 0 of a row is bit 7 of byte 0.
    data[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
  };

  if (mode === "threshold") {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (grey[y * width + x] <= threshold) burn(x, y);
      }
    }
    return { width, height, data };
  }

  // Atkinson: distribute 1/8 of the error to each of six neighbours —
  // 6/8 total, the missing quarter being what gives it its characteristic
  // contrast on bilevel devices.
  //
  //        X  1  1
  //     1  1  1
  //        1
  const spread = (x: number, y: number, err: number) => {
    if (x < 0 || x >= width || y >= height) return;
    grey[y * width + x] += err;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const old = grey[i];
      const black = old < 128;
      if (black) burn(x, y);
      const err = (old - (black ? 0 : 255)) / 8;
      spread(x + 1, y, err);
      spread(x + 2, y, err);
      spread(x - 1, y + 1, err);
      spread(x, y + 1, err);
      spread(x + 1, y + 1, err);
      spread(x, y + 2, err);
    }
  }

  return { width, height, data };
}

/** Rows in a packed bitmap that contain no burned dot at all — i.e. blank paper. Used to trim a slip's trailing whitespace before it is sent, so the roll is not fed past content that does not exist. */
export function trailingBlankRows(bitmap: RasterBitmap): number {
  const bytesPerRow = bitmap.width / 8;
  let blank = 0;
  for (let y = bitmap.height - 1; y >= 0; y--) {
    const row = bitmap.data.subarray(y * bytesPerRow, (y + 1) * bytesPerRow);
    if (row.some((byte) => byte !== 0)) break;
    blank++;
  }
  return blank;
}

/**
 * Drop a bitmap's trailing blank rows.
 *
 * The browser-print path cannot do this — a CSS page is whatever height
 * the paper says it is, which is the whole blank-feed problem. Here the
 * job is exactly as long as there are dots to burn, so a short slip
 * consumes short paper. Always leaves at least one row so the result is
 * still a valid raster.
 */
export function trimTrailingBlank(bitmap: RasterBitmap): RasterBitmap {
  const blank = trailingBlankRows(bitmap);
  if (blank === 0) return bitmap;
  const height = Math.max(1, bitmap.height - blank);
  const bytesPerRow = bitmap.width / 8;
  return { width: bitmap.width, height, data: bitmap.data.subarray(0, bytesPerRow * height) };
}
