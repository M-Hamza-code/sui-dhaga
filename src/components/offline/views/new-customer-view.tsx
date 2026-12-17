"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of
// src/app/(app)/customers/new/page.tsx. That page is already a thin
// Server Component wrapper around NewCustomerForm (itself already fully
// local-first since Phase 5 — writes to Dexie + the sync queue, never
// touches the createCustomer Server Action directly); this view reuses
// NewCustomerForm completely unchanged, with no props at all, exactly
// like the online page does.
import { PageContainer } from "@/components/ui/page-container";
import { NewCustomerForm } from "@/components/customers/new-customer-form";
import { ShellHeader } from "@/components/offline/shell-header";
import { en } from "@/lib/locale";

export function NewCustomerView() {
  return (
    <main className="min-h-screen bg-paper">
      <ShellHeader backTo="/dashboard" backLabel="Back to search" />
      <PageContainer size="sm">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.customerForm.newHeading}</h1>
        <NewCustomerForm />
      </PageContainer>
    </main>
  );
}
