"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { createShop } from "@/lib/tenancy/platform-actions";

// Provisioning form for a new shop.
//
// A Client Component for one reason: the action returns an error object
// instead of throwing (the operator needs the reason on screen, and a
// thrown redirect from a client-invoked action does not reliably
// propagate — the same lesson createCustomerAndOrder already learned).
// On success the action redirects and this component never re-renders.
//
// The URL key and code prefix are suggested from the shop's name as it
// is typed, but remain fully editable — a suggestion the operator can
// ignore, never a value computed behind their back. Once they edit
// either field by hand, typing more of the name stops overwriting it.
export function NewShopForm() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [codePrefix, setCodePrefix] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [prefixTouched, setPrefixTouched] = useState(false);

  function onNameChange(value: string) {
    setName(value);
    if (!slugTouched) setSlug(suggestSlug(value));
    if (!prefixTouched) setCodePrefix(suggestPrefix(value));
  }

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await createShop(formData);
      // Only ever reached on failure — success redirects server-side.
      if (result && !result.ok) setError(result.error);
    });
  }

  return (
    <form action={onSubmit} className="mt-7 max-w-3xl space-y-5">
      {error && (
        <p role="alert" className="rounded-sm border border-console-amber/40 bg-console-amber/10 px-4 py-3 text-sm text-console-amber">
          {error}
        </p>
      )}

      <Panel title="The business" hint="What the shop is called, and how it is identified across the platform.">
        <Field label="Shop name" hint="Shown to its own staff, and on its printed receipts.">
          <input
            name="name"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            required
            autoComplete="off"
            placeholder="Sui Dhaga"
            className={INPUT}
          />
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="URL key" hint="Lowercase, hyphenated. Permanent once set.">
            <input
              name="slug"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              required
              autoComplete="off"
              spellCheck={false}
              placeholder="sui-dhaga"
              className={`${INPUT} font-mono`}
            />
          </Field>

          <Field label="Code prefix" hint={`Customer codes become ${codePrefix || "SD"}-000001.`}>
            <input
              name="codePrefix"
              value={codePrefix}
              onChange={(e) => {
                setPrefixTouched(true);
                setCodePrefix(e.target.value.toUpperCase());
              }}
              required
              maxLength={5}
              autoComplete="off"
              spellCheck={false}
              placeholder="SD"
              className={`${INPUT} font-mono uppercase`}
            />
          </Field>
        </div>
      </Panel>

      <Panel
        title="Its first admin"
        hint="The one account that can sign in to this shop. They can be given the password directly; nothing is emailed."
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Name">
            <input name="adminName" required autoComplete="off" placeholder="Shop owner" className={INPUT} />
          </Field>
          <Field label="Email" hint="Used to sign in. Must be unique across the whole platform.">
            <input name="adminEmail" type="email" required autoComplete="off" placeholder="owner@example.com" className={INPUT} />
          </Field>
        </div>
        <Field label="Password" hint="At least 8 characters. Ask them to change it after their first sign-in.">
          <input name="adminPassword" type="text" required minLength={8} autoComplete="new-password" className={`${INPUT} font-mono`} />
        </Field>
      </Panel>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="submit"
          disabled={pending}
          className="rounded-sm bg-console-accent px-5 py-2.5 text-sm font-medium text-console-bg transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Creating shop…" : "Create shop"}
        </button>
        <Link href="/platform" className="rounded-sm px-3 py-2 text-sm text-console-muted transition hover:text-console-text focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent">
          Cancel
        </Link>
      </div>
    </form>
  );
}

const INPUT =
  "mt-1.5 w-full rounded-sm border border-console-line bg-console-bg px-3 py-2 text-sm text-white placeholder:text-console-faint focus:border-console-edge focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent";

function Panel({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-sm border border-console-line bg-console-surface p-5">
      <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-console-text">{title}</h2>
      <p className="mt-1 max-w-prose text-xs text-console-faint">{hint}</p>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-console-muted">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[11px] text-console-faint">{hint}</span>}
    </label>
  );
}

/** "Sui Dhaga Tailors" -> "sui-dhaga-tailors". Mirrors the server's own SLUG_PATTERN so a suggestion is never rejected. */
function suggestSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** "Sui Dhaga" -> "SD"; a single word falls back to its first two letters. */
function suggestPrefix(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const initials = words.map((w) => w[0]).join("").replace(/[^a-zA-Z]/g, "").toUpperCase();
  if (initials.length >= 2) return initials.slice(0, 5);
  return words[0].replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase();
}
