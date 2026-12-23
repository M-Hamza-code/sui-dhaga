import { logout } from "@/lib/auth-actions";

// Sign-out for the Stitch Hub console header.
//
// The same `logout` Server Action the shop app uses — a platform
// session is an ordinary session that happens to carry no shop, so
// there is nothing tenant-specific to clear. A plain form POST rather
// than a client-side handler: no JavaScript needed, and no Client
// Component boundary introduced into the console's layout for one
// button.
export function PlatformSignOut() {
  return (
    <form action={logout}>
      <button
        type="submit"
        className="rounded-sm border border-white/15 px-3 py-1.5 text-xs font-medium text-white/70 transition hover:border-white/35 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        Sign out
      </button>
    </form>
  );
}
