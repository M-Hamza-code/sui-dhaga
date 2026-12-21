import { PageHeader } from "@/components/page-header";
import { PrintableFrame } from "@/components/print/printable-frame";

// Shared wrapper for both ONLINE print-preview routes (Step 16, Receipt
// and Work Order). Its only job now is this path's own chrome — the Step
// 10 shared PageHeader, whose back link doubles as the required "Back"
// control. Everything printable (the page box, the thermal-roll sizing,
// the @page rule, the Print button) lives in PrintableFrame, shared with
// the offline shell so a print-layout fix lands on both paths at once.
export function PrintPreviewShell({
  headerTitle,
  backHref,
  backLabel,
  printLabel,
  actions,
  wide = false,
  children,
}: {
  headerTitle: string;
  backHref: string;
  backLabel: string;
  printLabel: string;
  /** Extra controls beside the Print button — see PrintableFrame. */
  actions?: React.ReactNode;
  /** See PrintableFrame — opt-in wider on-screen preview for the Work Order; print output is identical either way. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <PrintableFrame
      printLabel={printLabel}
      actions={actions}
      wide={wide}
      chrome={
        <div className="print:hidden">
          <PageHeader title={headerTitle} backHref={backHref} backLabel={backLabel} />
        </div>
      }
    >
      {children}
    </PrintableFrame>
  );
}
