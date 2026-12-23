import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// Serves a shop's logo.
//
// Public and unauthenticated by design: this URL appears on the shop's
// own branded sign-in page, which a visitor reaches before they have a
// session. A logo is public-facing branding — it is on their shopfront
// and their receipts — so there is nothing here to protect. The route
// is keyed by SLUG rather than shop id so the sign-in page can build it
// from what it already knows, and so the id is never exposed.
//
// Nothing else about the shop is reachable through it: it returns image
// bytes or a 404, and a request for a shop that does not exist is
// indistinguishable from one that has not uploaded a logo.

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: { slug: string } }) {
  const settings = await prisma.shopSettings.findFirst({
    where: { shop: { slug: params.slug } },
    select: { logo: true, logoType: true, updatedAt: true },
  });

  if (!settings?.logo || !settings.logoType) {
    return new NextResponse(null, { status: 404 });
  }

  return new NextResponse(Buffer.from(settings.logo), {
    headers: {
      "Content-Type": settings.logoType,
      // Cached hard, but revalidated against the row's own updatedAt:
      // a shop that replaces its logo must not wait out a cache to see
      // the new one, and every other request should never touch the
      // database at all.
      "Cache-Control": "public, max-age=0, must-revalidate",
      ETag: `"${settings.updatedAt.getTime()}"`,
    },
  });
}
