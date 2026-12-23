// A labelled form control.
//
// Inputs across the app were 2.5 different heights with three focus
// treatments and labels that sometimes sat above and sometimes beside.
// This is the one shape: label above, 36px control, one ring, and the
// hint and error in fixed positions so a form does not reflow when a
// message appears.

export const INPUT_CLASS =
  "block h-9 w-full rounded-sm border border-rule bg-card px-3 text-sm text-graphite transition-colors duration-fast ease-out placeholder:text-graphite/30 focus:border-indigo focus:outline-none focus:ring-2 focus:ring-indigo/20 disabled:cursor-not-allowed disabled:bg-paper disabled:text-graphite/50";

// Same control, console palette — see the `tone` note in button.tsx for
// why the dark surface needs its own colours but not its own component.
// The field sits on `console-surface`, so the input itself drops to the
// page canvas: on a dark UI an input reads as inset, not raised.
export const CONSOLE_INPUT_CLASS =
  "block h-9 w-full rounded-sm border border-console-line bg-console-bg px-3 text-sm text-console-text transition-colors duration-fast ease-out placeholder:text-console-faint focus:border-console-edge focus:outline-none focus:ring-2 focus:ring-console-accent/30 disabled:cursor-not-allowed disabled:opacity-50";

// A <select> the browser has stopped decorating.
//
// Left to itself a native select draws its own chevron, its own inset
// border and — on macOS — its own slightly raised fill, none of which
// match anything else on the page. On a dense table row it was the one
// control that still looked like 2009. `appearance-none` removes all of
// that, and the chevron is redrawn as a background image because a
// <select> cannot contain an icon element.
//
// Deliberately colour-free: callers append their own text/border
// classes, which is what lets the order board's status dropdown tint
// itself with STATUS_TONE.
const CHEVRON =
  "bg-[url('data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%2016%2016%22%20fill%3D%22none%22%20stroke%3D%22currentColor%22%20stroke-width%3D%221.5%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpath%20d%3D%22M4%206l4%204%204-4%22/%3E%3C/svg%3E')] bg-[length:1rem_1rem] bg-[right_0.5rem_center] bg-no-repeat";

export const SELECT_CLASS =
  `cursor-pointer appearance-none rounded-sm border bg-card py-1.5 pl-3 pr-8 text-sm font-medium transition-colors duration-fast ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-1 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-50 ${CHEVRON}`;

type Tone = "app" | "console";

const LABEL: Record<Tone, string> = {
  app: "text-graphite/70",
  console: "text-console-muted",
};

const HINT: Record<Tone, string> = {
  app: "text-graphite/45",
  console: "text-console-faint",
};

const ERROR: Record<Tone, string> = {
  app: "text-ink",
  console: "text-console-amber",
};

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  tone = "app",
  children,
}: {
  label: string;
  htmlFor?: string;
  /** Static guidance. Always rendered when given, so the layout does not jump when an error replaces it. */
  hint?: string;
  error?: string;
  required?: boolean;
  tone?: Tone;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className={`mb-1.5 block text-xs font-medium ${LABEL[tone]}`}>
        {label}
        {required && (
          <span aria-hidden="true" className={`ml-0.5 ${tone === "console" ? "text-console-amber/70" : "text-ink/70"}`}>
            *
          </span>
        )}
      </label>
      {children}
      {/* Error replaces the hint rather than stacking with it: two
          messages under one field is a question, not an instruction. */}
      {error ? (
        <p role="alert" className={`mt-1.5 text-xs ${ERROR[tone]}`}>
          {error}
        </p>
      ) : hint ? (
        <p className={`mt-1.5 text-xs ${HINT[tone]}`}>{hint}</p>
      ) : null}
    </div>
  );
}
