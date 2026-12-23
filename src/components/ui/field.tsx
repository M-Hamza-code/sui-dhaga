// A labelled form control.
//
// Inputs across the app were 2.5 different heights with three focus
// treatments and labels that sometimes sat above and sometimes beside.
// This is the one shape: label above, 36px control, one ring, and the
// hint and error in fixed positions so a form does not reflow when a
// message appears.

export const INPUT_CLASS =
  "block h-9 w-full rounded-sm border border-rule bg-card px-3 text-sm text-graphite transition-colors duration-fast ease-out placeholder:text-graphite/30 focus:border-indigo focus:outline-none focus:ring-2 focus:ring-indigo/20 disabled:cursor-not-allowed disabled:bg-paper disabled:text-graphite/50";

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required = false,
  children,
}: {
  label: string;
  htmlFor?: string;
  /** Static guidance. Always rendered when given, so the layout does not jump when an error replaces it. */
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-medium text-graphite/70">
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-ink/70">
            *
          </span>
        )}
      </label>
      {children}
      {/* Error replaces the hint rather than stacking with it: two
          messages under one field is a question, not an instruction. */}
      {error ? (
        <p role="alert" className="mt-1.5 text-xs text-ink">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-graphite/45">{hint}</p>
      ) : null}
    </div>
  );
}
