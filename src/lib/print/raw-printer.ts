import { spawn } from "node:child_process";
import { writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

// Server-side transport: hand a finished ESC/POS byte stream to the
// operating system's print spooler, untouched.
//
// "Untouched" is the whole requirement. A thermal printer driver will
// happily rasterise, scale and re-paginate anything it thinks is a
// document — which is exactly what the browser path suffers from. These
// bytes are already dots and cut commands; any driver processing applied
// to them corrupts them. So each platform below uses its RAW/pass-through
// path specifically.
//
// This runs only on the server. Because the shop runs the app on the same
// Windows laptop the BC-86AC is plugged into, "the server" and "the
// machine with the printer" are the same box, which is what makes a
// localhost API route sufficient and a separate bridge service
// unnecessary.
//
// NOT VERIFIED ON HARDWARE: this file was written on macOS against a
// printer attached to a Windows laptop that the author had no access to.
// The ESC/POS bytes it transports are byte-for-byte asserted by
// test-upgrade-escpos-encoder.mjs; the delivery below is written to the
// documented Win32 spooler API but has not been run against the real
// BC-86AC. Treat the first live run as the actual test.

export class RawPrintError extends Error {
  constructor(message: string, readonly detail?: string) {
    super(message);
    this.name = "RawPrintError";
  }
}

/**
 * A Windows printer name must be a plain queue name, not a path or a
 * command fragment. It is passed to PowerShell as a bound parameter
 * rather than interpolated into a command string, but it is validated
 * here as well: the value comes from configuration, and configuration on
 * a shop counter machine gets edited by hand.
 */
function assertSafePrinterName(name: string): void {
  if (!name || name.length > 220) {
    throw new RawPrintError("Printer name is empty or implausibly long.");
  }
  // Windows forbids these in a printer share/queue name anyway; rejecting
  // them here means a malformed config fails with a clear message instead
  // of a confusing spooler error.
  if (/["`$;\r\n\u0000]/.test(name)) {
    throw new RawPrintError(`Printer name contains characters that are not valid in a queue name: ${JSON.stringify(name)}`);
  }
}

/**
 * The Win32 spooler sequence for a pass-through job:
 *   OpenPrinter -> StartDocPrinter(level 1, pDataType "RAW")
 *               -> StartPagePrinter -> WritePrinter -> End... -> ClosePrinter
 *
 * `pDataType = "RAW"` is the load-bearing part. It tells the spooler the
 * job is already in the device's own language and must not be handed to
 * the printer driver's rendering path. Without it the Black Copper driver
 * would try to interpret our dot rows as a document to lay out.
 *
 * Written as an inline C# type compiled by Add-Type, rather than shelling
 * out to `copy /B \\localhost\share`, because the copy approach requires
 * the printer to be shared over SMB and silently depends on the share's
 * own datatype defaults. This path needs neither sharing nor a second
 * "Generic / Text Only" queue.
 */
const WINDOWS_RAW_PRINT_SCRIPT = String.raw`
param([Parameter(Mandatory=$true)][string]$PrinterName,
      [Parameter(Mandatory=$true)][string]$Path)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.IO;
using System.Runtime.InteropServices;
public static class SuiDhagaRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool OpenPrinter(string src, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, byte[] pBytes, int dwCount, out int dwWritten);

  public static void SendFile(string printerName, string path) {
    byte[] bytes = File.ReadAllBytes(path);
    IntPtr hPrinter;
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero))
      throw new Exception("OpenPrinter failed for '" + printerName + "' (Win32 error " + Marshal.GetLastWin32Error() + "). Check the queue name in Settings > Printers.");
    try {
      DOCINFO di = new DOCINFO();
      di.pDocName = "Sui Dhaga Work Order";
      di.pDataType = "RAW";
      if (!StartDocPrinter(hPrinter, 1, di))
        throw new Exception("StartDocPrinter failed (Win32 error " + Marshal.GetLastWin32Error() + ").");
      try {
        if (!StartPagePrinter(hPrinter))
          throw new Exception("StartPagePrinter failed (Win32 error " + Marshal.GetLastWin32Error() + ").");
        try {
          int written;
          if (!WritePrinter(hPrinter, bytes, bytes.Length, out written))
            throw new Exception("WritePrinter failed (Win32 error " + Marshal.GetLastWin32Error() + ").");
          if (written != bytes.Length)
            throw new Exception("Spooler accepted only " + written + " of " + bytes.Length + " bytes.");
        } finally { EndPagePrinter(hPrinter); }
      } finally { EndDocPrinter(hPrinter); }
    } finally { ClosePrinter(hPrinter); }
  }
}
"@
[SuiDhagaRawPrinter]::SendFile($PrinterName, $Path)
`;

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    // No shell: arguments are passed as an argv array, so a printer name
    // containing a space (very common — "Black Copper 80 V1.1") needs no
    // quoting and cannot be reinterpreted as another command.
    const child = spawn(command, args, { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (error) => reject(new RawPrintError(`Could not start ${command}.`, error.message)));
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new RawPrintError(`${command} exited with code ${code}.`, stderr.trim() || undefined));
    });
  });
}

