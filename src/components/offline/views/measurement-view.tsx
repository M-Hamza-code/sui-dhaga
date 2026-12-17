"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of
// src/app/(app)/customers/[customerId]/measurement/edit/page.tsx.
// MeasurementForm's own mount effect (Phase 6) already prefers a local
// Dexie measurement row over whatever prop it's handed, and already
// treats a missing server customer as fine as long as a local one
// exists — passing measurement={null}/customerExists={false} here is
// exactly the input the online page already passes for a customer
// created offline and not yet synced, a case already handled correctly.
import { PageContainer } from "@/components/ui/page-container";
import { MeasurementForm } from "@/components/measurement/measurement-form";
import { ShellHeader } from "@/components/offline/shell-header";
import { en } from "@/lib/locale";

export function MeasurementView({ customerId }: { customerId: string }) {
  return (
    <main className="min-h-screen bg-paper">
      <ShellHeader backTo={`/customers/${customerId}`} backLabel="Back to profile" />
      <PageContainer size="lg">
        <h1 className="text-2xl font-semibold capitalize tracking-tight text-graphite">{en.profile.addMeasurement}</h1>
        <MeasurementForm customerId={customerId} measurement={null} customerExists={false} />
      </PageContainer>
    </main>
  );
}
