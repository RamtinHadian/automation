import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, CalendarOff } from 'lucide-react';
import { Task, User } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { JALALI_MONTHS, formatTaskDate, isOverdue, isoToJalaliParts, todayIso } from '../../lib/taskDates';
import { WEEKDAYS, jalaliMonthGrid, whenText } from '../../lib/taskKit';

/** The Jalali month calendar of the tasks: a click on a day makes a task for that day; tasks without a deadline are listed apart. */
export const TaskCalendar: React.FC<{
  tasks: Task[];
  staff: User[];
  me: User;
  onOpen: (t: Task) => void;
  onNew: (dateIso: string) => void;
}> = ({ tasks, staff, me, onOpen, onNew }) => {
  const today = todayIso();
  const tp = isoToJalaliParts(today) || [1405, 1, 1];
  const [ym, setYm] = useState<[number, number]>([tp[0], tp[1]]);
  const [who, setWho] = useState<'all' | 'mine' | string>('all');
  const [openOnly, setOpenOnly] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const wide = typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches;

  const shown = useMemo(
    () =>
      tasks.filter((t) => {
        if (t.archived) return false;
        if (openOnly && t.status === 'DONE') return false;
        if (who === 'mine') return t.assigneeIds.includes(me.id) || t.creatorId === me.id;
        if (who !== 'all') return t.assigneeIds.includes(who);
        return true;
      }),
    [tasks, who, openOnly, me.id]
  );
  const byDay = useMemo(() => {
    const m = new Map<string, Task[]>();
    shown.forEach((t) => {
      if (!t.dueDate) return;
      m.set(t.dueDate, [...(m.get(t.dueDate) || []), t].sort((a, b) => (a.dueTime || '99').localeCompare(b.dueTime || '99')));
    });
    return m;
  }, [shown]);
  const undated = shown.filter((t) => !t.dueDate && t.status !== 'DONE');
  const rows = useMemo(() => jalaliMonthGrid(ym[0], ym[1]), [ym]);
  const go = (n: number) => {
    let y = ym[0];
    let m = ym[1] + n;
    if (m > 12) { m = 1; y++; }
    if (m < 1) { m = 12; y--; }
    setYm([y, m]);
    setPicked(null);
  };
  const dayNum = (iso: string) => isoToJalaliParts(iso)?.[2] || 0;
  const chip = (t: Task) => {
    const late = isOverdue(t.dueDate, t.status === 'DONE');
    const tone = t.status === 'DONE' ? 'bg-emerald-50 text-emerald-700 border-emerald-200 line-through opacity-70' : late ? 'bg-rose-50 text-rose-700 border-rose-200' : t.status === 'IN_PROGRESS' ? 'bg-sky-50 text-sky-700 border-sky-200' : t.status === 'REVIEW' ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-50 text-slate-700 border-slate-200';
    return tone;
  };
  const sel = 'px-3 py-2 bg-white border border-[#EBDBCE] rounded-xl text-[11px] font-black text-[#3A241F] outline-hidden cursor-pointer min-w-0';
  const pickedList = picked ? byDay.get(picked) || [] : [];

  return (
    <div className="space-y-4" data-calendar>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 bg-white border border-[#EBDBCE] rounded-2xl p-1">
          <button type="button" onClick={() => go(-1)} className="p-2 rounded-xl hover:bg-[#FAF5F1] cursor-pointer" aria-label="ماه قبل"><ChevronRight className="w-4 h-4" /></button>
          <div className="min-w-[130px] text-center font-black text-sm text-[#3A241F]" data-cal-title>{JALALI_MONTHS[ym[1] - 1]} {toPersianDigits(ym[0])}</div>
          <button type="button" onClick={() => go(1)} className="p-2 rounded-xl hover:bg-[#FAF5F1] cursor-pointer" aria-label="ماه بعد"><ChevronLeft className="w-4 h-4" /></button>
        </div>
        <button type="button" onClick={() => { setYm([tp[0], tp[1]]); setPicked(null); }} className={sel}>امروز</button>
        <select className={sel} value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="all">همهٔ وظایف</option>
          <option value="mine">وظایف من</option>
          {staff.filter((u) => u.id !== me.id).map((u) => (
            <option key={u.id} value={u.id}>{u.fullName}</option>
          ))}
        </select>
        <label className="inline-flex items-center gap-1.5 text-[11px] font-black text-[#503730] cursor-pointer">
          <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> فقط باز
        </label>
      </div>

      <div className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden">
        <div className="grid grid-cols-7 bg-[#FAF5F1] border-b border-[#EBDBCE]">
          {WEEKDAYS.map((d, i) => (
            <div key={d} className={`py-2 text-center text-[10px] sm:text-[11px] font-black ${i === 6 ? 'text-rose-600' : 'text-[#8C6F66]'}`}>{wide ? d : d.charAt(0)}</div>
          ))}
        </div>
        {rows.map((row, ri) => (
          <div key={ri} className="grid grid-cols-7 border-b last:border-b-0 border-[#EBDBCE]/60">
            {row.map((iso, ci) => {
              if (!iso) return <div key={ci} className="min-h-[56px] sm:min-h-[104px] bg-[#FAF5F1]/40" />;
              const list = byDay.get(iso) || [];
              const isToday = iso === today;
              return (
                <div
                  key={iso}
                  role="button"
                  tabIndex={0}
                  data-cal-day={iso}
                  onClick={() => (wide ? onNew(iso) : setPicked(iso))}
                  onKeyDown={(e) => { if (e.key === 'Enter') (wide ? onNew(iso) : setPicked(iso)); }}
                  title={wide ? 'ساخت وظیفه برای این روز' : undefined}
                  className={`group relative min-h-[56px] sm:min-h-[104px] p-1 sm:p-1.5 border-l last:border-l-0 border-[#EBDBCE]/60 text-right cursor-pointer hover:bg-sky-50/40 ${picked === iso ? 'bg-sky-50' : ''}`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-[10px] sm:text-[11px] font-black w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center rounded-full ${isToday ? 'bg-sky-600 text-white' : ci === 6 ? 'text-rose-600' : 'text-[#3A241F]'}`}>{toPersianDigits(dayNum(iso))}</span>
                    {wide && <Plus className="w-3.5 h-3.5 text-sky-600 opacity-0 group-hover:opacity-100" />}
                  </div>
                  {wide ? (
                    <div className="mt-1 space-y-0.5">
                      {list.slice(0, 3).map((t) => (
                        <button key={t.id} type="button" onClick={(e) => { e.stopPropagation(); onOpen(t); }} className={`w-full truncate text-right px-1.5 py-0.5 rounded-md border text-[10px] font-bold cursor-pointer ${chip(t)}`} title={t.title}>
                          {t.dueTime ? toPersianDigits(t.dueTime) + ' ' : ''}{t.title}
                        </button>
                      ))}
                      {list.length > 3 && (
                        <button type="button" onClick={(e) => { e.stopPropagation(); setPicked(iso); }} className="text-[10px] font-black text-sky-700 px-1 cursor-pointer">+{toPersianDigits(list.length - 3)} مورد دیگر</button>
                      )}
                    </div>
                  ) : (
                    list.length > 0 && <div className="mt-1 flex justify-center"><span className="text-[10px] font-black bg-sky-600 text-white rounded-full px-1.5">{toPersianDigits(list.length)}</span></div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {picked && (
        <section className="bg-white border border-sky-200 rounded-3xl overflow-hidden" data-cal-picked>
          <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-sky-50 border-b border-sky-100">
            <div className="font-black text-xs text-sky-900">{formatTaskDate(picked)} <span className="opacity-70">({toPersianDigits(pickedList.length)} وظیفه)</span></div>
            <button type="button" onClick={() => onNew(picked)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-600 text-white text-[11px] font-black cursor-pointer"><Plus className="w-3.5 h-3.5" /> وظیفهٔ جدید برای این روز</button>
          </div>
          {pickedList.length === 0 ? (
            <div className="p-5 text-center text-xs font-bold text-gray-400">وظیفه‌ای برای این روز نیست.</div>
          ) : (
            <div className="divide-y divide-[#EBDBCE]/60">
              {pickedList.map((t) => (
                <button key={t.id} type="button" onClick={() => onOpen(t)} className="w-full text-right flex items-center gap-3 px-4 py-2.5 hover:bg-[#FAF5F1]/70 cursor-pointer">
                  <span className="flex-1 font-black text-[12.5px] text-[#3A241F]">{t.title}</span>
                  <span className="text-[11px] font-bold text-[#8C6F66]">{t.dueTime ? whenText(undefined, t.dueTime) || toPersianDigits(t.dueTime) : 'بدون ساعت'}</span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden" data-cal-undated>
        <div className="flex items-center gap-2 px-4 py-2.5 bg-[#FAF5F1] border-b border-[#EBDBCE]/70 font-black text-xs text-[#3A241F]">
          <CalendarOff className="w-4 h-4 text-[#8C6F66]" /> وظایف بدون زمان <span className="text-[#8C6F66]">({toPersianDigits(undated.length)})</span>
        </div>
        {undated.length === 0 ? (
          <div className="p-5 text-center text-xs font-bold text-gray-400">همهٔ وظایف باز، مهلت دارند.</div>
        ) : (
          <div className="divide-y divide-[#EBDBCE]/60">
            {undated.map((t) => (
              <button key={t.id} type="button" onClick={() => onOpen(t)} className="w-full text-right flex items-center gap-3 px-4 py-2.5 hover:bg-[#FAF5F1]/70 cursor-pointer">
                <span className="flex-1 font-black text-[12.5px] text-[#3A241F]">{t.title}</span>
                <span className="text-[11px] font-bold text-[#8C6F66]">{t.assigneeIds.map((id) => staff.find((u) => u.id === id)?.fullName).filter(Boolean).join('، ') || 'بدون مسئول'}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
