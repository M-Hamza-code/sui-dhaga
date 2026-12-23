import type { Metadata } from "next";
import { SignInScreen } from "@/components/auth/sign-in-screen";
import { signInErrorFrom } from "@/lib/auth-error-flag";

export const metadata: Metadata = { title: "Sign in · Stitch Hub" };

// The platform's own sign-in, with no shop named.
//
// Everything about the screen itself lives in SignInScreen, shared with
// the per-shop URL (/[shopSlug]). This route only translates the
// ?error= query flag the `login` Server Action sets on a failed
// attempt — the same flag pattern it has always used.
//
// There is deliberately no signup link: shops are provisioned by a
// Stitch Hub operator, never self-registered, because a tenant arrives
// with a name, a code prefix and a first admin that someone has to
// decide on.
export default function LoginPage({
  searchParams,
}: {
  searchParams: { error?: string; retryAfter?: string };
}) {
  return (
    <SignInScreen
      error={signInErrorFrom(searchParams?.error)}
      retryAfterMinutes={Number(searchParams?.retryAfter) || undefined}
    />
  );
}
