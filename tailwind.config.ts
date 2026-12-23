import type { Config } from "tailwindcss";

// `brand` is the ORIGINAL Step-1 placeholder palette. It is left untouched
// and still powers every screen that hasn't been rebuilt to the final
// design system yet (Steps 1–9's customer/measurement/order pages) — each
// of those gets retired to the tokens below in its own dedicated future
// step, not touched wholesale here.
//
// Step 10 — the FINAL Sui Dhaga design-system palette, taken verbatim from
// the design brief (sui-dhaga-design-brief.md §2) and the authoritative
// UI mockup. New UI (starting with the persistent header) uses these
// tokens directly by name — ink / indigo / paper / card / rule / graphite
// / amber — not `brand`.
const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "#7A2E2E",
          50: "#FBF3F3",
          100: "#F3E0E0",
          200: "#E4B9B9",
          300: "#D19191",
          400: "#B85F5F",
          500: "#7A2E2E",
          600: "#682626",
          700: "#551F1F",
          800: "#421818",
          900: "#301111",
        },
        neutral: {
          25: "#FCFCFC",
        },

        // Headings, labels, print ink — from the order pad's printed red.
        ink: "#7B241C",
        // Primary actions, active nav/interaction states — from the cloth
        // wrap. `hover` is a hand-picked ~15% darker shade for hover/press
        // states; there is no full numbered scale because the brief only
        // specifies these two.
        indigo: {
          DEFAULT: "#1F3A63",
          hover: "#17304F",
        },
        // Page background — slightly warm, like newsprint.
        paper: "#FBF7F0",
        // Input/card surfaces.
        card: "#FFFFFF",
        // Hairlines, table dividers.
        rule: "#D8CFC2",
        // Body text and, critically, all numerals.
        graphite: "#2B2724",
        // Reserved for attention states only (overdue, changed values,
        // outstanding balance) — never a routine "in progress" color.
        amber: {
          DEFAULT: "#C87A0E",
        },
        // Step 46 (Step 44 redesign plan §8) — the one deliberately added
        // token: a restrained, muted green for genuinely positive/
        // completed states (Ready orders, the Dashboard's own status
        // reads). Picked to sit in the same low-saturation, "heritage"
        // family as the rest of the palette, not a bright/marketing
        // green — used sparingly, never as a second primary color.
        success: {
          DEFAULT: "#3F7A56",
        },

        // ── Stitch Hub operator console ───────────────────────────────
        // The console is a different product surface from the shop app:
        // an operator looking at every business on the platform, not a
        // tailor taking a measurement. It runs on a near-black canvas
        // because that is what a dense, data-first control surface reads
        // best on — and because nobody should ever mistake the screen
        // that can suspend a business for the one that takes an order.
        //
        // The shop app's own tokens are unusable here: #1F3A63 indigo on
        // a dark canvas is nearly invisible, and #7B241C ink reads as an
        // error. These are the SAME HUES lifted into legibility against
        // black, not a second unrelated palette.
        console: {
          // Page canvas, then two raised surfaces: panels, and controls
          // sitting on panels.
          bg: "#0A0A0B",
          surface: "#121214",
          raised: "#18181B",
          // Hairlines. `line` is the resting divider, `edge` the hover
          // and focus state.
          line: "#26262A",
          edge: "#3A3A41",
          // Type: primary, secondary, and the faintest label tier.
          text: "#FAFAFA",
          muted: "#A1A1AA",
          faint: "#71717A",
          // Interactive accent — the shop app's indigo, lifted until it
          // passes contrast on #0A0A0B.
          accent: "#6E93D6",
          "accent-dim": "#2A3A57",
        },
        // Attention and positive, lifted the same way for the console.
        "console-amber": "#E3A446",
        "console-success": "#56B084",
      },
      // ── One radius scale ─────────────────────────────────────────
      // The app had five radii in play (none / sm / md / lg / full) with
      // no rule about which went where, so a button on one screen was a
      // different shape from the same button on another.
      //
      // `sm` stays the name every one of the ~250 existing call sites
      // already uses — it is redefined from 2px to 4px rather than
      // renamed, which modernises the whole surface in one line instead
      // of in 250 edits. 2px read as "unstyled"; 4px reads as chosen.
      // The ledger-paper character this app deliberately has comes from
      // its hairlines and its type, not from sharp corners.
      borderRadius: {
        none: "0",
        sm: "0.25rem", // controls, inputs, cards — the default
        DEFAULT: "0.375rem",
        md: "0.375rem", // panels and anything that groups controls
        lg: "0.5rem", // the largest container; modals, chart panels
        full: "9999px", // pills and dots only
      },

      // ── Elevation ────────────────────────────────────────────────
      // Three steps, all low and neutral-tinted rather than black, so a
      // raised surface reads as lifted paper and not as a drop shadow
      // from 2010. `focus` is the ring every interactive element uses.
      boxShadow: {
        sm: "0 1px 2px rgba(43, 39, 36, 0.05)",
        DEFAULT: "0 1px 3px rgba(43, 39, 36, 0.08), 0 1px 2px rgba(43, 39, 36, 0.04)",
        md: "0 4px 12px rgba(43, 39, 36, 0.08), 0 1px 3px rgba(43, 39, 36, 0.05)",
        lg: "0 12px 32px rgba(43, 39, 36, 0.12), 0 2px 8px rgba(43, 39, 36, 0.06)",
      },

      // ── Motion ───────────────────────────────────────────────────
      // One easing and two durations. Interface motion exists to show
      // causality — this moved because you did that — so it is fast
      // enough to feel like a response and never long enough to wait on.
      transitionTimingFunction: {
        out: "cubic-bezier(0.16, 1, 0.3, 1)",
      },
      transitionDuration: {
        fast: "120ms",
        base: "180ms",
      },
      keyframes: {
        "fade-up": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
      },
      animation: {
        "fade-up": "fade-up 180ms cubic-bezier(0.16, 1, 0.3, 1)",
        shimmer: "shimmer 1.6s infinite",
      },

      fontFamily: {
        // English UI — IBM Plex Sans replaces the old (never actually
        // loaded) "Inter" reference.
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        // Urdu measurement labels on screen.
        naskh: ["var(--font-naskh)", "serif"],
        // Print headings and the shop name / brand mark.
        nastaliq: ["var(--font-nastaliq)", "serif"],
      },
    },
  },
  plugins: [],
};

export default config;
