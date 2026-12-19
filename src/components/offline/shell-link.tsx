"use client";

// Phase 3 (offline shell), Group 4 — the offline shell's own "link":
// visually a link (same text-indigo/hover-underline treatment the rest
// of the app already uses for inline navigation), but a <button> under
// the hood so clicking it can never trigger a real browser navigation —
// only useOfflineNavigate()'s pushState. See offline-nav-context.tsx's
// own comment for why a plain <a href> or next/link isn't used here.
import { useOfflineNavigate } from "./offline-nav-context";

export function ShellLink({
  to,
  className,
  children,
  "aria-label": ariaLabel,
  title,
}: {
  to: string;
  className?: string;
  children: React.ReactNode;
  "aria-label"?: string;
  title?: string;
}) {
  const navigate = useOfflineNavigate();
  return (
    <button
      type="button"
      onClick={() => navigate(to)}
      className={className ?? "text-indigo hover:underline"}
      aria-label={ariaLabel}
      title={title}
    >
      {children}
    </button>
  );
}
