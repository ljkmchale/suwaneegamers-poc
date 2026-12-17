/**
 * Which media a signed-out visitor may fetch.
 *
 * The site is members-only, but the sign-in gate and the public /platform tour
 * still need a handful of images. Everything else under /media is member-only:
 * the folder holds photos of real people and recordings of private sessions, and
 * the URLs are guessable. Keep this list as short as the public pages allow.
 *
 * Pure (no fs, no next/*) so the proxy and the route handlers can share it.
 */

const PUBLIC_IMAGE_PREFIXES = ["signin/"];

const PUBLIC_IMAGE_FILES = new Set([
  "suwaneegamers-logo.png",
  "suwaneegamers-logo-v18.png",
  "suwaneegamers-logo-v18-4800p.webp",
  "suwaneegamers-logo-footer.png",
  "battle-scene.webp",
  "gazetteer/cities/dunduar.webp",
  "maps-of-myrdae/locations-map.webp",
]);

function normalizeRelative(rel: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    return null;
  }
  const parts = decoded.split(/[\\/]+/).filter(Boolean);
  // Anything that tries to climb or hide is never public.
  if (parts.some((part) => part === ".." || part === "." || part.startsWith("."))) return null;
  return parts.join("/").toLowerCase();
}

/** `rel` is the path under media/images, e.g. "signin/party-in-step.webp". */
export function isPublicImagePath(rel: string): boolean {
  const normalized = normalizeRelative(rel);
  if (!normalized) return false;
  return (
    PUBLIC_IMAGE_FILES.has(normalized)
    || PUBLIC_IMAGE_PREFIXES.some((prefix) => normalized.startsWith(prefix))
  );
}

/** True when a request path (or a /_next/image `url` value) names a public image. */
export function isPublicMediaUrlPath(urlPath: string): boolean {
  const prefix = "/media/images/";
  if (!urlPath.startsWith(prefix)) return false;
  // Ignore any query string on the source URL.
  const withoutQuery = urlPath.slice(prefix.length).split("?")[0];
  return isPublicImagePath(withoutQuery);
}
