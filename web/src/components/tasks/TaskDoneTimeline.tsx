import React, { useMemo, useState } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import { Task, User } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { formatTaskDate, todayIso } from '../../lib/taskDates';
import { PRIORITY_LABEL, STATUS_LABEL, localDayOf, localTimeOf, printTaskList } from '../../lib/taskKit';
import { JalaliDateField } from './JalaliDateField';

/** Who finished which task at what hour on a chosen day, as a timeline (printable). */
export const TaskDoneTimeline: React.FC<{ tasks: Task[]; staff: User[]; me: User; onOpen: (t: Task) => void }> = ({ tasks, staff, me, onOpen }) => {
  const [day, setDay] = useState(todayIso());
  const [who, setWho] = useState('');
  const nameOf = (t: Task) => t.completedByName || staff.find((u) => u.id === t.completedById)?.fullName || t.assigneeIds.map((id) => staff.find((u) => u.id === id)?.fullName).filter(Boolean).join('، ') || 'نامشخص';

  const items = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'DONE' && t.completedAt && localDayOf(t.completedAt) === day && (!who || t.completedById === who || (!t.completedById && t.assigneeIds.includes(who))))
        .sort((a, b) => String(a.completedAt).localeCompare(String(b.completedAt))),
    [tasks, day, who]
  );
  const byHour = useMemo(() => {
    const m = new Map<string, Task[]>();
    items.forEach((t) => {
      const h = localTimeOf(t.completedAt as string).slice(0, 2);
      m.set(h, [...(m.get(h) || []), t]);
    });
    return [...m.entries()];
  }, [items]);
  const people = useMemo(() => {
    const ids = new Set<string>();
    tasks.forEach((t) => t.completedById && ids.add(t.completedById));
    return staff.filter((u) => ids.has(u.id));
  }, [tasks, staff]);

  const print = () =>
    printTaskList(
      `انجام‌شده‌های ${formatTaskDate(day)}`,
      items.map((t) => ({
        title: t.title,
        assignees: nameOf(t),
        creator: t.creatorName,
        status: STATUS_LABEL[t.status],
        priority: PRIORITY_LABEL[t.priority],
        due: toPersianDigits(localTimeOf(t.completedAt as string)),
        project: t.project || '',
        customer: t.customerName || '',
      })),
      `${toPersianDigits(items.length)} وظیفه — چاپ شده توسط ${me.fullName}؛ ستون «مهلت» در این چاپ، ساعت انجام است.`
    );
  const sel = 'px-3 py-2 bg-white border border-[#EBDBCE] rounded-xl text-[11px] font-black text-[#3A241F] outline-hidden cursor-pointer min-w-0';

  return (
    <div className="space-y-4" data-done-timeline>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-72">
          <label className="block text-[10px] font-black text-[#8C6F66] mb-1">روز</label>
          <JalaliDateField value={day} onChange={(d) => setDay(d || todayIso())} />
        </div>
        <div>
          <label className="block text-[10px] font-black text-[#8C6F66] mb-1">همکار</label>
          <select className={sel} value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">همه</option>
            {people.map((u) => (
              <option key={u.id} value={u.id}>{u.fullName}</option>
            ))}
          </select>
        </div>
        <button type="button" onClick={print} disabled={items.length === 0} className={`${sel} inline-flex items-center gap-1.5 disabled:opacity-40`} data-done-print><Printer className="w-3.5 h-3.5" /> چاپ</button>
        <div className="mr-auto text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-2xl px-3 py-2">{toPersianDigits(items.length)} وظیفه در این روز تمام شد</div>
      </div>

      {byHour.length === 0 ? (
        <div className="text-center text-xs text-gray-400 font-bold py-12 bg-white border border-dashed border-[#EBDBCE] rounded-3xl">در این روز وظیفه‌ای تمام نشده است.</div>
      ) : (
        <div className="relative pr-6" data-done-line>
          <div className="absolute right-[9px] top-1 bottom-1 w-0.5 bg-emerald-200" />
          {byHour.map(([h, list]) => (
            <div key={h} className="relative mb-4">
              <span className="absolute -right-6 top-0.5 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center"><CheckCircle2 className="w-3.5 h-3.5" /></span>
              <div className="text-xs font-black text-emerald-800 mb-1.5">ساعت {toPersianDigits(h)}</div>
              <div className="bg-white border border-[#EBDBCE] rounded-2xl divide-y divide-[#EBDBCE]/60 overflow-hidden">
                {list.map((t) => (
                  <button key={t.id} type="button" onClick={() => onOpen(t)} className="w-full text-right flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3.5 py-2.5 hover:bg-[#FAF5F1]/70 cursor-pointer">
                    <span className="text-[11px] font-black text-emerald-700 w-12">{toPersianDigits(localTimeOf(t.completedAt as string))}</span>
                    <span className="flex-1 min-w-[140px] font-black text-[12.5px] text-[#3A241F]">{t.title}</span>
                    <span className="text-[11px] font-bold text-[#503730]">{nameOf(t)}</span>
                    {t.project && <span className="px-1.5 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-black">{t.project}</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
