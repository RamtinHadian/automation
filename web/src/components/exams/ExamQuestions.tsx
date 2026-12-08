import React from 'react';
import { toPersianDigits } from '../../lib/jalali';
import type { ExamQuestion } from '../../types';

/** The questions of an exam as the person answering sees them (shared by the staff exam gate and the applicants' exam page). */
export const ExamQuestions: React.FC<{ questions: ExamQuestion[]; ans: Record<string, unknown>; set: (id: string, v: unknown) => void; miss: string[]; privateNote?: string }> = ({ questions, ans, set, miss, privateNote = 'پاسخ آن فقط برای مدیر دیده می‌شود' }) => (
  <div className="space-y-3">
    {questions.map((q, i) => (
      <div key={q.id} data-exam-q={q.id} className={`rounded-2xl border bg-white p-4 space-y-3 ${miss.includes(q.id) ? 'border-rose-400 ring-2 ring-rose-100' : 'border-[#EBDBCE]'}`}>
        <div className="flex items-start gap-2"><span className="shrink-0 w-6 h-6 rounded-lg bg-[#6E1B1B] text-white text-[11px] font-black flex items-center justify-center">{toPersianDigits(i + 1)}</span><p className="text-[13px] font-black text-[#3A241F] leading-7 whitespace-pre-line">{q.text}{q.optional && <span className="mr-2 text-[10px] font-bold text-[#8C6F66]">(اختیاری)</span>}</p></div>
        {q.sensitive && <div className="text-[10.5px] font-bold text-sky-800 bg-sky-50 border border-sky-200 rounded-xl px-3 py-1.5">این پرسش خصوصی است؛ {privateNote}{q.optional ? ' و پاسخ‌دادن به آن اختیاری است' : ''}.</div>}
        {(q.type === 'SINGLE' || q.type === 'MULTI') && (
          <div className="space-y-1.5">
            {(q.options || []).map((o, k) => {
              const on = q.type === 'SINGLE' ? ans[q.id] === k : Array.isArray(ans[q.id]) && (ans[q.id] as number[]).includes(k);
              return (
                <button key={k} type="button" onClick={() => { if (q.type === 'SINGLE') set(q.id, ans[q.id] === k && q.optional ? undefined : k); else { const cur = Array.isArray(ans[q.id]) ? (ans[q.id] as number[]) : []; set(q.id, on ? cur.filter((x) => x !== k) : [...cur, k]); } }} aria-pressed={on} className={`w-full flex items-center gap-2.5 text-right rounded-xl border px-3 py-2.5 text-[12.5px] font-bold cursor-pointer ${on ? 'bg-[#6E1B1B] text-white border-[#6E1B1B]' : 'bg-[#FAF5F1] border-[#EBDBCE] text-[#3A241F]'}`}>
                  <span className={`shrink-0 w-4 h-4 border-2 flex items-center justify-center text-[10px] ${q.type === 'SINGLE' ? 'rounded-full' : 'rounded'} ${on ? 'border-white' : 'border-[#8C6F66]'}`}>{on ? '✓' : ''}</span><span>{o.text}</span>
                </button>
              );
            })}
          </div>
        )}
        {q.type === 'SCALE' && (
          <div className="flex gap-2">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" onClick={() => set(q.id, n)} aria-pressed={ans[q.id] === n} className={`flex-1 py-2.5 rounded-xl border text-sm font-black cursor-pointer ${ans[q.id] === n ? 'bg-[#6E1B1B] text-white border-[#6E1B1B]' : 'bg-[#FAF5F1] border-[#EBDBCE] text-[#3A241F]'}`}>{toPersianDigits(n)}</button>)}</div>
        )}
        {q.type === 'TEXT' && <textarea className="w-full min-h-[90px] rounded-xl border border-[#EBDBCE] bg-[#FAF5F1] px-3 py-2 text-sm leading-7 outline-none focus:border-[#6E1B1B]" value={(ans[q.id] as string) || ''} onChange={(e) => set(q.id, e.target.value)} maxLength={2000} placeholder="پاسخ خود را بنویسید…" />}
      </div>
    ))}
  </div>
);

export const examFilled = (q: ExamQuestion, ans: Record<string, unknown>) => {
  const v = ans[q.id];
  if (q.type === 'MULTI') return Array.isArray(v) && v.length > 0;
  if (q.type === 'TEXT') return typeof v === 'string' && v.trim() !== '';
  return typeof v === 'number';
};
