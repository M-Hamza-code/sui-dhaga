import Link from "next/link";
import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/tenancy/platform-auth";
import { NewShopForm } from "@/components/platform/new-shop-form";

export const metadata: Metadata = { title: "Add a shop · Stitch Hub" };

// Provisioning a shop creates three things at once — the tenant, its
// first admin, and its own design-option catalogue — so the page says
// so plainly rather than presenting a bare form and leaving the
// operator to wonder what else they need to set up afterwards.
export default async function NewShopPage() {
  await requirePlatformAdmin();

  return (
    <>
      <Link
        href="/platform"
        className="inline-block rounded-sm text-sm text-console-muted transition hover:text-console-text focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent"
      >
        ← Overview
      </Link>

      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-console-text">Add a shop</h1>
      <p className="mt-1 max-w-prose text-sm text-console-muted">
        Creates the business, its first admin account, and its own copy of the pocket, patti and pancha catalogue. The
        shop can take its first order immediately. Nothing is shared with any other shop.
      </p>

      <NewShopForm />
    </>
  );
}
