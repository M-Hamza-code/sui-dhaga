// Authorization for the Stitch Hub platform console.
//
// Stitch Hub is the platform; Sui Dhaga is a shop on it. Everything
// under /platform operates ACROSS shops, which is the exact opposite of
// what every other guard in this codebase enforces — so it gets its own
// check rather than being bolted onto requireShopId(), whose entire job
// is to refuse unscoped work.
//
// The role is the authority, not the absence of a shop. A session with
// shopId null but role ADMIN is not a platform operator — it is a
// broken session, and must be refused rather than quietly promoted.
// That is why this re-reads the user's role from the database instead
// of inferring it from the token's null shopId: the token says which
// shop you are in, the database says what you are.

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession, requireSession } from "@/lib/auth";
import type { SessionPayload } from "@/lib/session";

/** True only for a PLATFORM_ADMIN that genuinely belongs to no shop — both halves, never one. */
async function isPlatformAdmin(session: SessionPayload): Promise<boolean> {
  if (session.shopId !== null) return false;
  const user = await prisma.user.findUnique({ where: { id: session.sub }, select: { role: true, shopId: true } });
  return user?.role === "PLATFORM_ADMIN" && user.shopId === null;
}

/**
 * Gate for every /platform Server Component and Server Action.
 *
 * Sends a signed-out visitor to /login and a signed-in shop user to
 * their own dashboard — not to an error page. A tailor who lands on a
 * platform URL has made a navigation mistake, not an attack, and the
 * useful response is to put them back where they work.
 */
export async function requirePlatformAdmin(): Promise<SessionPayload> {
  const session = await requireSession();
  if (!(await isPlatformAdmin(session))) {
    redirect("/overview");
  }
  return session;
}

/** Same check for a Route Handler: null rather than a redirect, so the caller answers with its own status. */
export async function getPlatformAdminSession(): Promise<SessionPayload | null> {
  const session = await getSession();
  if (!session) return null;
  return (await isPlatformAdmin(session)) ? session : null;
}
