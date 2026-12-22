import { prisma } from "@/lib/prisma";
import { requireShopId } from "@/lib/tenancy/shop-context";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { OrderForm } from "@/components/orders/order-form";
import { parseDefaultPrices, parseDefaultGarmentPrices } from "@/lib/shop-settings";
import { en } from "@/lib/locale";
import type { Metadata } from "next";

// Page title for the browser tab / history entry (and, on the print
// routes, the browser's own printed page header). The root layout's
// metadata.title template turns this into "New Customer & Order · Sui Dhaga".
export const metadata: Metadata = { title: "New Customer & Order" };

// Step 25 — the authoritative fast flow: Dashboard "New customer" opens
// this page directly (no separate /customers/new detour first). Reuses
// OrderForm's existing mode="new" support (no second order-form
// component) and the same DesignOption/ShopSettings loading
// orders/new/page.tsx already does for an existing customer — there is
// simply no customer to fetch here yet, since one doesn't exist.
//
// /customers/new (Step 3) is unchanged and still reachable as a manual,
// order-less customer-creation path — this route does not replace it.
export default async function NewCustomerOrderPage({
  searchParams,
}: {
  searchParams: { error?: string };
}) {
  // Multi-tenancy — scoped to the session's shop; design options and
  // settings are per shop, and a customer must belong to this one.
  const shopId = await requireShopId();

  const [pocketOptions, pattiOptions, panchaOptions, shopSettings] = await Promise.all([
    prisma.designOption.findMany({
      where: { shopId, category: "POCKET", isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.designOption.findMany({
      where: { shopId, category: "PATTI", isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.designOption.findMany({
      where: { shopId, category: "PANCHA", isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.shopSettings.findUnique({ where: { shopId } }),
  ]);

  const error = searchParams?.error;

  return (
    <main className="min-h-screen bg-paper">
      <PageHeader title={en.orderForm.newCustomerHeading} backHref="/dashboard" backLabel={en.nav.search} />

      <PageContainer size="lg">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.orderForm.newCustomerHeading}</h1>

        <OrderForm
          mode="new"
          measurement={null}
          pocketOptions={pocketOptions}
          pattiOptions={pattiOptions}
          panchaOptions={panchaOptions}
          error={error}
          defaultAdvancePercent={shopSettings?.defaultAdvancePercent?.toString() ?? null}
          defaultPrices={parseDefaultPrices(shopSettings?.defaultPrices)}
          defaultGarmentPrices={parseDefaultGarmentPrices(shopSettings?.defaultPrices)}
        />
      </PageContainer>
    </main>
  );
}
