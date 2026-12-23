import { login } from "@/lib/auth-actions";
import { en } from "@/lib/locale";

// The one sign-in surface for the whole platform.
//
// WHO USES IT
// A shop owner and a Stitch Hub operator sign in through exactly this
// screen. Nothing on it decides which: the EMAIL does, because an email
// address already belongs to exactly one account and that account
// already belongs to exactly one shop (or to none, for an operator).
// Where you land afterwards differs; how you get there does not.
//
// WHY THE SHOP NAME IS COSMETIC
// stitchhub.co/sui-dhaga shows that shop's name, which matters when you
// are selling to a business that wants to see itself. It is branding
// and nothing more — `shop` never reaches the credential check, so
// opening another shop's URL cannot sign you into their books, and
// getting the URL wrong cannot lock you out of your own.
//
// LAYOUT
// Two panels, not a card adrift in an empty page. The left states what
// this is and who it belongs to; the right does the one job. On a phone
// the left panel collapses to a compact header so the form is reachable
// without scrolling.

export interface SignInShop {
  name: string;
  /** Shown under the name when the shop has filled in its address. Never invented. */
  address: string | null;
  /**
   * The shop's own logo URL, or null when it has not uploaded one.
   *
   * Passed in rather than derived from a slug here: this component also
   * renders the shared /login screen, which belongs to no shop, and a
   * component that could construct a tenant-scoped URL for itself is a
   * component that can construct the wrong one.
   */
  logoUrl?: string | null;
}

export function SignInScreen({
  shop,
  error,
  retryAfterMinutes,
}: {
  /** The shop whose URL was used, if any. Branding only — see this file's header. */
  shop?: SignInShop;
  error?: "invalid" | "locked";
  retryAfterMinutes?: number;
}) {
  const minutes = Math.max(1, retryAfterMinutes ?? 1);
  const lockedMessage =
    minutes === 1 ? en.auth.lockedOutOneMinute : en.auth.lockedOutTemplate.replace("{minutes}", String(minutes));

  return (
    <main className="min-h-screen bg-paper lg:grid lg:min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* ── Identity ───────────────────────────────────────────────── */}
      <section className="relative isolate flex flex-col justify-between overflow-hidden bg-[#141C2B] px-7 py-8 text-white sm:px-10 lg:px-14 lg:py-14">
        {/* A single soft wash, not a gradient-for-its-own-sake: it lifts
            the brand mark off a flat field without introducing a colour
            the design system does not already have. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 -z-10 h-80 w-80 rounded-full bg-indigo/40 blur-3xl"
        />

        <div className="flex items-baseline gap-2.5">
          <span className="text-base font-semibold tracking-tight text-white">Stitch Hub</span>
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/35">
            Tailoring, managed
          </span>
        </div>

        <div className="py-10 lg:py-0">
          {shop ? (
            <>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/40">Signing in to</p>
              {shop.logoUrl && (
                // A white plate behind the mark, not the bare dark
                // panel. Most shop logos are dark ink on white and
                // would simply disappear here; a logo that already has
                // transparency still sits correctly on it. Fixed box so
                // a wide mark and a square one both land in the same
                // place and the heading below never shifts.
                <span className="mt-4 flex h-16 w-16 items-center justify-center overflow-hidden rounded-md bg-white/95 p-1.5 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element -- served from a byte route, not a static asset */}
                  <img src={shop.logoUrl} alt="" className="h-full w-full object-contain" />
                </span>
              )}
              <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
                {shop.name}
              </h1>
              {shop.address && <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-white/45">{shop.address}</p>}
            </>
          ) : (
            <>
              <h1 className="text-3xl font-semibold leading-tight tracking-tight text-white sm:text-4xl">
                Every order, every measurement,
                <br className="hidden sm:inline" /> in one place.
              </h1>
              <p className="mt-3 max-w-sm text-sm leading-relaxed text-white/45">
                Customers, measurements, orders and printed work slips — for your shop, on any device, online or not.
              </p>
            </>
          )}
        </div>

        {/* Deliberately no Nastaliq mark here.
            en.app.nameUrdu is "سوئی دھاگہ" — Sui Dhaga's name, not the
            platform's. Printing it on the shared sign-in screen is the
            same multi-tenancy bug as the old hardcoded tagline, just in
            another script: every other shop would arrive at Stitch Hub
            and be greeted by a competitor's name. The shop's identity
            belongs on /<shop-slug>, where it is read from that shop's
            own row. */}
        <p className="text-xs text-white/25">Used by tailoring shops across Pakistan.</p>
      </section>

      {/* ── The form ───────────────────────────────────────────────── */}
      <section className="flex items-center justify-center px-6 py-12 sm:px-10 lg:py-14">
        <div className="w-full max-w-[22rem]">
          <h2 className="text-xl font-semibold tracking-tight text-graphite">Sign in</h2>
          <p className="mt-1.5 text-sm text-graphite/55">
            {shop ? "Use the email your shop was set up with." : "Use the email your account was set up with."}
          </p>

          <form action={login} className="mt-8 space-y-5">
            <Field id="email" label={en.auth.email}>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                autoFocus
                placeholder="you@example.com"
                className={INPUT}
              />
            </Field>

            <Field id="password" label={en.auth.password}>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                placeholder="••••••••"
                className={INPUT}
              />
            </Field>

            {/* Amber, not red: a mistyped password is a routine event,
                not a failure state. Red here would also collide with the
                ink the whole app uses for headings. */}
            {error && (
              <p role="alert" className="rounded-sm border border-amber/50 bg-amber/10 px-3.5 py-2.5 text-sm text-graphite">
                {error === "locked" ? lockedMessage : en.auth.invalidCredentials}
              </p>
            )}

            <button
              type="submit"
              disabled={error === "locked"}
              className="w-full rounded-sm bg-indigo px-4 py-3 text-sm font-medium text-white transition hover:bg-indigo-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Sign in
            </button>
          </form>

          <p className="mt-8 border-t border-rule pt-5 text-xs leading-relaxed text-graphite/40">
            Trouble signing in? Ask whoever set up your shop to reset your password — Stitch Hub never emails one.
          </p>
        </div>
      </section>
    </main>
  );
}

// 44px tall and full width: this is used standing at a shop counter,
// often on a laptop trackpad, sometimes on a phone. A 36px input is a
// desk-and-mouse assumption.
const INPUT =
  "block h-11 w-full rounded-sm border border-rule bg-card px-3.5 text-[15px] text-graphite transition placeholder:text-graphite/30 focus:border-indigo focus:outline-none focus:ring-2 focus:ring-indigo/25";

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-graphite/60">
        {label}
      </label>
      {children}
    </div>
  );
}
