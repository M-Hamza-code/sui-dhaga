"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of the idle
// (no-query) customer list src/app/(app)/dashboard/page.tsx shows,
// reusing readAllCustomersLocally() (Phase 2, read-adapters.ts) — the
// same local-first query that page has no Postgres equivalent for
// online either way. Search itself is not reproduced here (typing a
// query needs network-aware debouncing/UI this phase doesn't add) — the
// full, unfiltered list is still enough to find and open any customer.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { EmptyState } from "@/components/ui/empty-state";
import { ShellLink } from "@/components/offline/shell-link";
import { readAllCustomersLocally } from "@/lib/offline/read-adapters";
import type { CustomerSearchResult } from "@/lib/customer-search";
import { en } from "@/lib/locale";

export function CustomerListView() {
  const [customers, setCustomers] = useState<CustomerSearchResult[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    readAllCustomersLocally().then((result) => {
      if (cancelled) return;
      setCustomers(result);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="min-h-screen bg-paper">
      <PageContainer size="lg">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.customersList.heading}</h1>
          <ShellLink
            to="/customers/new"
            className="rounded-sm bg-indigo px-4 py-2 text-sm text-white transition hover:bg-indigo-hover hover:no-underline"
          >
            {en.customersList.addNew}
          </ShellLink>
        </div>

        {loaded && customers.length === 0 ? (
          <div className="mt-6">
            <EmptyState title={en.customersList.emptyTitle} description={en.customersList.emptyDescription} />
          </div>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-sm border border-rule bg-card shadow-sm">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-rule bg-paper text-left text-xs font-semibold uppercase tracking-wide text-graphite/60">
                  <th className="px-4 py-2.5">{en.customersList.columns.code}</th>
                  <th className="px-4 py-2.5">{en.customersList.columns.name}</th>
                  <th className="px-4 py-2.5">{en.customersList.columns.phone}</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((customer) => (
                  <tr key={customer.id} className="border-b border-rule/60 transition last:border-b-0 hover:bg-indigo/5">
                    <td className="p-0">
                      <ShellLink
                        to={`/customers/${customer.id}`}
                        className="block w-full px-4 py-3 text-left font-medium text-indigo hover:underline"
                      >
                        {customer.customerCode ?? "Pending sync…"}
                      </ShellLink>
                    </td>
                    <td className="p-0">
                      <ShellLink to={`/customers/${customer.id}`} className="block w-full px-4 py-3 text-left font-medium text-graphite hover:no-underline">
                        {customer.name}
                      </ShellLink>
                    </td>
                    <td className="p-0">
                      <ShellLink
                        to={`/customers/${customer.id}`}
                        className="block w-full px-4 py-3 text-left tabular-nums text-graphite hover:no-underline"
                      >
                        {customer.phonePrimary}
                      </ShellLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageContainer>
    </main>
  );
}
