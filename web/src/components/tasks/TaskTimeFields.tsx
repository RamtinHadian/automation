import React from 'react';
import { JalaliDateField } from './JalaliDateField';
import { addDays, nextHalfHour } from '../../lib/taskKit';
import { todayIso } from '../../lib/taskDates';
import { toPersianDigits } from '../../lib/jalali';

/** A date with an optional time of day, and the three quick buttons «امروز / فردا / پس‌فردا». The time is kept when a quick button is pressed. */
export const DateTimeField: React.FC<{
  date?: string;
  time?: string;
  onChange: (date?: string, time?: string) => void;
  disabled?: boolean;
  /** an extra quick button, e.g. «روز مهلت» for the reminder */
  extra?: { label: string; date?: string; time?: string };
}> = ({ date, time, onChange, disabled, extra }) => {
  const today = todayIso();
  const quick: [string, string][] = [['امروز', today], ['فردا', addDays(today, 1)], ['پس‌فردا', addDays(today, 2)]];
  const chip = (on: boolean) => `px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer disabled:opacity-50 ${on ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-sky-50'}`;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {quick.map(([label, iso]) => (
          <button key={label} type="button" disabled={disabled} onClick={() => onChange(iso, time)} className={chip(date === iso)}>{label}</button>
        ))}
        {extra && extra.date && (
          <button type="button" disabled={disabled} onClick={() => onChange(extra.date, extra.time || time || '09:00')} className={chip(date === extra.date && (extra.time || time || '09:00') === time)}>{extra.label}</button>
        )}
      </div>
      <JalaliDateField value={date} disabled={disabled} onChange={(d) => onChange(d, d ? time : undefined)} />
      {date && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-black text-[#8C6F66]">ساعت</span>
          <input
            type="time"
            dir="ltr"
            lang="fa"
            disabled={disabled}
            value={time || ''}
            onChange={(e) => onChange(date, e.target.value || undefined)}
            className="px-2.5 py-1.5 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] outline-hidden focus:ring-2 focus:ring-sky-500/20 disabled:opacity-60"
          />
          {!time && !disabled && (
            <button type="button" onClick={() => onChange(date, nextHalfHour())} className="text-[11px] font-bold text-sky-700 hover:underline cursor-pointer">
              افزودن ساعت ({toPersianDigits(nextHalfHour())})
            </button>
          )}
          {time && !disabled && (
            <button type="button" onClick={() => onChange(date, undefined)} className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer">بدون ساعت</button>
          )}
        </div>
      )}
    </div>
  );
};
