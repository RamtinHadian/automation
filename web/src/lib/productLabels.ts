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

export type LabelMode = 'sheet' | 'roll';
/** How to print: on an A4 sheet of sticky labels, or on a label-printer roll (one label = one page of its own size). */
export interface LabelOptions {
  mode: LabelMode;
  w: number;        // label width, mm
  h: number;        // label height, mm
  copies: number;   // copies of each product
  fill: boolean;    // sheet only: repeat each product until the whole page is full (ignores `copies`)
  margin: number;   // sheet only: page margin, mm
  skip: number;     // sheet only: labels already used on the first page (skipped)
  showTitle: boolean;
}
export const DEFAULT_LABEL_OPTIONS: LabelOptions = { mode: 'sheet', w: 64, h: 34, copies: 1, fill: false, margin: 8, skip: 0, showTitle: true };
export const LABEL_PRESETS: { name: string; mode: LabelMode; w: number; h: number }[] = [
  { name: 'برگهٔ A4 · ۳ ستون × ۸ ردیف (۶۴×۳۴)', mode: 'sheet', w: 64, h: 34 },
  { name: 'برگهٔ A4 · ۴ ستون × ۱۱ ردیف (۴۸×۲۵)', mode: 'sheet', w: 48, h: 25 },
  { name: 'برگهٔ A4 · ۲ ستون × ۷ ردیف (۹۶×۳۸)', mode: 'sheet', w: 96, h: 38 },
  { name: 'لیبل‌زن ۵۰×۳۰', mode: 'roll', w: 50, h: 30 },
  { name: 'لیبل‌زن ۴۰×۲۵', mode: 'roll', w: 40, h: 25 },
  { name: 'لیبل‌زن ۶۰×۴۰', mode: 'roll', w: 60, h: 40 },
  { name: 'لیبل‌زن ۱۰۰×۵۰', mode: 'roll', w: 100, h: 50 },
];
const KEY = 'hoormand.labelOptions';
export const loadLabelOptions = (): LabelOptions => {
  try { return { ...DEFAULT_LABEL_OPTIONS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...DEFAULT_LABEL_OPTIONS }; }
};
export const saveLabelOptions = (o: LabelOptions) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* storage is off */ } };

const A4 = { w: 210, h: 297 };
/** Columns and rows of labels that fit one page. */
export const sheetGrid = (o: Pick<LabelOptions, 'w' | 'h' | 'margin'>) => ({
  cols: Math.max(1, Math.floor((A4.w - 2 * o.margin) / Math.max(10, o.w))),
  rows: Math.max(1, Math.floor((A4.h - 2 * o.margin) / Math.max(10, o.h))),
});

/** The sticky labels of products: the name, the Code 128 bar code and its number under it. Printed through the browser's print window. */
export function buildProductLabelsHtml(list: LabelProduct[], opt: Partial<LabelOptions> = {}): string {
  const o = { ...DEFAULT_LABEL_OPTIONS, ...opt };
  const w = Math.max(10, o.w), h = Math.max(10, o.h);
  const fs = Math.max(5, Math.min(11, h / 4)); // text size follows the label height
  const titleH = o.showTitle ? h * 0.3 : 0;
  const bh = Math.max(4, h - titleH - fs * 0.45 - 5);
  const one = (p: LabelProduct) => `<div class="l">${o.showTitle ? `<div class="t">${esc(p.title)}</div>` : ''}${code128Svg(barcodeValueOf(p), 1).replace('height:1px', `height:${bh.toFixed(1)}mm`)}<div class="c">${esc(toPersianDigits(barcodeValueOf(p)))}</div></div>`;
  const items = list.filter((p) => barcodeValueOf(p));
  const g = sheetGrid({ w, h, margin: o.margin });
  const perPage = g.cols * g.rows;
  const copies = Math.max(1, Math.min(1000, Math.round(o.copies) || 1));
  let body = '';
  if (o.mode === 'roll') {
    body = items.map((p) => Array.from({ length: copies }, () => `<div class="pg">${one(p)}</div>`).join('')).join('');
  } else {
    const skip = Math.max(0, Math.min(perPage - 1, Math.round(o.skip) || 0));
    // One flat run of labels (each product after the other); "fill" gives every product its own whole page(s).
    const cells: string[] = Array.from({ length: skip }, () => '<div class="l e"></div>');
    items.forEach((p, i) => {
      const n = o.fill ? perPage - (i === 0 ? skip : 0) : copies;
      for (let k = 0; k < n; k++) cells.push(one(p));
      if (o.fill && i < items.length - 1) while (cells.length % perPage) cells.push('<div class="l e"></div>');
    });
    body = `<div class="g">${cells.join('')}</div>`;
  }
  const page = o.mode === 'roll' ? `@page { size: ${w}mm ${h}mm; margin: 0; }` : `@page { size: A4; margin: ${o.margin}mm; }`;
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>برچسب بارکد کالا</title><style>${fontCss()}
  ${page} * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: 'Vazirmatn', Tahoma, sans-serif; color: #000; }
  .g { display: grid; grid-template-columns: repeat(${g.cols}, ${w}mm); grid-auto-rows: ${h}mm; justify-content: start; }
  .pg { width: ${w}mm; height: ${h}mm; break-after: page; page-break-after: always; overflow: hidden; }
  .l { width: ${w}mm; height: ${h}mm; padding: 1.5mm 2.5mm; ${o.mode === 'roll' ? '' : 'border: 0.3mm dashed #ccc;'} display: flex; flex-direction: column; justify-content: space-between; break-inside: avoid; overflow: hidden; }
  .l.e { border-color: transparent; }
  .t { font-size: ${fs}pt; font-weight: 700; line-height: 1.35; max-height: ${titleH.toFixed(1)}mm; overflow: hidden; text-align: center; }
  .c { font-size: ${fs}pt; text-align: center; direction: ltr; letter-spacing: 1px; line-height: 1.1; }
  svg { width: 100%; }
  </style></head><body>${body}</body></html>`;
}

export const printProductLabels = (list: LabelProduct[], opt?: Partial<LabelOptions>) => printHtml(buildProductLabelsHtml(list, opt));
