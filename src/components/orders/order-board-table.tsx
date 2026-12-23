import Link from "next/link";
import type { Order, Customer } from "@prisma/client";
import { formatDate, formatMoney, formatOrderNumber } from "@/lib/format";
import { CELL_LINK, CELL_LINK_TD, DataTable, TableHead, Th, Tr } from "@/components/ui/data-table";
import { OrderStatusForm } from "./order-status-form";
import { DeleteOrderIconButton } from "./delete-order-icon-button";
import { en } from "@/lib/locale";

export type OrderBoardRow = Pick<Order, "id" | "orderNumber" | "customerId" | "deliveryDate" | "balanceAmount" | "status"> & {
  customer: Pick<Customer, "name" | "phonePrimary">;
  _count: { items: number };
};

// S4 Order Board dense table (Step 15). A real <table>, not the
// CSS-grid/card patterns used elsewhere (S2's order history) — the brief
// asks for this to be "a table, not cards" and a scanning surface, which
// a native table serves best.
//
// Every cell except Status is wrapped in its own <Link> to the existing
// order detail route — not the whole <tr>, because the Status cell holds
// a real <form>/<select>, and nesting interactive elements inside an <a>
// is both invalid HTML and would make clicking the dropdown ambiguous
// with navigating the row. This keeps the row fully clickable everywhere
// that matters while the dropdown stays completely independent.
//
// Step 49 — presentation-only polish: bolder header type, a touch more
// row padding and a subtle indigo-tinted hover (still layered so it
// never fights the amber overdue accent), and the order number/customer
// name columns given clearer visual weight. Every column, every Link
// href, the overdue detection (`isOverdue`), and OrderStatusForm's props
// are all unchanged — still exactly the same data, same links, same
// dense one-row-per-order table.
export function OrderBoardTable({
  orders,
  todayStart,
  redirectTo,
}: {
  orders: OrderBoardRow[];
  /** Local midnight today — used only to flag a row overdue, same definition the Overdue tab itself uses. */
  todayStart: Date;
  /** Where the status form redirects back to after a change — the board's own URL (current tab included). */
  redirectTo: string;
}) {
  return (
    <DataTable minWidth="min-w-[820px]">
      <TableHead>
        <Th>{en.orderBoard.columns.orderNo}</Th>
        <Th>{en.orderBoard.columns.customer}</Th>
        <Th>{en.orderBoard.columns.phone}</Th>
        <Th>{en.orderBoard.columns.deliveryDate}</Th>
        <Th align="right">{en.orderBoard.columns.suits}</Th>
        <Th align="right">{en.orderBoard.columns.balance}</Th>
        <Th>{en.orderBoard.columns.status}</Th>
        {/* Step 56 (Issue 4) — icon-only action column; the header
            itself stays visually quiet (no label competing with
            Status right next to it) but keeps a real accessible name. */}
        <Th align="right">
          <span className="sr-only">{en.orderBoard.columns.actions}</span>
        </Th>
      </TableHead>
      <tbody>
          {orders.map((order) => {
            const isOverdue = Boolean(order.deliveryDate && order.deliveryDate < todayStart && order.status !== "DELIVERED");
            const href = `/customers/${order.customerId}/orders/${order.id}`;
            const suitCount = Math.max(1, order._count.items);
            return (
              <Tr key={order.id}>
                {/* Each cell in a row is its own <Link> to the same order
                    (see this file's header for why the whole <tr> can't
                    be one <a>). That left five identical extra tab stops
                    per row — 40+ to cross one screenful — and a screen
                    reader repeating the same destination six times. Only
                    the first cell stays in the tab order; tabIndex={-1}
                    takes the rest out of it without affecting clicking,
                    so every cell is still fully navigable by mouse and
                    touch exactly as before. */}
                <td className={`${CELL_LINK_TD} ${isOverdue ? "border-l-4 border-l-amber" : ""}`}>
                  <Link href={href} className={`${CELL_LINK.app} tabular-nums font-semibold text-ink`}>
                    {formatOrderNumber(order.orderNumber)}
                  </Link>
                </td>
                <td className={CELL_LINK_TD}>
                  <Link href={href} tabIndex={-1} className={`${CELL_LINK.app} font-medium text-graphite`}>
                    {order.customer.name}
                  </Link>
                </td>
                <td className={CELL_LINK_TD}>
                  <Link href={href} tabIndex={-1} className={`${CELL_LINK.app} tabular-nums text-graphite/70`}>
                    {order.customer.phonePrimary}
                  </Link>
                </td>
                <td className={CELL_LINK_TD}>
                  <Link
                    href={href}
                    tabIndex={-1}
                    className={`${CELL_LINK.app} tabular-nums ${isOverdue ? "font-semibold text-amber" : "text-graphite/70"}`}
                  >
                    {order.deliveryDate ? formatDate(order.deliveryDate) : "—"}
                  </Link>
                </td>
                <td className={CELL_LINK_TD}>
                  <Link href={href} tabIndex={-1} className={`${CELL_LINK.app} text-right tabular-nums text-graphite`}>
                    {suitCount}
                  </Link>
                </td>
                <td className={CELL_LINK_TD}>
                  <Link
                    href={href}
                    tabIndex={-1}
                    className={`${CELL_LINK.app} text-right tabular-nums ${Number(order.balanceAmount) > 0 ? "font-medium text-amber" : "text-graphite/40"}`}
                  >
                    {formatMoney(order.balanceAmount)}
                  </Link>
                </td>
                <td className="px-4 py-2.5">
                  <OrderStatusForm
                    customerId={order.customerId}
                    orderId={order.id}
                    status={order.status}
                    redirectTo={redirectTo}
                  />
                </td>
                <td className="py-2.5 pr-4 text-right">
                  <DeleteOrderIconButton
                    customerId={order.customerId}
                    orderId={order.id}
                    orderNumberDisplay={formatOrderNumber(order.orderNumber)}
                  />
                </td>
              </Tr>
            );
          })}
        </tbody>
    </DataTable>
  );
}
