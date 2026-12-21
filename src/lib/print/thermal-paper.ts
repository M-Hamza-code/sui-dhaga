// The one place the shop's roll is described.
//
// Everything about thermal printing that is a property of the PAPER —
// not of a component, not of a route — lives here, so changing printer
// or roll size is one edit rather than a hunt through print CSS.
//
// Current hardware: Black Copper BC-86AC, 203 dpi, USB, auto-cutter.
// Roll is 79.5 +/- 0.5mm; the head can only reach 576 dots of it.

/**
 * Full roll width. This is what `@page { size }` must declare: sizing
 * the page at the narrower printable width instead makes Chrome centre
 * that page on the physical paper, shifting everything sideways until
 * one edge falls off the head.
 */
export const ROLL_WIDTH_MM = 80;

/**
 * What the head can actually burn: 576 dots at 203 dpi. Content wider
 * than this is not clipped by the driver — it is simply never printed.
 */
export const PRINTABLE_WIDTH_MM = 72;

/** Head resolution, for the ESC/POS raster path (see escpos.ts). */
export const PRINTER_DPI = 203;

/**
 * Extra page height beyond the measured content.
 *
 * Not cosmetic slack — it absorbs the difference between the height we
 * can measure (the slip as rendered on screen) and the height it takes
 * on paper (where `print:` utilities change its padding and borders).
 *
 * The two failure modes are wildly asymmetric, which is why this errs
 * high. Too much: a few millimetres of blank roll, invisible in use.
 * Too little: the slip carries `break-inside-avoid`, so a page one
 * millimetre short does not clip the slip — it moves the entire slip to
 * page two and feeds page one out blank at exactly the right length.
 *
 * The real fix is to stop the screen and print boxes differing at all,
 * at which point this drops to ~1mm. Until that is verified on the
 * shop's own printer, this stays generous.
 */
export const PAGE_SLACK_MM = 8;

/** One CSS pixel is 1/96 inch by definition; one inch is 25.4mm. */
export const PX_PER_MM = 96 / 25.4;

export const mmToPx = (mm: number) => mm * PX_PER_MM;
export const pxToMm = (px: number) => px / PX_PER_MM;
