import Link from "next/link";
import { requireShopId } from "@/lib/tenancy/shop-context";
import { prisma } from "@/lib/prisma";
import { formatDate } from "@/lib/format";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { EmptyState } from "@/components/ui/empty-state";
import { CELL_LINK, CELL_LINK_TD, DataTable, TableHead, Th, Tr } from "@/components/ui/data-table";
import { en } from "@/lib/locale";
import type { Metadata } from "next";
import { Button } from "@/components/ui/button";

// Page title for the browser tab / history entry (and, on the print
// routes, the browser's own printed page header). The root layout's
// metadata.title template turns this into "Customer List · Sui Dhaga".
export const metadata: Metadata = { title: "Customer List" };

// Legacy internal customer list (Step 3), kept alongside the real S1
// search screen (Step 11) rather than removed — Step 20 restyled it onto
// the Step 10 design system. Data loading, the soft-delete filter, and
// navigation are byte-for-byte unchanged. customerCode is shown here
// deliberately: this list is internal/legacy, not one of the S1-S6
// screens the "never show customerCode" rule applies to.
//
// Step 50 — brought current with the Order Board's own table language
// (bolder uppercase header, indigo-tinted row hover, shadow-sm on the
// table card) instead of the slightly plainer Step 20 styling, so this
// legacy screen doesn't visually stand out as older than the rest of
// the app. Same query, same columns, same "Add New Customer" link,
// same EmptyState.
export default async function CustomersPage() {
  const shopId = await requireShopId();

  // Soft-deleted customers (deletedAt set) are excluded — they must never
  // appear in the active list. Scoped to this shop: the customer list is
  // the single most sensitive thing a tenant owns.
  const customers = await prisma.customer.findMany({
    where: { shopId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      customerCode: true,
      name: true,
      phonePrimary: true,
      createdAt: true,
    },
  });

  return (
    <main className="min-h-screen bg-paper">
      <PageHeader title={en.customersList.heading} />

      <PageContainer size="lg">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.customersList.heading}</h1>
          <Button href="/customers/new" variant="primary">
            {en.customersList.addNew}
          </Button>
        </div>

        {customers.length === 0 ? (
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
                {customers.map((customer) => {
                  const href = `/customers/${customer.id}`;
                  return (
                    // The row already had the indigo-tinted hover every
                    // other table in the app uses to say "this row is
                    // clickable", but only the Customer ID cell actually
                    // navigated — clicking the name or the phone number,
                    // which is what you'd reach for, did nothing. Each
                    // cell is now its own <Link> to the same profile, the
                    // identical per-cell pattern order-board-table.tsx
                    // and the Customer Profile's own order history
                    // already use, with only the first cell in the tab
                    // order (see those files for the full reasoning).
                    // Same destination, same query, same four columns.
                    <Tr key={customer.id}>
                      <td className={CELL_LINK_TD}>
                        <Link href={href} className={`${CELL_LINK.app} font-medium text-indigo`}>
                          {customer.customerCode}
                        </Link>
                      </td>
                      <td className={CELL_LINK_TD}>
                        <Link href={href} tabIndex={-1} className={`${CELL_LINK.app} font-medium text-graphite`}>
                          {customer.name}
                        </Link>
                      </td>
                      <td className={CELL_LINK_TD}>
                        <Link href={href} tabIndex={-1} className={`${CELL_LINK.app} tabular-nums text-graphite`}>
                          {customer.phonePrimary}
                        </Link>
                      </td>
                      <td className={CELL_LINK_TD}>
                        <Link href={href} tabIndex={-1} className={`${CELL_LINK.app} tabular-nums text-graphite/70`}>
                          {formatDate(customer.createdAt)}
                        </Link>
                      </td>
                    </Tr>
                  );
                })}
            </tbody>
          </DataTable>
        )}
      </PageContainer>
    </main>
  );
}
