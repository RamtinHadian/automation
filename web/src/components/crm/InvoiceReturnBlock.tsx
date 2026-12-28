import React, { useState } from 'react';
import { Printer, Undo2 } from 'lucide-react';
import { Customer, Deal, DealReturn } from '../../types';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { askConfirm } from '../../lib/confirmDialog';
import { toPersianDigits } from '../../lib/jalali';
import { formatTaskDate } from '../../lib/taskDates';
import { formatMoney, unitName } from '../../lib/money';
import { isTopManager } from '../../lib/permissions';
import { fontCss } from '../../lib/labelFont';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] || c);

/** A printable page of one sales return (opens the browser's print / save-as-PDF). */
const printReturn = (deal: Deal, customer: Customer | undefined, r: DealReturn) => {
  const w = window.open('', '_blank');
  if (!w) return;
  const rows = r.lines.map((l, n) => `<tr><td>${toPersianDigits(n + 1)}</td><td>${esc(l.title)}</td><td>${toPersianDigits(l.qty)} ${esc(l.unit || '')}</td><td>${formatMoney(l.unitPrice)}</td><td>${formatMoney(l.amount)}</td></tr>`).join('');
  w.document.write(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(toPersianDigits(r.number))}</title><style>${fontCss()}body{font-family:'Vazirmatn',Tahoma,sans-serif;padding:24px;color:#222}h1{font-size:18px}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}td,th{border:1px solid #999;padding:6px 8px;text-align:right}.m{margin:4px 0;font-size:13px}</style></head><body>
<h1>فاکتور برگشت از فروش</h1>
<div class="m">شمارهٔ برگشت: <b>${esc(toPersianDigits(r.number))}</b> · از فاکتور شمارهٔ <b>${esc(toPersianDigits(r.invoiceNumber || ''))}</b></div>
<div class="m">تاریخ: ${esc(formatTaskDate(r.at.slice(0, 10)))} · مشتری: <b>${esc(customer?.name || deal.customerName || '')}</b></div>
<div class="m">دلیل: ${esc(r.reason)}${r.byName ? ` · ثبت‌کننده: ${esc(r.byName)}` : ''}</div>
<table><thead><tr><th>ردیف</th><th>شرح کالا / خدمت</th><th>تعداد برگشتی</th><th>قیمت واحد</th><th>مبلغ</th></tr></thead><tbody>${rows}</tbody></table>
<div class="m" style="margin-top:12px">جمع برگشتی (با تخفیف و مالیات فاکتور): <b>${formatMoney(r.amount)} ${esc(unitName())}</b>${r.toClub ? ' · به اعتبار باشگاه مشتری افزوده شد' : ''}</div>
<script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
};

/** Returns of an issued invoice: the list of earlier ones and a form that takes lines (and a part of their quantity) back, optionally as club credit. */
export const InvoiceReturnBlock: React.FC<{ deal: Deal; customer?: Customer }> = ({ deal, customer }) => {
  const { currentUser, showToast, reloadState } = useAppContext();
  const inv = deal.invoice;
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [reason, setReason] = useState('');
  const [toClub, setToClub] = useState(true);
  const [busy, setBusy] = useState(false);
  if (!inv || inv.status !== 'issued') return null;
  const may = isTopManager(currentUser) || currentUser.canReturnInvoice === true;
  const returns = deal.returns || [];
  if (!may && returns.length === 0) return null;
  const back = new Map<number, number>();
  returns.forEach((r) => r.lines.forEach((l) => back.set(l.i, (back.get(l.i) || 0) + l.qty)));
  const left = (i: number) => Math.max(0, (inv.items[i]?.qty || 0) - (back.get(i) || 0));
  const picked = inv.items.map((_, i) => ({ i, q: Math.min(left(i), Math.max(0, Number(qty[i]) || 0)) })).filter((x) => x.q > 0);
  const submit = async () => {
    if (!picked.length) return showToast('برای حداقل یک ردیف تعداد برگشتی بنویسید.');
    if (!reason.trim()) return showToast('دلیل برگشت از فروش را بنویسید.');
    const ok = await askConfirm(`فاکتور برگشت از فروش ثبت شود؟${toClub ? ' مبلغ آن به اعتبار باشگاه این مشتری افزوده می‌شود.' : ''} بعد از ثبت قابل ویرایش نیست و فاکتور دیگر باطل نمی‌شود.`, { tone: 'info', title: 'برگشت از فروش' });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api.invoiceReturn(deal.id, picked.map((x) => ({ i: x.i, qty: x.q })), reason.trim(), toClub);
      showToast(`برگشت از فروش ${toPersianDigits(r.number)} ثبت شد.`);
      setOpen(false);
      setQty({});
      setReason('');
      reloadState();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'ثبت نشد.');
    } finally {
      setBusy(false);
    }
  };
  const anyLeft = inv.items.some((_, i) => left(i) > 0);
  return (
    <section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-2.5" data-invoice-return>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 font-black text-xs text-[#3A241F]"><Undo2 className="w-4 h-4 text-amber-700" />برگشت از فروش</div>
        {may && anyLeft && !open && <button type="button" onClick={() => setOpen(true)} className="px-3 py-1.5 rounded-xl text-[11px] font-black bg-amber-700 text-white cursor-pointer" data-return-open>ثبت فاکتور برگشت از فروش</button>}
      </div>
      {returns.map((r) => (
        <div key={r.id} className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-[11px] font-bold flex flex-wrap items-center gap-x-3 gap-y-1" data-return-row>
          <b>{toPersianDigits(r.number)}</b>
          <span>{formatTaskDate(r.at.slice(0, 10))}</span>
          <span className="text-rose-700">{formatMoney(r.amount)} {unitName()}</span>
          {r.toClub && <span className="rounded-full bg-violet-50 border border-violet-200 text-violet-800 px-2 py-0.5 text-[10px] font-black">اعتبار باشگاه</span>}
          <span className="text-[#8C6F66] min-w-0 truncate">{r.reason}</span>
          <button type="button" onClick={() => printReturn(deal, customer, r)} className="mr-auto flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-200 text-amber-900 cursor-pointer"><Printer className="w-3 h-3" />چاپ</button>
        </div>
      ))}
      {open && (
        <div className="rounded-xl border border-amber-300 bg-white p-3 space-y-2.5" data-return-form>
          <div className="space-y-1.5">
            {inv.items.map((it, i) => left(i) > 0 && (
              <div key={i} className="flex items-center gap-2 text-[11px] font-bold">
                <span className="flex-1 min-w-0 truncate">{it.title}</span>
                <span className="text-[#8C6F66] shrink-0">مانده: {toPersianDigits(left(i))}{it.unit ? ` ${it.unit}` : ''}</span>
                <input inputMode="decimal" value={qty[i] ?? ''} onChange={(e) => setQty((q) => ({ ...q, [i]: e.target.value.replace(/[^0-9.]/g, '') }))} placeholder="۰" className="w-16 px-2 py-1.5 rounded-lg border border-[#EBDBCE] text-center font-black" dir="ltr" />
                <button type="button" onClick={() => setQty((q) => ({ ...q, [i]: String(left(i)) }))} className="text-[10px] font-black text-amber-800 underline cursor-pointer shrink-0">همه</button>
              </div>
            ))}
          </div>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="دلیل برگشت (لازم است)؛ مثلاً: کالا معیوب بود" className="w-full px-3 py-2 rounded-xl border border-[#EBDBCE] text-xs font-bold" />
          <label className="flex items-center gap-2 text-[11px] font-black text-[#3A241F] cursor-pointer" data-return-club>
            <input type="checkbox" className="w-4 h-4 accent-violet-600" checked={toClub} onChange={(e) => setToClub(e.target.checked)} />
            مبلغ برگشتی به‌عنوان «اعتبار باشگاه مشتریان» برای همین مشتری ثبت شود
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void submit()} className="px-3.5 py-2 rounded-xl text-[11px] font-black bg-amber-700 text-white disabled:opacity-50 cursor-pointer">ثبت برگشت</button>
            <button type="button" onClick={() => setOpen(false)} className="px-3.5 py-2 rounded-xl text-[11px] font-black bg-white border border-[#EBDBCE] cursor-pointer">انصراف</button>
          </div>
        </div>
      )}
      <p className="text-[10px] font-bold text-[#8C6F66] leading-5">برگشت جزئی هم ممکن است. مبلغ با همان تخفیف و مالیات فاکتور حساب می‌شود. این برگشت در هورمند ثبت می‌شود و خودکار به سپیدار نمی‌رود.</p>
    </section>
  );
};
