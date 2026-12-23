import { AppShell } from "@/components/app-shell";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// Phase 0 (offline reopening work) — carries exactly what the root
// layout (src/app/layout.tsx) used to render unconditionally for every
// route: the session read and AppShell's nav-rail wrapping. Moved here,
// scoped to this route group only, via Next.js's route-group convention —
// a folder named `(app)` adds no URL segment, so every existing URL under
// it (/dashboard, /customers/..., /orders, /settings, /overview, /dev/...)
// is unchanged.
//
// /login, /offline, and /platform are siblings of this group, not
// children of it, so they no longer trigger this session read at all —
// that is the actual point: /offline's Service Worker-precached response
// can no longer embed session-derived data in its RSC payload (see the
// Phase 0 audit finding). AppShell itself is untouched; this file only
// relocates where it's called from.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();

  // Multi-tenancy — the rail shows the SHOP's name, not the product's.
  // Read here, once per navigation, rather than by every page: it is
  // one indexed row and it is on screen the whole time.
  //
  // Falls back to the Shop row's own name when the shop has not saved
  // its settings yet, and to nothing at all when there is no session —
  // the rail is not rendered in that case anyway.
  const shop = session?.shopId
    ? await prisma.shop.findUnique({
        where: { id: session.shopId },
        // `slug` builds the logo URL; `logoType` says whether there is
        // one to build it for. Never the bytes themselves — they would
        // be read on every single navigation to render a 28px mark.
        select: { name: true, slug: true, settings: { select: { name: true, address: true, logoType: true } } },
      })
    : null;

  return (
    <AppShell
      email={session?.email ?? null}
      shopName={shop?.settings?.name?.trim() || shop?.name || ""}
      shopTagline={shop?.settings?.address?.trim() || null}
      shopLogoUrl={shop?.settings?.logoType && shop.slug ? `/api/shops/${shop.slug}/logo` : null}
    >
      <div id="main-content" tabIndex={-1}>
        {children}
      </div>
    </AppShell>
  );
}
