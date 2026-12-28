import React, { useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, Download } from 'lucide-react';
import { Deal } from '../../types';
import { CommissionPayment, CommissionRules, commissionRange } from '../../lib/commission';
import { downloadCsv } from '../../lib/csv';
import { toPersianDigits } from '../../lib/jalali';
import { formatMoney, unitName } from '../../lib/money';
import { JALALI_MONTHS, formatTaskDate, isoToJalaliParts, jalaliPartsToIso, todayIso } from '../../lib/taskDates';
import { JalaliDateField } from '../tasks/TasksView';

const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const monthName = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return `${JALALI_MONTHS[m - 1]} ${toPersianDigits(y)}`;
};

/** «گزارش بازه‌ای»: the commission of every person between two days, month by month (the steps of a rule are monthly), with the payments recorded in those months. */
export const CommissionRange: React.FC<{
  deals: Deal[];
  rules: CommissionRules;
  payments: CommissionPayment[];
  manager: boolean;
  meId: string;
  nameOf: (id: string) => string;
}> = ({ deals, rules, payments, manager, meId, nameOf }) => {
  const today = todayIso();
  const tp = isoToJalaliParts(today) || [1405, 1, 1];
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<string>(() => jalaliPartsToIso(tp[0], tp[1], 1) || addDays(today, -30));
  const [to, setTo] = useState<string>(today);
  const [who, setWho] = useState<string | null>(null);

  const presets: [string, () => [string, string]][] = [
    ['این ماه', () => [jalaliPartsToIso(tp[0], tp[1], 1) || today, today]],
    ['۳۰ روز اخیر', () => [addDays(today, -30), today]],
    ['۹۰ روز اخیر', () => [addDays(today, -90), today]],
    ['امسال', () => [jalaliPartsToIso(tp[0], 1, 1) || today, today]],
  ];
  const rows = useMemo(() => commissionRange(deals, rules, from, to).filter((r) => manager || r.userId === meId), [deals, rules, from, to, manager, meId]);
  const periodsIn = (r: (typeof rows)[number]) => new Set(r.months.map((m) => m.period));
  const paidOf = (r: (typeof rows)[number]) => payments.filter((p) => p.userId === r.userId && periodsIn(r).has(p.period)).reduce((s, p) => s + p.amount, 0);
  const tot = rows.reduce((t, r) => ({ n: t.n + r.deals.length, sales: t.sales + r.sales, com: t.com + r.commission, paid: t.paid + paidOf(r) }), { n: 0, sales: 0, com: 0, paid: 0 });

  const exportCsv = () =>
    downloadCsv(`commission-${from}_${to}`, [
      ['نام', 'تعداد فروش', 'جمع فروش', 'پورسانت', 'پرداخت‌شده', 'مانده'],
      ...rows.map((r) => [nameOf(r.userId), r.deals.length, r.sales, r.commission, paidOf(r), r.commission - paidOf(r)]),
      ['جمع', tot.n, tot.sales, tot.com, tot.paid, tot.com - tot.paid],
    ]);

  return (
    <section className="rounded-2xl border border-[#EBDBCE] bg-white overflow-hidden" data-commission-range>
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center gap-2 px-4 py-3 text-right cursor-pointer">
        <CalendarRange className="w-4 h-4 text-violet-700" />
        <span className="font-black text-xs text-[#3A241F]">گزارش بازه‌ای پورسانت</span>
        <span className="text-[10.5px] font-bold text-[#8C6F66]">هر نفر در یک بازهٔ دلخواه چقدر پورسانت شده</span>
        <ChevronDown className={`w-4 h-4 mr-auto text-[#8C6F66] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="border-t border-[#EBDBCE] p-4 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[150px]"><div className="text-[10px] font-black text-[#8C6F66] mb-1">از تاریخ</div><JalaliDateField value={from} onChange={(iso) => iso && setFrom(iso)} /></div>
            <div className="min-w-[150px]"><div className="text-[10px] font-black text-[#8C6F66] mb-1">تا تاریخ</div><JalaliDateField value={to} onChange={(iso) => iso && setTo(iso)} /></div>
            <div className="flex flex-wrap gap-1.5">
              {presets.map(([t, f]) => (
                <button key={t} type="button" onClick={() => { const [a, b] = f(); setFrom(a); setTo(b); }} className="px-2.5 py-1.5 rounded-lg border border-[#EBDBCE] text-[11px] font-black text-[#3A241F] hover:bg-[#FAF5F1] cursor-pointer">{t}</button>
              ))}
            </div>
            <button type="button" onClick={exportCsv} disabled={!rows.length} className="mr-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 text-white text-[11px] font-black disabled:opacity-50 cursor-pointer" data-range-csv><Download className="w-3.5 h-3.5" />خروجی اکسل</button>
          </div>
          <p className="text-[10.5px] font-bold text-[#8C6F66] leading-5">{formatTaskDate(from)} تا {formatTaskDate(to)} · پلهٔ پورسانت هر قانون ماهانه است، پس بازه به ماه‌های شمسی بریده می‌شود، هر ماه با فروش‌های همان ماه (درون بازه) حساب می‌شود و ماه‌ها جمع می‌شوند.</p>
          {rows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#EBDBCE] p-6 text-center text-[11px] font-bold text-[#8C6F66]">در این بازه فروش موفقی برای دریافت‌کنندگان پورسانت نیست.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[11.5px] min-w-[560px]">
                <thead className="text-[#8C6F66]"><tr><th className="text-right font-black py-2">نام</th><th className="text-right font-black py-2">فروش</th><th className="text-right font-black py-2">جمع فروش</th><th className="text-right font-black py-2">پورسانت</th><th className="text-right font-black py-2">پرداخت‌شده</th><th className="text-right font-black py-2">مانده</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <React.Fragment key={r.userId}>
                      <tr className="border-t border-[#EBDBCE]/60 font-bold text-[#3A241F] cursor-pointer hover:bg-[#FAF5F1]" onClick={() => setWho(who === r.userId ? null : r.userId)}>
                        <td className="py-2 font-black">{nameOf(r.userId)}</td>
                        <td className="py-2">{toPersianDigits(r.deals.length)}</td>
                        <td className="py-2">{formatMoney(r.sales)}</td>
                        <td className="py-2 text-violet-800 font-black">{formatMoney(r.commission)}</td>
                        <td className="py-2 text-emerald-700">{formatMoney(paidOf(r))}</td>
                        <td className="py-2 text-amber-700">{formatMoney(Math.max(0, r.commission - paidOf(r)))}</td>
                      </tr>
                      {who === r.userId && r.months.map((m) => (
                        <tr key={m.period} className="bg-[#FDFAF7] text-[#5A4640] font-bold">
                          <td className="py-1.5 pr-4">{monthName(m.period)}</td><td>{toPersianDigits(m.count)}</td><td>{formatMoney(m.sales)}</td><td className="text-violet-800">{formatMoney(m.commission)}</td><td colSpan={2} />
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                  <tr className="border-t-2 border-[#EBDBCE] font-black text-[#3A241F]">
                    <td className="py-2">جمع ({unitName()})</td><td>{toPersianDigits(tot.n)}</td><td>{formatMoney(tot.sales)}</td><td className="text-violet-800">{formatMoney(tot.com)}</td><td className="text-emerald-700">{formatMoney(tot.paid)}</td><td className="text-amber-700">{formatMoney(Math.max(0, tot.com - tot.paid))}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
