import React, { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, Loader2, LogOut } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { toPersianDigits } from '../../lib/jalali';
import type { ExamQuestion } from '../../types';

type Pending = { exam: { id: string; title: string; intro?: string }; questions: ExamQuestion[] };

/**
 * The staff exam gate: when the manager has started an exam for this person, it is the first and only page he sees until he has answered it.
 * It covers the whole window (also the console), is asked about again every few minutes, and the only other button is «خروج».
 * The server keeps the answers and the score; nothing about the score is ever shown here.
 */
export const ExamGate: React.FC = () => {
  const { logout, currentUser, showToast } = useAppContext();
  const [p, setP] = useState<Pending | null>(null);
  const [ans, setAns] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [miss, setMiss] = useState<string[]>([]);

  const check = useCallback(() => {
    api.examPending().then((r) => { if (r.exam && r.questions) setP((cur) => (cur && cur.exam.id === r.exam!.id ? cur : { exam: r.exam!, questions: r.questions! })); else setP(null); }).catch(() => {});
  }, []);
  useEffect(() => {
    check();
    const t = window.setInterval(check, 120000);
    return () => window.clearInterval(t);
  }, [check, currentUser.id]);
  useEffect(() => {
    if (!p) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [p]);

  if (!p) return null;
  const set = (id: string, v: unknown) => { setAns((a) => ({ ...a, [id]: v })); setMiss((m) => m.filter((x) => x !== id)); };
  const filled = (q: ExamQuestion) => {
    const v = ans[q.id];
    if (q.type === 'MULTI') return Array.isArray(v) && v.length > 0;
    if (q.type === 'TEXT') return typeof v === 'string' && v.trim() !== '';
    return typeof v === 'number';
  };
  const submit = async () => {
    const missing = p.questions.filter((q) => !q.optional && !filled(q)).map((q) => q.id);
    if (missing.length) {
      setMiss(missing);
      showToast('به همهٔ سؤال‌های اجباری پاسخ بدهید.');
      document.querySelector(`[data-exam-q="${missing[0]}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setBusy(true);
    try { await api.examSubmit(p.exam.id, ans); setDone(true); window.setTimeout(() => { setP(null); setDone(false); setAns({}); check(); }, 1800); }
    catch (e) { showToast(e instanceof Error ? e.message : 'ثبت نشد؛ دوباره تلاش کنید.'); }
    finally { setBusy(false); }
  };
  const answered = p.questions.filter(filled).length;

  return (
    <div className="fixed inset-0 z-[2147483000] bg-[#FAF5F1] overflow-y-auto" dir="rtl" data-exam-gate>
      <div className="max-w-2xl mx-auto px-4 py-6 pb-28">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2 min-w-0"><span className="w-10 h-10 rounded-2xl bg-[#6E1B1B] text-white flex items-center justify-center shrink-0"><ClipboardCheck className="w-5 h-5" /></span><div className="min-w-0"><h1 className="font-black text-base text-[#3A241F] truncate">{p.exam.title}</h1><div className="text-[11px] font-bold text-[#8C6F66]">{currentUser.fullName}</div></div></div>
          <button type="button" onClick={logout} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] bg-white text-[11px] font-black text-[#8C6F66] cursor-pointer" aria-label="خروج"><LogOut className="w-4 h-4" /><span className="max-sm:sr-only">خروج</span></button>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-[12px] font-bold text-amber-900 leading-6 mb-4">
          {p.exam.intro || 'مدیر برای شما آزمونی گذاشته است. تا آن را کامل نکنید به بخش‌های دیگر سامانه راه ندارید.'}
          <div className="mt-1 text-[11px] font-black">{toPersianDigits(p.questions.length)} سؤال · پاسخ‌ها فقط برای مدیر دیده می‌شود.</div>
        </div>
        <div className="space-y-3">
          {p.questions.map((q, i) => (
            <div key={q.id} data-exam-q={q.id} className={`rounded-2xl border bg-white p-4 space-y-3 ${miss.includes(q.id) ? 'border-rose-400 ring-2 ring-rose-100' : 'border-[#EBDBCE]'}`}>
              <div className="flex items-start gap-2"><span className="shrink-0 w-6 h-6 rounded-lg bg-[#6E1B1B] text-white text-[11px] font-black flex items-center justify-center">{toPersianDigits(i + 1)}</span><p className="text-[13px] font-black text-[#3A241F] leading-7 whitespace-pre-line">{q.text}{q.optional && <span className="mr-2 text-[10px] font-bold text-[#8C6F66]">(اختیاری)</span>}</p></div>
              {q.sensitive && <div className="text-[10.5px] font-bold text-sky-800 bg-sky-50 border border-sky-200 rounded-xl px-3 py-1.5">این پرسش خصوصی است؛ پاسخ آن فقط برای مدیر دیده می‌شود{q.optional ? ' و پاسخ‌دادن به آن اختیاری است' : ''}.</div>}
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
      </div>
      <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-[#EBDBCE] px-4 py-3" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}>
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <span className="text-[11px] font-black text-[#8C6F66]">{toPersianDigits(answered)} از {toPersianDigits(p.questions.length)} پاسخ داده شد</span>
          <button type="button" disabled={busy || done} onClick={submit} data-exam-submit className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#6E1B1B] text-white text-sm font-black cursor-pointer disabled:opacity-60">{busy && <Loader2 className="w-4 h-4 animate-spin" />}{done ? 'ثبت شد. سپاس' : 'ثبت و ادامه'}</button>
        </div>
      </div>
    </div>
  );
};
