// Loading placeholder.
//
// A shimmer that traces the SHAPE of what is coming, not a spinner. A
// spinner says "wait"; a skeleton says "here is the table you asked
// for, the rows are on their way" — which is both more honest and makes
// the eventual paint feel like completion rather than replacement.
export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`relative block overflow-hidden rounded-sm bg-graphite/[0.06] ${className}`}
    >
      <span className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-card/70 to-transparent" />
    </span>
  );
}

/** A skeleton row sized for the app's list rows, so a loading list occupies the space the real one will. */
export function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 py-3">
      <Skeleton className="h-4 w-10" />
      <Skeleton className="h-4 flex-1" />
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-4 w-16" />
    </div>
  );
}
