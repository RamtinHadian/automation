import React, { useMemo, useState } from 'react';
import { Package, Search, X } from 'lucide-react';
import { Deal, DealStage } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { formatMoney, unitName } from '../../lib/money';

/** What an opportunity is «about»: its product code when it has one, else its title. */
export const productKeyOf = (d: Deal) => (d.productCode || '').trim() || (d.title || '').trim() || 'بدون کالا';

const COLS: { id: DealStage; label: string; cls: string }[] = [
  { id: 'NEW', label: 'جدید', cls: 'text-slate-600' },
  { id: 'CONTACTED', label: 'تماس', cls: 'text-sky-700' },
  { id: 'PROPOSAL', label: 'پیشنهاد', cls: 'text-violet-700' },
  { id: 'NEGOTIATION', label: 'مذاکره', cls: 'text-amber-700' },
  { id: 'WON', label: 'موفق', cls: 'text-emerald-700' },
  { id: 'LOST', label: 'ناموفق', cls: 'text-rose-700' },
];

/**
 * The funnel by product, and a selective view: a table with every product and how many of its opportunities stand in each stage; the rows (or the
 * chips) that are ticked are the only ones the funnel, the figures and the charts below are drawn from. Nothing ticked = every product.
 */
export const FunnelProducts: React.FC<{ deals: Deal[]; picked: string[]; onPick: (keys: string[]) => void; canMoney?: boolean }> = ({ deals, picked, onPick, canMoney }) => {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => {
    const map = new Map<string, { key: string; name: string; by: Record<string, number>; total: number; won: number }>();
    for (const d of deals) {
      if (d.mergedInto) continue;
      const key = productKeyOf(d);
      const r = map.get(key) || { key, name: (d.title || key).trim() || key, by: {}, total: 0, won: 0 };
      r.by[d.stage] = (r.by[d.stage] || 0) + 1;
      r.total += 1;
      if (d.stage === 'WON') r.won += d.amount || 0;
      map.set(key, r);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [deals]);
  const shown = rows.filter((r) => !q.trim() || r.name.includes(q.trim()) || r.key.includes(q.trim()));
  const toggle = (k: string) => onPick(picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]);
  const nameOf = (k: string) => rows.find((r) => r.key === k)?.name || k;

  return (
    <div className="bg-white border border-[#EBDBCE] rounded-2xl px-4 py-3 space-y-2.5" data-funnel-products>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-black text-[#8C6F66]"><Package className="w-4 h-4 text-violet-700" />قیف بر اساس کالا:</span>
        <button type="button" onClick={() => setOpen(!open)} className="px-3 py-1.5 rounded-xl bg-violet-600 text-white text-[11px] font-black cursor-pointer" data-funnel-products-toggle>
          {open ? 'بستن جدول کالاها' : `جدول کالاها (${toPersianDigits(rows.length)})`}
        </button>
        {picked.length > 0 ? (
          <>
            <span className="text-[11px] font-black text-violet-800">فقط {toPersianDigits(picked.length)} کالای انتخاب‌شده دیده می‌شود:</span>
            {picked.map((k) => (
              <span key={k} className="flex items-center gap-1 px-2 py-1 rounded-full bg-violet-100 text-violet-900 text-[11px] font-black max-w-[200px]">
                <span className="truncate">{nameOf(k)}</span>
                <button type="button" onClick={() => toggle(k)} aria-label="برداشتن" className="cursor-pointer"><X className="w-3 h-3" /></button>
              </span>
            ))}
            <button type="button" onClick={() => onPick([])} className="px-2.5 py-1 rounded-lg bg-white border border-[#EBDBCE] text-[11px] font-black text-[#3A241F] cursor-pointer" data-funnel-products-all>نمایش همهٔ کالاها</button>
          </>
        ) : (
          <span className="text-[11px] font-bold text-[#8C6F66]">همهٔ کالاها دیده می‌شود. از جدول، یک یا چند کالا را برای دیدن جدا انتخاب کنید.</span>
        )}
      </div>
      {open && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 px-3 py-1.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#8C6F66]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجوی کالا…" className="flex-1 bg-transparent text-xs font-bold text-[#3A241F] focus:outline-none" />
          </label>
          <div className="overflow-x-auto max-h-[320px] overflow-y-auto rounded-xl border border-[#EBDBCE]">
            <table className="w-full text-[11px] min-w-[560px]">
              <thead className="bg-[#FAF5F1] text-[#8C6F66] sticky top-0">
                <tr>
                  <th className="p-2 w-8" />
                  <th className="p-2 text-right font-black">کالا</th>
                  {COLS.map((c) => <th key={c.id} className={`p-2 font-black ${c.cls}`}>{c.label}</th>)}
                  <th className="p-2 font-black">کل</th>
                  <th className="p-2 font-black">موفقیت</th>
                  {canMoney && <th className="p-2 font-black">فروش موفق ({unitName()})</th>}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const on = picked.includes(r.key);
                  return (
                    <tr key={r.key} onClick={() => toggle(r.key)} className={`cursor-pointer border-t border-[#EBDBCE] ${on ? 'bg-violet-50' : 'hover:bg-[#FAF5F1]'}`} data-funnel-product-row>
                      <td className="p-2 text-center"><input type="checkbox" checked={on} readOnly className="accent-violet-600" /></td>
                      <td className="p-2 text-right font-black text-[#3A241F]">{r.name}{r.key !== r.name && <span className="block text-[10px] font-mono text-[#8C6F66]" dir="ltr">{toPersianDigits(r.key)}</span>}</td>
                      {COLS.map((c) => <td key={c.id} className={`p-2 text-center font-bold ${c.cls}`}>{toPersianDigits(r.by[c.id] || 0)}</td>)}
                      <td className="p-2 text-center font-black text-[#3A241F]">{toPersianDigits(r.total)}</td>
                      <td className="p-2 text-center font-black text-emerald-700">{toPersianDigits(Math.round(((r.by.WON || 0) / r.total) * 100))}٪</td>
                      {canMoney && <td className="p-2 text-center font-bold text-[#3A241F]">{r.won ? formatMoney(r.won) : '—'}</td>}
                    </tr>
                  );
                })}
                {shown.length === 0 && <tr><td colSpan={10} className="p-4 text-center font-bold text-[#8C6F66]">کالایی پیدا نشد.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] font-bold text-[#8C6F66] leading-5">هر فرصت به کالای خودش (کد کالا، یا عنوان فرصت وقتی کد ندارد) می‌خورد. روی هر ردیف بزنید تا انتخاب شود؛ قیف و همهٔ عددها و نمودارهای زیر فقط از کالاهای انتخاب‌شده ساخته می‌شود.</p>
        </div>
      )}
    </div>
  );
};
