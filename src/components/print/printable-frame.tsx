import { PrintButton } from "@/components/print/print-button";

// The printable frame shared by every print route, online and offline —
// the page box, the thermal-roll print sizing, and the one `@page` rule.
// Previously this exact markup existed twice (print-preview-shell.tsx and
// offline/offline-print-shell.tsx), which meant every print-layout fix
// had to be made in two files and silently applied to only one of the two
// paths when it wasn't. The two shells still exist and still differ in
// the one way they legitimately must — their back control (a real
// next/link navigation online, ShellLink's pushState offline, which is
// the whole reason the offline shell was not simply a reuse) — but they
// now share this frame rather than copying it.
//
// On screen this is a normal page: the caller's own chrome (nav/back
// link) plus a Print button. Under print media the chrome and button
// vanish (`print:hidden`) and only the document itself remains, on plain
// white, never dependent on screen-only colours to stay legible on paper.
export function PrintableFrame({
  chrome,
  printLabel,
  actions,
  wide = false,
  children,
}: {
  /** The route's own on-screen header/back control. Must carry its own `print:hidden` — it is rendered verbatim. */
  chrome: React.ReactNode;
  printLabel: string;
  /** Extra controls beside the browser Print button — the Work Order passes ThermalPrintButton here. Must carry its own `print:hidden`. */
  actions?: React.ReactNode;
  /**
   * Step 23 — the Work Order's on-screen preview is wider than the
   * Receipt's `max-w-2xl`. Opt-in only; omitted (false), the Receipt
   * renders exactly as before. Print output is unaffected either way:
   * `print:max-w-none` already removes this constraint for print,
   * regardless of `wide`.
   */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-paper print:min-h-0 print:bg-white">
      {/* Margin only — deliberately NO @page size. The thermal driver's
          roll paper (BC-86AC: 80(72) x 3276mm) must define the page: when
          a CSS page size differs from the selected paper, Chrome scales
          and centers the page on that paper, so the printer feeds a long
          blank run before the content. With no size, content starts at the
          top and the driver skips the trailing blank ("Blank space at
          page's end: Do not print") before cutting. Chrome's "Margins:
          Default" uses this CSS margin, so no manual margin setting is
          needed.

          Kept here, injected per print route, rather than moved to
          globals.css: `@page` cannot be scoped by selector, so declaring
          it globally would strip the margins off every *other* page's
          print output too (the Order Board, a customer profile), which no
          one asked for. The universally-safe print rules — colour
          fidelity, photo contrast — do live in globals.css. */}
      <style>{"@media print { @page { margin: 0; } }"}</style>

      {chrome}

      {/* Thermal roll (Black Copper BC-86AC, ~79.5mm roll, 72mm printable
          width): print output is exactly 72mm wide — the printer's own
          printable zone, not the full roll — left-aligned, any height. No
          extra side padding here: 72mm is already the safe printable
          width, so an additional inset would needlessly narrow the
          content.

          This is the ONE place the printed width is declared. If the
          printer turns out to clip an edge (a hardware margin inside its
          own printable zone), narrow it here and nowhere else — but note
          that test-upgrade-thermal-print.mjs asserts this exact literal
          class, so change the test's expectation in the same pass. */}
      <div className={`mx-auto p-6 print:mx-0 print:w-[72mm] print:max-w-none print:p-0 ${wide ? "max-w-5xl" : "max-w-2xl"}`}>
        <div className="mb-4 flex flex-wrap items-start justify-end gap-3 print:hidden">
          {actions}
          <PrintButton label={printLabel} />
        </div>

        {/* Step 61 (wide mode only, i.e. Work Order) — this card
            shrink-wraps to its own content's actual width (w-fit) instead
            of stretching to the full max-w-5xl bound above it, so a lone
            slip doesn't sit centered deep inside a much wider bordered
            box. print:w-full print:mx-0 restores full-width for the
            printed page: print output only ever uses the slip's own
            print: sizing, never this card's screen-only width. Receipt
            (wide=false) is untouched. */}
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
