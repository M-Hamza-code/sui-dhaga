"use client";

// Offline equivalent of the actual legacy customer list,
// src/app/(app)/customers/page.tsx — deletedAt null, createdAt desc,
// id/customerCode/name/phonePrimary/createdAt, no search. Distinct from
// the real online /dashboard (S1 Search/Home, see search-home-view.tsx) —
// this file previously served AS the dashboard's idle list by mistake
// (name-asc, no Created column), which was the other half of the
// "/dashboard shows the wrong screen" regression fixed alongside this.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { EmptyState } from "@/components/ui/empty-state";
import { ShellLink } from "@/components/offline/shell-link";
import { formatDate } from "@/lib/format";
import { readAllCustomersLegacyLocally, type LocalCustomerListRow } from "@/lib/offline/read-adapters";
import { en } from "@/lib/locale";

export function CustomerListView() {
  const [customers, setCustomers] = useState<LocalCustomerListRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    readAllCustomersLegacyLocally().then((result) => {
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
                  <th className="px-4 py-2.5">{en.customersList.columns.created}</th>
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
                    <td className="p-0">
                      <ShellLink
                        to={`/customers/${customer.id}`}
                        className="block w-full px-4 py-3 text-left tabular-nums text-graphite/70 hover:no-underline"
                      >
                        {formatDate(new Date(customer.createdAt))}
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
