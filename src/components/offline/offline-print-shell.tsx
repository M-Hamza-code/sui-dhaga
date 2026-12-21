"use client";

// Offline printing — the offline shell's own equivalent of
// print-preview-shell.tsx, for the three new offline print views (Print
// Preview, Work Order, Receipt). NOT a reuse of that file directly: its
// back control is a hardcoded PageHeader -> next/link <Link>, which would
// trigger a real browser navigation every time (exactly what the offline
// shell's own router pattern — ShellLink's pushState, matchShellRoute —
// exists to avoid; see that file's own comment). Everything else here
// mirrors it as closely as possible (same @page margin rule, same
// container widths, same card treatment, and the exact same PrintButton
// component, unchanged) so the printed output and on-screen chrome are
// consistent with the online print routes.
import { ShellLink } from "@/components/offline/shell-link";
import { PrintButton } from "@/components/print/print-button";

export function OfflinePrintShell({
  backTo,
  backLabel,
  printLabel,
  wide = false,
  children,
}: {
  backTo: string;
  backLabel: string;
  printLabel: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-paper print:min-h-0 print:bg-white">
      {/* Margin only, never a size — see print-preview-shell.tsx. */}
      <style>{"@media print { @page { margin: 0; } }"}</style>

      <div className="border-b border-rule/70 bg-card/50 px-6 py-2.5 print:hidden">
        <ShellLink
          to={backTo}
          className="inline-flex items-center gap-1.5 rounded-sm text-sm text-graphite/70 transition hover:text-ink hover:no-underline"
        >
          <span aria-hidden="true">←</span> {backLabel}
        </ShellLink>
      </div>

      {/* Thermal roll, 72mm printable width, any height — same rules and
          reasoning as print-preview-shell.tsx. */}
      <div className={`mx-auto p-6 print:mx-0 print:w-[72mm] print:max-w-none print:p-0 ${wide ? "max-w-5xl" : "max-w-2xl"}`}>
        <div className="mb-4 flex justify-end print:hidden">
          <PrintButton label={printLabel} />
        </div>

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
