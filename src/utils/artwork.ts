const COVER_URL_PREFIX = 'onyx-media://cover/';

/**
 * A smaller copy of a cached cover, generated once on demand. Lists use this so
 * they aren't decoding full-size scans for a 34 px square. Anything that isn't a
 * cached cover, such as an image still in a draft, passes through untouched.
 */
export function coverAtSize(artwork: string | null, size: 96 | 512): string | null {
  if (!artwork || !artwork.startsWith(COVER_URL_PREFIX)) return artwork;
  return `${artwork}?size=${size}`;
}

/** Shrinks a picked image so a 12 MP photo doesn't become the cached cover. */
export async function downscaleImage(dataUrl: string, max = 1600): Promise<string> {
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error('could not decode image'));
    img.src = dataUrl;
  });
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.9);
}

/** Picks an image, stores it in the cover cache and returns its url. */
export async function pickCoverImage(): Promise<string | null> {
  const picked = await window.onyx.pickImage();
  if (!picked) return null;
  return window.onyx.storeCover(await downscaleImage(picked));
}
