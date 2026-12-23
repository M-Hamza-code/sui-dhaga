"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { removeShopLogo, uploadShopLogo } from "@/lib/shop-logo-actions";

// Logo upload for the Settings screen.
//
// The file is downscaled IN THE BROWSER before it is sent. A shop owner
// picks whatever is on their phone — a 4MB camera photo of a signboard
// is the realistic case — and uploading that unchanged would be slow on
// a shop's connection, would be rejected by the server's size limit,
// and would store four megabytes to render a 40px mark. Resizing first
// turns every one of those into a predictable ~30KB PNG, so the limit
// is a backstop rather than something the owner ever meets.
//
// The preview is the resized image, not the original, so what is shown
// is what will be stored.

/** Longest edge after downscaling. Large enough for a printed receipt, small enough to be trivial to store. */
const MAX_EDGE = 512;

export function LogoUpload({ slug, hasLogo }: { slug: string; hasLogo: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Cache-busted on every save so the <img> re-fetches instead of
  // showing the logo that was just replaced.
  const [version, setVersion] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [showing, setShowing] = useState(hasLogo);

  async function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // so picking the same file twice still fires
    if (!file) return;

    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file.");
      return;
    }

    let resized: Blob;
    try {
      resized = await downscale(file);
    } catch {
      setError("That image could not be read. Try a PNG or JPG.");
      return;
    }

    setPreview(URL.createObjectURL(resized));

    const body = new FormData();
    // The three-argument form, rather than wrapping the blob in a
    // `new File(...)`: it attaches the filename without depending on
    // the File constructor at all, which keeps this symmetric with the
    // server's deliberately structural check (see asUpload there).
    body.set("logo", resized, "logo.png");

    startTransition(async () => {
      // try/catch, not just the action's own {ok:false}.
      //
      // A Server Action returns its validation failures as a value, but
      // it can also THROW — a database that rejects the write, a
      // deploy mid-request, a server whose Prisma client has not caught
      // up with a migration. Without this, that rejection is unhandled
      // inside the transition and the whole thing fails in total
      // silence: no error, no toast, no logo, nothing to tell the shop
      // owner their upload did not happen. That is precisely the
      // failure this screen must never have.
      try {
        const result = await uploadShopLogo(body);
        if (!result.ok) {
          setError(result.error);
          setPreview(null);
          toast.error("Logo not saved", result.error);
          return;
        }
        setPreview(null);
        setShowing(true);
        setVersion((v) => v + 1);
        router.refresh();
        toast.success("Logo saved", `It now appears on your sign-in page at /${slug}.`);
      } catch {
        setPreview(null);
        const message = "The server rejected the upload. Try again, and tell your administrator if it keeps happening.";
        setError(message);
        toast.error("Logo not saved", message);
      }
    });
  }

  function onRemove() {
    setError(null);
    startTransition(async () => {
      try {
        await removeShopLogo();
        setShowing(false);
        setPreview(null);
        router.refresh();
        toast.success("Logo removed");
      } catch {
        const message = "The logo could not be removed. Try again.";
        setError(message);
        toast.error("Logo not removed", message);
      }
    });
  }

  const source = preview ?? (showing ? `/api/shops/${slug}/logo?v=${version}` : null);

  return (
    <div className="flex flex-wrap items-start gap-5">
      {/* A fixed frame whether or not there is a logo in it, so the
          layout does not jump when one is added, and so the owner can
          see the shape their mark will actually be shown in. */}
      <div className="flex h-24 w-24 flex-none items-center justify-center overflow-hidden rounded-md border border-rule bg-card">
        {source ? (
          // eslint-disable-next-line @next/next/no-img-element -- a byte-serving route, not a static asset next/image can optimise
          <img src={source} alt="Your shop logo" className="h-full w-full object-contain p-2" />
        ) : (
          <ImagePlus className="h-7 w-7 text-graphite/25" aria-hidden="true" />
        )}
      </div>

      <div className="min-w-[14rem] flex-1">
        <p className="text-sm text-graphite/70">
          Shown on your sign-in page at{" "}
          <span className="font-mono text-xs text-graphite">/{slug}</span> and beside your shop name.
        </p>
        <p className="mt-1 text-xs text-graphite/45">
          A square PNG or JPG works best. Large images are shrunk automatically.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={pending} onClick={() => inputRef.current?.click()}>
            {pending ? "Saving…" : showing ? "Replace logo" : "Upload logo"}
          </Button>
          {showing && !pending && (
            <ConfirmDialog
              destructive
              title="Remove your shop logo?"
              description="Your sign-in page will show the shop name on its own. You can upload a new one whenever you like."
              confirmLabel="Remove logo"
              onConfirm={onRemove}
              trigger={
                <Button variant="ghost" size="sm">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remove
                </Button>
              }
            />
          )}
        </div>

        {error && (
          <p role="alert" className="mt-2 text-xs text-ink">
            {error}
          </p>
        )}

        {/* The real control, kept out of the tab order's way behind the
            button above — a bare file input cannot be styled to match
            anything else on this screen. */}
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={onPick}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

/**
 * Shrinks an image so its longest edge is at most MAX_EDGE, preserving
 * aspect ratio, and re-encodes it as PNG.
 *
 * PNG rather than keeping the source format: a logo is usually flat
 * colour with hard edges, which JPEG's ringing artefacts ruin at small
 * sizes, and PNG keeps transparency so a mark drops onto the dark
 * sign-in panel without a white box around it.
 *
 * An image smaller than MAX_EDGE is still re-encoded rather than passed
 * through — it normalises the format and strips the EXIF a phone photo
 * carries, which is location data the shop did not mean to upload.
 */
async function downscale(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no 2d context");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))), "image/png");
  });
}
