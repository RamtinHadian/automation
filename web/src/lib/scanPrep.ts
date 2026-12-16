/**
 * Prepares a scanned letter before it is sent to the server: a picture becomes a WebP (much smaller), a big PDF is rebuilt from lighter page pictures
 * when that saves at least 30 %, and the first page / the picture becomes a small WebP thumbnail. Everything happens in the browser.
 */
export interface PreparedScan { scan: Blob; name: string; type: string; thumb: Blob | null; originalSize: number; note: string; aiImage?: string; text?: string }

const toBlob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((res) => c.toBlob(res, type, q));
const kb = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' مگابایت' : Math.max(1, Math.round(n / 1024)) + ' کیلوبایت');
export const sizeText = kb;

let pdfLib: Promise<typeof import('pdfjs-dist')> | null = null;
export const loadPdfJs = () => {
  if (!pdfLib) {
    pdfLib = (async () => {
      const lib = await import('pdfjs-dist');
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      lib.GlobalWorkerOptions.workerSrc = worker;
      return lib;
    })();
  }
  return pdfLib;
};

const canvasOf = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

async function fromImage(file: File): Promise<PreparedScan> {
  const bmp = await createImageBitmap(file);
  const draw = (maxSide: number) => {
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = canvasOf(bmp.width * k, bmp.height * k);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return c;
  };
  const aiImage = draw(1400).toDataURL('image/jpeg', 0.72);
  const big = await toBlob(draw(2400), 'image/webp', 0.8);
  const thumb = await toBlob(draw(360), 'image/webp', 0.7);
  bmp.close?.();
  const base = file.name.replace(/\.[^.]+$/, '') || 'scan';
  if (big && big.type === 'image/webp' && big.size < file.size) {
    return { scan: big, aiImage, name: base + '.webp', type: 'image/webp', thumb, originalSize: file.size, note: `به WebP تبدیل شد: ${kb(file.size)} ← ${kb(big.size)}` };
  }
  return { scan: file, aiImage, name: file.name, type: ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? file.type : 'application/octet-stream', thumb, originalSize: file.size, note: 'حجم عکس از قبل کم بود و همان ماند' };
}

async function fromPdf(file: File): Promise<PreparedScan> {
  const lib = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await lib.getDocument({ data: data.slice() }).promise;
  const render = async (n: number, width: number) => {
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const scale = Math.min(2.5, width / v1.width);
    const vp = page.getViewport({ scale });
    const c = canvasOf(vp.width, vp.height);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport: vp }).promise;
    return { c, w: v1.width, h: v1.height };
  };
  const first = await render(1, 360);
  const thumb = await toBlob(first.c, 'image/webp', 0.7);
  // what the AI reads: the text layer of the first pages (if the PDF has one) and the first page as a picture
  let text = '';
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 5); i++) { const tc = await (await doc.getPage(i)).getTextContent(); text += tc.items.map((x) => ('str' in x ? x.str : '')).join(' ') + '\n'; }
  } catch { /* no text layer */ }
  const aiPage = await render(1, 1400);
  let out: PreparedScan = { scan: file, name: file.name, type: 'application/pdf', thumb, originalSize: file.size, note: '', aiImage: aiPage.c.toDataURL('image/jpeg', 0.72), text: text.trim().length > 40 ? text.trim() : undefined };
  if (file.size > 1.2 * 1048576 && doc.numPages <= 60) {
    try {
      const { jsPDF } = await import('jspdf');
      let pdf: InstanceType<typeof jsPDF> | null = null;
      for (let i = 1; i <= doc.numPages; i++) {
        const p = await render(i, 1400);
        const fmt: [number, number] = [p.w, p.h];
        const ori = p.w > p.h ? 'l' : 'p';
        if (!pdf) pdf = new jsPDF({ unit: 'pt', format: fmt, orientation: ori, compress: true });
        else pdf.addPage(fmt, ori);
        pdf.addImage(p.c.toDataURL('image/jpeg', 0.62), 'JPEG', 0, 0, p.w, p.h, undefined, 'FAST');
      }
      const blob = pdf ? pdf.output('blob') : null;
      if (blob && blob.size < file.size * 0.7) {
        out = { ...out, scan: blob, note: `PDF سبک شد: ${kb(file.size)} ← ${kb(blob.size)} (صفحه‌ها تصویری شدند و متن آن‌ها دیگر قابل انتخاب نیست)` };
      } else out.note = 'PDF همان ماند (سبک‌کردنش سودی نداشت)';
    } catch { out.note = 'PDF همان ماند'; }
  } else out.note = 'حجم PDF کم است و همان ماند';
  doc.destroy?.();
  return out;
}

export async function prepareScan(file: File): Promise<PreparedScan> {
  if (file.type.startsWith('image/')) return fromImage(file);
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return fromPdf(file);
  return { scan: file, name: file.name, type: 'application/octet-stream', thumb: null, originalSize: file.size, note: '' };
}
