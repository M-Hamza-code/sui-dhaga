import Link from "next/link";

// The next seven days of delivery commitments, as workload.
//
// A shop that only ever sees "due today" discovers Thursday on Thursday.
// Four orders due on one day and none on the two either side is a
// staffing problem that is obvious a week out and invisible the morning
// of — so the dashboard shows the shape of the week, not just its first
// day. Each bar is drawn relative to the busiest day in the window
// rather than to an absolute scale, because what matters is which day
// is the spike, not how it compares to some other shop's volume.

export interface DayLoad {
  date: Date;
  count: number;
}

export function WeekAhead({ days }: { days: DayLoad[] }) {
  const busiest = Math.max(1, ...days.map((d) => d.count));
  const total = days.reduce((sum, d) => sum + d.count, 0);

  if (total === 0) {
    return <p className="py-1 text-sm text-graphite/45">Nothing due in the next seven days.</p>;
  }

  return (
    <ul className="space-y-1.5">
      {days.map((day, index) => {
        const isToday = index === 0;
        return (
          <li key={day.date.toISOString()}>
            <Link
              href="/orders?tab=all"
              className="flex items-center gap-3 rounded-sm px-1 py-1 transition-colors duration-fast ease-out hover:bg-paper focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo"
            >
              <span className={`w-10 flex-none text-xs ${isToday ? "font-semibold text-graphite" : "text-graphite/55"}`}>
                {isToday ? "Today" : day.date.toLocaleDateString("en-GB", { weekday: "short" })}
              </span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper">
                <span
                  className={`block h-full rounded-full ${day.count === 0 ? "" : isToday ? "bg-indigo" : "bg-indigo/45"}`}
                  style={{ width: `${Math.round((day.count / busiest) * 100)}%` }}
                />
              </span>
              <span
                className={`w-5 flex-none text-right text-xs tabular-nums ${
                  day.count === 0 ? "text-graphite/25" : "text-graphite/70"
                }`}
              >
                {day.count}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
