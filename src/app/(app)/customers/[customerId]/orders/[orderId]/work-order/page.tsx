import { notFound } from "next/navigation";
import { requireShopId } from "@/lib/tenancy/shop-context";
import { getOrderPrintData } from "@/lib/order-print-data";
import { PrintPreviewShell } from "@/components/print/print-preview-shell";
import { WorkOrderSlips, type WorkOrderSlipData } from "@/components/print/work-order-slips";
import {
  buildWorkOrderStyleBoxes,
  isSuitOrderedForPrint,
  formatWorkOrderDate,
} from "@/lib/work-order-print-content";
import { formatOrderNumber } from "@/lib/format";
import { en } from "@/lib/locale";
import type { Metadata } from "next";

// Page title for the browser tab / history entry (and, on the print
// routes, the browser's own printed page header). The root layout's
// metadata.title template turns this into "Work Order · Sui Dhaga".
export const metadata: Metadata = { title: "Work Order" };

// Karigar Work Order print preview — Urdu/RTL content (Step 22), printed
// on the shop's thermal roll (72mm printable width), one slip per suit.
//
// This route is now only the ONLINE data source: it loads the order graph
// through getOrderPrintData (Prisma) and hands normalized slips to the
// shared WorkOrderSlips component. What goes on a slip
// (work-order-print-content.ts) and how a slip looks
// (components/print/work-order-slips.tsx) are shared with the offline
// view, which previously held a verbatim copy of both — see those files'
// own headers.
//
// No money anywhere on this sheet (never was, still isn't). Order date
// and status stay dropped, matching Step 22's decision (neither appears
// in the authoritative mockup's own print template).
export default async function WorkOrderPage({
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

  const { order, suits } = data;
  const orderHref = `/customers/${order.customer.id}/orders/${order.id}`;

  // Patti and Pancha are order-level only (no per-suit override — see
  // Order.pattiOption's own schema comment), so every suit's boxes read
  // the same two values.
  const orderLevel = { pattiOption: order.pattiOption, panchaOption: order.panchaOption };

  const slips: WorkOrderSlipData[] = suits.filter(isSuitOrderedForPrint).map((suit) => ({
    key: suit.position,
    orderNumberText: formatOrderNumber(order.orderNumber),
    snapshot: suit.snapshot,
    measurementMode: suit.measurementMode,
    coatGarmentSelection: suit.coatGarmentSelection,
    styleBoxes: buildWorkOrderStyleBoxes(suit, orderLevel),
  }));

  return (
    <PrintPreviewShell
      headerTitle={en.print.workOrder.pageTitle}
      backHref={orderHref}
      backLabel={en.print.backToOrder}
      printLabel={en.print.workOrder.printButton}
      wide
    >
      <WorkOrderSlips
        slips={slips}
        deliveryDateText={order.deliveryDate ? formatWorkOrderDate(order.deliveryDate) : "—"}
        customerName={order.customer.name}
      />
    </PrintPreviewShell>
  );
}
