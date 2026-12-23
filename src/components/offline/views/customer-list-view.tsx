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
import { CELL_LINK, CELL_LINK_TD, DataTable, SkeletonRows, TableHead, Th, Tr } from "@/components/ui/data-table";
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
          {/* ShellLink, not Button: offline navigation goes through the
              mirror's own router, which Button's next/link cannot drive.
              The classes mirror Button's `primary` so the two surfaces
              still look identical — the one place the primitive is
              deliberately duplicated rather than used. */}
          <ShellLink
            to="/customers/new"
            className="inline-flex h-9 select-none items-center justify-center gap-2 whitespace-nowrap rounded-sm bg-indigo px-4 text-sm font-medium text-white shadow-sm transition-colors duration-fast ease-out hover:bg-indigo-hover hover:no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
          >
            {en.customersList.addNew}
          </ShellLink>
        </div>

        {loaded && customers.length === 0 ? (
          <div className="mt-6">
            <EmptyState title={en.customersList.emptyTitle} description={en.customersList.emptyDescription} />
          </div>
        ) : (
          <DataTable className="mt-6">
            <TableHead>
              <Th>{en.customersList.columns.code}</Th>
              <Th>{en.customersList.columns.name}</Th>
              <Th>{en.customersList.columns.phone}</Th>
              <Th>{en.customersList.columns.created}</Th>
            </TableHead>
            <tbody>
              {/* Until Dexie answers, this table had a header and no
                  body — indistinguishable from a shop with no customers,
                  which for an offline device is exactly the wrong thing
                  to imply. */}
              {!loaded ? (
                <SkeletonRows columns={4} />
              ) : (
                customers.map((customer) => (
                  <Tr key={customer.id}>
                    <td className={CELL_LINK_TD}>
                      <ShellLink
                        to={`/customers/${customer.id}`}
                        className={`${CELL_LINK.app} w-full text-left font-medium text-indigo`}
                      >
                        {customer.customerCode ?? "Pending sync…"}
                      </ShellLink>
                    </td>
                    <td className={CELL_LINK_TD}>
                      <ShellLink
                        to={`/customers/${customer.id}`}
                        className={`${CELL_LINK.app} w-full text-left font-medium text-graphite hover:no-underline`}
                      >
                        {customer.name}
                      </ShellLink>
                    </td>
                    <td className={CELL_LINK_TD}>
                      <ShellLink
                        to={`/customers/${customer.id}`}
                        className={`${CELL_LINK.app} w-full text-left tabular-nums text-graphite hover:no-underline`}
                      >
                        {customer.phonePrimary}
                      </ShellLink>
                    </td>
                    <td className={CELL_LINK_TD}>
                      <ShellLink
                        to={`/customers/${customer.id}`}
                        className={`${CELL_LINK.app} w-full text-left tabular-nums text-graphite/70 hover:no-underline`}
                      >
                        {formatDate(new Date(customer.createdAt))}
                      </ShellLink>
                    </td>
                  </Tr>
                ))
              )}
            </tbody>
          </DataTable>
        )}
      </PageContainer>
    </main>
  );
}
