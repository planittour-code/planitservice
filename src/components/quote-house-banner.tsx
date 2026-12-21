import { Camera } from "lucide-react";
import { useRef } from "react";
import { LiveMapGallery } from "@/components/live-map-gallery";
import { uploadedPhotoSrcs } from "@/lib/housefile/live-map-gallery";
import { compressImage } from "@/lib/housefile/image";
import { toast } from "sonner";

export const MAPLE_DEMO = {
  address: "142 Maple Street",
  city: "Marietta",
  state: "GA",
  zip: "30064",
  name: "Margaret Hale",
  photo: "/houses/maple-front.jpg",
  facts: {
    year_built: "1924",
    square_feet: "1840",
    stories: "1.5",
  },
};

const HOUSE_PHOTO_MAX = 8;

export function QuoteHouseBanner({
  guest,
  address,
  city,
  state,
  zip,
  name,
  photo,
  photos,
  lat,
  lng,
  onAddPhoto,
  onRemovePhoto,
}: {
  guest: boolean;
  address: string;
  city: string;
  state: string;
  zip: string;
  name?: string;
  photo: string | null;
  photos?: string[];
  lat?: number | null;
  lng?: number | null;
  onAddPhoto?: (src: string) => void;
  onRemovePhoto?: (src: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const place = [city, state, zip].filter(Boolean).join(" ");
  const line = address || "Enter the job address";
  // The live address map is image #1; uploaded photos follow as #2, #3, ...
  const gallery = uploadedPhotoSrcs(photos?.length ? photos : photo ? [photo] : []).slice(
    0,
    HOUSE_PHOTO_MAX,
  );
  const hasAddress = Boolean(address?.trim());
  const canAdd = Boolean(onAddPhoto) && gallery.length < HOUSE_PHOTO_MAX;

  async function onPick(files: FileList | null) {
    if (!files?.length || !onAddPhoto) return;
    const room = HOUSE_PHOTO_MAX - gallery.length;
    try {
      for (const file of Array.from(files).slice(0, room)) {
        onAddPhoto(await compressImage(file, 1000));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add photo");
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const addControl = canAdd ? (
    <label className="inline-flex h-7 cursor-pointer items-center gap-2 rounded-md bg-card/95 px-2 text-xs font-medium shadow-[var(--shadow-border)]">
      <Camera className="size-4" />
      Add photo
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        onChange={(e) => void onPick(e.target.files)}
      />
    </label>
  ) : null;

  return (
    <figure className="overflow-hidden rounded-xl bg-card shadow-[var(--shadow-border)]">
      {hasAddress || gallery.length ? (
        <div className="p-0">
          <LiveMapGallery
            address={address}
            city={city}
            state={state}
            zip={zip}
            lat={lat}
            lng={lng}
            photos={gallery.map((src) => ({ src }))}
            frameClassName=""
            className="[&>ul]:px-3 [&>ul]:pt-3"
            overlay={
              addControl ? (
                <div
                  className={hasAddress ? "absolute top-3 right-3" : "absolute right-3 bottom-3"}
                >
                  {addControl}
                </div>
              ) : null
            }
            onRemovePhoto={onRemovePhoto}
          />
        </div>
      ) : canAdd ? (
        <label className="flex aspect-[16/9] cursor-pointer flex-col items-center justify-center gap-2 bg-muted text-sm text-muted-foreground">
          <Camera className="size-6 text-primary" />
          Add up to {HOUSE_PHOTO_MAX} house photos
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(e) => void onPick(e.target.files)}
          />
        </label>
      ) : (
        <div className="flex aspect-[16/9] flex-col items-center justify-center gap-2 bg-muted text-sm text-muted-foreground">
          <Camera className="size-6 text-primary" />
          House photo
        </div>
      )}
      <figcaption className="space-y-0.5 px-4 py-3">
        <p className="font-display text-xl font-medium">{line}</p>
        <p className="text-sm text-muted-foreground">
          {place || (guest ? "" : "City and state")}
          {name ? ` · ${name}` : ""}
          {onAddPhoto ? ` · ${gallery.length} of ${HOUSE_PHOTO_MAX} photos` : ""}
        </p>
      </figcaption>
    </figure>
  );
}
