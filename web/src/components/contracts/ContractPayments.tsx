import React, { useState } from 'react';
import { Banknote, BellRing, CheckCircle2, Plus, Trash2, Undo2, Wand2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { askConfirm } from '../../lib/confirmDialog';
import { toPersianDigits, gregorianToJalali } from '../../lib/jalali';
import { formatTaskDate } from '../../lib/taskDates';
import { formatMoney, fromDisplay, toDisplay } from '../../lib/money';
import { Contract, ContractPayment } from '../../types';
import { field, label } from '../crm/crmUi';
import { MoneyInput } from '../common/MoneyInput';
import { JalaliDateField } from '../tasks/TasksView';

/** a clock box that keeps "HH:MM" (Latin digits inside, Persian shown) */
const ClockBox: React.FC<{ value?: string; onChange: (v: string) => void; placeholder?: string }> = ({ value, onChange, placeholder }) => (
  <input type="time" className={field} dir="ltr" value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
);
const newId = () => 'pm-' + Math.random().toString(36).slice(2, 8);

/** the same day of the next Persian month (the last day when that month is shorter) as an ISO date */
const addJalaliMonths = (iso: string, n: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const [jy, jm, jd] = gregorianToJalali(y, m, d);
  const total = jm - 1 + n;
  const ty = jy + Math.floor(total / 12), tm = (total % 12) + 1;
  for (let day = jd; day >= 1; day--) {
    const g = jalaliToGregorianIso(ty, tm, day);
    const [gy, gm, gd] = g.split('-').map(Number);
    const back = gregorianToJalali(gy, gm, gd);
    if (back[0] === ty && back[1] === tm && back[2] === day) return g;
  }
  return iso;
};
// Jalali → Gregorian by searching the day (no dependency on a second conversion table)
const jalaliToGregorianIso = (jy: number, jm: number, jd: number): string => {
  const start = new Date(Date.UTC(jy + 621, 2, 1));
  for (let i = 0; i < 400; i++) {
    const t = new Date(start.getTime() + i * 86400000);
    const j = gregorianToJalali(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
    if (j[0] === jy && j[1] === jm && j[2] === jd) return t.toISOString().slice(0, 10);
  }
  return start.toISOString().slice(0, 10);
};
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/**
 * «پرداخت قرارداد»: cash or by instalments. Before the contract is registered the schedule is edited here (and can be generated: count, first date, spacing);
 * when the secretariat registers the contract, every payment becomes a reminder (kind «پرداخت مالی») that reminds its date. After registration payments can
 * still be added and marked paid.
 */
export const ContractPayments: React.FC<{ c: Contract; set: (p: Partial<Contract>) => void; editable: boolean; canManage: boolean; onChanged: () => void }> = ({ c, set, editable, canManage, onChanged }) => {
  const { showToast } = useAppContext();
  const pay = c.payment || { mode: '' as const, items: [] };
  const items = pay.items || [];
  const registered = !editable && c.status !== 'DRAFT' && c.status !== 'SUBMITTED' && c.status !== 'REVIEW';
  const setPay = (p: Partial<ContractPayment>) => set({ payment: { ...pay, ...p, items: p.items ?? items } });
  const [gen, setGen] = useState({ count: '6', first: '', gap: 'MONTH' });
  const [busy, setBusy] = useState('');
  const [add, setAdd] = useState<ContractPayment['items'][number]>({ id: '', title: '', amount: 0, date: '' });

  const generate = () => {
    const n = Math.max(1, Math.min(60, Number(gen.count) || 0));
    if (!gen.first) { showToast('تاریخ قسط اول را انتخاب کنید.'); return; }
    const total = c.amount || 0;
    if (!total) { showToast('اول «مبلغ قرارداد» را بنویسید تا بین اقساط تقسیم شود.'); return; }
    const each = Math.floor(total / n);
    const list = Array.from({ length: n }, (_, i) => ({
      id: newId(), title: `قسط ${toPersianDigits(i + 1)}`, amount: i === n - 1 ? total - each * (n - 1) : each,
      date: gen.gap === 'MONTH' ? addJalaliMonths(gen.first, i) : addDays(gen.first, i * (gen.gap === 'WEEK' ? 7 : 15)),
    }));
    setPay({ mode: 'INSTALLMENT', items: list });
  };
  const upd = (id: string, p: Partial<ContractPayment['items'][number]>) => setPay({ items: items.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const sum = items.reduce((s, x) => s + (x.amount || 0), 0);

  const call = async (action: 'add' | 'paid' | 'unpaid' | 'remove', itemId?: string, item?: { title: string; amount: number; date: string; time?: string }) => {
    if (action === 'remove' && !(await askConfirm('این پرداخت حذف شود؟ یادآورهایش هم برداشته می‌شود.', { tone: 'danger' }))) return;
    setBusy(action + (itemId || ''));
    try { await api.contractPayment(c.id, action, itemId, item); showToast(action === 'paid' ? 'پرداخت‌شده ثبت شد و یادآورش بسته شد.' : 'انجام شد.'); if (action === 'add') setAdd({ id: '', title: '', amount: 0, date: '' }); onChanged(); } catch (e) { showToast(e instanceof Error ? e.message : 'انجام نشد.'); } finally { setBusy(''); }
  };

  if (!editable && !registered) return null;
  if (registered && items.length === 0 && !canManage) return null;
  return (
    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-3" data-contract-payments>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] font-black text-emerald-900 flex items-center gap-1.5"><Banknote className="w-4 h-4" />پرداخت قرارداد</div>
        {editable && (
          <select className={field + ' !w-auto'} value={pay.mode} onChange={(e) => setPay({ mode: e.target.value as ContractPayment['mode'] })}>
            <option value="">نوع پرداخت…</option><option value="CASH">نقدی (یک‌جا)</option><option value="INSTALLMENT">اقساطی</option>
          </select>
        )}
        {registered && <span className="text-[11px] font-black text-emerald-800">{pay.mode === 'INSTALLMENT' ? 'اقساطی' : pay.mode === 'CASH' ? 'نقدی' : ''}</span>}
      </div>
      {editable && (
        <p className="text-[11px] font-bold text-emerald-900/80 leading-6 flex items-start gap-1.5"><BellRing className="w-3.5 h-3.5 mt-1 shrink-0" />وقتی دبیرخانه قرارداد را ثبت کرد (عقد شد)، هر پرداخت خودش در «یادآور» مسئول قرارداد، نویسنده و ثبت‌کننده ثبت می‌شود و در تاریخ و ساعتی که تعیین کرده‌اید یادآوری می‌کند.</p>
      )}
      {editable && pay.mode === 'INSTALLMENT' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
          <div><label className={label}>تعداد اقساط</label><input className={field} dir="ltr" inputMode="numeric" value={toPersianDigits(gen.count)} onChange={(e) => setGen((g) => ({ ...g, count: e.target.value.replace(/[^0-9۰-۹]/g, '').replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))) }))} /></div>
          <div><label className={label}>تاریخ قسط اول</label><JalaliDateField value={gen.first || undefined} onChange={(v) => setGen((g) => ({ ...g, first: v || '' }))} /></div>
          <div><label className={label}>فاصله</label><select className={field} value={gen.gap} onChange={(e) => setGen((g) => ({ ...g, gap: e.target.value }))}><option value="MONTH">ماهانه</option><option value="HALF">هر ۱۵ روز</option><option value="WEEK">هفتگی</option></select></div>
          <button type="button" onClick={generate} className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-black cursor-pointer" data-pay-generate><Wand2 className="w-4 h-4" />ساخت جدول اقساط</button>
        </div>
      )}
      {items.length > 0 && (
        <div className="space-y-2">
          {items.map((x, i) => editable ? (
            <div key={x.id} className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_1fr_1fr_6.5rem_auto] gap-2 items-center rounded-xl bg-white border border-emerald-100 p-2">
              <input className={field} value={x.title} onChange={(e) => upd(x.id, { title: e.target.value })} placeholder={`قسط ${toPersianDigits(i + 1)}`} />
              <MoneyInput value={x.amount ? String(toDisplay(x.amount)) : ''} onChange={(d) => upd(x.id, { amount: d ? fromDisplay(Number(d)) : 0 })} className={field} />
              <JalaliDateField value={x.date || undefined} onChange={(v) => upd(x.id, { date: v || '' })} />
              <ClockBox value={x.time || pay.time || '09:00'} onChange={(v) => upd(x.id, { time: v })} />
              <button type="button" onClick={() => setPay({ items: items.filter((y) => y.id !== x.id) })} aria-label="حذف" className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
            </div>
          ) : (
            <div key={x.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border p-2 text-[12px] font-bold ${x.paid ? 'bg-emerald-100/60 border-emerald-200 text-emerald-900' : 'bg-white border-emerald-100 text-[#3A241F]'}`} data-pay-row>
              <span className="font-black">{x.title || `قسط ${toPersianDigits(i + 1)}`}</span>
              <span>{formatMoney(x.amount)}</span>
              <span className="text-[#8C6F66]">{formatTaskDate(x.date)} · {toPersianDigits(x.time || pay.time || '09:00')}</span>
              {x.paid ? <span className="flex items-center gap-1 text-emerald-700 font-black"><CheckCircle2 className="w-3.5 h-3.5" />پرداخت شد</span> : <span className="flex items-center gap-1 text-amber-700"><BellRing className="w-3.5 h-3.5" />در یادآور</span>}
              {canManage && (
                <span className="mr-auto flex gap-1.5">
                  {x.paid
                    ? <button type="button" disabled={!!busy} onClick={() => void call('unpaid', x.id)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-white text-[11px] font-black cursor-pointer"><Undo2 className="w-3.5 h-3.5" />برگشت</button>
                    : <button type="button" disabled={!!busy} onClick={() => void call('paid', x.id)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-[11px] font-black cursor-pointer" data-pay-paid><CheckCircle2 className="w-3.5 h-3.5" />پرداخت شد</button>}
                  <button type="button" disabled={!!busy} onClick={() => void call('remove', x.id)} aria-label="حذف" className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                </span>
              )}
            </div>
          ))}
          <div className="text-[11px] font-black text-emerald-900 flex flex-wrap gap-x-4">
            <span>جمع پرداخت‌ها: {formatMoney(sum)}</span>
            {c.amount ? <span className={sum === c.amount ? 'text-emerald-700' : 'text-amber-700'}>{sum === c.amount ? 'برابر با مبلغ قرارداد' : `اختلاف با مبلغ قرارداد: ${formatMoney(Math.abs(c.amount - sum))}`}</span> : null}
          </div>
        </div>
      )}
      {editable && pay.mode && (
        <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-[11px] font-black text-emerald-900">ساعت یادآوری پیش‌فرض:<span className="w-28"><ClockBox value={pay.time || '09:00'} onChange={(v) => setPay({ time: v })} /></span></label>
        <button type="button" onClick={() => setPay({ items: [...items, { id: newId(), title: '', amount: 0, date: '' }] })} className="flex items-center gap-1 text-[11px] font-black text-emerald-800 cursor-pointer"><Plus className="w-3.5 h-3.5" />افزودن پرداخت</button>
        </div>
      )}
      {registered && canManage && c.status !== 'TERMINATED' && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end pt-1 border-t border-emerald-100">
          <div><label className={label}>عنوان</label><input className={field} value={add.title} onChange={(e) => setAdd((a) => ({ ...a, title: e.target.value }))} placeholder="مثلاً مرحلهٔ تحویل" /></div>
          <div><label className={label}>مبلغ</label><MoneyInput value={add.amount ? String(toDisplay(add.amount)) : ''} onChange={(d) => setAdd((a) => ({ ...a, amount: d ? fromDisplay(Number(d)) : 0 }))} className={field} /></div>
          <div><label className={label}>تاریخ</label><JalaliDateField value={add.date || undefined} onChange={(v) => setAdd((a) => ({ ...a, date: v || '' }))} /></div>
          <div><label className={label}>ساعت یادآوری</label><ClockBox value={add.time || pay.time || '09:00'} onChange={(v) => setAdd((a) => ({ ...a, time: v }))} /></div>
          <button type="button" disabled={!!busy || !add.amount || !add.date} onClick={() => void call('add', undefined, { title: add.title, amount: add.amount, date: add.date, time: add.time || pay.time })} className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-50" data-pay-add><Plus className="w-4 h-4" />ثبت و یادآوری</button>
        </div>
      )}
    </div>
  );
};
