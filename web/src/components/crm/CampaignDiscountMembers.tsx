import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Campaign, CampaignDiscountMember, Customer } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { addJalaliMonths, memberState } from '../../lib/campaignDiscount';
import { formatTaskDate, todayIso } from '../../lib/taskDates';
import { JalaliDateField } from '../tasks/TasksView';
import { field, label } from './crmUi';
import { PersonPicker, customerItems } from '../common/PersonPicker';

const PACKAGES = [1, 3, 6, 12];
const nowTime = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const latin = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace('٫', '.').replace(/[^0-9.]/g, '');
const stateLook = {
  ACTIVE: { label: 'فعال', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  SOON: { label: 'هنوز شروع نشده', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  ENDED: { label: 'تمام شده', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
} as const;

/**
 * «تخفیف برای مشترکین این کمپین»: every subscriber has a discount of his own: his percent and a window (day + time) that starts when he is added and lasts as long as the package he
 * bought (1, 3, 6, 12 months, or any other end). The campaign itself keeps its own, longer window; a subscriber added at any time gets his own. When his window is over his discount
 * is off by itself, even while the campaign is still running.
 */
export const CampaignDiscountMembers: React.FC<{ campaign: Campaign; customers: Customer[]; onChange: (members: CampaignDiscountMember[]) => void }> = ({ campaign, customers, onChange }) => {
  const members = campaign.discountMembers || [];
  const defaultPercent = campaign.discountPercent || 0;
  const blank = () => {
    const from = todayIso();
    const fromTime = nowTime();
    return { customerId: '', months: 1, percent: defaultPercent ? String(defaultPercent) : '', from, fromTime, to: addJalaliMonths(from, 1), toTime: fromTime };
  };
  const [f, setF] = useState(blank);
  const [q, setQ] = useState('');
  const [manualEnd, setManualEnd] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const matches = useMemo(() => customers.filter((x) => !q || x.name.includes(q) || (x.company || '').includes(q)).slice(0, 40), [customers, q]);
  const nameOf = (id: string) => customers.find((x) => x.id === id)?.name || '';

  const setStart = (from: string, fromTime: string) => {
    setF((cur) => (manualEnd || !cur.months ? { ...cur, from, fromTime } : { ...cur, from, fromTime, to: addJalaliMonths(from, cur.months), toTime: fromTime }));
  };
  const designed = (campaign.discountPackages || []).filter((x) => x.name.trim() || x.months > 0);
  const pickPackage = (months: number, percent?: number) => {
    setManualEnd(false);
    setF((cur) => {
      const to = months > 0 ? addJalaliMonths(cur.from, months) : campaign.discountTo || addJalaliMonths(cur.from, 12);
      return { ...cur, months, to, toTime: months > 0 ? cur.fromTime : campaign.discountToTime || '23:59', ...(percent ? { percent: String(percent) } : {}) };
    });
  };

  const outside = (() => {
    const cf = campaign.discountFrom, ct = campaign.discountTo;
    if (!f.from) return false;
    return (!!cf && f.from < cf) || (!!ct && f.from > ct);
  })();

  const save = () => {
    setErr('');
    if (!f.customerId) return setErr('مشترک را انتخاب کنید.');
    const percent = Number(latin(f.percent));
    if (!(percent > 0 && percent <= 100)) return setErr('درصد تخفیف را بین ۱ تا ۱۰۰ بنویسید.');
    if (!f.from || !f.to) return setErr('تاریخ شروع و پایان را مشخص کنید.');
    if (`${f.to}T${f.toTime || '23:59'}` <= `${f.from}T${f.fromTime || '00:00'}`) return setErr('پایان تخفیف باید بعد از شروع آن باشد.');
    const entry: CampaignDiscountMember = { customerId: f.customerId, name: nameOf(f.customerId) || members.find((m) => m.customerId === f.customerId)?.name || '', percent, ...(f.months && !manualEnd ? { months: f.months } : {}), from: f.from, fromTime: f.fromTime || '00:00', to: f.to, toTime: f.toTime || '23:59' };
    const rest = members.filter((m) => m.customerId !== (editing || f.customerId) && m.customerId !== f.customerId);
    onChange([...rest, entry]);
    setF(blank());
    setManualEnd(false);
    setEditing(null);
    setQ('');
  };
  const edit = (m: CampaignDiscountMember) => {
    setEditing(m.customerId);
    setManualEnd(!m.months);
    setF({ customerId: m.customerId, months: m.months || 0, percent: String(m.percent), from: m.from, fromTime: m.fromTime || '00:00', to: m.to, toTime: m.toTime || '23:59' });
    setErr('');
  };

  return (
    <div className="space-y-3" data-campaign-members>
      <div className="text-xs font-black text-[#3A241F]">مشترکین این کمپین ({toPersianDigits(members.length)} نفر)</div>
      <p className="text-[11px] font-bold text-[#8C6F66] leading-6">هر مشترک تخفیف و مدت مخصوص خودش را دارد: از لحظه‌ای که اضافه می‌شود تا پایان بستهٔ خریداری‌شده‌اش. بعد از پایان همین مدت، تخفیفش خودکار قطع می‌شود، حتی اگر کمپین هنوز فعال باشد. تعداد مشترکین محدود نیست.</p>

      {members.length > 0 && (
        <div className="border border-[#EBDBCE] rounded-xl divide-y divide-[#EBDBCE]/70 bg-white max-h-64 overflow-y-auto" data-campaign-member-list>
          {members.map((m) => {
            const st = stateLook[memberState(m)];
            return (
              <div key={m.customerId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[11px] font-bold text-[#3A241F]">
                <span className="font-black text-xs truncate max-w-[10rem]">{m.name || nameOf(m.customerId) || '—'}</span>
                <span className="rounded-full bg-fuchsia-50 text-fuchsia-800 border border-fuchsia-200 px-2 py-0.5 font-black">{toPersianDigits(m.percent)}٪</span>
                <span className={`rounded-full border px-2 py-0.5 font-black ${st.cls}`}>{st.label}</span>
                <span className="text-[#8C6F66] flex-1 min-w-[12rem]">{m.months ? `بستهٔ ${toPersianDigits(m.months)} ماهه · ` : ''}از {formatTaskDate(m.from)} {toPersianDigits(m.fromTime || '00:00')} تا {formatTaskDate(m.to)} {toPersianDigits(m.toTime || '23:59')}</span>
                <button type="button" onClick={() => edit(m)} aria-label="ویرایش" className="p-1.5 text-violet-700 hover:bg-violet-50 rounded-lg cursor-pointer"><Pencil className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => onChange(members.filter((x) => x.customerId !== m.customerId))} aria-label="برداشتن" className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-xl border border-fuchsia-200 bg-white p-3 space-y-3" data-campaign-member-form>
        <div className="text-[11px] font-black text-fuchsia-900">{editing ? 'ویرایش مشترک' : 'افزودن مشترک'}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={label}>مشترک</label>
            <PersonPicker title="انتخاب مشترک از دفتر تلفن" placeholder="انتخاب مشترک…" items={customerItems(customers)} value={f.customerId} onChange={(id) => setF({ ...f, customerId: id })} disabled={!!editing} />
          </div>
          <div>
            <label className={label}>درصد تخفیف این مشترک (٪)</label>
            <input className={field} inputMode="decimal" dir="ltr" value={f.percent} onChange={(e) => setF({ ...f, percent: e.target.value })} />
            <div className="mt-2">
              <span className={label}>مدت بسته</span>
              <div className="flex flex-wrap gap-1.5">
                {designed.length > 0
                  ? designed.map((pk) => (
                      <button key={pk.id} type="button" onClick={() => pickPackage(pk.months, pk.percent)} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${!manualEnd && f.months === pk.months && Number(latin(f.percent)) === pk.percent ? 'bg-fuchsia-600 text-white border-fuchsia-600' : 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-[#FAF5F1]'}`}>{pk.name.trim() || `${toPersianDigits(pk.months)} ماهه`}{pk.percent ? ` · ${toPersianDigits(pk.percent)}٪` : ''}</button>
                    ))
                  : PACKAGES.map((n) => (
                      <button key={n} type="button" onClick={() => pickPackage(n)} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${!manualEnd && f.months === n ? 'bg-fuchsia-600 text-white border-fuchsia-600' : 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-[#FAF5F1]'}`}>{toPersianDigits(n)} ماهه</button>
                    ))}
                <button type="button" onClick={() => setManualEnd(true)} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${manualEnd ? 'bg-fuchsia-600 text-white border-fuchsia-600' : 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-[#FAF5F1]'}`}>تاریخ دلخواه</button>
              </div>
            </div>
          </div>
          <div>
            <label className={label}>شروع تخفیف (روز و ساعت)</label>
            <div className="flex flex-col gap-2">
              <div className="min-w-0"><JalaliDateField value={f.from || undefined} onChange={(v) => setStart(v || todayIso(), f.fromTime)} /></div>
              <input type="time" dir="ltr" className={`${field} !w-[130px] shrink-0 text-center`} value={f.fromTime} onChange={(e) => setStart(f.from, e.target.value)} />
            </div>
          </div>
          <div>
            <label className={label}>پایان تخفیف (روز و ساعت)</label>
            <div className="flex flex-col gap-2">
              <div className="min-w-0"><JalaliDateField value={f.to || undefined} onChange={(v) => { setManualEnd(true); setF({ ...f, to: v || f.to }); }} /></div>
              <input type="time" dir="ltr" className={`${field} !w-[130px] shrink-0 text-center`} value={f.toTime} onChange={(e) => { setManualEnd(true); setF({ ...f, toTime: e.target.value }); }} />
            </div>
          </div>
        </div>
        {outside && <p className="text-[11px] font-black text-amber-700">شروع این مشترک بیرون از بازهٔ خود کمپین است. اگر لازم است ادامه دهید، ولی معمولاً مشترک در بازهٔ کمپین اضافه می‌شود.</p>}
        {err && <p className="text-[11px] font-black text-rose-600" role="alert">{err}</p>}
        <div className="flex items-center gap-3">
          <button type="button" onClick={save} className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-fuchsia-600 text-white text-xs font-black cursor-pointer hover:bg-fuchsia-700" data-campaign-member-add><Plus className="w-3.5 h-3.5" />{editing ? 'ذخیرهٔ تغییر' : 'افزودن به کمپین'}</button>
          {editing && <button type="button" onClick={() => { setEditing(null); setF(blank()); setManualEnd(false); setErr(''); }} className="text-[11px] font-black text-[#8C6F66] hover:underline cursor-pointer">انصراف</button>}
        </div>
      </div>
    </div>
  );
};
