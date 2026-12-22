// Per-shop customer and order code generation.
//
// customerCode ("SD-000001") and orderNumber ("ORD-000045") were both
// generated from the highest value in the whole table, which was right
// while there was one tenant and wrong the moment there are two: a
// shared sequence makes every new shop start at the platform's running
// total, and it tells each shop how much business the others are doing.
//
// Both are now scoped to one shop. Two shops each holding SD-000001 is
// correct and is what the composite unique indexes
// (shopId, customerCode) / (shopId, orderNumber) permit.
//
// The read-then-increment is unchanged in spirit and must still run
// inside the same transaction as the insert that consumes the code.
// Two concurrent creates in the same shop can still collide on the
// unique index; the callers already retry on P2002, which is the
// correct and existing handling.

import type { Prisma } from "@prisma/client";

/** Fixed prefix for order numbers. Unlike customerCode's prefix this is not per shop — the shopId column already separates them, and "ORD-" is what the printed slips and the shop's own vocabulary use. */
const ORDER_PREFIX = "ORD-";

/**
 * Next customerCode for this shop, e.g. "SD-000007".
 *
 * The prefix is read from Shop.codePrefix here rather than passed in, so
 * a caller cannot hand it the wrong shop's prefix and mint a code that
 * looks like it belongs to someone else. Two shops' printed slips are
 * never confusable even at the same sequence number.
 *
 * Counts soft-deleted customers too: a deleted customer's code stays
 * reserved forever, exactly as before multi-tenancy.
 */
export async function generateCustomerCode(tx: Prisma.TransactionClient, shopId: string): Promise<string> {
  const shop = await tx.shop.findUniqueOrThrow({ where: { id: shopId }, select: { codePrefix: true } });
  const codePrefix = `${shop.codePrefix}-`;
  const last = await tx.customer.findFirst({
    where: { shopId, customerCode: { startsWith: codePrefix } },
    orderBy: { customerCode: "desc" },
    select: { customerCode: true },
  });

  return `${codePrefix}${String(nextNumber(last?.customerCode, codePrefix.length)).padStart(6, "0")}`;
}

/** Next orderNumber for this shop, e.g. "ORD-000045". */
export async function generateOrderNumber(tx: Prisma.TransactionClient, shopId: string): Promise<string> {
  const last = await tx.order.findFirst({
    where: { shopId },
    orderBy: { orderNumber: "desc" },
    select: { orderNumber: true },
  });

  return `${ORDER_PREFIX}${String(nextNumber(last?.orderNumber, ORDER_PREFIX.length)).padStart(6, "0")}`;
}

/**
 * Parses the numeric tail of an existing code and returns the next one.
 *
 * Falls back to 1 when there is no previous code, and treats an
 * unparseable tail as 0 rather than NaN — a hand-edited or imported code
 * must not be able to produce "SD-NaN" and poison the sequence.
 */
function nextNumber(lastCode: string | undefined, prefixLength: number): number {
  if (!lastCode) return 1;
  const parsed = parseInt(lastCode.slice(prefixLength), 10);
  return (Number.isFinite(parsed) ? parsed : 0) + 1;
}
