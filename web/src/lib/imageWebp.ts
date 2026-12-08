/**
 * Every picture that is put into the system becomes WebP at once, in the browser, before it is sent: smaller to store and to open.
 * Big pictures are scaled down (the longest side at most `maxSide` pixels). A transparent picture stays transparent.
 * Accepted: JPEG, PNG, BMP, AVIF, and the iPhone formats HEIC / HEIF (Safari reads them itself; other browsers get them through a small converter that is
 * loaded only when such a picture is chosen). PDFs, SVGs, GIFs (they may move) and files that are already WebP go as they are.
 * A JPEG/PNG is kept as it was if its WebP would not be smaller.
 */
const IMG_EXT = /\.(jpe?g|jfif|png|bmp|avif|heic|heif|hif)$/i;
const isHeic = (f: File) => /image\/hei[cf]/i.test(f.type) || /\.(heic|heif|hif)$/i.test(f.name);

/** true when the file is a picture this module can turn into WebP (a phone often sends an empty type, so the name counts too) */
export const isConvertibleImage = (f: File) => /^image\/(jpeg|png|bmp|avif|hei[cf])$/i.test(f.type) || IMG_EXT.test(f.name);

const decode = async (file: File): Promise<ImageBitmap> => {
  const opts = { imageOrientation: 'from-image' } as ImageBitmapOptions;
  try {
    return await createImageBitmap(file, opts);
  } catch (e) {
    if (!isHeic(file)) throw e;
    const mod = await import('heic2any');
    const out = await (mod.default as unknown as (o: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]>)({ blob: file, toType: 'image/jpeg', quality: 0.92 });
    return await createImageBitmap(Array.isArray(out) ? out[0] : out, opts);
  }
};

export async function toWebpIfImage(file: File, maxSide = 2560, quality = 0.82): Promise<File> {
  if (!isConvertibleImage(file)) return file;
  try {
    const bmp = await decode(file);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    if (!g) return file;
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const blob: Blob | null = await new Promise((ok) => c.toBlob((b) => ok(b), 'image/webp', quality));
    if (!blob || blob.type !== 'image/webp') return file;
    // only a JPEG/PNG may stay as it was; the other formats (HEIC, AVIF, BMP…) are never accepted by the server as they are
    if (/^image\/(jpeg|png)$/i.test(file.type) && blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp', lastModified: Date.now() });
  } catch {
    return file;
  }
}
