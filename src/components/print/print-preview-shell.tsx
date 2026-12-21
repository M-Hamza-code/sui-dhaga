import { PageHeader } from "@/components/page-header";
import { PrintButton } from "./print-button";

// Shared wrapper for both print-preview routes (Step 16). On screen this
// is a normal Step 10 page: the existing shared PageHeader (nav, search,
// logout — its own back link doubles as the required "Back" control) plus
// a Print button. Under print media, the header and Print button vanish
// (`print:hidden`) and only the printable document itself remains, on a
// plain white background with generous page margins — never dependent on
// screen-only colors to stay legible on paper.
export function PrintPreviewShell({
  headerTitle,
  backHref,
  backLabel,
  printLabel,
  wide = false,
  children,
}: {
  headerTitle: string;
  backHref: string;
  backLabel: string;
  printLabel: string;
  // Step 23: the Work Order's on-screen preview is now a landscape A4
  // two-up layout, too wide for the Receipt's narrow max-w-2xl. Opt-in
  // only — omitted (false), every existing consumer (Receipt) renders
  // byte-for-byte the same as before. Print output is unaffected either
  // way: `print:max-w-none` already removes this constraint for print,
  // regardless of `wide`.
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-paper print:min-h-0 print:bg-white">
      {/* Margin only — deliberately NO @page size. The thermal driver's
          roll paper (BC-86AC: 80(72) x 3276mm) must define the page: when
          a CSS page size differs from the selected paper, Chrome scales and
          centers the page on that paper, so the printer feeds a long blank
          run before the content. With no size, content starts at the top
          and the driver skips the trailing blank ("Blank space at page's
          end: Do not print") before cutting. Chrome's "Margins: Default"
          uses this CSS margin, so no manual margin setting is needed. */}
      <style>{"@media print { @page { margin: 0; } }"}</style>

      <div className="print:hidden">
        <PageHeader title={headerTitle} backHref={backHref} backLabel={backLabel} />
      </div>

      {/* Thermal roll (Black Copper BC-86AC, ~79.5mm roll, 72mm printable
          width): print output is exactly 72mm wide — the printer's own
          printable zone, not the full roll — left-aligned, any height. No
          extra side padding here: 72mm is already the safe printable
          width, so an additional inset would needlessly narrow the
          content. */}
      <div className={`mx-auto p-6 print:mx-0 print:w-[72mm] print:max-w-none print:p-0 ${wide ? "max-w-5xl" : "max-w-2xl"}`}>
        <div className="mb-4 flex justify-end print:hidden">
          <PrintButton label={printLabel} />
        </div>

        {/* Step 61 (wide-mode only, i.e. Work Order) — this card now
            shrink-wraps to its own content's actual width (w-fit) instead
            of always stretching to the full max-w-5xl bound above it.
            Step 60 already made a single-suit sheet its own correct
            (roughly half) width; this card used to stay full-width
            regardless, so a lone sheet sat centered deep inside a much
            wider bordered box — the visible gap between the receipt's
            own border and this card's border. w-fit removes that: the
            card now hugs whichever sheet needs the most width, so the
            gap is just this card's own p-8 (32px, already ≤34px).
            print:w-full print:mx-0 restores the original always-full-
            width behavior for the printed page, completely unaffected —
            print output only ever uses the sheet's own print: sizing
            (Step 60), never this card's screen-only width. Receipt
            (wide=false) is entirely untouched, exactly as before. */}
        <div
          className={`rounded-sm border border-rule bg-card p-8 text-graphite print:rounded-none print:border-0 print:bg-white print:p-0 print:text-black ${
            wide ? "mx-auto w-fit print:mx-0 print:w-full" : ""
          }`}
        >
          {children}
        </div>
      </div>
    </main>
  );
}