/**
 * Send a finished ESC/POS byte stream to a named printer queue.
 *
 * The bytes go via a temp file rather than stdin because the Windows path
 * needs a path to hand to ReadAllBytes, and because a half-written stdin
 * pipe on a spooler handle is a far worse failure than a leftover temp
 * file. The temp file is removed in a finally, including on failure.
 */
export async function sendRawToPrinter(printerName: string, bytes: Uint8Array): Promise<void> {
  assertSafePrinterName(printerName);
  if (bytes.length === 0) {
    throw new RawPrintError("Refusing to send an empty print job.");
  }

  const file = path.join(tmpdir(), `sui-dhaga-print-${randomUUID()}.bin`);
  await writeFile(file, bytes);

  try {
    if (process.platform === "win32") {
      await run("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        WINDOWS_RAW_PRINT_SCRIPT,
        "-PrinterName",
        printerName,
        "-Path",
        file,
      ]);
      return;
    }

    if (process.platform === "darwin" || process.platform === "linux") {
      // CUPS pass-through. Present so the path can be exercised off the
      // shop's machine during development; the shop itself is Windows.
      await run("lp", ["-d", printerName, "-o", "raw", file]);
      return;
    }

    throw new RawPrintError(`Raw printing is not implemented for platform "${process.platform}".`);
  } finally {
    await unlink(file).catch(() => {
      // A leftover temp file in the OS temp directory is harmless and
      // must never mask a real printing error.
    });
  }
}

// ---------------------------------------------------------------------
// Finding the printer
//
// The queue name is only an address — it selects which of the machine's
// print queues to open, and changes nothing about the bytes sent. It is
// therefore detected rather than configured, for one specific reason:
// reinstalling a Windows printer driver frequently renames its queue
// ("Black Copper 80 V1.1 (Copy 1)"), which would silently break a
// hardcoded or hand-typed name at exactly the moment the shop had just
// finished fixing the driver.
//
// THERMAL_PRINTER_NAME remains as an override for when detection picks
// wrong, but nothing needs to be configured for the normal case.
// ---------------------------------------------------------------------

/** Virtual/software queues every Windows install carries. Never a thermal printer, and matching one would send a Work Order into a PDF nobody opens. */
const VIRTUAL_QUEUE_PATTERNS = [
  /print to pdf/i,
  /\bpdf\b/i,
  /onenote/i,
  /\bfax\b/i,
  /\bxps\b/i,
  /document writer/i,
  /send to kindle/i,
  /^cups-pdf$/i,
];

/**
 * Strong signals in priority order: the shop's actual brand first, then
 * the generic vocabulary of 58/80mm receipt hardware.
 *
 * Separators are matched as `[\s_-]*` throughout, not `\s*`: CUPS
 * substitutes underscores for spaces in queue names, so the same printer
 * is "Black Copper 80 V1.1" on Windows and "Black_Copper_80" on
 * macOS/Linux. Matching only spaces silently failed the second form.
 */
const THERMAL_NAME_PATTERNS = [
  /black[\s_-]*copper/i,
  /\bbc[\s_-]?8\d/i,
  /(^|[\s_-])(80|58)[\s_-]*mm($|[\s_-])/i,
  /thermal/i,
  /receipt/i,
  /(^|[\s_-])pos[\s_-]?\d*($|[\s_-])/i,
];

export function isVirtualQueue(name: string): boolean {
  return VIRTUAL_QUEUE_PATTERNS.some((pattern) => pattern.test(name));
}

