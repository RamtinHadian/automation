import fontUrl from 'vazirmatn/fonts/webfonts/Vazirmatn[wght].woff2?url';
import { Contract, ContractSigner, SystemSettings } from '../types';
import { getMinutesConfig } from './minutesConfig';
import { toPersianDigits } from './jalali';
import { formatTaskDate } from './taskDates';
import { formatMoney, unitName } from './money';

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeColor = (c: string, d: string) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : d);
/** Persian digits, and the separator of thousands in Persian form (250,000,000 → ۲۵۰٬۰۰۰٬۰۰۰). */
const fa = (s: string) => toPersianDigits(s.replace(/\d{1,3}(?:,\d{3})+/g, (m) => m.replace(/,/g, '٬')));

/** The look of the contract sheets follows the design chosen for the minutes in the settings (colours, header, logo, tables). */
const baseCss = (settings: SystemSettings) => {
  const d = getMinutesConfig(settings).design;
  const primary = safeColor(d.primary, '#6E1B1B');
  const head = safeColor(d.headFill, '#f3ece6');
  const text = safeColor(d.text, '#1b1b1b');
  return `
  @font-face { font-family: 'Vazirmatn'; src: url('${location.origin}${fontUrl}') format('woff2'); font-weight: 100 900; }
  @page { size: A4 portrait; margin: 12mm 0; }
  * { box-sizing: border-box; }
  :root { --p: ${primary}; --head: ${head}; --line: #b9aca3; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body, table, th, td, p, div, span, b, h1, h2, small { font-family: 'Vazirmatn', Tahoma, sans-serif; }
  body { color: ${text}; font-size: 12.5px; line-height: 2; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .page { width: 210mm; margin: 0 auto; padding: 0 15mm; }
  .head { display: grid; grid-template-columns: 1fr 2fr 1fr; align-items: center; gap: 10px; padding: 0 0 8px; border-bottom: 2px solid var(--p); }
  .head .logo img { max-height: 22mm; max-width: 44mm; object-fit: contain; }
  .head .org { text-align: center; } .head .org b { font-size: 15px; display: block; } .head .org span { font-size: 10.5px; opacity: .75; }
  .head .nums { font-size: 11px; border: 1px solid var(--p); border-radius: 8px; overflow: hidden; }
  .head .nums div { display: flex; justify-content: space-between; gap: 6px; padding: 2px 8px; }
  h1.t { text-align: center; font-size: 22px; margin: 12px 0 2px; color: var(--p); letter-spacing: 1px; }
  .sub { text-align: center; font-size: 14px; font-weight: 800; margin: 0 0 10px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid var(--line); padding: 4px 9px; text-align: right; vertical-align: top; }
  th { background: var(--head); font-weight: 800; }
  td.k { background: var(--head); font-weight: 800; width: 15%; white-space: nowrap; }
  tbody tr:nth-child(even) td:not(.k) { background: #faf7f4; }
  .art { margin: 12px 0 3px; padding: 3px 10px; background: var(--head); border-right: 4px solid var(--p); font-weight: 800; border-radius: 4px; break-after: avoid; }
  .par { margin: 2px 0; text-align: justify; padding: 0 4px; }
  .sign { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 26px; break-inside: avoid; }
  .sign .s { flex: 1 1 40%; }
  table.ct { margin: 8px 0; } table.ct th { text-align: center; } table.ct td { text-align: right; }
  .sign .s { flex: 1; min-height: 34mm; border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; text-align: center; font-weight: 800; }
  .sign .s small { display: block; font-weight: 500; opacity: .75; }
  .foot { margin-top: 14px; border-top: 1px solid var(--line); padding-top: 6px; font-size: 10px; text-align: center; opacity: .75; }
  `;
};

const headHtml = (settings: SystemSettings, numBox: string) => {
  const logo = settings.companyLogoUrl || '';
  const org = settings.companyName || settings.proformaCompanyName || 'نام سازمان';
  const sub = settings.companySubtitle || '';
  return `<div class="head"><div class="logo">${logo ? `<img src="${esc(logo)}" alt="" />` : ''}</div><div class="org"><b>${esc(org)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</div>${numBox}</div>`;
};

const footHtml = (settings: SystemSettings) => {
  const t = [settings.companyAddress, settings.companyPhone, settings.companyWebsite].filter(Boolean).join(' | ');
  return t ? `<div class="foot">${esc(fa(t))}</div>` : '';
};

