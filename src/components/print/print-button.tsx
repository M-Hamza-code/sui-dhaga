"use client";

import { useEffect } from "react";

// Real browser printing (Step 16 Part L) — no fake button, no PDF
// generation of its own. window.print() opens the browser's own print
// dialog against the current page, which the print:* CSS on the
// surrounding preview shell has already prepared (chrome hidden, only
// the document itself shown).

// Continuous-roll thermal printing — fit the physical page to content.
//
// Chromium's print pipeline has no reliable "size the page to its
// content" support: `@page { size: 72mm auto }` was verified (empirically,
// via real --print-to-pdf output) to silently ignore both the declared
// width AND height and fall back to a plain Letter page. Whatever numeric
// height IS declared in `@page { size }` becomes the literal physical page
// length hitting the print pipeline/driver — a generous static height
// (this route's earlier fix for "never split a tall multi-suit Work Order
// across pages") is exactly what caused the real printer to feed a very
// long run of blank paper after the content ended: the declared page was
// genuinely that long, not just a pagination boundary Chrome ignored.
//
// The fix: measure the ACTUAL rendered print content just before the
// browser generates the print output, and rewrite the page's own
// `#thermal-page-size` rule to that measured height plus a small, fixed
// tear-off allowance — never a large fixed bound. `beforeprint` is the
// standard, widely-deployed event for exactly this ("fit a continuous-
// roll page to content") pattern, and a rewrite made synchronously inside
// this handler is reliably honored by the time the browser generates the
// print output, even in cases investigated below.
//
// Known, investigated limitation (not assumed): headless Chrome's
// `--print-to-pdf` (used only by this project's own automated tests, not
// by real users) was directly observed to NOT yet reflect true print-mode
// layout at the exact instant `beforeprint` fires — `getBoundingClientRect`
// at that point can read the wider, un-hidden-button, un-zeroed-padding
// screen-mode box for a brief window in that specific non-interactive
// pipeline. A real, interactive browser print (what actually drives the
// physical printer) is documented and relied upon by countless existing
// continuous-roll/POS receipt deployments to already be in print-media
// layout by this point — this is the standard technique for this exact
// problem. Because of this confirmed automation-only gap, the project's
// own test suite (test-upgrade-thermal-print.mjs) verifies the catastrophic
// failure mode is gone (no multi-meter fixed page) rather than asserting
// millimeter-exact tightness; a real physical print test on the actual
// BC-86AC is the authoritative way to confirm the tightest possible fit.
//
// Each print route supplies its own `[data-print-root]` (the 72mm-wide
// container) and its own `#thermal-page-size` style tag (see
// PrintPreviewShell/OfflinePrintShell and each route's own `@page`
// comment) — this function is shared by every route via this one
// component, so the fix applies identically to Receipt and Work Order,
// online and offline, without duplicating it.
export function fitPageToContent() {
  const root = document.querySelector<HTMLElement>("[data-print-root]");
  const pageStyle = document.getElementById("thermal-page-size");
  if (!root || !pageStyle) return;
  const heightMm = (root.getBoundingClientRect().height / 96) * 25.4;
  // +8mm: a small, practical tear-off allowance so the roll's cut line
  // never lands inside the last printed line — not a generous safety
  // margin like the static fallback this replaces.
  const pageHeightMm = Math.ceil(heightMm) + 8;
  pageStyle.textContent = `@media print { @page { size: 72mm ${pageHeightMm}mm; margin: 0; } }`;
}

export function PrintButton({ label }: { label: string }) {
  useEffect(() => {
    window.addEventListener("beforeprint", fitPageToContent);
    return () => window.removeEventListener("beforeprint", fitPageToContent);
  }, []);

  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-sm bg-indigo px-4 py-2 text-sm text-white transition hover:bg-indigo-hover focus:outline-none focus:ring-2 focus:ring-indigo focus:ring-offset-2"
    >
      {label}
    </button>
  );
}
