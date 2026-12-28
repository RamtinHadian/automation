import React, { useEffect, useMemo, useState } from 'react';
import { Clock } from 'lucide-react';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { formatTaskDate } from '../../lib/taskDates';

export type ViewKind = 'task' | 'letter';

/** Reports how long this window stays open (every half minute while the page is in front, and at close); the server keeps one session per window. */
export const useViewTracker = (kind: ViewKind, id: string, on: boolean) => {
  useEffect(() => {
    if (!on || !id) return;
    const sid = 'v-' + Math.random().toString(36).substring(2, 10);
    let secs = 0;
    const send = () => { void api.viewVisit(kind, id, sid, secs).catch(() => undefined); };
    send();
    // counted second by second (only while the page is in front) and sent every 10 seconds, so the history is exact to the second
    const tick = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        secs += 1;
        if (secs % 10 === 0) send();
      }
    }, 1000);
    return () => {
      window.clearInterval(tick);
      if (secs > 0) send();
    };
  }, [kind, id, on]);
};

/** Who opened the task, when, and for how long (collapsed until asked for). */
export const ViewHistory: React.FC<{ kind: ViewKind; id: string; noun?: string }> = ({ kind, id: taskId, noun = kind === 'letter' ? 'نامه' : 'وظیفه' }) => {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.viewVisits>> | null>(null);
  const [failed, setFailed] = useState(false);
  const [openPerson, setOpenPerson] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const read = () => api.viewVisits(kind, taskId).then((d) => live && setData(d)).catch(() => live && setFailed(true));
    void read();
    const again = window.setInterval(read, 10000); // the time of a window that is open now keeps growing
    return () => { live = false; window.clearInterval(again); };
  }, [open, taskId]);
  const mins = (s: number) => {
    const m = Math.floor(s / 60);
    const r = Math.round(s % 60);
    return m === 0 ? `${toPersianDigits(r)} ثانیه` : r === 0 ? `${toPersianDigits(m)} دقیقه` : `${toPersianDigits(m)} دقیقه و ${toPersianDigits(r)} ثانیه`;
  };
  const people = useMemo(() => {
    const m = new Map<string, { id: string; name: string; count: number; secs: number; last: string; list: NonNullable<typeof data>['sessions'] }>();
    (data?.sessions || []).forEach((v) => {
      const x = m.get(v.userId) || { id: v.userId, name: v.userName, count: 0, secs: 0, last: '', list: [] };
      x.count += 1;
      x.secs += v.seconds;
      x.list.push(v);
      if (v.last > x.last) x.last = v.last;
      m.set(v.userId, x);
    });
    return [...m.values()].sort((a, b) => (a.last < b.last ? 1 : -1));
  }, [data]);
  const total = (data?.sessions || []).reduce((t, v) => t + v.seconds, 0);
  const stamp = (iso: string) => `${formatTaskDate(iso.slice(0, 10))} – ${toPersianDigits(new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }))}`;
  const Chip: React.FC<{ children: React.ReactNode; tone?: string }> = ({ children, tone = 'bg-[#FAF5F1] text-[#6B4F46]' }) => (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black ${tone}`}>{children}</span>
  );
  return (
    <div className="rounded-2xl border border-[#EBDBCE] bg-white overflow-hidden" data-task-views>
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 px-4 py-3 cursor-pointer text-right hover:bg-[#FAF5F1]/60">
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0"><Clock className="w-4 h-4" /></span>
          <span className="min-w-0">
            <span className="block text-xs font-black text-[#3A241F]">تاریخچهٔ مشاهده</span>
            <span className="block text-[10px] font-bold text-[#8C6F66] truncate">چه کسی، چه زمانی و چند دقیقه این {noun} را باز کرده</span>
          </span>
        </span>
        <span className="text-[11px] font-black text-[#8C6F66] shrink-0">{open ? 'بستن' : 'باز کردن'}</span>
      </button>
      {open && (
        <div className="border-t border-[#EBDBCE] px-4 py-3 space-y-3 bg-[#FAF5F1]/40">
          {failed && <div className="text-[11px] font-bold text-rose-700">تاریخچه خوانده نشد.</div>}
          {!data && !failed && <div className="text-[11px] font-bold text-[#8C6F66]">در حال خواندن…</div>}
          {data && data.sessions.length === 0 && <div className="text-[11px] font-bold text-[#8C6F66] text-center py-3">هنوز کسی این {noun} را باز نکرده است.</div>}
          {data && data.sessions.length > 0 && (
            <>
              <div className="flex flex-wrap gap-1.5">
                <Chip tone="bg-sky-50 text-sky-800">{toPersianDigits(people.length)} نفر</Chip>
                <Chip tone="bg-violet-50 text-violet-800">{toPersianDigits(data.sessions.length)} بار باز شده</Chip>
                <Chip tone="bg-emerald-50 text-emerald-800">جمعاً {mins(total)}</Chip>
                {!data.all && <Chip tone="bg-amber-50 text-amber-800">فقط بازدیدهای خودتان</Chip>}
              </div>
              <div className="space-y-2">
                {people.map((p) => (
                  <div key={p.id} className="rounded-xl border border-[#EBDBCE] bg-white">
                    <button type="button" onClick={() => setOpenPerson((x) => (x === p.id ? null : p.id))} className="w-full flex items-center gap-3 px-3 py-2.5 cursor-pointer text-right">
                      <span className="w-9 h-9 rounded-full bg-[#6E1B1B] text-white text-xs font-black flex items-center justify-center shrink-0">{(p.name || '؟').trim().charAt(0)}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs font-black text-[#3A241F] truncate">{p.name}</span>
                        <span className="block text-[10px] font-bold text-[#8C6F66]">آخرین بازدید: {stamp(p.last)}</span>
                      </span>
                      <span className="flex flex-col items-end gap-1 shrink-0">
                        <Chip tone="bg-emerald-50 text-emerald-800">{mins(p.secs)}</Chip>
                        <Chip>{toPersianDigits(p.count)} بار</Chip>
                      </span>
                    </button>
                    {openPerson === p.id && (
                      <div className="border-t border-[#EBDBCE] px-3 py-2 max-h-44 overflow-y-auto space-y-1.5">
                        {[...p.list].reverse().map((v) => (
                          <div key={v.sid} className="flex items-center justify-between gap-2 text-[10px] font-bold text-[#6B4F46]">
                            <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-sky-400" />{stamp(v.at)}</span>
                            <span className="text-[#8C6F66]">{mins(v.seconds)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

