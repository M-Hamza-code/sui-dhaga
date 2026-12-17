"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of
// src/app/(app)/customers/[customerId]/edit/page.tsx. The online page's
// only job is reading Postgres for a starting value and handing it to
// EditCustomerForm, which then prefers its own local Dexie read anyway
// ("local storage is the source of truth" — see that component's own
// comment). Offline there is no Postgres to read at all, so
// `serverCustomer` is simply passed as null — EXACTLY the same value
// the online page already passes for a customer created offline and not
// yet synced (no Postgres row yet) — a case EditCustomerForm already
// handles correctly without any change.
import { PageContainer } from "@/components/ui/page-container";
import { EditCustomerForm } from "@/components/customers/edit-customer-form";
import { ShellHeader } from "@/components/offline/shell-header";
import { en } from "@/lib/locale";

export function EditCustomerView({ customerId }: { customerId: string }) {
  return (
    <main className="min-h-screen bg-paper">
      <ShellHeader backTo={`/customers/${customerId}`} backLabel="Back to profile" />
      <PageContainer size="sm">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.customerForm.editHeading}</h1>
        <EditCustomerForm customerId={customerId} serverCustomer={null} />
      </PageContainer>
    </main>
  );
}
