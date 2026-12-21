import { ChevronLeft, ChevronRight, Map as MapIcon, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { StreetView } from "@/components/street-view";
import { aerialUrl } from "@/lib/housefile/geocode";
import { clampSlideIndex, liveMapFirstSlides } from "@/lib/housefile/live-map-gallery";
import { cn } from "@/lib/utils";

export type GalleryPhoto = {
  src: string;
  id?: string;
  caption?: string | null;
  category?: string | null;
};

/**
 * Address gallery with the live map / Street View kept as image #1 and every
 * uploaded photo after it as #2, #3, ... Thumbnails and arrows switch between
 * the live map and the photos. The map is rendered live, never saved as a photo.
 */
export function LiveMapGallery({
  address,
  city,
  state,
  zip,
  lat,
  lng,
  photos,
  className,
  frameClassName = "rounded-xl shadow-[var(--shadow-border)]",
  overlay,
  showLiveMap = true,
  onRemovePhoto,
}: {
  address: string;
  city: string;
  state: string;
  zip: string;
  lat?: number | null;
  lng?: number | null;
  photos: readonly GalleryPhoto[];
  className?: string;
  frameClassName?: string;
  /** Extra controls drawn over the main image (for example "Add photo"). */
  overlay?: ReactNode;
  showLiveMap?: boolean;
  /** When set, uploaded photos get a remove button. The live map never does. */
  onRemovePhoto?: (src: string) => void;
}) {
  const hasLiveMap = showLiveMap && Boolean(address?.trim());
  const slides = liveMapFirstSlides(photos, hasLiveMap);
  const [selected, setSelected] = useState(0);
  const index = clampSlideIndex(selected, slides.length);
  const current = slides[index];

  if (!current) return null;

  const total = slides.length;
  const go = (next: number) => setSelected(((next % total) + total) % total);
  const placed = typeof lat === "number" && typeof lng === "number";

  return (
    <div className={cn("space-y-2", className)}>
      <div className={cn("relative overflow-hidden bg-muted", frameClassName)}>
        {current.kind === "map" ? (
          <StreetView lat={lat} lng={lng} address={address} city={city} state={state} zip={zip} />
        ) : (
          <img
            src={current.photo.src}
            alt={current.photo.caption || address}
            className="aspect-[16/9] min-h-40 w-full object-cover"
          />
        )}
        {total > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous image"
              onClick={() => go(index - 1)}
              className="absolute top-1/2 left-2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-card/90 shadow-[var(--shadow-border)]"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              aria-label="Next image"
              onClick={() => go(index + 1)}
              className="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-card/90 shadow-[var(--shadow-border)]"
            >
              <ChevronRight className="size-5" />
            </button>
            <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-card/95 px-2 py-1 text-xs font-medium shadow-[var(--shadow-border)]">
              {current.kind === "map" ? "Live map" : "Photo"} · {index + 1} of {total}
            </span>
          </>
        )}
        {overlay}
      </div>
      {total > 1 && (
        <ul className="flex gap-1.5 overflow-x-auto pb-1" aria-label="Images">
          {slides.map((slide, i) => (
            <li
              className="relative"
              key={
                slide.kind === "map"
                  ? "live-map"
                  : (slide.photo.id ?? `${slide.photo.src.slice(0, 32)}-${i}`)
              }
            >
              <button
                type="button"
                onClick={() => setSelected(i)}
                aria-label={
                  slide.kind === "map" ? "Show live map (image 1)" : `Show photo ${slide.position}`
                }
                aria-current={i === index}
                className={cn(
                  "relative block h-14 w-20 overflow-hidden rounded-md bg-muted shadow-[var(--shadow-border)]",
                  i === index && "ring-2 ring-ring",
                )}
              >
                {slide.kind === "map" ? (
                  placed ? (
                    <img src={aerialUrl(lat, lng)} alt="" className="size-full object-cover" />
                  ) : (
                    <span className="grid size-full place-items-center text-muted-foreground">
                      <MapIcon className="size-5" />
                    </span>
                  )
                ) : (
                  <img src={slide.photo.src} alt="" className="size-full object-cover" />
                )}
                <span className="absolute bottom-0.5 left-0.5 rounded bg-card/90 px-1 text-[10px] font-semibold leading-4">
                  {slide.kind === "map" ? "Map" : slide.position}
                </span>
              </button>
              {slide.kind === "photo" && onRemovePhoto ? (
                <button
                  type="button"
                  aria-label={"Remove photo " + slide.position}
                  onClick={() => onRemovePhoto(slide.photo.src)}
                  className="absolute top-0 right-0 grid size-6 place-items-center rounded-bl-md bg-background/90"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
