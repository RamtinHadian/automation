/**
 * Every picture that is uploaded is turned into WebP in the browser first, so it takes far less room on the server and in the backups.
 * Big pictures are also scaled down (the longest side at most `maxSide` pixels). A transparent picture stays transparent. Only JPEG, PNG and BMP
 * pictures are converted; PDFs, GIFs, SVGs and files that are already WebP go as they are. If the WebP would not be smaller, the original is kept.
 */
export async function toWebpIfImage(file: File, maxSide = 2560, quality = 0.82): Promise<File> {
  if (!/^image\/(jpeg|png|bmp)$/i.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    if (!g) return file;
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const blob: Blob | null = await new Promise((ok) => c.toBlob((b) => ok(b), 'image/webp', quality));
    if (!blob || blob.type !== 'image/webp' || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp', lastModified: Date.now() });
  } catch {
    return file;
  }
}
