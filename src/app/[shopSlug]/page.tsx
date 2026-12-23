import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { SignInScreen } from "@/components/auth/sign-in-screen";
import { signInErrorFrom } from "@/lib/auth-error-flag";

// stitchhub.co/sui-dhaga — a shop's own sign-in link.
//
// WHAT THIS IS NOT
// It is not a security boundary. The slug chooses which NAME appears on
// the page and nothing else; the credential check never sees it. Open
// another shop's link and your own email still signs you into your own
// shop, because the email is what identifies the account. That is the
// whole reason this can be a friendly, shareable URL at all.
//
// WHY A ROOT-LEVEL SEGMENT
// A shop owner can be told "go to stitchhub.co/sui-dhaga" over the
// phone. /s/sui-dhaga or /shop/sui-dhaga cannot. Next resolves static
// segments before dynamic ones, so /login, /platform, /overview,
// /customers, /orders, /settings, /offline and /api are all unaffected
// by this route existing — anything else that is not a real shop slug
// 404s, exactly as it did before.

export async function generateMetadata({ params }: { params: { shopSlug: string } }): Promise<Metadata> {
  const shop = await prisma.shop.findUnique({
    where: { slug: params.shopSlug },
    select: { name: true },
  });
  return { title: shop ? `Sign in · ${shop.name}` : "Sign in · Stitch Hub" };
}

export default async function ShopSignInPage({
  params,
  searchParams,
}: {
  params: { shopSlug: string };
  searchParams: { error?: string; retryAfter?: string };
}) {
  // Already signed in? This is a sign-in page; send them to their work
  // rather than making them look at a form they do not need. The same
  // rule middleware applies to /login, applied here because middleware
  // cannot know in advance which slugs are real.
  const session = await getSession();
  if (session) {
    redirect(session.shopId === null ? "/platform" : "/overview");
  }

  const shop = await prisma.shop.findUnique({
    where: { slug: params.shopSlug },
    // The shop's own settings carry the address it wants shown; the
    // Shop row carries only its operational identity.
    // logoType, never logo: this only needs to know WHETHER there is a
    // logo so it can emit the URL. The bytes are the serving route's
    // job, and pulling them through a page render would put an image
    // in the HTML payload's memory for nothing.
    select: { name: true, isActive: true, settings: { select: { name: true, address: true, logoType: true } } },
  });

  // An unknown slug is a 404, the same as any other address that is not
  // a page. Deliberately NOT a redirect to /login: silently accepting
  // any word as a shop URL would make every typo look like a working
  // link, and would confirm nothing either way about which shops exist.
  if (!shop) notFound();

  // A suspended shop is shown as not found too. Its staff cannot sign
  // in regardless (auth-actions.ts refuses them after the password
  // check), and a page that invites a sign-in which is guaranteed to
  // fail is worse than no page.
  if (!shop.isActive) notFound();

  return (
    <SignInScreen
      // The receipts name is what the shop calls itself to its own
      // customers; the Shop row's name is what the operator typed when
      // provisioning it. Prefer theirs.
      shop={{
        name: shop.settings?.name?.trim() || shop.name,
        address: shop.settings?.address?.trim() || null,
        logoUrl: shop.settings?.logoType ? `/api/shops/${params.shopSlug}/logo` : null,
      }}
      error={signInErrorFrom(searchParams?.error)}
      retryAfterMinutes={Number(searchParams?.retryAfter) || undefined}
    />
  );
}
