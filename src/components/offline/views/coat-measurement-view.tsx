"use client";

// Coat-mode sibling of measurement-view.tsx — see that file's own
// comment for the full reasoning (identical pattern, CoatMeasurementForm
// instead of MeasurementForm).
import { PageContainer } from "@/components/ui/page-container";
import { CoatMeasurementForm } from "@/components/measurement/coat-measurement-form";
import { ShellHeader } from "@/components/offline/shell-header";
import { en } from "@/lib/locale";

export function CoatMeasurementView({ customerId }: { customerId: string }) {
  return (
    <main className="min-h-screen bg-paper">
      <ShellHeader backTo={`/customers/${customerId}`} backLabel="Back to profile" />
      <PageContainer size="lg">
        <h1 className="text-2xl font-semibold capitalize tracking-tight text-graphite">{en.profile.addCoatMeasurement}</h1>
        <CoatMeasurementForm customerId={customerId} measurement={null} customerExists={false} />
      </PageContainer>
    </main>
  );
}
