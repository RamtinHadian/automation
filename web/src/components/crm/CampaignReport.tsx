import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { Campaign, Customer, Deal } from '../../types';
import { api } from '../../lib/api';
import { downloadCsv } from '../../lib/csv';
import { formatMoney, toDisplay, unitName } from '../../lib/money';
import { toPersianDigits } from '../../lib/jalali';
import { formatTaskDate } from '../../lib/taskDates';
import { memberState } from '../../lib/campaignDiscount';
import { field, label } from './crmUi';

const STATE = { ACTIVE: 'فعال', SOON: 'هنوز شروع نشده', ENDED: 'تمام شده' } as const;
const CAMP_STATUS: Record<Campaign['status'], string> = { PLANNING: 'در حال برنامه‌ریزی', ACTIVE: 'فعال', INACTIVE: 'غیرفعال', COMPLETE: 'تمام‌شده', CANCELLED: 'لغو شده' };
const th = 'px-3 py-2 text-[10px] font-black text-[#8C6F66] text-right whitespace-nowrap';
const td = 'px-3 py-2 text-[11px] font-bold text-[#3A241F] whitespace-nowrap';

/**
 * «کمپین‌های تخفیف»: how many customers are in which campaign, how much discount each of them got and how many invoices / proformas were issued under it. It is worked out from the
 * campaigns (their subscribers and windows) and from the documents that carry the campaign they were issued under. The sums of money only for who may see money.
 */
