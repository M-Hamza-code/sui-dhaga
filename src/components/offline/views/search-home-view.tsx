"use client";

// Phase 4 (offline parity fix) — offline equivalent of the REAL online
// /dashboard, S1 Search/Home (src/app/(app)/dashboard/page.tsx +
// search/search-home.tsx). Previously /dashboard was wired to the
// /overview stats view instead (dashboard-view.tsx) — a real regression,
// not a deliberate simplification: offline must show the same screen as
// online.
//
// Reuses, unmodified:
//   - useCustomerSearch() (search/use-customer-search.ts) — already
//     offline-safe on its own: it tries /api/search/customers first,
//     and on failure (which a genuinely offline fetch always is) falls
//     back to searchCustomersLocally() automatically. Nothing here
//     needed to change for that to work.
//   - CustomerRow (search/search-home.tsx, now exported) — the exact
//     same row markup the online screen renders, so the two can never
//     drift apart visually.
//   - readAllCustomersLocally() / readOrderStatsLocally() (Phase 2,
//     read-adapters.ts) — the same idle-list/stat-strip data the online
//     page's own Prisma queries produce, mirrored from Dexie.
//
// What's different from online SearchHome: next/navigation's router and
// next/link are swapped for useOfflineNavigate()/ShellLink (no network
// request for an in-shell move), and allCustomers/stats are loaded from
// Dexie on mount instead of arriving as server-rendered props.
import { useEffect, useRef, useState } from "react";
import { ShellLink } from "@/components/offline/shell-link";
import { useOfflineNavigate } from "@/components/offline/offline-nav-context";
import { useCustomerSearch } from "@/components/search/use-customer-search";
import { CustomerRow } from "@/components/search/search-home";
import { formatMoney } from "@/lib/format";
import {
  readAllCustomersLocally,
  readOrderStatsLocally,
  type LocalOrderStats,
} from "@/lib/offline/read-adapters";
import type { CustomerSearchResult } from "@/lib/customer-search";
import { en } from "@/lib/locale";

