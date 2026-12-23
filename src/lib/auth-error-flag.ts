// Translates the `?error=` flag the `login` Server Action sets into the
// shape SignInScreen renders.
//
// Its own module because both sign-in routes need it and a Next page
// route may only export a fixed set of names — a helper exported from
// one would be a build error, not a style preference.

export type SignInError = "invalid" | "locked";

/**
 * "locked" means the attempt was refused before the password was even
 * checked (see login-throttle.ts), so it must never be reported as
 * "invalid email or password" — the password may well be correct.
 */
export function signInErrorFrom(flag: string | undefined): SignInError | undefined {
  if (flag === "locked") return "locked";
  if (flag === "1") return "invalid";
  return undefined;
}
