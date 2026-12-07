import { code128Svg, latinDigits } from './code128';
import { toPersianDigits } from './jalali';
import { printHtml } from './contractHtml';
import { fontCss } from './labelFont';

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface LabelProduct { title: string; code: string; barcode?: string; unit?: string }

/** What the barcode of a product says: its own barcode when one is written, else its code (so EVERY product has a linear barcode). */
export const barcodeValueOf = (p: { code: string; barcode?: string }) => latinDigits((p.barcode || '').trim() || (p.code || '').trim());

/** Does a scanned text (the scanner types it like a keyboard) belong to this product? The code or the barcode, digits in any script, upper or lower case. */
export const matchesScan = (p: { code?: string; barcode?: string }, scanned: string) => {
  const s = latinDigits(scanned).trim().toLowerCase();
  return !!s && (latinDigits(p.code || '').trim().toLowerCase() === s || latinDigits(p.barcode || '').trim().toLowerCase() === s);
};

/** The sticky labels of products on an A4 sheet (3 × 8): the name, the Code 128 bar code and its number under it. Printed through the browser's print window. */
export function buildProductLabelsHtml(list: LabelProduct[]): string {
  const cells = list.filter((p) => barcodeValueOf(p)).map((p) => `<div class="l"><div class="t">${esc(p.title)}</div>${code128Svg(barcodeValueOf(p), 44)}<div class="c">${esc(toPersianDigits(barcodeValueOf(p)))}</div></div>`).join('');
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>برچسب بارکد کالا</title><style>${fontCss()}
  @page { size: A4; margin: 8mm; } * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: 'Vazirmatn', Tahoma, sans-serif; color: #000; }
  .g { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; }
  .l { height: 34mm; padding: 2.5mm 3mm; border: 0.3mm dashed #bbb; display: flex; flex-direction: column; justify-content: space-between; break-inside: avoid; overflow: hidden; }
  .t { font-size: 8.5pt; font-weight: 700; line-height: 1.5; max-height: 10mm; overflow: hidden; text-align: center; }
  .c { font-size: 8.5pt; text-align: center; direction: ltr; letter-spacing: 1px; }
  svg { width: 100%; }
  </style></head><body><div class="g">${cells}</div></body></html>`;
}

export const printProductLabels = (list: LabelProduct[]) => printHtml(buildProductLabelsHtml(list));
