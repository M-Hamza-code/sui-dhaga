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

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const VARIANT: Record<Variant, string> = {
  primary:
    "bg-indigo text-white shadow-sm hover:bg-indigo-hover active:bg-indigo-hover disabled:hover:bg-indigo",
  secondary:
    "border border-rule bg-card text-graphite hover:border-indigo/45 hover:bg-paper disabled:hover:border-rule disabled:hover:bg-card",
  ghost: "text-graphite/70 hover:bg-graphite/5 hover:text-graphite",
  danger: "border border-ink/35 text-ink hover:bg-ink/5 hover:border-ink/60",
};

const SIZE: Record<Size, string> = {
  sm: "h-8 px-3 text-xs gap-1.5",
  // 36px: comfortably tappable without the chunky look a 44px control
  // gives a dense admin screen. The shop's own counter devices are
  // laptops and phones, so this is the floor, not the ideal.
  md: "h-9 px-4 text-sm gap-2",
};

// One focus treatment, everywhere. The codebase had seven.
const FOCUS =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-2 focus-visible:ring-offset-paper";

const BASE =
  "inline-flex select-none items-center justify-center whitespace-nowrap rounded-sm font-medium transition-colors duration-fast ease-out disabled:cursor-not-allowed disabled:opacity-50";

interface CommonProps {
  variant?: Variant;
  size?: Size;
  className?: string;
  children: React.ReactNode;
}

type ButtonProps = CommonProps &
  Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> & { href?: never };

type LinkProps = CommonProps &
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "children" | "href"> & { href: string };

export function Button(props: ButtonProps | LinkProps) {
  const { variant = "secondary", size = "md", className = "", children, ...rest } = props;
  const classes = `${BASE} ${SIZE[size]} ${VARIANT[variant]} ${FOCUS} ${className}`;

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
