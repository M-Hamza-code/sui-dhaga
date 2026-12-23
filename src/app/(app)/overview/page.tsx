import Link from "next/link";
import { Prisma } from "@prisma/client";
import { FilePlus2, Search, UserPlus } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { requireShopId } from "@/lib/tenancy/shop-context";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { SectionCard } from "@/components/ui/section-card";
import { StatCard } from "@/components/ui/stat-card";
import { WorkList } from "@/components/dashboard/work-list";
import { WeekAhead, type DayLoad } from "@/components/dashboard/week-ahead";
import { formatDate, formatMoney } from "@/lib/format";
import { getTodayRange } from "@/lib/date-range";
import { en } from "@/lib/locale";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Dashboard" };

// The shop's home screen — a worklist, not a feed.
//
// This page used to end in two lists: the eight newest orders and the
// six newest customers. Both were true and neither was work. "Who was
// added recently" is not a question a counter asks, and a mixed list of
// recent orders cannot be acted on because the orders in it are at
// every stage at once. The owner opening this screen in the morning has
// exactly three questions, and now gets each one as its own list of
// real orders with a name and a phone number against it:
//
//   1. What has to go out today?
//   2. What is already late?           ← the one that loses customers
//   3. What is finished and still on the rack, unpaid?
//
// Then the business read: what came in today, what is owed, and the
// shape of the week so a spike on Thursday is visible on Monday.
//
// Every query here is scoped to one shop. A dashboard that silently
// aggregated across tenants would be the most visible possible leak:
// another shop's revenue on this shop's home screen.

/** How many rows each worklist shows before deferring to the Order Board. */
const LIST_LIMIT = 6;

// `satisfies`, not `as const`: a readonly literal is awkward for
// Prisma's select types to narrow through, and this keeps the object
// checked against the real OrderSelect while still inferring the exact
// row shape at each call site.
const ORDER_FIELDS = {
  id: true,
  orderNumber: true,
  customerId: true,
  status: true,
  deliveryDate: true,
  balanceAmount: true,
  customer: { select: { name: true, phonePrimary: true } },
} satisfies Prisma.OrderSelect;

