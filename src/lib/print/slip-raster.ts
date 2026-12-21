"use client";

// Browser half of the ESC/POS path: take the Work Order slips already on
// the page and turn each into a 576-dot 1-bit bitmap the thermal head can
// burn.
//
// Crucially this rasterises the REAL rendered slip — the same DOM the
// on-screen preview shows, produced by the same shared WorkOrderSlips
// component the online and offline routes both render. There is no second
// "printer layout" to keep in sync with the screen one: what you see is
// literally what gets photographed into dots. That is the main reason
// this is a DOM rasterisation rather than a hand-drawn canvas layout.
//
// modern-screenshot does the one genuinely hard part: it inlines the
// self-hosted Noto Nastaliq Urdu woff2 (next/font serves it from a hashed
// URL) and the design photos into the SVG foreignObject it renders, so
// the canvas is not missing fonts or images. Chrome itself does the
// layout inside that foreignObject, which is what keeps RTL/Nastaliq
// faithful — a hand-rolled canvas text renderer would not get Urdu
// shaping right.
import { domToCanvas } from "modern-screenshot";
import { PRINTABLE_DOTS } from "@/lib/print/escpos";
import { rgbaToRaster, trimTrailingBlank } from "@/lib/print/dither";
import { SLIP_RASTER_ATTR } from "@/lib/print/slip-marker";

/** One slip, ready to POST to /api/print/thermal. `data` is the packed 1bpp bitmap, base64-encoded. */
export interface EncodedSlip {
  height: number;
  data: string;
}

function toBase64(bytes: Uint8Array): string {
  // Chunked: String.fromCharCode(...bytes) on a ~90KB slip blows the
  // argument limit and throws "Maximum call stack size exceeded".
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/**
 * Rasterise one slip element to a packed 1bpp bitmap.
 *
 * The element is laid out at 72mm (~272 CSS px); the head wants 576 dots
 * across the same 72mm. So it is rendered at a scale of 576/clientWidth —
 * computed from the element's real measured width rather than assumed, so
 * this stays correct if the preview width is ever retuned.
 */
export async function rasteriseSlip(element: HTMLElement): Promise<EncodedSlip> {
  const cssWidth = element.getBoundingClientRect().width;
  if (cssWidth < 1) {
    throw new Error("Slip element has no width — it must be visible on screen to be rasterised.");
  }

  const canvas = await domToCanvas(element, {
    scale: PRINTABLE_DOTS / cssWidth,
    // Paper, not transparency. A transparent canvas would be composited
    // to white by the dither step anyway, but being explicit means the
    // intermediate bitmap is inspectable and obviously correct.
    backgroundColor: "#ffffff",
    style: {
      // The slip's screen styling includes a rounded border and card
      // background; on paper the border is the printed rule and the
      // background is the roll itself.
      margin: "0",
    },
  });

  // domToCanvas rounds to whole pixels, which may land a dot either side
  // of 576. The width is fixed by the hardware, so normalise onto a
  // 576-wide canvas rather than sending a mismatched raster.
  const fitted = document.createElement("canvas");
  fitted.width = PRINTABLE_DOTS;
  fitted.height = Math.max(1, Math.round((canvas.height * PRINTABLE_DOTS) / canvas.width));
  const context = fitted.getContext("2d");
  if (!context) throw new Error("Could not get a 2D canvas context for rasterisation.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, fitted.width, fitted.height);
  context.drawImage(canvas, 0, 0, fitted.width, fitted.height);

  const { data } = context.getImageData(0, 0, fitted.width, fitted.height);
  // Atkinson across the whole slip: the photos need it, and text that is
  // already solid black quantises to solid black under it regardless,
  // because a black pixel carries no error to diffuse.
  const bitmap = trimTrailingBlank(rgbaToRaster(data, fitted.width, fitted.height, { mode: "atkinson" }));

  return { height: bitmap.height, data: toBase64(bitmap.data) };
}

/** Rasterise every slip currently rendered inside `root`, in document order. */
export async function rasteriseSlipsIn(root: ParentNode = document): Promise<EncodedSlip[]> {
  const elements = [...root.querySelectorAll<HTMLElement>(`[${SLIP_RASTER_ATTR}]`)];
  if (elements.length === 0) {
    throw new Error("No Work Order slips found on this page to print.");
  }
  // Sequential, not Promise.all: each rasterisation briefly holds a full
  // RGBA canvas of the slip, and the shop's laptop (i5 / 8GB) has no
  // reason to hold four of them at once.
  const slips: EncodedSlip[] = [];
  for (const element of elements) {
    slips.push(await rasteriseSlip(element));
  }
  return slips;
}

export interface ThermalPrintResult {
  ok: boolean;
  printer?: string;
  slips?: number;
  bytes?: number;
  error?: string;
  detail?: string;
}

/**
 * Where the ESC/POS bytes are sent.
 *
 * NOT the app server. The app is hosted (stichhub.co) and the BC-86AC is
 * plugged into the shop's laptop by USB — a server cannot reach a printer
 * on someone else's machine, and asking it to produces exactly the "no
 * printers are installed on this machine" it reported, because on the
 * server that is true.
 *
 * So the target is the print bridge (scripts/print-bridge.mjs) running on
 * the counter machine itself. Chrome treats 127.0.0.1 as a
 * potentially-trustworthy origin, so an https:// page may call it without
 * mixed-content blocking.
 *
 * Overridable from the browser console for a machine using a different
 * port, without a rebuild:
 *     localStorage.setItem("suiDhaga.printBridge", "http://127.0.0.1:9999")
 */
const DEFAULT_BRIDGE_ORIGIN = "http://127.0.0.1:9123";

export function printBridgeOrigin(): string {
  try {
    return window.localStorage.getItem("suiDhaga.printBridge")?.trim() || DEFAULT_BRIDGE_ORIGIN;
  } catch {
    // localStorage can throw in a locked-down browser profile; the
    // default is still perfectly usable.
    return DEFAULT_BRIDGE_ORIGIN;
  }
}

/** True when the bridge is running and reachable. Used to tell "bridge not started" apart from "bridge started but the printer is wrong" — very different things to someone standing at a counter. */
export async function isPrintBridgeReachable(): Promise<boolean> {
  try {
    const response = await fetch(`${printBridgeOrigin()}/health`, { signal: AbortSignal.timeout(2500) });
    return response.ok;
  } catch {
    return false;
  }
}

/** Rasterise the slips on the page and send them to the thermal printer via the local bridge. Returns the bridge's own result rather than throwing, so the caller can show the shop a specific message. */
export async function printSlipsThermally(root: ParentNode = document): Promise<ThermalPrintResult> {
  const slips = await rasteriseSlipsIn(root);

  let response: Response;
  try {
    response = await fetch(`${printBridgeOrigin()}/print`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slips }),
    });
  } catch {
    // A network-level failure here means the bridge is not running, not
    // that printing failed — the shop needs to be told which.
    return {
      ok: false,
      error: "Print helper is not running on this computer.",
      detail: `Start it from the Sui Dhaga folder with "npm run print-bridge", then try again. (Looked for it at ${printBridgeOrigin()}.)`,
    };
  }

  try {
    return (await response.json()) as ThermalPrintResult;
  } catch {
    return { ok: false, error: `Print helper returned ${response.status}.` };
  }
}