/** The printable sheet of one contract: logo and company name on top, the particulars in a table, the text in articles, and the signature boxes. */
export function buildContractHtml(c: Contract, settings: SystemSettings, kindLabel: string): string {
  const org = settings.companyName || settings.proformaCompanyName || 'شرکت';
  const date = (c.registeredAt || c.createdAt || '').slice(0, 10);
  const rows: [string, string][] = [
    ['طرف قرارداد', c.partyName || ''], ['نوع قرارداد', kindLabel],
    ['مشخصات طرف قرارداد', c.partyContact || ''], ['موضوع', c.subject || ''],
    ['مبلغ', c.amount ? `${formatMoney(c.amount)} ${unitName()}` : ''], ['مسئول پیگیری', c.ownerName || ''],
    ['تاریخ شروع', c.startDate ? formatTaskDate(c.startDate) : ''], ['تاریخ پایان', c.endDate ? formatTaskDate(c.endDate) : ''],
  ];
  const filled = rows.filter(([, v]) => v);
  const meta = filled.length
    ? `<table>${filled.map((_, i) => (i % 2 === 0 ? `<tr><td class="k">${esc(filled[i][0])}</td><td>${esc(fa(filled[i][1]))}</td>${filled[i + 1] ? `<td class="k">${esc(filled[i + 1][0])}</td><td>${esc(fa(filled[i + 1][1]))}</td>` : '<td class="k"></td><td></td>'}</tr>` : '')).join('')}</table>`
    : '';
  // the text: «ماده» lines become bands, consecutive lines that start with | become a table (the first line is the header), the rest are paragraphs
  const lines = (c.body || '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l, i, a) => l.trim() || (a[i - 1] ?? '').trim());
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*\|/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const cells = lines[i].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((x) => x.trim());
        if (!cells.every((x) => /^:?-{2,}:?$/.test(x))) rows.push(cells);
        i++;
      }
      i--;
      if (rows.length) out.push(`<table class="ct"><thead><tr>${rows[0].map((x) => `<th>${esc(fa(x))}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${rows[0].map((_, k) => `<td>${esc(fa(r[k] ?? ''))}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    out.push(!l.trim() ? '' : /^\s*ماده\s*[\d۰-۹]+/.test(l) ? `<div class="art">${esc(fa(l.trim()))}</div>` : `<div class="par">${esc(fa(l.trim()))}</div>`);
  }
  const body = out.join('');
  const signers: ContractSigner[] = (c.signers || []).filter((x) => x.name?.trim() || x.role?.trim());
  const signBoxes = signers.length
    ? signers.map((x) => `<div class="s">${esc(x.role || 'امضاکننده')}<small>${esc(x.name || '')}${x.position ? ' — ' + esc(x.position) : ''}</small>${x.details ? `<small>${esc(fa(x.details))}</small>` : ''}</div>`).join('')
    : `<div class="s">${esc(org)}<small>طرف اول</small></div><div class="s">${esc(c.partyName || 'طرف قرارداد')}<small>طرف دوم</small></div>`;
  const numBox = `<div class="nums"><div><span>شمارهٔ قرارداد:</span><b>${esc(c.number ? fa(c.number) : '—')}</b></div><div><span>تاریخ:</span><b>${date ? formatTaskDate(date) : ''}</b></div></div>`;
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(c.title)}</title><style>${baseCss(settings)}</style></head><body><div class="page">
${headHtml(settings, numBox)}
<h1 class="t">قرارداد</h1><div class="sub">${esc(c.title)}</div>${meta}
<div>${body}</div>
<div class="sign">${signBoxes}</div>
${footHtml(settings)}</div></body></html>`;
}

/** The register of the secretariat: a table of the registered contracts. */
export function buildRegisterHtml(list: Contract[], settings: SystemSettings, kindLabel: (k: string) => string, statusLabel: (s: string) => string): string {
  const rows = list.map((c, i) => `<tr><td>${esc(fa(String(i + 1)))}</td><td>${esc(fa(c.number || ''))}</td><td>${c.registeredAt ? esc(formatTaskDate(c.registeredAt.slice(0, 10))) : ''}</td><td>${esc(c.title)}</td><td>${esc(c.partyName)}</td><td>${esc(kindLabel(c.kind))}</td><td>${c.amount ? esc(fa(formatMoney(c.amount))) : ''}</td><td>${esc(statusLabel(c.status))}</td></tr>`).join('');
  const numBox = `<div class="nums"><div><span>تعداد:</span><b>${esc(fa(String(list.length)))}</b></div><div><span>تاریخ چاپ:</span><b>${esc(formatTaskDate(new Date().toISOString().slice(0, 10)))}</b></div></div>`;
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>دفتر ثبت قراردادها</title><style>${baseCss(settings)} @page { size: A4 landscape; margin: 10mm 0; } .page { width: 277mm; }</style></head><body><div class="page">
${headHtml(settings, numBox)}<h1 class="t">دفتر ثبت قراردادها</h1>
<table><thead><tr><th>ردیف</th><th>شمارهٔ ثبت</th><th>تاریخ ثبت</th><th>عنوان</th><th>طرف قرارداد</th><th>نوع</th><th>مبلغ (${unitName()})</th><th>وضعیت</th></tr></thead><tbody>${rows}</tbody></table>${footHtml(settings)}</div></body></html>`;
}

/** Prints a page in a hidden frame (no pop-up window), after the font and the logo have loaded. */
export function printHtml(html: string) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  f.srcdoc = html;
  f.onload = () => {
    const go = () => {
      try { f.contentWindow?.focus(); f.contentWindow?.print(); } catch { /* the print window is blocked */ }
      window.setTimeout(() => f.remove(), 60000);
    };
    const doc = f.contentDocument;
    const imgs = Array.from(doc?.images || []).map((im) => (im.complete ? Promise.resolve() : new Promise<void>((r) => { im.onload = im.onerror = () => r(); })));
    Promise.race([Promise.all([doc?.fonts?.ready, ...imgs]), new Promise((r) => window.setTimeout(r, 4000))]).then(go, go);
  };
  document.body.appendChild(f);
}
