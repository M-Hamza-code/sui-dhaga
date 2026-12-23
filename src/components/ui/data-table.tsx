// The one table.
//
// Five screens render a dense table — customers, the order board, the
// offline mirror's two copies of both, and the console's shop list — and
// every one of them had written out the same six class strings by hand.
// They happened to agree, which is worse than disagreeing: it means the
// agreement was luck, and the next table would have been the one that
// broke it.
//
// This is a SHELL, not a data-driven table. Each screen still writes its
// own columns and cells, because what belongs in a cell (a link, a
// status dropdown, a delete button, a currency figure that turns amber
// when it is owed) is the part that genuinely differs. Only the chrome
// is shared.
//
// `tone` picks the palette for the console's near-black canvas — see the
// same note in button.tsx.

import { Skeleton } from "./skeleton";

type Tone = "app" | "console";

const SHELL: Record<Tone, string> = {
  app: "overflow-x-auto rounded-md border border-rule bg-card shadow-sm",
  console: "overflow-x-auto rounded-md border border-console-line bg-console-surface",
};

const HEAD_ROW: Record<Tone, string> = {
  app: "border-b border-rule bg-paper text-left text-xs font-semibold uppercase tracking-wide text-graphite/60",
  console: "border-b border-console-line text-left text-[11px] font-medium uppercase tracking-wide text-console-faint",
};

const ROW: Record<Tone, string> = {
  app: "border-b border-rule/60 transition-colors duration-fast ease-out last:border-b-0 hover:bg-indigo/5",
  console: "border-b border-console-line/70 transition-colors duration-fast ease-out last:border-b-0 hover:bg-console-raised/60",
};

/**
 * A cell that is entirely one link to the row's destination.
 *
 * Rows cannot be a single <a> — the order board's Status cell holds a
 * real <select> in a <form>, and nesting interactive elements inside an
 * anchor is invalid HTML — so each cell carries its own link instead.
 * That pattern needs the <td> to have no padding of its own (the link
 * takes it, so the whole cell is clickable rather than just the text),
 * and it needs exactly ONE of the row's links in the tab order, which is
 * why callers pass tabIndex={-1} to the rest.
 *
 * The focus ring is `inset`: a normal ring would be clipped by the
 * table's own overflow container on the first and last columns. Before
 * this existed, these links had no focus style at all — a keyboard user
 * tabbing through the order board could not see where they were.
 */
export const CELL_LINK: Record<Tone, string> = {
  app: "block px-4 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo",
  console: "block px-4 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-console-accent",
};

/** Matching no-padding <td> for a cell whose only child is a CELL_LINK. */
export const CELL_LINK_TD = "p-0";

export function DataTable({
  /** A Tailwind min-width class, e.g. `min-w-[820px]`, when the columns cannot usefully compress. */
  minWidth,
  tone = "app",
  className = "",
  children,
}: {
  minWidth?: string;
  tone?: Tone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`${SHELL[tone]} ${className}`}>
      <table className={`w-full text-sm ${minWidth ?? ""}`}>{children}</table>
    </div>
  );
}

export function TableHead({ tone = "app", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <thead>
      <tr className={HEAD_ROW[tone]}>{children}</tr>
    </thead>
  );
}

export function Th({
  align = "left",
  className = "",
  children,
}: {
  align?: "left" | "right";
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <th className={`px-4 py-2.5 font-semibold ${align === "right" ? "text-right" : ""} ${className}`}>{children}</th>
  );
}

export function Tr({ tone = "app", className = "", children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return <tr className={`${ROW[tone]} ${className}`}>{children}</tr>;
}

/**
 * Placeholder rows for a table whose data has not arrived.
 *
 * The offline mirror reads from Dexie after mount, so its lists spent
 * their first frames rendering a table with a header and no body — a
 * box that looks like an empty list, which is a different and alarming
 * claim from "still loading". These rows occupy the space the real ones
 * will, so the header does not jump when they land.
 *
 * App tone only, deliberately: every console table is server-rendered
 * and has its data before the first byte reaches the browser, so a
 * loading state there would be unreachable code.
 */
export function SkeletonRows({ rows = 5, columns }: { rows?: number; columns: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, row) => (
        <tr key={row} className="border-b border-rule/60 last:border-b-0">
          {Array.from({ length: columns }).map((_, column) => (
            <td key={column} className="px-4 py-3">
              {/* Widths vary by column so the block reads as a table of
                  text rather than a grid of identical bars. */}
              <Skeleton className={`h-4 ${column === 0 ? "w-16" : column === 1 ? "w-32" : "w-20"}`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
