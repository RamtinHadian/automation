import React, { useMemo } from 'react';
import { AlarmClock, AlertTriangle, Eye, ShieldCheck, Trophy } from 'lucide-react';
import { Task, User } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { isOverdue, todayIso } from '../../lib/taskDates';
import { approvesIt, isOpen, whenText } from '../../lib/taskKit';

/** The first page of the task menu: what is today, what is late, what to follow up, and who carries the most open work. */
export const TaskDashboard: React.FC<{ tasks: Task[]; staff: User[]; me: User; onOpen: (t: Task) => void; goTab: (tab: string) => void }> = ({ tasks, staff, me, onOpen, goTab }) => {
  const today = todayIso();
  const d = useMemo(() => {
    const open = tasks.filter(isOpen);
    const mine = open.filter((t) => t.assigneeIds.includes(me.id));
    const away = open.filter((t) => (t.creatorId === me.id || t.approverId === me.id) && t.assigneeIds.some((a) => a !== me.id));
    const load = new Map<string, number>();
    open.forEach((t) => t.assigneeIds.forEach((a) => load.set(a, (load.get(a) || 0) + 1)));
    const top = [...load.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return {
      today: mine.filter((t) => t.dueDate === today),
      late: mine.filter((t) => isOverdue(t.dueDate, false)),
      waitMe: open.filter((t) => t.status === 'REVIEW' && approvesIt(t, me.id)),
      away,
      awayLate: away.filter((t) => isOverdue(t.dueDate, false)),
      top,
      openCount: open.length,
    };
  }, [tasks, me.id, today]);
  const nameOf = (id: string) => staff.find((u) => u.id === id)?.fullName || 'نامشخص';
  const max = Math.max(1, ...d.top.map(([, n]) => n));

  const card = (label: string, n: number, Icon: React.ElementType, tone: string, tab?: string) => (
    <button type="button" onClick={() => tab && goTab(tab)} className={`text-right rounded-3xl border p-4 flex items-center gap-3 cursor-pointer ${tone}`} data-dash-card>
      <span className="w-11 h-11 rounded-2xl bg-white/70 flex items-center justify-center shrink-0"><Icon className="w-5 h-5" /></span>
      <span>
        <span className="block text-2xl font-black leading-none">{toPersianDigits(n)}</span>
        <span className="block text-[11px] font-bold mt-1.5 opacity-80">{label}</span>
      </span>
    </button>
  );
  const list = (title: string, items: Task[], empty: string) => (
    <section className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden">
      <div className="px-4 py-2.5 bg-[#FAF5F1] border-b border-[#EBDBCE]/70 font-black text-xs text-[#3A241F]">{title} <span className="text-[#8C6F66]">({toPersianDigits(items.length)})</span></div>
      {items.length === 0 ? (
        <div className="p-5 text-center text-xs font-bold text-gray-400">{empty}</div>
      ) : (
        <div className="divide-y divide-[#EBDBCE]/60">
          {items.slice(0, 6).map((t) => (
            <button key={t.id} type="button" onClick={() => onOpen(t)} className="w-full text-right flex items-center gap-3 px-4 py-2.5 hover:bg-[#FAF5F1]/70 cursor-pointer">
              <span className="flex-1 font-black text-[12.5px] text-[#3A241F]">{t.title}</span>
              <span className={`text-[11px] font-bold ${isOverdue(t.dueDate, false) ? 'text-rose-600' : 'text-[#8C6F66]'}`}>{t.dueDate ? whenText(t.dueDate, t.dueTime) : ''}</span>
            </button>
          ))}
          {items.length > 6 && <div className="px-4 py-2 text-[11px] font-black text-sky-700">و {toPersianDigits(items.length - 6)} مورد دیگر…</div>}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-4" data-dashboard>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {card('کارهای امروز من', d.today.length, AlarmClock, 'bg-sky-50 border-sky-200 text-sky-800', 'cartable')}
        {card('تأخیردار (من)', d.late.length, AlertTriangle, 'bg-rose-50 border-rose-200 text-rose-800', 'cartable')}
        {card('منتظر تأیید من', d.waitMe.length, ShieldCheck, 'bg-amber-50 border-amber-200 text-amber-900', 'cartable')}
        {card('قابل پیگیری از دیگران', d.away.length, Eye, 'bg-violet-50 border-violet-200 text-violet-800', 'follow')}
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        {list('امروز باید انجام دهید', d.today, 'برای امروز کاری ندارید.')}
        {list('تأخیردار', d.late, 'کار تأخیردار ندارید.')}
        {list('منتظر تأیید شما', d.waitMe, 'چیزی منتظر تأیید شما نیست.')}
        {list(`پیگیری از دیگران (${toPersianDigits(d.awayLate.length)} تأخیر)`, d.away.slice().sort((a, b) => (a.dueDate || '9').localeCompare(b.dueDate || '9')), 'کار بازی نزد دیگران ندارید.')}
      </div>
      <section className="bg-white border border-[#EBDBCE] rounded-3xl p-4" data-dash-top>
        <div className="flex items-center gap-2 font-black text-xs text-[#3A241F] mb-3"><Trophy className="w-4 h-4 text-amber-500" /> همکاران با بیشترین کار باز <span className="text-[#8C6F66]">(از {toPersianDigits(d.openCount)} وظیفهٔ باز)</span></div>
        {d.top.length === 0 ? (
          <div className="text-center text-xs font-bold text-gray-400 py-3">کار بازی ثبت نشده است.</div>
        ) : (
          <div className="space-y-2">
            {d.top.map(([id, n], i) => (
              <div key={id} className="flex items-center gap-3">
                <span className={`w-6 h-6 shrink-0 rounded-full text-[11px] font-black flex items-center justify-center ${i === 0 ? 'bg-amber-100 text-amber-800' : 'bg-[#FAF5F1] text-[#8C6F66]'}`}>{toPersianDigits(i + 1)}</span>
                <span className="w-28 sm:w-40 truncate text-[12px] font-black text-[#3A241F]">{nameOf(id)}</span>
                <div className="flex-1 h-2.5 rounded-full bg-[#FAF5F1] overflow-hidden"><div className="h-full rounded-full bg-sky-500" style={{ width: `${(n / max) * 100}%` }} /></div>
                <span className="w-10 text-left text-[11px] font-black text-[#3A241F]">{toPersianDigits(n)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