export function SearchHomeView() {
  const navigate = useOfflineNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const newCustomerRef = useRef<HTMLButtonElement>(null);

  const [query, setQuery] = useState("");
  const { results, hasSearched, isSearching, searchFailed, isLocalResult, runSearchNow } =
    useCustomerSearch(query);
  const noResults = hasSearched && !isSearching && results.length === 0 && !searchFailed;

  const [allCustomers, setAllCustomers] = useState<CustomerSearchResult[]>([]);
  const [stats, setStats] = useState<LocalOrderStats | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([readAllCustomersLocally(), readOrderStatsLocally()]).then(([customers, statsResult]) => {
      if (cancelled) return;
      setAllCustomers(customers);
      setStats(statsResult);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      const targetTag = (event.target as HTMLElement | null)?.tagName ?? "";
      const typingElsewhere = /input|select|textarea/i.test(targetTag) && event.target !== inputRef.current;

      if (event.key === "/" && !typingElsewhere) {
        event.preventDefault();
        inputRef.current?.focus();
      } else if (event.key === "Escape" && event.target === inputRef.current) {
        setQuery("");
        inputRef.current?.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (noResults) {
      newCustomerRef.current?.focus();
    }
  }, [noResults]);

  function goToCustomer(customerId: string) {
    navigate(`/customers/${customerId}`);
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    if (isSearching) {
      runSearchNow();
      return;
    }
    if (results.length > 0) {
      goToCustomer(results[0].id);
    }
  }

  return (
    <main className="min-h-screen bg-paper">
      <div className="mx-auto max-w-3xl px-6 pt-12">
        <div className="relative">
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder={en.search.placeholder}
            aria-label={en.search.ariaLabel}
            className="w-full rounded-sm border border-indigo bg-card px-5 py-4 text-xl text-graphite focus:outline-none focus:ring-1 focus:ring-indigo"
            style={{ fontVariantNumeric: "tabular-nums" }}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex items-center gap-4">
            <ShellLink
              to="/customers/new/order"
              className="whitespace-nowrap rounded-sm bg-indigo px-4 py-2 text-sm text-white transition hover:bg-indigo-hover hover:no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-2"
            >
              {en.search.newCustomer}
            </ShellLink>
            <ShellLink
              to="/customers/new"
              className="whitespace-nowrap rounded-sm text-sm text-graphite/70 hover:text-ink hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-1"
            >
              {en.search.newCustomerOnly}
            </ShellLink>
          </div>
          <span className="hidden text-xs text-graphite/50 sm:inline">{en.search.hint}</span>
        </div>

        <div className="mt-6 border-t border-rule" />

        {isSearching ? (
          <div className="flex items-center justify-center gap-2.5 py-10" role="status" aria-live="polite">
            <span
              className="h-4 w-4 flex-none animate-spin rounded-full border-2 border-rule border-t-indigo"
              aria-hidden="true"
            />
            <span className="text-sm text-graphite/60">{en.search.searching}</span>
          </div>
        ) : searchFailed ? (
          <div className="py-12 text-center">
            <p className="text-sm text-graphite/60">Search needs an internet connection. Try again once you&apos;re back online.</p>
          </div>
        ) : results.length > 0 ? (
          <>
            {isLocalResult && (
              <p className="pt-3 text-xs text-graphite/50">Showing saved results from this device (offline).</p>
            )}
            <ul>
              {results.map((customer, index) => (
                <CustomerRow key={customer.id} customer={customer} isTop={index === 0} onOpen={goToCustomer} />
              ))}
            </ul>
          </>
        ) : noResults ? (
          <div className="py-12 text-center">
            <p className="text-sm text-graphite/60">{en.search.noResults}</p>
            <ShellLink
              to="/customers/new/order"
              className="mt-4 inline-block rounded-sm bg-indigo px-6 py-3 text-white transition hover:bg-indigo-hover hover:no-underline focus:outline-none focus:ring-2 focus:ring-indigo focus:ring-offset-2"
            >
              {en.search.newCustomer}
            </ShellLink>
            <div className="mt-3">
              <ShellLink to="/customers/new" className="text-sm text-graphite/70 hover:text-ink hover:underline">
                {en.search.newCustomerOnly}
              </ShellLink>
            </div>
          </div>
        ) : (
          <div className="pt-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-ink">{en.search.allCustomers}</h2>
              <span className="text-xs text-graphite/50">{en.search.allCustomersHint}</span>
            </div>
            {allCustomers.length === 0 ? (
              <p className="mt-3 text-sm text-graphite/50">{en.search.allCustomersEmpty}</p>
            ) : (
              <ul className="mt-1">
                {allCustomers.map((customer) => (
                  <CustomerRow key={customer.id} customer={customer} isTop={false} onOpen={goToCustomer} />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Same bottom strip as dashboard/page.tsx — due today / overdue /
          outstanding, from readOrderStatsLocally() instead of Prisma.
          Links to /orders plainly (not /orders?tab=...): the offline
          shell router matches on pathname only, and OrderBoardView's tab
          state lives in its own component state, not a URL param — see
          this file's plan notes. */}
      {stats && (
        <div className="mt-10 flex border-t border-rule bg-card">
          <ShellLink
            to="/orders"
            className="flex flex-1 flex-col items-center justify-center gap-0.5 border-l border-rule px-3 py-3 text-center transition first:border-l-0 hover:bg-paper hover:no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo sm:flex-row sm:items-baseline sm:gap-2 sm:px-6"
          >
            <span className="text-xs text-graphite/60 sm:text-sm">{en.search.dueToday}</span>
            <span className="whitespace-nowrap tabular-nums text-xl font-semibold text-graphite">
              {stats.dueTodayCount}
            </span>
          </ShellLink>
          <ShellLink
            to="/orders"
            className="flex flex-1 flex-col items-center justify-center gap-0.5 border-l border-rule px-3 py-3 text-center transition hover:bg-paper hover:no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo sm:flex-row sm:items-baseline sm:gap-2 sm:px-6"
          >
            <span className="text-xs text-graphite/60 sm:text-sm">{en.search.overdue}</span>
            <span className="whitespace-nowrap tabular-nums text-xl font-semibold text-amber">
              {stats.overdueCount}
            </span>
          </ShellLink>
          <ShellLink
            to="/orders"
            className="flex flex-1 flex-col items-center justify-center gap-0.5 border-l border-rule px-3 py-3 text-center transition hover:bg-paper hover:no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo sm:flex-row sm:items-baseline sm:gap-2 sm:px-6"
          >
            <span className="text-xs text-graphite/60 sm:text-sm">{en.search.outstanding}</span>
            <span className="whitespace-nowrap tabular-nums text-xl font-semibold text-amber">
              {formatMoney(stats.outstandingTotal)}
            </span>
          </ShellLink>
        </div>
      )}
    </main>
  );
}
