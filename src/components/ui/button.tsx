import Link from "next/link";

// The one button in the application.
//
// An audit before this existed found THIRTY-ONE distinct button class
// strings across the codebase: different paddings, three different
// focus rings, inconsistent disabled handling, and primary actions that
// were visually identical to secondary ones on half the screens. None
// of that was a decision — it was what happens when every screen writes
// its own.
//
// Renders an <a> when given `href` and a <button> otherwise, because
// "go somewhere" and "do something" must look identical and behave
// completely differently. A div with an onClick is neither.
//
// Variants carry MEANING, not decoration:
//   primary   — the one thing this screen is for. At most one per view.
//   secondary — a real alternative, equally safe.
//   ghost     — navigation or a minor action; no weight of its own.
//   danger    — destructive and irreversible. Never the default.
//
// `tone` picks the PALETTE, never the meaning. The operator console runs
// on a near-black canvas where the shop app's #1F3A63 indigo is close to
// invisible and its #7B241C ink reads as an error, so the console cannot
// reuse the shop's colours — but a "primary" must still mean the same
// thing in both rooms. Without this the console wrote its own button
// string on every screen, which is exactly the drift this file exists to
// end. Tone is set per call site rather than inherited from context: a
// context would make every button a Client Component.

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";
type Tone = "app" | "console";

const VARIANT: Record<Tone, Record<Variant, string>> = {
  app: {
    primary:
      "bg-indigo text-white shadow-sm hover:bg-indigo-hover active:bg-indigo-hover disabled:hover:bg-indigo",
    secondary:
      "border border-rule bg-card text-graphite hover:border-indigo/45 hover:bg-paper disabled:hover:border-rule disabled:hover:bg-card",
    ghost: "text-graphite/70 hover:bg-graphite/5 hover:text-graphite",
    danger: "border border-ink/35 text-ink hover:bg-ink/5 hover:border-ink/60",
  },
  console: {
    // The accent is a light blue, so its label is the canvas colour, not
    // white — white-on-#6E93D6 fails contrast where near-black passes.
    primary:
      "bg-console-accent text-console-bg hover:brightness-110 active:brightness-95 disabled:hover:brightness-100",
    secondary:
      "border border-console-line bg-console-raised text-console-text hover:border-console-edge hover:bg-console-line/60 disabled:hover:border-console-line disabled:hover:bg-console-raised",
    ghost: "text-console-muted hover:bg-console-raised hover:text-console-text",
    // Amber, not red: the console's destructive action is suspending a
    // shop, which is reversible and should not wear the colour of
    // something that is not.
    danger: "border border-console-amber/40 text-console-amber hover:border-console-amber/70 hover:bg-console-amber/10",
  },
};

const SIZE: Record<Size, string> = {
  sm: "h-8 px-3 text-xs gap-1.5",
  // 36px: comfortably tappable without the chunky look a 44px control
  // gives a dense admin screen. The shop's own counter devices are
  // laptops and phones, so this is the floor, not the ideal.
  md: "h-9 px-4 text-sm gap-2",
};

// One focus treatment per surface. The codebase had seven. The offset
// colour has to match the canvas the button actually sits on, or the
// ring draws a halo of the wrong background around itself.
const FOCUS: Record<Tone, string> = {
  app: "focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-2 focus-visible:ring-offset-paper",
  console:
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent focus-visible:ring-offset-2 focus-visible:ring-offset-console-bg",
};

const BASE =
  "inline-flex select-none items-center justify-center whitespace-nowrap rounded-sm font-medium transition-colors duration-fast ease-out disabled:cursor-not-allowed disabled:opacity-50";

interface CommonProps {
  variant?: Variant;
  size?: Size;
  tone?: Tone;
  className?: string;
  children: React.ReactNode;
}

type ButtonProps = CommonProps &
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> & { href?: never };

type LinkProps = CommonProps &
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "children" | "href"> & { href: string };

export function Button(props: ButtonProps | LinkProps) {
  const { variant = "secondary", size = "md", tone = "app", className = "", children, ...rest } = props;
  const classes = `${BASE} ${SIZE[size]} ${VARIANT[tone][variant]} ${FOCUS[tone]} ${className}`;

  if ("href" in rest && typeof rest.href === "string") {
    const { href, ...anchorProps } = rest as LinkProps;
    return (
      <Link href={href} className={classes} {...anchorProps}>
        {children}
      </Link>
    );
  }

  const { type = "button", ...buttonProps } = rest as ButtonProps;
  return (
    <button type={type} className={classes} {...buttonProps}>
      {children}
    </button>
  );
}
