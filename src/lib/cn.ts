import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Join class names, with later Tailwind utilities beating earlier ones.
 *
 * The app had been doing this with template strings, which works until
 * a caller wants to override something the component already sets —
 * `"px-4" + " " + "px-2"` leaves both in the class list and lets CSS
 * source order decide, which is not something a call site can reason
 * about. twMerge resolves the conflict by intent: the last one wins.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