export const CampaignReport: React.FC<{ customers: Customer[]; deals: Deal[]; canMoney: boolean; onOpenCustomer: (id: string) => void }> = ({ customers, deals, canMoney, onOpenCustomer }) => {
  const [list, setList] = useState<Campaign[] | null>(null);
  const [only, setOnly] = useState('');
  useEffect(() => { api.campaignList().then((r) => setList((r.campaigns || []).filter((c) => (c.kind || 'CAMPAIGN') === 'CAMPAIGN'))).catch(() => setList([])); }, []);
  const nameOf = useMemo(() => new Map(customers.map((c) => [c.id, c.name])), [customers]);
  const docs = useMemo(() => deals.filter((d) => d.campaign && !d.mergedInto), [deals]);

  const perCampaign = useMemo(() => (list || []).filter((c) => c.discountOn || (c.discountMembers || []).length > 0 || docs.some((d) => d.campaign?.id === c.id)).map((c) => {
    const mine = docs.filter((d) => d.campaign?.id === c.id);
    const ms = c.discountMembers || [];
    const st = ms.map((m) => memberState(m));
    return {
      c,
      members: ms.length,
      active: st.filter((x) => x === 'ACTIVE').length,
      ended: st.filter((x) => x === 'ENDED').length,
      docs: mine.length,
      discount: mine.reduce((s, d) => s + (d.campaign?.amount || 0), 0),
      sales: mine.reduce((s, d) => s + (d.amount || 0), 0),
    };
  }), [list, docs]);

  const rows = useMemo(() => {
    const out: { key: string; customerId: string; name: string; campaign: string; percent: number; from: string; to: string; state: keyof typeof STATE; docs: number; discount: number }[] = [];
    for (const c of list || []) {
      if (only && c.id !== only) continue;
      const seen = new Set<string>();
      for (const m of c.discountMembers || []) {
        seen.add(m.customerId);
        const mine = docs.filter((d) => d.campaign?.id === c.id && d.customerId === m.customerId);
        out.push({ key: `${c.id}:${m.customerId}`, customerId: m.customerId, name: m.name || nameOf.get(m.customerId) || '—', campaign: c.name, percent: m.percent, from: `${formatTaskDate(m.from)} ${toPersianDigits(m.fromTime || '00:00')}`, to: `${formatTaskDate(m.to)} ${toPersianDigits(m.toTime || '23:59')}`, state: memberState(m), docs: mine.length, discount: mine.reduce((s, d) => s + (d.campaign?.amount || 0), 0) });
      }
      // a customer who got a discount under the campaign through a document but is not (any longer) in its subscriber list
      for (const d of docs.filter((x) => x.campaign?.id === c.id && !seen.has(x.customerId))) {
        if (seen.has(d.customerId)) continue;
        seen.add(d.customerId);
        const mine = docs.filter((x) => x.campaign?.id === c.id && x.customerId === d.customerId);
        out.push({ key: `${c.id}:${d.customerId}:d`, customerId: d.customerId, name: d.customerName || nameOf.get(d.customerId) || '—', campaign: c.name, percent: d.campaign?.percent || 0, from: '—', to: '—', state: 'ENDED', docs: mine.length, discount: mine.reduce((s, x) => s + (x.campaign?.amount || 0), 0) });
      }
    }
    return out.sort((a, b) => b.discount - a.discount || a.name.localeCompare(b.name));
  }, [list, docs, only, nameOf]);

  const money = (n: number) => (canMoney ? `${formatMoney(n)}` : '—');
  const exportCampaigns = () => downloadCsv('کمپین-ها.csv', [['کمپین', 'وضعیت', 'مشترکین', 'فعال', 'تمام‌شده', 'تعداد سند', `جمع تخفیف (${unitName()})`, `جمع مبلغ اسناد (${unitName()})`], ...perCampaign.map((r) => [r.c.name, CAMP_STATUS[r.c.status], r.members, r.active, r.ended, r.docs, canMoney ? toDisplay(r.discount) : '', canMoney ? toDisplay(r.sales) : ''])]);
  const exportCustomers = () => downloadCsv('مشترکین-کمپین-ها.csv', [['مشتری', 'کمپین', 'درصد', 'شروع', 'پایان', 'وضعیت', 'تعداد سند', `تخفیف دریافتی (${unitName()})`], ...rows.map((r) => [r.name, r.campaign, r.percent, r.from, r.to, STATE[r.state], r.docs, canMoney ? toDisplay(r.discount) : ''])]);

  if (list === null) return <div className="text-center text-xs font-bold text-gray-400 py-12">در حال بارگذاری…</div>;
  const totalMembers = perCampaign.reduce((s, r) => s + r.members, 0);
  const totalDiscount = perCampaign.reduce((s, r) => s + r.discount, 0);

  return (
    <div className="space-y-3" data-campaign-report>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        <div className="bg-white border border-[#EBDBCE] rounded-2xl p-3"><div className="text-[10px] font-bold text-[#8C6F66]">کمپین‌های تخفیف</div><div className="text-lg font-black text-[#3A241F]">{toPersianDigits(perCampaign.length)}</div></div>
        <div className="bg-white border border-[#EBDBCE] rounded-2xl p-3"><div className="text-[10px] font-bold text-[#8C6F66]">مشترکین</div><div className="text-lg font-black text-[#3A241F]">{toPersianDigits(totalMembers)}</div></div>
        <div className="bg-white border border-[#EBDBCE] rounded-2xl p-3"><div className="text-[10px] font-bold text-[#8C6F66]">فاکتور و پیش‌فاکتور با کمپین</div><div className="text-lg font-black text-[#3A241F]">{toPersianDigits(docs.length)}</div></div>
        <div className="bg-white border border-[#EBDBCE] rounded-2xl p-3"><div className="text-[10px] font-bold text-[#8C6F66]">جمع تخفیف داده‌شده</div><div className="text-lg font-black text-fuchsia-700">{canMoney ? `${formatMoney(totalDiscount)} ${unitName()}` : '—'}</div></div>
      </div>

      <div className="bg-white border border-[#EBDBCE] rounded-2xl overflow-x-auto">
        <div className="flex items-center justify-between px-3.5 pt-3"><div className="text-xs font-black text-[#3A241F]">هر کمپین</div><button type="button" onClick={exportCampaigns} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer"><Download className="w-3.5 h-3.5" />خروجی اکسل</button></div>
        <table className="w-full text-right">
          <thead><tr className="border-b border-[#EBDBCE]"><th className={th}>کمپین</th><th className={th}>وضعیت</th><th className={th}>مشترکین</th><th className={th}>فعال</th><th className={th}>تمام‌شده</th><th className={th}>تعداد سند</th><th className={th}>جمع تخفیف</th><th className={th}>جمع مبلغ اسناد</th></tr></thead>
          <tbody>
            {perCampaign.map((r) => (
              <tr key={r.c.id} className="border-b border-[#EBDBCE]/60 hover:bg-[#FAF5F1] cursor-pointer" onClick={() => setOnly(only === r.c.id ? '' : r.c.id)}>
                <td className={td + ' font-black'}>{r.c.name}</td><td className={td}>{CAMP_STATUS[r.c.status]}</td><td className={td}>{toPersianDigits(r.members)}</td><td className={td + ' text-emerald-700'}>{toPersianDigits(r.active)}</td><td className={td}>{toPersianDigits(r.ended)}</td><td className={td}>{toPersianDigits(r.docs)}</td><td className={td + ' text-fuchsia-700'}>{money(r.discount)}</td><td className={td}>{money(r.sales)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {perCampaign.length === 0 && <div className="text-center text-xs font-bold text-gray-400 py-8">هنوز کمپین تخفیفی با مشترک یا سند نیست.</div>}
      </div>

      <div className="bg-white border border-[#EBDBCE] rounded-2xl overflow-x-auto">
        <div className="flex flex-wrap items-end justify-between gap-2 px-3.5 pt-3">
          <div className="text-xs font-black text-[#3A241F]">مشترکین کمپین‌ها و تخفیفشان</div>
          <div className="flex items-end gap-2">
            <div><label className={label}>کمپین</label><select className={field} value={only} onChange={(e) => setOnly(e.target.value)}><option value="">همهٔ کمپین‌ها</option>{perCampaign.map((r) => <option key={r.c.id} value={r.c.id}>{r.c.name}</option>)}</select></div>
            <button type="button" onClick={exportCustomers} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer"><Download className="w-3.5 h-3.5" />خروجی اکسل</button>
          </div>
        </div>
        <table className="w-full text-right">
          <thead><tr className="border-b border-[#EBDBCE]"><th className={th}>مشتری</th><th className={th}>کمپین</th><th className={th}>درصد</th><th className={th}>شروع</th><th className={th}>پایان</th><th className={th}>وضعیت</th><th className={th}>تعداد سند</th><th className={th}>تخفیف دریافتی</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-[#EBDBCE]/60 hover:bg-[#FAF5F1] cursor-pointer" onClick={() => onOpenCustomer(r.customerId)}>
                <td className={td + ' font-black'}>{r.name}</td><td className={td}>{r.campaign}</td><td className={td}>{toPersianDigits(r.percent)}٪</td><td className={td}>{r.from}</td><td className={td}>{r.to}</td>
                <td className={td}><span className={`rounded-full border px-2 py-0.5 text-[10px] font-black ${r.state === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : r.state === 'SOON' ? 'bg-sky-50 text-sky-700 border-sky-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>{STATE[r.state]}</span></td>
                <td className={td}>{toPersianDigits(r.docs)}</td><td className={td + ' text-fuchsia-700'}>{money(r.discount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <div className="text-center text-xs font-bold text-gray-400 py-8">مشترکی پیدا نشد.</div>}
      </div>
      <div className="text-[10px] font-bold text-[#8C6F66]">تخفیف دریافتی از سندهایی جمع می‌شود که زیر همان کمپین صادر شده‌اند. روی هر ردیف مشتری برای باز کردن پرونده بزنید؛ روی هر کمپین برای فیلتر.</div>
    </div>
  );
};