export default async function OverviewPage() {
  const session = await getSession();
  if (!session) {
    return null;
  }
  const shopId = await requireShopId();

  const { start: todayStart, end: todayEnd } = getTodayRange();
  // The week-ahead window starts tomorrow and runs six more days, so
  // "today" is counted once — on the Due Today card — and never also
  // inside the forecast.
  const weekEnd = new Date(todayStart);
  weekEnd.setDate(weekEnd.getDate() + 7);

  const [
    takenToday,
    dueToday,
    overdue,
    readyForCollection,
    outstandingResult,
    weekOrders,
    overdueCount,
    readyCount,
    shopSettings,
  ] = await Promise.all([
    // What came in today. This replaces the old "recent orders" feed and
    // does its one genuinely useful job — finding the order you just
    // saved — while also answering "how did today go".
    prisma.order.findMany({
      where: { shopId, createdAt: { gte: todayStart, lt: todayEnd } },
      orderBy: { createdAt: "desc" },
      select: { ...ORDER_FIELDS, totalAmount: true, advanceAmount: true },
    }),
    prisma.order.findMany({
      where: { shopId, deliveryDate: { gte: todayStart, lt: todayEnd }, status: { not: "DELIVERED" } },
      orderBy: { orderNumber: "asc" },
      take: LIST_LIMIT,
      select: ORDER_FIELDS,
    }),
    prisma.order.findMany({
      where: { shopId, deliveryDate: { lt: todayStart }, status: { not: "DELIVERED" } },
      // Worst first: the order that has been late longest is the one
      // the shop is most at risk of losing a customer over.
      orderBy: { deliveryDate: "asc" },
      take: LIST_LIMIT,
      select: ORDER_FIELDS,
    }),
    // Finished and waiting to be handed over. Every row here is both
    // rack space and, usually, an unpaid balance.
    prisma.order.findMany({
      where: { shopId, status: "READY" },
      orderBy: { deliveryDate: "asc" },
      take: LIST_LIMIT,
      select: ORDER_FIELDS,
    }),
    prisma.order.aggregate({
      where: { shopId, balanceAmount: { gt: 0 }, status: { not: "DELIVERED" } },
      _sum: { balanceAmount: true },
    }),
    // Only the delivery dates are needed to draw the week; fetching
    // whole orders to count them would be wasteful.
    prisma.order.findMany({
      where: {
        shopId,
        deliveryDate: { gte: todayStart, lt: weekEnd },
        status: { not: "DELIVERED" },
      },
      select: { deliveryDate: true },
    }),
    prisma.order.count({ where: { shopId, deliveryDate: { lt: todayStart }, status: { not: "DELIVERED" } } }),
    prisma.order.count({ where: { shopId, status: "READY" } }),
    prisma.shopSettings.findUnique({ where: { shopId } }),
  ]);

  const dueTodayCount = dueToday.length;
  const outstandingTotal = Number(outstandingResult._sum.balanceAmount ?? 0);
  const bookedToday = takenToday.reduce((sum, order) => sum + Number(order.totalAmount), 0);
  const advancesToday = takenToday.reduce((sum, order) => sum + Number(order.advanceAmount), 0);

  // One bucket per day, including the empty ones — a forecast that skips
  // the quiet days misrepresents the shape of the week.
  const week: DayLoad[] = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(todayStart);
    date.setDate(date.getDate() + offset);
    const next = new Date(date);
    next.setDate(next.getDate() + 1);
    return {
      date,
      count: weekOrders.filter((o) => o.deliveryDate && o.deliveryDate >= date && o.deliveryDate < next).length,
    };
  });

  const shopName = shopSettings?.name || en.app.name;
  // Surfaced here because Settings is the one screen a shop has no
  // reason to open on its own — without this the gap is discovered when
  // a customer is handed a receipt with no phone number on it.
  const needsShopDetails = !shopSettings?.name?.trim() || !shopSettings?.phone?.trim();

  return (
    <main className="min-h-screen bg-paper">
      <PageHeader title={en.dashboard.heading} />

      <PageContainer size="xl">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-graphite">
            {en.dashboard.welcomeTemplate.replace("{shop}", shopName)}
          </h1>
          <span className="tabular-nums text-sm text-graphite/50">{formatDate(new Date())}</span>
        </div>

        {needsShopDetails && (
          // A prompt, not an alarm. A left accent carries the same
          // meaning as a filled amber banner at a fraction of the volume.
          <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-l-2 border-amber bg-amber/[0.07] py-2.5 pl-4 pr-3">
            <p className="text-sm text-graphite/80">{en.dashboard.setupNeeded}</p>
            <Button href="/settings?view=profile" variant="secondary" size="sm">
              {en.dashboard.setupNeededAction}
            </Button>
          </div>
        )}

        {/* The day in four numbers. Each is about TODAY or about money
            owed right now — nothing here is an all-time total, because a
            lifetime order count tells a shop nothing it can act on. */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard
            label="Taken today"
            value={takenToday.length}
            footnote={takenToday.length > 0 ? `${formatMoney(bookedToday)} booked` : undefined}
          />
          <StatCard label={en.search.dueToday} value={dueTodayCount} href="/orders?tab=due-today" />
          <StatCard
            label={en.search.overdue}
            value={overdueCount}
            tone={overdueCount > 0 ? "attention" : "neutral"}
            href="/orders?tab=overdue"
          />
          <StatCard
            label={en.search.outstanding}
            value={formatMoney(outstandingTotal)}
            tone={outstandingTotal > 0 ? "attention" : "neutral"}
            href="/orders?tab=outstanding"
          />
        </div>

        {/* Taking an order IS the job, so it leads. Adding a customer
            without an order is a real but secondary case, and searching
            is navigation rather than an action.
            Each carries its own icon: three text-only buttons in a row
            all read as one undifferentiated block, and the shape of a
            glyph is recognised faster than a label is read by someone
            who makes this same choice forty times a day. */}
        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <Button href="/customers/new/order" variant="primary">
            <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            {en.search.newCustomer.replace(/^\+\s*/, "")}
          </Button>
          <Button href="/customers/new" variant="secondary">
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {en.search.newCustomerOnly}
          </Button>
          <Button href="/dashboard" variant="ghost">
            <Search className="h-4 w-4" aria-hidden="true" />
            {en.dashboard.quickActionSearch}
          </Button>
        </div>

        {/* The two act-now lists, side by side and equally weighted:
            one is the day's promise, the other is the day's debt. */}
        {/* items-start, not the default stretch: a card with two rows
            in it should be two rows tall, not padded out to match
            whatever is beside it. */}
        <div className="mt-6 grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <SectionCard
            title="Due today"
            action={
              dueTodayCount > 0 ? (
                <Link href="/orders?tab=due-today" className="text-xs font-medium text-indigo hover:underline">
                  Open board
                </Link>
              ) : undefined
            }
          >
            <WorkList orders={dueToday} emptyMessage="Nothing promised for today." />
          </SectionCard>

          <SectionCard
            title={`Overdue${overdueCount > 0 ? ` · ${overdueCount}` : ""}`}
            action={
              overdueCount > LIST_LIMIT ? (
                <Link href="/orders?tab=overdue" className="text-xs font-medium text-indigo hover:underline">
                  See all {overdueCount}
                </Link>
              ) : undefined
            }
          >
            <WorkList orders={overdue} emptyMessage="Nothing is late." showDate datePast />
          </SectionCard>
        </div>

        <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_300px]">
          <SectionCard
            title="Ready for collection"
            action={
              readyCount > LIST_LIMIT ? (
                <Link href="/orders?tab=ready" className="text-xs font-medium text-indigo hover:underline">
                  See all {readyCount}
                </Link>
              ) : undefined
            }
          >
            <WorkList orders={readyForCollection} emptyMessage="Nothing waiting to be picked up." />
          </SectionCard>

          <SectionCard title="Next seven days">
            <WeekAhead days={week} />
          </SectionCard>
        </div>

        {/* Today's intake, last: it is the end-of-day read, not the
            morning one, and it doubles as "where is the order I just
            saved" — the one job the old Recent Orders feed actually did. */}
        {takenToday.length > 0 && (
          <div className="mt-5">
            <SectionCard
              title="Taken today"
              action={
                <span className="text-xs tabular-nums text-graphite/55">
                  {formatMoney(bookedToday)} booked · {formatMoney(advancesToday)} advance
                </span>
              }
            >
              <WorkList orders={takenToday.slice(0, LIST_LIMIT)} emptyMessage="" showDate />
            </SectionCard>
          </div>
        )}
      </PageContainer>
    </main>
  );
}
