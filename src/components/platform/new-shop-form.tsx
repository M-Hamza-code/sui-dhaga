"use client";

import { useState, useTransition } from "react";
import { createShop } from "@/lib/tenancy/platform-actions";
import { Button } from "@/components/ui/button";
import { CONSOLE_INPUT_CLASS, Field } from "@/components/ui/field";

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
        <Field
          tone="console"
          label="Shop name"
          htmlFor="shop-name"
          hint="Shown to its own staff, and on its printed receipts."
        >
          <input
            id="shop-name"
            name="name"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            required
            autoComplete="off"
            placeholder="Sui Dhaga"
            className={CONSOLE_INPUT_CLASS}
          />
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            tone="console"
            label="URL key"
            htmlFor="shop-slug"
            hint="Lowercase, hyphenated. Permanent once set."
          >
            <input
              id="shop-slug"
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
              className={`${CONSOLE_INPUT_CLASS} font-mono`}
            />
          </Field>

          <Field
            tone="console"
            label="Code prefix"
            htmlFor="shop-prefix"
            hint={`Customer codes become ${codePrefix || "SD"}-000001.`}
          >
            <input
              id="shop-prefix"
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
              className={`${CONSOLE_INPUT_CLASS} font-mono uppercase`}
            />
          </Field>
        </div>
      </Panel>

      <Panel
        title="Its first admin"
        hint="The one account that can sign in to this shop. They can be given the password directly; nothing is emailed."
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Field tone="console" label="Name" htmlFor="admin-name">
            <input
              id="admin-name"
              name="adminName"
              required
              autoComplete="off"
              placeholder="Shop owner"
              className={CONSOLE_INPUT_CLASS}
            />
          </Field>
          <Field
            tone="console"
            label="Email"
            htmlFor="admin-email"
            hint="Used to sign in. Must be unique across the whole platform."
          >
            <input
              id="admin-email"
              name="adminEmail"
              type="email"
              required
              autoComplete="off"
              placeholder="owner@example.com"
              className={CONSOLE_INPUT_CLASS}
            />
          </Field>
        </div>
        <Field
          tone="console"
          label="Password"
          htmlFor="admin-password"
          hint="At least 8 characters. Ask them to change it after their first sign-in."
        >
          {/* type="text", not "password": the operator is reading this
              value out to the shop owner, and a field they cannot see is
              a field they will mistype. */}
          <input
            id="admin-password"
            name="adminPassword"
            type="text"
            required
            minLength={8}
            autoComplete="new-password"
            className={`${CONSOLE_INPUT_CLASS} font-mono`}
          />
        </Field>
      </Panel>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Button type="submit" tone="console" variant="primary" disabled={pending}>
          {pending ? "Creating shop…" : "Create shop"}
        </Button>
        <Button href="/platform" tone="console" variant="ghost">
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Panel({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-md border border-console-line bg-console-surface p-5">
      <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-console-text">{title}</h2>
      <p className="mt-1 max-w-prose text-xs text-console-faint">{hint}</p>
      <div className="mt-5 space-y-5">{children}</div>
    </section>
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
