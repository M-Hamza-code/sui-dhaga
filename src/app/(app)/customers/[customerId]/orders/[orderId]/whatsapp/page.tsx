import { notFound } from "next/navigation";
import { requireShopId } from "@/lib/tenancy/shop-context";
import { getOrderPrintData } from "@/lib/order-print-data";
import { resolveWhatsAppPhone } from "@/lib/phone";
import { getDefaultWhatsAppTemplate } from "@/lib/whatsapp";
import { WhatsAppComposer } from "@/components/whatsapp/whatsapp-composer";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDate, formatMoney, formatOrderNumber } from "@/lib/format";
import { en } from "@/lib/locale";
import type { Metadata } from "next";

// Page title for the browser tab / history entry (and, on the print
// routes, the browser's own printed page header). The root layout's
// metadata.title template turns this into "WhatsApp · Sui Dhaga".
export const metadata: Metadata = { title: "WhatsApp" };

// WhatsApp message preview/selection (Step 17). Reuses getOrderPrintData
// (Step 16) for the exact same cross-customer safety check, soft-deleted-
// customer behaviour, and ShopSettings lookup the receipt/work-order
// pages already use — a fourth near-identical loader was not worth
// writing. Order money/date fields are formatted here, server-side, with
// the existing formatMoney()/formatDate()/formatOrderNumber() helpers —
// never re-implemented — before being handed to the client composer as
// plain strings.
export default async function WhatsAppPage({
  params,
}: {
  params: { customerId: string; orderId: string };
}) {
  // Multi-tenancy — this page only ever resolves records belonging
  // to the session's own shop; an id from another tenant simply is
  // not found, which is the same 404 path a bad id already took.
  const shopId = await requireShopId();

  const data = await getOrderPrintData(shopId, params.customerId, params.orderId);
  if (!data) {
    notFound();
  }

  const { order, shopSettings } = data;
  const customer = order.customer;
  const orderHref = `/customers/${customer.id}/orders/${order.id}`;
  const phone = resolveWhatsAppPhone(customer);

  return (
    <main className="min-h-screen bg-paper">
      <PageHeader title={en.whatsapp.pageTitle} backHref={orderHref} backLabel={en.print.backToOrder} />

      <PageContainer size="md">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.whatsapp.pageTitle}</h1>
        <p className="mt-1 text-sm text-graphite/60">
          {customer.name} · {formatOrderNumber(order.orderNumber)}
        </p>

        <div className="mt-6">
          {!phone ? (
            // Honest unavailable state (Part 4) — no button, no broken
            // link. phonePrimary is required at the schema level, but a
            // stored value like "021-1234567" (a landline, or anything
            // that doesn't normalize to a 10-digit mobile number) still
            // must not produce a fake/invalid wa.me link.
            <EmptyState title={en.whatsapp.unavailableTitle} description={en.whatsapp.unavailableHint} />
          ) : (
            <WhatsAppComposer
              phone={phone}
              defaultTemplate={getDefaultWhatsAppTemplate(order.status, order.deliveryDate)}
              data={{
                customerName: customer.name,
                shopName: shopSettings?.name || en.app.name,
                shopAddress: shopSettings?.address || null,
                shopPhone: shopSettings?.phone || null,
                orderNumberDisplay: formatOrderNumber(order.orderNumber),
                orderDateFormatted: formatDate(order.orderDate),
                deliveryDateFormatted: order.deliveryDate ? formatDate(order.deliveryDate) : null,
                totalFormatted: formatMoney(order.totalAmount),
                advanceFormatted: formatMoney(order.advanceAmount),
                balanceFormatted: formatMoney(order.balanceAmount),
                balanceIsZero: Number(order.balanceAmount) === 0,
              }}
            />
          )}
        </div>
      </PageContainer>
    </main>
  );
}
