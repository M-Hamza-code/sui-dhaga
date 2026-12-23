import Link from "next/link";
import { Phone } from "lucide-react";
import { formatDate, formatMoney, formatOrderNumber } from "@/lib/format";
import { StatusBadge } from "@/components/ui/status-badge";
import type { OrderStatus } from "@prisma/client";

// A list of orders the shop has to DO something about.
//
// The dashboard used to carry two feeds — the eight newest orders and
// the six newest customers — which answered "what happened recently".
// Nobody works from that. A counter asks three questions when it opens:
// what goes out today, what is already late, and what is finished and
// still sitting on the rack. Each of those is a list of real orders with
// a name and a phone number against it, which is what this renders.
//
// The phone number is a `tel:` link, not text. The action attached to
// every row on this screen is "ring this person" — about a collection,
// a delay, or a balance — and making that a tap instead of a
// transcription is the single most useful thing the dashboard can do.

export interface WorkListOrder {
  id: string;
  orderNumber: string;
  customerId: string;
  status: OrderStatus;
  deliveryDate: Date | null;
  balanceAmount: unknown;
  customer: { name: string; phonePrimary: string };
}

export function WorkList({
  orders,
  /** Shown when the list is empty — phrased as the good news it usually is. */
  emptyMessage,
  /** Render each row's date, for lists where "when" is the point (overdue, the week ahead). */
  showDate = false,
  /** Dates in this list are in the past, so they are read as a warning. */
  datePast = false,
}: {
  orders: WorkListOrder[];
  emptyMessage: string;
  showDate?: boolean;
  datePast?: boolean;
}) {
  if (orders.length === 0) {
    return <p className="py-1 text-sm text-graphite/45">{emptyMessage}</p>;
  }

  return (
    <ul className="-my-1 divide-y divide-rule/60">
      {orders.map((order) => {
        const balance = Number(order.balanceAmount);
        return (
          <li key={order.id} className="flex items-center gap-3 py-2">
            <Link
              href={`/customers/${order.customerId}/orders/${order.id}`}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-sm py-0.5 transition-colors duration-fast ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo"
            >
              <span className="w-10 flex-none tabular-nums text-sm font-semibold text-graphite/70">
                <span aria-hidden="true" className="text-graphite/35">#</span>
                {formatOrderNumber(order.orderNumber)}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm text-graphite">{order.customer.name}</span>

              {/* The date is the first thing to go when the row gets
                  tight. These lists sit two to a row on a laptop, and
                  the customer's NAME is what the person at the counter
                  is looking for — a truncated name with a full date
                  beside it has the priority exactly backwards. */}
              {showDate && (
                <span
                  className={`hidden flex-none whitespace-nowrap text-xs tabular-nums xl:inline ${
                    datePast ? "font-medium text-amber" : "text-graphite/55"
                  }`}
                >
                  {order.deliveryDate ? formatDate(order.deliveryDate) : "—"}
                </span>
              )}

              {/* A zero balance is good news and recedes; money still
                  owed is the thing to mention on the phone call. */}
              <span
                className={`w-[5.5rem] flex-none text-right text-sm tabular-nums ${
                  balance > 0 ? "font-medium text-amber" : "text-graphite/35"
                }`}
              >
                {balance > 0 ? formatMoney(order.balanceAmount as number) : "Paid"}
              </span>

              <span className="hidden flex-none sm:inline">
                <StatusBadge status={order.status} />
              </span>
            </Link>

            {/* Outside the order link, not inside it: an anchor cannot
                contain another anchor, and these are genuinely two
                different actions — open the order, or ring the customer. */}
            <a
              href={`tel:${order.customer.phonePrimary}`}
              title={`Call ${order.customer.name} — ${order.customer.phonePrimary}`}
              aria-label={`Call ${order.customer.name} on ${order.customer.phonePrimary}`}
              className="flex-none rounded-sm p-1.5 text-graphite/55 transition-colors duration-fast ease-out hover:bg-indigo/10 hover:text-indigo focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}
