import type { Sql } from "../db";
import { aerialUrl, formatLine, geocodeLine } from "./geocode";

/**
 * The address map (aerial image) saved as a Property Record photo.
 * It is marked with category "map" so every photo list can pin it first.
 */
export const MAP_PHOTO_CATEGORY = "map";
export const MAP_PHOTO_CAPTION = "Address map";
export const MAP_PHOTO_UPLOADED_BY = "map";

/** Public ArcGIS World Imagery export used by the StreetView aerial backdrop (no API key). */
export const MAP_PHOTO_SRC_PREFIX =
  "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export";

export function isMapPhoto(photo: { category?: string | null; src?: string | null }) {
  return (
    photo.category === MAP_PHOTO_CATEGORY ||
    Boolean(photo.src && photo.src.startsWith(MAP_PHOTO_SRC_PREFIX))
  );
}

/** Map photo first, everything else in its original order. */
export function sortPhotosMapFirst<T extends { category?: string | null; src?: string | null }>(
  photos: readonly T[],
): T[] {
  return [...photos.filter(isMapPhoto), ...photos.filter((p) => !isMapPhoto(p))];
}

/** The photo to feature: the saved address map if there is one, else the usual exterior-first pick. */
export function heroPhoto<T extends { category?: string | null; src?: string | null }>(
  photos: readonly T[],
): T | undefined {
  return photos.find(isMapPhoto) ?? photos.find((p) => p.category === "exterior") ?? photos[0];
}

export type MapPhotoAddress = {
  address_line: string;
  city: string;
  state: string;
  zip: string;
};

export type LocateAddress = (
  line: string,
) => Promise<{ lat?: number | null; lng?: number | null }>;

export type EnsureMapPhotoResult = "saved" | "exists" | "no-photos" | "no-map" | "error";

/**
 * When a Property Record has user photos but no saved address map yet, save the
 * aerial map image for its address as a photo. Photo lists order map photos
 * first, so it renders ahead of every user photo. Idempotent: does nothing when
 * a map photo is already on file. Never throws, so adding a photo still works
 * when the address can't be located.
 */
export async function ensureMapPhotoFirst(
  sql: Sql,
  propertyId: string,
  locate: LocateAddress = geocodeLine,
): Promise<EnsureMapPhotoResult> {
  try {
    const rows = await sql<{ category: string; src: string }>`
      select category, src from property_photos where property_id = ${propertyId}
    `;
    if (rows.some(isMapPhoto)) return "exists";
    if (!rows.length) return "no-photos";

    const property = (
      await sql<MapPhotoAddress>`
        select address_line, city, state, zip from properties where id = ${propertyId} limit 1
      `
    )[0];
    if (!property?.address_line?.trim()) return "no-map";

    const hit = await locate(
      formatLine(property.address_line, property.city, property.state, property.zip),
    );
    if (typeof hit.lat !== "number" || typeof hit.lng !== "number") return "no-map";
    if (!Number.isFinite(hit.lat) || !Number.isFinite(hit.lng)) return "no-map";

    // Re-check right before inserting so two quick uploads don't save two maps.
    const again = await sql<{ category: string; src: string }>`
      select category, src from property_photos where property_id = ${propertyId}
    `;
    if (again.some(isMapPhoto)) return "exists";

    await sql`
      insert into property_photos (id, property_id, src, caption, category, uploaded_by)
      values (
        ${crypto.randomUUID()}, ${propertyId}, ${aerialUrl(hit.lat, hit.lng)},
        ${MAP_PHOTO_CAPTION}, ${MAP_PHOTO_CATEGORY}, ${MAP_PHOTO_UPLOADED_BY}
      )
    `;
    return "saved";
  } catch {
    return "error";
  }
}
