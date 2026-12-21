/**
 * Live address map first, uploaded photos after.
 *
 * Wherever an address shows its live map / Street View, that live view stays
 * item #1 even after photos are added. Uploaded photos follow as #2, #3, ...
 * Nothing is saved to the database for the map: it is always rendered live.
 */

/** ArcGIS World Imagery export used as the StreetView aerial backdrop. */
export const SAVED_MAP_PHOTO_SRC_PREFIX =
  "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export";

/**
 * A static copy of the address map saved as a photo (category "map", or an
 * aerial-export image). The live map replaces these, so they are never listed
 * as uploaded photos.
 */
export function isSavedMapPhoto(photo: { category?: string | null; src?: string | null }) {
  return (
    photo.category === "map" ||
    Boolean(photo.src && photo.src.startsWith(SAVED_MAP_PHOTO_SRC_PREFIX))
  );
}

/** Uploaded photos only, in their original order. */
export function uploadedPhotos<T extends { category?: string | null; src?: string | null }>(
  photos: readonly T[] | null | undefined,
): T[] {
  return (photos ?? []).filter((p) => !isSavedMapPhoto(p));
}

/** Uploaded photo sources only (string lists such as the new-quote house photos). */
export function uploadedPhotoSrcs(srcs: readonly string[] | null | undefined): string[] {
  return (srcs ?? []).filter((src) => !isSavedMapPhoto({ src }));
}

export type MapGallerySlide<T> =
  { kind: "map"; position: 1 } | { kind: "photo"; position: number; photo: T };

/**
 * Slide list for a gallery: the live map as #1 when the address can show one,
 * then every uploaded photo as #2, #3, ... With no address, photos start at #1.
 */
export function liveMapFirstSlides<T extends { category?: string | null; src?: string | null }>(
  photos: readonly T[] | null | undefined,
  hasLiveMap: boolean,
): MapGallerySlide<T>[] {
  const uploaded = uploadedPhotos(photos);
  const slides: MapGallerySlide<T>[] = [];
  if (hasLiveMap) slides.push({ kind: "map", position: 1 });
  for (const photo of uploaded) {
    slides.push({ kind: "photo", position: slides.length + 1, photo });
  }
  return slides;
}

/**
 * Photos for the estimate gallery, uploaded only. When the contractor picked a
 * Featured photo, it leads the uploaded photos (so it is #2, right after the
 * live map). A featured photo that is a saved map copy is ignored.
 */
export function estimateGalleryPhotos<T extends { category?: string | null; src?: string | null }>(
  photos: readonly T[] | null | undefined,
  featuredSrc?: string | null,
): (T | { src: string; category: null })[] {
  const uploaded = uploadedPhotos(photos);
  const featured = featuredSrc?.trim();
  if (!featured || isSavedMapPhoto({ src: featured })) return uploaded;
  const match = uploaded.find((p) => p.src === featured);
  const lead = match ?? { src: featured, category: null };
  return [lead, ...uploaded.filter((p) => p.src !== featured)];
}

/** Keep a selected slide index inside the slide list. */
export function clampSlideIndex(index: number, slideCount: number): number {
  if (!Number.isFinite(index) || index < 0 || slideCount <= 0) return 0;
  return Math.min(Math.floor(index), slideCount - 1);
}
