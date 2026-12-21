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
// The fix: on `beforeprint`, measure the print layout's real content
// height and rewrite the page's own `#thermal-page-size` rule to that
// height plus a small tear-off allowance. A rewrite made synchronously
// inside this handler is honored by the print output.
//
// `beforeprint` fires while the page is still in its SCREEN layout
// (matchMedia("print") is false; wider card, padding, visible Print
// button), so measuring as-is overstates the height and the printer feeds
// blank paper before the cut. Each `@media print` block is therefore
// switched to `all` for one synchronous measurement and switched back
// before returning — no paint happens in between, so nothing flickers.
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

  // Kept inside this function: the print test injects fitPageToContent.toString() on its own.
  const printRules: CSSMediaRule[] = [];
  const collect = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSMediaRule) {
        if (rule.media.mediaText === "print") printRules.push(rule);
        else collect(rule.cssRules);
      }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      collect(sheet.cssRules);
    } catch {
      // Cross-origin stylesheet (e.g. a font CDN): unreadable, and holds no print rules here.
    }
  }

  let heightPx: number;
  printRules.forEach((rule) => (rule.media.mediaText = "all"));
  try {
    heightPx = root.getBoundingClientRect().height;
  } finally {
    printRules.forEach((rule) => (rule.media.mediaText = "print"));
  }

  // +8mm tear-off allowance so the cut never lands on the last printed line.
  const pageHeightMm = Math.ceil((heightPx / 96) * 25.4) + 8;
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
