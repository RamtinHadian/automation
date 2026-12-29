import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { JalaliDateField } from './JalaliDateField';
import { Task, User } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { JALALI_MONTHS, formatTaskDate, isoToJalaliParts, todayIso } from '../../lib/taskDates';
import { TaskColumn, addDays, jalaliMonthDays, localDayOf, taskProgress } from '../../lib/taskKit';

import { jalaliPartsToIso } from '../../lib/taskDates';
const jalaliFirst = (y: number, m: number) => jalaliPartsToIso(y, m, 1);
const ROW = 36;
const LABEL_W = 210;

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** The Gantt chart: every task is a bar from its start day to its deadline (the filled part is its progress), with arrows from prerequisites. */
export const TaskGantt: React.FC<{ tasks: Task[]; staff: User[]; columns: TaskColumn[]; onOpen: (t: Task) => void }> = ({ tasks, staff, columns, onOpen }) => {
  const today = todayIso();
  const tp = isoToJalaliParts(today) || [1405, 1, 1];
  const [ym, setYm] = useState<[number, number]>([tp[0], tp[1]]);
  const [span, setSpan] = useState(2); // months shown
  const [rFrom, setRFrom] = useState<string | undefined>(undefined); // a range of the user's own (both ends needed)
  const [rTo, setRTo] = useState<string | undefined>(undefined);
  const custom = !!rFrom && !!rTo && rTo >= rFrom;
  const [project, setProject] = useState('');
  const [who, setWho] = useState('');
  const [openOnly, setOpenOnly] = useState(true);
  const wide = typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches;
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(0);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    setBoxW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const from = custom ? (rFrom as string) : jalaliFirst(ym[0], ym[1]);
  const days = useMemo(() => {
    if (custom) return Math.min(366, dayDiff(rFrom as string, rTo as string) + 1);
    let n = 0;
    let y = ym[0];
    let m = ym[1];
    for (let i = 0; i < span; i++) {
      n += jalaliMonthDays(y, m);
      m++;
      if (m > 12) { m = 1; y++; }
    }
    return n;
  }, [ym, span, custom, rFrom, rTo]);
  const to = addDays(from, days - 1);
  // on a wide screen the days stretch to fill the page (never narrower than the base width)
  const dayW = Math.max(wide ? 24 : 18, boxW > 0 ? Math.floor(boxW / days) : 0);
  const totalW = days * dayW;

  const projects = useMemo(() => [...new Set(tasks.map((t) => t.project).filter(Boolean) as string[])].sort(), [tasks]);
  const all = useMemo(() => tasks.filter((t) => !t.archived && (!openOnly || t.status !== 'DONE') && (!project || t.project === project) && (!who || t.assigneeIds.includes(who))), [tasks, openOnly, project, who]);
  const dated = useMemo(
    () =>
      all
        .filter((t) => t.dueDate)
        .map((t) => {
          const due = t.dueDate as string;
          let start = t.startDate || localDayOf(t.createdAt);
          if (start > due) start = due;
          return { t, start, end: due };
        })
        .filter((r) => r.end >= from && r.start <= to)
        .sort((a, b) => (a.t.project || 'ي').localeCompare(b.t.project || 'ي', 'fa') || a.start.localeCompare(b.start)),
    [all, from, to]
  );
  const undated = all.filter((t) => !t.dueDate).length;

  // rows: a header per project, then its tasks
  const rows = useMemo(() => {
    const out: ({ kind: 'head'; name: string } | { kind: 'task'; r: (typeof dated)[number] })[] = [];
    let last: string | null = null;
    dated.forEach((r) => {
      const p = r.t.project || 'بدون پروژه';
      if (p !== last) {
        out.push({ kind: 'head', name: p });
        last = p;
      }
      out.push({ kind: 'task', r });
    });
    return out;
  }, [dated]);
  const rowOf = new Map<string, number>();
  rows.forEach((x, i) => x.kind === 'task' && rowOf.set(x.r.t.id, i));

  const idx = (iso: string) => Math.max(-1, Math.min(days, dayDiff(from, iso)));
  const xStart = (iso: string) => totalW - idx(iso) * dayW; // the right edge of that day (the week runs right to left)
  const xEnd = (iso: string) => totalW - (idx(iso) + 1) * dayW;
  const nameOf = (id: string) => staff.find((u) => u.id === id)?.fullName || '';
  const rootRef = useRef<HTMLDivElement>(null);
  // after any change of the month the chart goes back to its top, so the new days are in view instead of being scrolled away
  useEffect(() => {
    if (boxRef.current) boxRef.current.scrollLeft = 0;
    const r = rootRef.current;
    if (r && r.getBoundingClientRect().top < 0) r.scrollIntoView({ block: 'start' });
  }, [ym, span, project, who, openOnly, rFrom, rTo]);
  const go = (n: number) => {
    let y = ym[0];
    let m = ym[1] + n;
    while (m > 12) { m -= 12; y++; }
    while (m < 1) { m += 12; y--; }
    setYm([y, m]);
  };
  const tone = (t: Task) => (t.status === 'DONE' ? ['#a7f3d0', '#10b981'] : isLate(t) ? ['#fecdd3', '#e11d48'] : t.status === 'IN_PROGRESS' ? ['#bae6fd', '#0ea5e9'] : t.status === 'REVIEW' ? ['#fde68a', '#f59e0b'] : ['#e2e8f0', '#64748b']);
  const isLate = (t: Task) => !!t.dueDate && t.status !== 'DONE' && t.dueDate < today;

  // month and day headers
  const dayCells = useMemo(() => Array.from({ length: days }, (_, i) => addDays(from, i)), [from, days]);
  const heads = useMemo(() => {
    const out: { label: string; w: number }[] = [];
    dayCells.forEach((d) => {
      const p = isoToJalaliParts(d);
      const label = p ? `${JALALI_MONTHS[p[1] - 1]} ${toPersianDigits(p[0])}` : '';
      const last = out[out.length - 1];
      if (last && last.label === label) last.w += dayW;
      else out.push({ label, w: dayW });
    });
    return out;
  }, [dayCells, dayW]);
  const sel = 'px-3 py-2 bg-white border border-[#EBDBCE] rounded-xl text-[11px] font-black text-[#3A241F] outline-hidden cursor-pointer min-w-0';

  return (
    <div ref={rootRef} className="space-y-4 scroll-mt-4" data-gantt>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 bg-white border border-[#EBDBCE] rounded-2xl p-1">
          <button type="button" onClick={() => go(-1)} className="p-2 rounded-xl hover:bg-[#FAF5F1] cursor-pointer" aria-label="ماه قبل"><ChevronRight className="w-4 h-4" /></button>
          <div className="flex items-center gap-1 px-1">
            <select className="bg-transparent text-xs font-black text-[#3A241F] outline-hidden cursor-pointer" value={ym[1]} onChange={(e) => setYm([ym[0], Number(e.target.value)])} aria-label="ماه">
              {JALALI_MONTHS.map((m, i) => (<option key={m} value={i + 1}>{m}</option>))}
            </select>
            <select className="bg-transparent text-xs font-black text-[#3A241F] outline-hidden cursor-pointer" value={ym[0]} onChange={(e) => setYm([Number(e.target.value), ym[1]])} aria-label="سال">
              {Array.from({ length: 9 }, (_, i) => tp[0] - 3 + i).map((y) => (<option key={y} value={y}>{toPersianDigits(y)}</option>))}
            </select>
          </div>
          <button type="button" onClick={() => go(1)} className="p-2 rounded-xl hover:bg-[#FAF5F1] cursor-pointer" aria-label="ماه بعد"><ChevronLeft className="w-4 h-4" /></button>
        </div>
        <button type="button" onClick={() => setYm([tp[0], tp[1]])} className={sel}>امروز</button>
        <select className={sel} value={span} onChange={(e) => setSpan(Number(e.target.value))}>
          <option value={1}>یک ماه</option>
          <option value={2}>دو ماه</option>
          <option value={3}>سه ماه</option>
        </select>
        <select className={sel} value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">همهٔ پروژه‌ها</option>
          {projects.map((p) => (<option key={p} value={p}>{p}</option>))}
        </select>
        <select className={sel} value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">همهٔ همکاران</option>
          {staff.filter((u) => u.isActive).map((u) => (<option key={u.id} value={u.id}>{u.fullName}</option>))}
        </select>
        <label className="inline-flex items-center gap-1.5 text-[11px] font-black text-[#503730] cursor-pointer"><input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> فقط باز</label>
      </div>

      <div className="flex flex-wrap items-end gap-2 bg-white border border-[#EBDBCE] rounded-2xl p-2.5" data-gantt-range>
        <div className="min-w-[200px] flex-1"><div className="text-[10px] font-black text-[#8C6F66] mb-1">از تاریخ</div><JalaliDateField value={rFrom} onChange={setRFrom} /></div>
        <div className="min-w-[200px] flex-1"><div className="text-[10px] font-black text-[#8C6F66] mb-1">تا تاریخ</div><JalaliDateField value={rTo} onChange={setRTo} /></div>
        {(rFrom || rTo) && <button type="button" onClick={() => { setRFrom(undefined); setRTo(undefined); }} className="px-3 py-2 text-[11px] font-black text-rose-600 cursor-pointer">پاک‌کردن بازه</button>}
        {(rFrom || rTo) && !custom && <span className="text-[10px] font-bold text-amber-700">هر دو تاریخ را بگذارید (پایان نباید پیش از شروع باشد).</span>}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-[#503730]">
        {[['#94a3b8', 'انجام نشده'], ['#0ea5e9', 'در حال انجام'], ['#f59e0b', 'در انتظار بررسی'], ['#10b981', 'انجام شده'], ['#e11d48', 'تأخیردار']].map(([c, l]) => (
          <span key={l} className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded" style={{ background: c }} />{l}</span>
        ))}
        <span className="inline-flex items-center gap-1"><span className="inline-block w-5 border-t-2 border-slate-500" /> پیش‌نیاز</span>
        {undated > 0 && <span className="mr-auto text-[#8C6F66]">{toPersianDigits(undated)} وظیفه مهلت ندارد و در گانت نیست</span>}
      </div>

      {rows.length === 0 ? (
        <div className="text-center text-xs text-gray-400 font-bold py-12 bg-white border border-dashed border-[#EBDBCE] rounded-3xl">در این بازه وظیفه‌ای با مهلت نیست.</div>
      ) : (
        <div className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden">
          <div className="flex" dir="rtl">
            <div className="shrink-0 border-l border-[#EBDBCE] bg-[#FAF5F1]/60 leading-none" style={{ width: wide ? LABEL_W : 120 }}>
              <div className="h-[52px] border-b border-[#EBDBCE]" />
              {rows.map((x, i) =>
                x.kind === 'head' ? (
                  <div key={'h' + i} className="px-3 text-[11px] font-black text-sky-800 bg-sky-50 border-b border-sky-100 flex items-center" style={{ height: ROW }}>{x.name}</div>
                ) : (
                  <button key={x.r.t.id} type="button" onClick={() => onOpen(x.r.t)} className={`block w-full overflow-hidden px-3 text-right border-b border-[#EBDBCE]/50 hover:bg-sky-50 cursor-pointer ${i % 2 ? 'bg-white/70' : 'bg-transparent'}`} style={{ height: ROW }} title={`${x.r.t.title} — ${x.r.t.assigneeIds.map(nameOf).filter(Boolean).join('، ')}`}>
                    <span className="block truncate text-[11.5px] font-black text-[#3A241F] leading-[18px] pt-[3px]">{x.r.t.title}</span>
                    <span className="block truncate text-[9.5px] font-bold text-[#8C6F66] leading-[12px]">{x.r.t.assigneeIds.map(nameOf).filter(Boolean).join('، ') || 'بدون مسئول'}</span>
                  </button>
                )
              )}
            </div>
            <div ref={boxRef} className="flex-1 min-w-0 overflow-x-auto" data-gantt-scroll>
              <div className="relative" style={{ width: totalW, height: 52 + rows.length * ROW, backgroundImage: 'linear-gradient(to left, rgba(203,213,225,.55) 1px, transparent 1px)', backgroundSize: `${dayW}px 100%` }}>
                <div className="flex h-[26px] border-b border-[#EBDBCE]">
                  {heads.map((h) => (<div key={h.label} className="shrink-0 text-center text-[10px] font-black text-[#3A241F] bg-[#FAF5F1] border-l border-[#EBDBCE] leading-[26px]" style={{ width: h.w }}>{h.label}</div>))}
                </div>
                <div className="flex h-[26px] border-b border-[#EBDBCE]">
                  {dayCells.map((d) => {
                    const p = isoToJalaliParts(d);
                    const fri = new Date(d + 'T00:00:00Z').getUTCDay() === 5;
                    return <div key={d} className={`shrink-0 text-center text-[9px] font-bold leading-[26px] border-l border-[#EBDBCE]/50 ${d === today ? 'bg-sky-100 text-sky-800' : fri ? 'bg-rose-50 text-rose-600' : 'text-[#8C6F66]'}`} style={{ width: dayW }} title={formatTaskDate(d)}>{toPersianDigits(p ? p[2] : '')}</div>;
                  })}
                </div>
                {/* friday columns and today line */}
                {dayCells.map((d, i) => new Date(d + 'T00:00:00Z').getUTCDay() === 5 && <div key={'f' + d} className="absolute top-[52px] bottom-0 bg-rose-50/50" style={{ right: i * dayW, width: dayW }} />)}
                {today >= from && today <= to && <div className="absolute top-[52px] bottom-0 border-r-2 border-sky-500/70" style={{ right: idx(today) * dayW + dayW / 2 }} />}
                {rows.map((x, i) =>
                  x.kind === 'head' ? (
                    <div key={'hr' + i} className="absolute left-0 right-0 bg-sky-50/70 border-b border-sky-100" style={{ top: 52 + i * ROW, height: ROW }} />
                  ) : (
                    <div key={x.r.t.id} className={`absolute left-0 right-0 border-b border-[#EBDBCE]/50 ${i % 2 ? 'bg-slate-50/70' : ''}`} style={{ top: 52 + i * ROW, height: ROW }}>
                      {(() => {
                        const { t, start, end } = x.r;
                        const r0 = Math.max(0, idx(start));
                        const r1 = Math.min(days - 1, Math.max(0, idx(end)));
                        const wBar = Math.max(dayW * 0.6, (r1 - r0 + 1) * dayW - 2);
                        const [bg, fg] = tone(t);
                        const pct = taskProgress(t, columns);
                        return (
                          <button type="button" onClick={() => onOpen(t)} data-gantt-bar={t.id} className="absolute rounded-full overflow-hidden cursor-pointer text-right shadow-sm hover:shadow-md hover:brightness-95 transition-shadow" style={{ right: r0 * dayW + 1, width: wBar, top: 7, height: ROW - 14, background: bg, border: `1px solid ${fg}` }} title={`${t.title}\n${formatTaskDate(start)} تا ${formatTaskDate(end)} — پیشرفت ${toPersianDigits(pct)}٪`}>
                            <span className="absolute inset-y-0 right-0" style={{ width: `${pct}%`, background: fg, opacity: 0.55 }} />
                            {wBar > 70 && <span className="relative px-2.5 text-[10px] font-black text-slate-900 leading-[20px] truncate block">{wBar > 190 ? t.title + ' · ' : ''}{toPersianDigits(pct)}٪</span>}
                          </button>
                        );
                      })()}
                    </div>
                  )
                )}
                <svg className="absolute left-0 top-0 pointer-events-none" width={totalW} height={52 + rows.length * ROW}>
                  <defs>
                    <marker id="gantt-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="#475569" /></marker>
                    <marker id="gantt-arrow-bad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="#e11d48" /></marker>
                  </defs>
                  {dated.flatMap((r) =>
                    (r.t.dependsOn || []).map((pid) => {
                      const pre = dated.find((q) => q.t.id === pid);
                      if (!pre) return null;
                      const y1 = 52 + (rowOf.get(pre.t.id) as number) * ROW + ROW / 2;
                      const y2 = 52 + (rowOf.get(r.t.id) as number) * ROW + ROW / 2;
                      const x1 = xEnd(pre.end);
                      const x2 = xStart(r.start);
                      const bad = r.start < pre.end;
                      const mid = x1 - 7;
                      return <path key={pid + r.t.id} d={`M ${x1} ${y1} H ${mid} V ${y2} H ${x2}`} fill="none" stroke={bad ? '#e11d48' : '#475569'} strokeWidth="1.4" markerEnd={`url(#${bad ? 'gantt-arrow-bad' : 'gantt-arrow'})`} />;
                    })
                  )}
                </svg>
              </div>
            </div>
          </div>
        </div>
      )}
      <p className="text-[10px] font-bold text-[#8C6F66] leading-5">نوار هر وظیفه از «تاریخ شروع» (یا روز ساخت) تا «مهلت» است و قسمت پررنگ، درصد پیشرفت آن. پیکان قرمز یعنی وظیفه پیش از تمام‌شدن پیش‌نیازش شروع می‌شود.</p>
    </div>
  );
};