/**
 * A duplicate queue Windows created rather than reusing the existing
 * one — "Black Copper 80 V1.1 (Copy 1)", "... (Copy 2)" and so on.
 *
 * These appear when a driver is reinstalled, or the printer is plugged
 * into a different USB port, without the old queue being removed. Only
 * one of the set is bound to the live port; the rest are orphans that
 * accept a job and never print it. They are not excluded outright —
 * sometimes the *copy* is the live one and the original is the orphan —
 * but a non-copy is preferred, and the port/offline signals below
 * outrank the name entirely.
 */
export function isDuplicateQueueName(name: string): boolean {
  return /\(\s*copy\s*\d*\s*\)|\s-\s*copy\b|\(\d+\)\s*$/i.test(name);
}

/** What the OS can tell us about one queue. Name alone on CUPS; Windows adds the port and offline flag, which is what makes a live queue distinguishable from an orphaned duplicate. */
export interface PrinterCandidate {
  name: string;
  /** Windows: "USB001", "PORTPROMPT:", "SHRFAX:" etc. A real USB thermal printer is on a USB* port. */
  portName?: string;
  /** Windows: true when the spooler has marked the queue offline — the usual state of an orphaned duplicate whose device is gone. */
  workOffline?: boolean;
}

function asCandidate(entry: string | PrinterCandidate): PrinterCandidate {
  return typeof entry === "string" ? { name: entry.trim() } : { ...entry, name: entry.name.trim() };
}

/** Higher is better. Port and online state outrank the name, because they describe whether the queue can actually print. */
function scoreCandidate(candidate: PrinterCandidate): number {
  let score = 0;
  // A live USB port is the strongest evidence this queue is the one
  // actually wired to the printer.
  if (candidate.portName && /^usb/i.test(candidate.portName)) score += 8;
  // An offline queue is almost always an orphan left behind by a
  // reinstall. Heavily penalised rather than excluded, so a machine
  // where everything reports offline still prints somewhere.
  if (candidate.workOffline === true) score -= 6;
  // Prefer the original over "(Copy 2)" when nothing else separates them.
  if (!isDuplicateQueueName(candidate.name)) score += 2;
  return score;
}

/**
 * Pick the thermal printer out of the machine's queues.
 *
 * Pure and exported so the selection rules can be tested without a
 * printer attached — see test-upgrade-escpos-encoder.mjs.
 *
 * Accepts either plain names or candidates carrying the port/offline
 * metadata Windows provides. With metadata it can tell the live queue
 * from the duplicates a driver reinstall leaves behind; without it, it
 * falls back to matching on the name alone.
 *
 * Deliberately refuses to guess when it genuinely cannot tell: with two
 * unrecognised physical printers and no signal to separate them, picking
 * one at random means a Work Order silently goes to the wrong device. An
 * error naming what it found is more useful than a coin flip.
 */
export function choosePrinter(available: Array<string | PrinterCandidate>): string {
  const real = available.map(asCandidate).filter((c) => c.name.length > 0 && !isVirtualQueue(c.name));

  if (real.length === 0) {
    throw new RawPrintError(
      available.length === 0
        ? "No printers are installed on this machine."
        : `No physical printer found. Only virtual queues are installed: ${available.map((e) => asCandidate(e).name).join(", ")}.`,
    );
  }

  // Name patterns are tried most-specific first; within whichever
  // pattern matches, the port/offline signals decide between the
  // duplicates. `sort` is on a copy of the matches, so enumeration order
  // never silently decides the winner.
  for (const pattern of THERMAL_NAME_PATTERNS) {
    const matches = real.filter((c) => pattern.test(c.name));
    if (matches.length > 0) {
      return [...matches].sort((a, b) => scoreCandidate(b) - scoreCandidate(a))[0].name;
    }
  }

  // Nothing matched by name, but if there is exactly one real printer
  // there is nothing to confuse it with.
  if (real.length === 1) return real[0].name;

  throw new RawPrintError(
    `Could not tell which printer is the thermal one. Set THERMAL_PRINTER_NAME in .env to one of: ${real.map((c) => c.name).join(", ")}.`,
  );
}

function capture(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (error) => reject(new RawPrintError(`Could not run ${command}.`, error.message)));
    child.on("close", (code) =>
      code === 0 ? resolve(stdout) : reject(new RawPrintError(`${command} exited with code ${code}.`, stderr.trim() || undefined)),
    );
  });
}

