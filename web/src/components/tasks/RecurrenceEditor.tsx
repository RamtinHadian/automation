import React from 'react';
import { TaskRecurrence } from '../../types';
import { JalaliDateField } from './JalaliDateField';
import { WEEKDAYS, recurrenceText } from '../../lib/taskKit';
import { toPersianDigits } from '../../lib/jalali';

const sel = 'px-2.5 py-2 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] outline-hidden focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60';
const UNIT: Record<TaskRecurrence['freq'], string> = { daily: 'روز', weekly: 'هفته', monthly: 'ماه', yearly: 'سال' };

/** The repeat of a task: daily / weekly (chosen days) / monthly (a day, or the first … last Saturday … Friday) / yearly, every N, and the end. */
export const RecurrenceEditor: React.FC<{ value?: TaskRecurrence; onChange: (r?: TaskRecurrence) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => {
  const set = (patch: Partial<TaskRecurrence>) => onChange({ ...(value as TaskRecurrence), ...patch });
  const pickFreq = (f: string) => {
    if (!f) return onChange(undefined);
    const freq = f as TaskRecurrence['freq'];
    onChange({ freq, interval: 1, endType: 'never', weekdays: freq === 'weekly' ? [] : undefined, monthMode: freq === 'monthly' ? 'day' : undefined, monthDay: freq === 'monthly' ? 1 : undefined });
  };
  const toggleDay = (d: number) => {
    const cur = value?.weekdays || [];
    set({ weekdays: cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d] });
  };
  return (
    <div className="space-y-2.5" data-recurrence>
      <select className={sel + ' w-full'} disabled={disabled} value={value?.freq || ''} onChange={(e) => pickFreq(e.target.value)}>
        <option value="">بدون تکرار</option>
        <option value="daily">روزانه</option>
        <option value="weekly">هفتگی</option>
        <option value="monthly">ماهانه</option>
        <option value="yearly">سالانه</option>
      </select>
      {value && (
        <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-3 space-y-3">
          <div className="flex items-center gap-2 flex-wrap text-[11px] font-black text-[#3A241F]">
            <span>هر</span>
            <input type="number" min={1} max={99} disabled={disabled} className={sel + ' w-16 text-center'} value={value.interval || 1} onChange={(e) => set({ interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} />
            <span>{UNIT[value.freq]}</span>
            <span className="text-[#8C6F66] font-bold">(مثلاً «۲» یعنی یک دوره در میان)</span>
          </div>

          {value.freq === 'weekly' && (
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((w, d) => {
                const on = (value.weekdays || []).includes(d);
                return (
                  <button key={w} type="button" disabled={disabled} onClick={() => toggleDay(d)} className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer disabled:opacity-50 ${on ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`}>{w}</button>
                );
              })}
              {(value.weekdays || []).length === 0 && <span className="text-[10px] font-bold text-[#8C6F66] self-center">روزی انتخاب نشود، همان روز هفتهٔ مهلت تکرار می‌شود.</span>}
            </div>
          )}

          {value.freq === 'monthly' && (
            <div className="space-y-2 text-[11px] font-bold text-[#3A241F]">
              <label className="flex items-center gap-2 flex-wrap cursor-pointer">
                <input type="radio" disabled={disabled} checked={value.monthMode !== 'nth'} onChange={() => set({ monthMode: 'day', monthDay: value.monthDay || 1 })} />
                <span>روز مشخصی از ماه شمسی:</span>
                <select className={sel} disabled={disabled || value.monthMode === 'nth'} value={value.monthDay || 1} onChange={(e) => set({ monthDay: Number(e.target.value) })}>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>{toPersianDigits(d)}</option>
                  ))}
                </select>
                <span className="text-[#8C6F66]">(ماهی که آن روز را ندارد، آخرین روزش)</span>
              </label>
              <label className="flex items-center gap-2 flex-wrap cursor-pointer">
                <input type="radio" disabled={disabled} checked={value.monthMode === 'nth'} onChange={() => set({ monthMode: 'nth', nth: value.nth || 1, nthWeekday: value.nthWeekday ?? 0 })} />
                <span>یک روز هفتهٔ مشخص:</span>
                <select className={sel} disabled={disabled || value.monthMode !== 'nth'} value={value.nth || 1} onChange={(e) => set({ nth: Number(e.target.value) })}>
                  <option value={1}>اولین</option>
                  <option value={2}>دومین</option>
                  <option value={3}>سومین</option>
                  <option value={4}>چهارمین</option>
                  <option value={-1}>آخرین</option>
                </select>
                <select className={sel} disabled={disabled || value.monthMode !== 'nth'} value={value.nthWeekday ?? 0} onChange={(e) => set({ nthWeekday: Number(e.target.value) })}>
                  {WEEKDAYS.map((w, i) => (
                    <option key={w} value={i}>{w}</option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <div className="space-y-1.5 text-[11px] font-bold text-[#3A241F]">
            <div className="font-black">پایان تکرار</div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="radio" disabled={disabled} checked={value.endType === 'never'} onChange={() => set({ endType: 'never' })} /> بدون پایان
            </label>
            <label className="flex items-center gap-2 flex-wrap cursor-pointer">
              <input type="radio" disabled={disabled} checked={value.endType === 'count'} onChange={() => set({ endType: 'count', count: value.count || 5 })} /> بعد از
              <input type="number" min={1} max={999} disabled={disabled || value.endType !== 'count'} className={sel + ' w-20 text-center'} value={value.count || 5} onChange={(e) => set({ count: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />
              بار (با همین وظیفه)
            </label>
            <label className="flex items-start gap-2 flex-wrap cursor-pointer">
              <input type="radio" className="mt-2.5" disabled={disabled} checked={value.endType === 'until'} onChange={() => set({ endType: 'until' })} />
              <span className="mt-1.5">تا تاریخ</span>
              <span onClick={(e) => e.stopPropagation()}>
                <JalaliDateField value={value.until} disabled={disabled || value.endType !== 'until'} onChange={(until) => set({ until, endType: 'until' })} />
              </span>
            </label>
          </div>

          <div className="text-[10px] font-bold text-sky-900 leading-5">
            خلاصه: {recurrenceText(value)}. نوبت بعدی وقتی «تمام شد» ساخته می‌شود (با مهلت بعدی)؛ اگر دیر تمام شود، روزهای گذشته دوباره ساخته نمی‌شوند. مهلت انجام برای وظیفهٔ تکراری لازم است.
          </div>
        </div>
      )}
    </div>
  );
};
