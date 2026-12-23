import { logout } from "@/lib/auth-actions";
import { Button } from "@/components/ui/button";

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
      <Button type="submit" tone="console" variant="ghost" size="sm">
        Sign out
      </Button>
    </form>
  );
}
