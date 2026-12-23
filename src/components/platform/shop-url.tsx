"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";

// The shop's own sign-in address, with a one-click copy.
//
// Creating a shop produces a branded sign-in page at /<slug>, and until
// now the console never said so — an operator finished provisioning and
// had to assemble the URL from the slug themselves, which is exactly the
// kind of thing that gets typed wrong once and then emailed to a
// customer.
//
// The origin comes from the browser, not from configuration: the same
// console runs on localhost, on a staging host and on the real domain,
// and an env var would be one more thing to set correctly per
// environment. Rendering starts with the bare path and fills in the host
// after mount, so the copy button never hands over a half-built URL —
// and server and client render the same markup, so there is no hydration
// mismatch.
export function ShopUrl({ slug }: { slug: string }) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => setOrigin(window.location.origin), []);

  // Clear the confirmation on its own. A tick that stays forever stops
  // meaning "copied just now" and starts meaning nothing.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const path = `/${slug}`;
  const full = origin ? `${origin}${path}` : path;

  async function copy() {
    try {
      await navigator.clipboard.writeText(full);
      setCopied(true);
    } catch {
      // Clipboard access can be refused outright (insecure origin, or a
      // denied permission). Silence is correct here: the URL is visible
      // on screen and selectable, so the operator has lost nothing but
      // the shortcut, and an error toast about a copy button would be
      // noise.
    }
  }

  return (
    <div className="inline-flex items-stretch overflow-hidden rounded-sm border border-console-line bg-console-surface">
      <a
        href={path}
        target="_blank"
        rel="noreferrer"
        title="Open this shop's sign-in page"
        className="group flex items-center gap-2 px-3 py-1.5 font-mono text-xs text-console-muted transition-colors duration-fast ease-out hover:bg-console-raised hover:text-console-text focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-console-accent"
      >
        <span className="max-w-[28ch] truncate sm:max-w-none">{full}</span>
        <ExternalLink className="h-3 w-3 flex-none opacity-0 transition-opacity group-hover:opacity-60" aria-hidden="true" />
      </a>

      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Address copied" : "Copy this shop's address"}
        className="border-l border-console-line px-2.5 text-console-faint transition-colors duration-fast ease-out hover:bg-console-raised hover:text-console-text focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-console-accent"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-console-success" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
