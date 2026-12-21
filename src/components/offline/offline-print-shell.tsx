"use client";

// Offline printing — the offline shell's own chrome for the three offline
// print views (Print Preview, Work Order, Receipt).
//
// Still not a reuse of PrintPreviewShell: that shell's back control is a
// PageHeader -> next/link <Link>, which would trigger a real browser
// navigation every time — exactly what the offline shell's own router
// pattern (ShellLink's pushState, matchShellRoute) exists to avoid; see
// that file's own comment. But the *printable* half is no longer copied
// from it: both shells now render the shared PrintableFrame, so the
// printed output of an offline Work Order is the same by construction
// rather than by two files happening to agree.
import { ShellLink } from "@/components/offline/shell-link";
import { PrintableFrame } from "@/components/print/printable-frame";

export function OfflinePrintShell({
  backTo,
  backLabel,
  printLabel,
  actions,
  wide = false,
  children,
}: {
  backTo: string;
  backLabel: string;
  printLabel: string;
  /** Extra controls beside the Print button — see PrintableFrame. */
  actions?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <PrintableFrame
      printLabel={printLabel}
      actions={actions}
      wide={wide}
      chrome={
        <div className="border-b border-rule/70 bg-card/50 px-6 py-2.5 print:hidden">
          <ShellLink
            to={backTo}
            className="inline-flex items-center gap-1.5 rounded-sm text-sm text-graphite/70 transition hover:text-ink hover:no-underline"
          >
            <span aria-hidden="true">←</span> {backLabel}
          </ShellLink>
        </div>
      }
    >
      {children}
    </PrintableFrame>
  );
}
