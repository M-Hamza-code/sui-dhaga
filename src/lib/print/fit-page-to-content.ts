"use client";

import { SLIP_RASTER_ATTR } from "@/lib/print/slip-marker";
import { PAGE_SLACK_MM, ROLL_WIDTH_MM, pxToMm } from "@/lib/print/thermal-paper";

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
// "as tall as the content" keyword (`size: 80mm auto` is not a thing).
// So we measure the rendered slip and write the height into an @page rule
// immediately before printing. The page then ends where the content ends
// and the cutter fires right there.
//
// Nothing about the paper is written down here — width and slack both
// come from thermal-paper.ts, which is the single description of the
// shop's roll.

/** Id of the injected rule, so repeated prints replace rather than stack. */
const STYLE_ELEMENT_ID = "sui-dhaga-page-size";

/**
 * Measures the tallest printable slip and installs an `@page` rule sized
 * to it, so the printer stops feeding the moment the content ends.
 *
 * Each slip carries `break-after-page`, so every slip prints on its own
 * page of this one height — sized to the tallest, which means a shorter
 * slip trails a little blank and the tallest trails none. That is the
 * correct trade: `@page` cannot vary from page to page.
 *
 * Returns the height it used, in millimetres, or null when there was
 * nothing to measure — in which case the rule is removed rather than
 * left stale, and the driver's own page size applies exactly as before.
 */
export function fitPageToContent(): number | null {
  if (typeof document === "undefined") return null;

  const slips = Array.from(document.querySelectorAll<HTMLElement>(`[${SLIP_RASTER_ATTR}]`));
  const tallestPx = slips.reduce((max, slip) => Math.max(max, slip.getBoundingClientRect().height), 0);

  if (!Number.isFinite(tallestPx) || tallestPx <= 0) {
    removePageSizeRule();
    return null;
  }

  const heightMm = Math.ceil(pxToMm(tallestPx)) + PAGE_SLACK_MM;

  let style = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ELEMENT_ID;
    document.head.appendChild(style);
  }
  style.textContent = `@media print { @page { size: ${ROLL_WIDTH_MM}mm ${heightMm}mm; margin: 0; } }`;

  return heightMm;
}

function removePageSizeRule() {
  document.getElementById(STYLE_ELEMENT_ID)?.remove();
}
