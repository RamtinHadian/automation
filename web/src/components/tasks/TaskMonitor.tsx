import React, { useMemo, useState } from 'react';
import { Task, User } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { isOverdue, jalaliizeText, todayIso } from '../../lib/taskDates';
import { addDays, isOpen, localDayOf, taskProgress, TaskColumn } from '../../lib/taskKit';

/** The manager's view: created / finished per day, delays, and how each person and each project is doing. (The server already hands a unit manager only the tasks of the unit.) */
export const TaskMonitor: React.FC<{ tasks: Task[]; staff: User[]; columns: TaskColumn[]; onOpen: (t: Task) => void }> = ({ tasks, staff, columns, onOpen }) => {
  const [days, setDays] = useState(14);
  const today = todayIso();
  const live = useMemo(() => tasks.filter((t) => !t.archived || t.status === 'DONE'), [tasks]);

  const series = useMemo(() => {
    const out: { day: string; created: number; done: number }[] = [];
    for (let i = days - 1; i >= 0; i--) out.push({ day: addDays(today, -i), created: 0, done: 0 });
    const at = new Map(out.map((r) => [r.day, r]));
    live.forEach((t) => {
      const c = at.get(localDayOf(t.createdAt));
      if (c) c.created++;
      if (t.completedAt) {
        const d = at.get(localDayOf(t.completedAt));
        if (d) d.done++;
      }
    });
    return out;
  }, [live, days, today]);
  const from = series[0]?.day || today;
  const kpi = useMemo(() => {
    const open = live.filter(isOpen);
    const doneIn = live.filter((t) => t.completedAt && localDayOf(t.completedAt) >= from);
    const onTime = doneIn.filter((t) => !t.dueDate || localDayOf(t.completedAt as string) <= t.dueDate);
    return {
      total: live.length,
      open: open.length,
      late: open.filter((t) => isOverdue(t.dueDate, false)).length,
      done: doneIn.length,
      onTime: doneIn.length ? Math.round((onTime.length / doneIn.length) * 100) : 0,
    };
  }, [live, from]);

  const people = useMemo(() => {
    const m = new Map<string, { open: number; late: number; done: number; onTime: number }>();
    live.forEach((t) =>
      t.assigneeIds.forEach((a) => {
        const r = m.get(a) || { open: 0, late: 0, done: 0, onTime: 0 };
        if (isOpen(t)) {
          r.open++;
          if (isOverdue(t.dueDate, false)) r.late++;
        } else if (t.completedAt && localDayOf(t.completedAt) >= from) {
          r.done++;
          if (!t.dueDate || localDayOf(t.completedAt) <= t.dueDate) r.onTime++;
        }
        m.set(a, r);
      })
    );
    return [...m.entries()].map(([id, r]) => ({ id, name: staff.find((u) => u.id === id)?.fullName || 'نامشخص', ...r })).sort((a, b) => b.open - a.open);
  }, [live, staff, from]);

  const projects = useMemo(() => {
    const m = new Map<string, Task[]>();
    live.forEach((t) => m.set(t.project || '', [...(m.get(t.project || '') || []), t]));
    return [...m.entries()]
      .map(([name, list]) => ({
        name: name || 'بدون پروژه',
        total: list.length,
        open: list.filter(isOpen).length,
        late: list.filter((t) => isOpen(t) && isOverdue(t.dueDate, false)).length,
        progress: Math.round(list.reduce((s, t) => s + taskProgress(t, columns), 0) / Math.max(1, list.length)),
      }))
      .sort((a, b) => b.open - a.open);
  }, [live, columns]);

  const lateList = live.filter((t) => isOpen(t) && isOverdue(t.dueDate, false)).sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || '')).slice(0, 8);

  // the chart: two bars per day (created / finished); one scale
  const max = Math.max(1, ...series.map((r) => Math.max(r.created, r.done)));
  const W = 640;
  const H = 170;
  const step = W / series.length;
  const bw = Math.min(14, step / 2.6);
  const tick = (iso: string) => toPersianDigits(jalaliizeText(iso).split(' ').slice(0, 2).join(' '));

  const kcard = (label: string, v: string, tone: string) => (
    <div className={`rounded-2xl border p-3 text-center ${tone}`}>
      <div className="text-xl font-black">{v}</div>
      <div className="text-[10px] font-bold mt-1 opacity-80">{label}</div>
    </div>
  );
  const sel = 'px-3 py-2 bg-white border border-[#EBDBCE] rounded-xl text-[11px] font-black text-[#3A241F] outline-hidden cursor-pointer';
  const th = 'px-3 py-2 text-[10px] font-black text-[#8C6F66] text-right';
  const td = 'px-3 py-2 text-[12px] font-bold text-[#3A241F]';

  return (
    <div className="space-y-4" data-monitor>
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-black text-[#3A241F]">بازهٔ نمودار و آمار:</span>
        {[7, 14, 30].map((n) => (
          <button key={n} type="button" onClick={() => setDays(n)} className={`${sel} ${days === n ? 'border-sky-400 text-sky-700' : ''}`}>{toPersianDigits(n)} روز اخیر</button>
        ))}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
        {kcard('همهٔ وظایف', toPersianDigits(kpi.total), 'bg-white border-[#EBDBCE]')}
        {kcard('باز', toPersianDigits(kpi.open), 'bg-sky-50 border-sky-200 text-sky-800')}
        {kcard('تأخیردار', toPersianDigits(kpi.late), 'bg-rose-50 border-rose-200 text-rose-800')}
        {kcard('انجام‌شده در بازه', toPersianDigits(kpi.done), 'bg-emerald-50 border-emerald-200 text-emerald-800')}
        {kcard('به‌موقع انجام شد', toPersianDigits(kpi.onTime) + '٪', 'bg-amber-50 border-amber-200 text-amber-900')}
      </div>

      <section className="bg-white border border-[#EBDBCE] rounded-3xl p-4" data-monitor-chart>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="font-black text-xs text-[#3A241F]">ایجادشده و انجام‌شده در هر روز</div>
          <div className="flex items-center gap-3 text-[10px] font-bold text-[#503730]">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-sky-500" /> ایجادشده</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> انجام‌شده</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <svg viewBox={`0 0 ${W} ${H + 24}`} className="w-full min-w-[420px]" role="img" aria-label="نمودار ایجادشده و انجام‌شده">
            {[0, 0.5, 1].map((f) => (
              <g key={f}>
                <line x1="0" x2={W} y1={H - H * f} y2={H - H * f} stroke="#EBDBCE" strokeWidth="1" />
                <text x="2" y={H - H * f - 3} fontSize="9" fill="#8C6F66">{toPersianDigits(Math.round(max * f))}</text>
              </g>
            ))}
            {series.map((r, i) => {
              const cx = W - step * (i + 0.5); // right to left: the oldest day is on the right
              const hc = (r.created / max) * (H - 6);
              const hd = (r.done / max) * (H - 6);
              return (
                <g key={r.day}>
                  <title>{`${tick(r.day)}: ${toPersianDigits(r.created)} ایجاد، ${toPersianDigits(r.done)} انجام`}</title>
                  <rect x={cx - bw - 1} y={H - hc} width={bw} height={hc} rx="3" fill="#0EA5E9" />
                  <rect x={cx + 1} y={H - hd} width={bw} height={hd} rx="3" fill="#10B981" />
                  {(days <= 14 || i % 3 === 0) && <text x={cx} y={H + 14} fontSize="9" textAnchor="middle" fill="#8C6F66">{tick(r.day)}</text>}
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      <div className="grid lg:grid-cols-2 gap-4">
        <section className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden" data-monitor-people>
          <div className="px-4 py-2.5 bg-[#FAF5F1] border-b border-[#EBDBCE]/70 font-black text-xs text-[#3A241F]">عملکرد هر نفر</div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[360px]">
              <thead><tr><th className={th}>نام</th><th className={th}>باز</th><th className={th}>تأخیر</th><th className={th}>انجام‌شده</th><th className={th}>به‌موقع</th></tr></thead>
              <tbody className="divide-y divide-[#EBDBCE]/60">
                {people.map((p) => (
                  <tr key={p.id}>
                    <td className={td}>{p.name}</td>
                    <td className={td}>{toPersianDigits(p.open)}</td>
                    <td className={`${td} ${p.late ? 'text-rose-600' : ''}`}>{toPersianDigits(p.late)}</td>
                    <td className={td}>{toPersianDigits(p.done)}</td>
                    <td className={td}>{p.done ? toPersianDigits(Math.round((p.onTime / p.done) * 100)) + '٪' : '—'}</td>
                  </tr>
                ))}
                {people.length === 0 && <tr><td colSpan={5} className="p-5 text-center text-xs font-bold text-gray-400">دادهای نیست.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
        <section className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden" data-monitor-projects>
          <div className="px-4 py-2.5 bg-[#FAF5F1] border-b border-[#EBDBCE]/70 font-black text-xs text-[#3A241F]">وضعیت هر پروژه</div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[360px]">
              <thead><tr><th className={th}>پروژه</th><th className={th}>کل</th><th className={th}>باز</th><th className={th}>تأخیر</th><th className={th}>پیشرفت</th></tr></thead>
              <tbody className="divide-y divide-[#EBDBCE]/60">
                {projects.map((p) => (
                  <tr key={p.name}>
                    <td className={td}>{p.name}</td>
                    <td className={td}>{toPersianDigits(p.total)}</td>
                    <td className={td}>{toPersianDigits(p.open)}</td>
                    <td className={`${td} ${p.late ? 'text-rose-600' : ''}`}>{toPersianDigits(p.late)}</td>
                    <td className={td}>
                      <div className="flex items-center gap-2"><div className="w-16 h-2 rounded-full bg-[#FAF5F1] overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${p.progress}%` }} /></div>{toPersianDigits(p.progress)}٪</div>
                    </td>
                  </tr>
                ))}
                {projects.length === 0 && <tr><td colSpan={5} className="p-5 text-center text-xs font-bold text-gray-400">دادهای نیست.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden">
        <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-100 font-black text-xs text-rose-800">قدیمی‌ترین وظایف تأخیردار</div>
        {lateList.length === 0 ? (
          <div className="p-5 text-center text-xs font-bold text-gray-400">وظیفهٔ تأخیردار نداریم.</div>
        ) : (
          <div className="divide-y divide-[#EBDBCE]/60">
            {lateList.map((t) => (
              <button key={t.id} type="button" onClick={() => onOpen(t)} className="w-full text-right flex flex-wrap items-center gap-x-3 px-4 py-2.5 hover:bg-[#FAF5F1]/70 cursor-pointer">
                <span className="flex-1 min-w-[150px] font-black text-[12.5px] text-[#3A241F]">{t.title}</span>
                <span className="text-[11px] font-bold text-[#503730]">{t.assigneeIds.map((id) => staff.find((u) => u.id === id)?.fullName).filter(Boolean).join('، ') || 'بدون مسئول'}</span>
                <span className="text-[11px] font-bold text-rose-600">{toPersianDigits(jalaliizeText(t.dueDate || ''))}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