/**
 * Parse the tab-delimited `Name<TAB>PortName<TAB>WorkOffline` lines the
 * Windows enumeration emits. Pure, so the parsing is testable without
 * Windows.
 *
 * A bare name with no tabs is still accepted — the enumeration command
 * has changed once already, and a parser that returns nothing when it
 * meets the old shape would take thermal printing down silently.
 */
export function parseWindowsPrinterList(stdout: string): PrinterCandidate[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, portName, workOffline] = line.split("\t");
      return {
        name: name.trim(),
        ...(portName?.trim() ? { portName: portName.trim() } : {}),
        ...(workOffline?.trim() ? { workOffline: /^true$/i.test(workOffline.trim()) } : {}),
      };
    })
    .filter((candidate) => candidate.name.length > 0);
}

/**
 * Parse `lpstat -a` output. Each accepting destination is reported as
 * "<name> accepting requests since <date>"; the name is the first token.
 *
 * CUPS reports "lpstat: No destinations added." on a machine with no
 * printers — on stdout or stderr depending on version, and with a
 * non-zero exit. That is an empty list, not a failure, and is filtered
 * here so the caller produces "no printers are installed" rather than
 * "lpstat exited with code 1".
 */
export function parseCupsPrinterList(stdout: string): PrinterCandidate[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^lpstat:/i.test(line) && !/no destinations/i.test(line))
    .map((line) => ({ name: line.split(/\s+/)[0] }))
    .filter((candidate) => candidate.name.length > 0);
}

/** Every print queue installed on this machine, in the OS's own order. Empty when none are installed — never an error for that case. */
export async function listPrinters(): Promise<PrinterCandidate[]> {
  if (process.platform === "win32") {
    // Win32_Printer via CIM rather than Get-Printer: the PrintManagement
    // module that provides Get-Printer is not present on every Windows
    // edition, and this class has been available since long before any
    // machine this app will run on.
    //
    // PortName and WorkOffline come along because a machine that has had
    // its printer driver reinstalled typically carries several queues of
    // the same name ("... (Copy 1)", "(Copy 2)"), only one of which is
    // bound to the live USB port. The name alone cannot tell them apart.
    const out = await capture("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      'Get-CimInstance -ClassName Win32_Printer | ForEach-Object { "$($_.Name)`t$($_.PortName)`t$($_.WorkOffline)" }',
    ]);
    return parseWindowsPrinterList(out);
  }

  if (process.platform === "darwin" || process.platform === "linux") {
    // `lpstat -a` exits non-zero when there are simply no destinations,
    // so its exit code is deliberately ignored and the output parsed
    // either way.
    const out = await capture("lpstat", ["-a"]).catch((error) =>
      error instanceof RawPrintError ? "" : Promise.reject(error),
    );
    return parseCupsPrinterList(out);
  }

  throw new RawPrintError(`Listing printers is not implemented for platform "${process.platform}".`);
}

/** Detection is cached briefly so a multi-slip job does not re-enumerate per print, while still noticing a printer that was renamed, added or removed between jobs. */
const DETECTION_TTL_MS = 60_000;
let cached: { name: string; at: number } | null = null;

/**
 * The queue to print to: the `THERMAL_PRINTER_NAME` override if set,
 * otherwise whatever detection finds.
 *
 * An override is used verbatim and is never checked against the
 * enumerated list — enumeration can be incomplete, and if someone has
 * gone to the trouble of naming a queue explicitly, second-guessing them
 * helps nobody. A wrong name surfaces as a clear OpenPrinter error.
 */
export async function resolvePrinterName(): Promise<string> {
  const override = process.env.THERMAL_PRINTER_NAME?.trim();
  if (override) {
    assertSafePrinterName(override);
    return override;
  }

  if (cached && Date.now() - cached.at < DETECTION_TTL_MS) {
    return cached.name;
  }

  const name = choosePrinter(await listPrinters());
  assertSafePrinterName(name);
  cached = { name, at: Date.now() };
  return name;
}

/** Drop the detection cache — called after a send fails, so a printer renamed mid-session is re-detected on the next attempt rather than failing until restart. */
export function forgetDetectedPrinter(): void {
  cached = null;
}
