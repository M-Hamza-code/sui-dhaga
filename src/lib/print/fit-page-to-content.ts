"use client";

import { SLIP_RASTER_ATTR } from "@/lib/print/slip-marker";

// Why this exists
// ---------------
// A thermal receipt printer has no sheets. The Windows driver still
// exposes a fixed "page" though (BC-86AC offers 80x210mm, 80x297mm and
// 80x3276mm), and Chrome prints a *page*: it lays the content out at the
// top and then the printer dutifully feeds the rest of that page out
// blank before the cutter fires.
//
// That is the long empty strip the shop was getting. Nothing was wrong
// with the slip itself — the page was simply three times taller than the
// content, and the printer fed the difference.
//
// `@page { size: ... }` is the only thing that moves this, and CSS has no
// "as tall as the content" keyword (`size: 72mm auto` is not a thing).
// So we measure the rendered slip and write the height into an @page rule
// immediately before printing. The page then ends where the content ends
// and the cutter fires right there.
//
// The measurement is taken from the on-screen slip, which is already
// rendered at the printed width (`w-[72.2mm]`), so its height is the
// printed height up to a few pixels of padding difference (`p-4` on
// screen vs `print:p-3`). We deliberately round UP and add a small
// safety margin: a page a couple of millimetres too tall costs a sliver
// of blank paper, while a page one millimetre too short spills the last
// line onto a whole extra page.

/** One CSS pixel is 1/96 inch by definition; 1 inch is 25.4mm. */
const PX_PER_MM = 96 / 25.4;

/**
 * Slack added to the measured height.
 *
 * This is deliberately generous, and the failure modes are not
 * symmetric. Too much slack costs a few millimetres of blank roll. Too
 * little is catastrophic: the slip carries `break-inside-avoid`, so a
 * page even one millimetre shorter than the slip does not clip it — it
 * moves the entire slip to page two and feeds page one out completely
 * blank. That exact regression is why this is 8 and not 2.
 */
const SAFETY_MM = 8;

/**
 * The page is the FULL roll width, not the printable width.
 *
 * Sizing the page at 72mm (the printable zone) made Chrome centre that
 * 72mm page on the 80mm paper — a 4mm shift right, which pushed the
 * right-hand edge of the slip past the head's last dot and clipped the
 * Urdu labels down that side. Declaring the real paper width removes the
 * centring entirely; the 72mm content block inside then positions itself
 * (see printable-frame.tsx's `print:mx-auto`), which lands it in the
 * 4mm-inset printable zone where it belongs.
 */
const PAGE_WIDTH_MM = 80;

/** Fallback when no slip is on the page (the Receipt route, a legacy layout). Never leaves a stale page size behind. */
const STYLE_ELEMENT_ID = "sui-dhaga-page-size";

/**
 * Measures the tallest printable slip and installs an `@page` rule sized
 * to it, so the printer stops feeding the moment the content ends.
 *
 * Each slip carries `break-after-page`, so every slip prints on its own
 * page of this one height — sized to the tallest, which means a shorter
 * slip trails a little blank and the tallest trails none. That is the
 * correct trade: `@page` cannot vary per page.
 *
 * Returns the height it used, in millimetres, or null when there was
 * nothing to measure (in which case no rule is installed and the
 * driver's own page size applies, exactly as before).
 */
export function fitPageToContent(): number | null {
  if (typeof document === "undefined") return null;

  const slips = Array.from(document.querySelectorAll<HTMLElement>(`[${SLIP_RASTER_ATTR}]`));
  if (slips.length === 0) {
    removePageSizeRule();
    return null;
  }

  const tallestPx = slips.reduce((max, slip) => Math.max(max, slip.getBoundingClientRect().height), 0);
  if (!Number.isFinite(tallestPx) || tallestPx <= 0) {
    removePageSizeRule();
    return null;
  }

  const heightMm = Math.ceil(tallestPx / PX_PER_MM) + SAFETY_MM;

  let style = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ELEMENT_ID;
    document.head.appendChild(style);
  }
  style.textContent = `@media print { @page { size: ${PAGE_WIDTH_MM}mm ${heightMm}mm; margin: 0; } }`;

  return heightMm;
}

function removePageSizeRule() {
  document.getElementById(STYLE_ELEMENT_ID)?.remove();
}
