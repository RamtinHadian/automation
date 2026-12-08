import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Briefcase, Copy, Download, ExternalLink, FileText, Link2, Pencil, Plus, Search, Sparkles, Star, Trash2, UserPlus, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { askConfirm } from '../../lib/confirmDialog';
import { toPersianDigits } from '../../lib/jalali';
import { downloadCsv } from '../../lib/csv';
import { Modal, field, label } from '../crm/crmUi';
import { JalaliDateField } from '../tasks/TasksView';
import { ExamGrade, ExamQuestion, RecruitCandidate, RecruitJob } from '../../types';

// Recruitment for the HR people (default: only the top managers): job openings with a public page, the applicants with their form, résumé and online exam
// result, and the decision. Applicants fill the form and take the exam on public pages (pages/RecruitPage.tsx); nothing is shown to them about the score.

const STATUS: Record<string, { t: string; cls: string }> = {
  NEW: { t: 'تازه', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  EXAMINED: { t: 'آزمون داده', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  SHORTLIST: { t: 'فهرست کوتاه', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  INTERVIEW: { t: 'مصاحبه', cls: 'bg-violet-50 text-violet-800 border-violet-200' },
  OFFER: { t: 'پیشنهاد کار', cls: 'bg-teal-50 text-teal-800 border-teal-200' },
  HIRED: { t: 'استخدام شد', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  REJECTED: { t: 'رد شد', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
};
const GRADE_TONE = ['bg-emerald-100 text-emerald-800 border-emerald-300', 'bg-sky-100 text-sky-800 border-sky-300', 'bg-amber-100 text-amber-800 border-amber-300', 'bg-orange-100 text-orange-800 border-orange-300', 'bg-rose-100 text-rose-800 border-rose-300'];
const DEFAULT_GRADES: ExamGrade[] = [{ min: 90, code: 'الف', label: 'عالی' }, { min: 75, code: 'ب', label: 'خوب' }, { min: 60, code: 'ج', label: 'متوسط' }, { min: 40, code: 'د', label: 'ضعیف' }, { min: 0, code: 'ه', label: 'نیازمند آموزش' }];
const FORM_LABEL: [string, string][] = [
  ['fullName', 'نام و نام خانوادگی'], ['fatherName', 'نام پدر'], ['nationalId', 'کد ملی'], ['birthYear', 'سال تولد'], ['gender', 'جنسیت'], ['marital', 'وضعیت تأهل'],
  ['mobile', 'موبایل'], ['phone', 'تلفن ثابت'], ['email', 'ایمیل'], ['city', 'شهر'], ['address', 'نشانی'],
  ['education', 'تحصیلات'], ['field', 'رشته'], ['university', 'دانشگاه'], ['gpa', 'معدل'], ['military', 'وضعیت نظام وظیفه'],
  ['experienceYears', 'سال سابقه'], ['lastEmployer', 'آخرین محل کار'], ['lastTitle', 'آخرین سمت'], ['lastSalary', 'آخرین حقوق'], ['experience', 'شرح سوابق'],
  ['skills', 'مهارت‌ها'], ['languages', 'زبان‌ها'], ['software', 'نرم‌افزارها'], ['expectedSalary', 'حقوق درخواستی'], ['availability', 'زمان شروع به کار'], ['referral', 'آشنایی با ما'], ['about', 'دربارهٔ خودش'], ['linkedin', 'لینک پروفایل'],
];
/** groups every run of 4+ digits by three with commas and shows Persian digits (the text around stays as typed) */
const groupDigits = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/(\d[\d,]*)/g, (m) => { const n = m.replace(/,/g, ''); return n.length > 3 ? n.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : n; });
const numOf = (s: string) => Number(s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[^0-9.]/g, '')) || 0;
const when = (iso?: string) => { try { return iso ? new Date(iso).toLocaleString('fa-IR') : ''; } catch { return ''; } };
const newId = (p: string) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const Chip: React.FC<{ tone?: string; children: React.ReactNode }> = ({ tone = 'bg-[#FAF5F1] text-[#8C6F66] border-[#EBDBCE]', children }) => <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border whitespace-nowrap ${tone}`}>{children}</span>;
const gradeTone = (grades: ExamGrade[] | undefined, code?: string) => { const gs = [...(grades && grades.length ? grades : DEFAULT_GRADES)].sort((a, b) => b.min - a.min); const i = gs.findIndex((g) => g.code === code); return GRADE_TONE[Math.min(Math.max(i, 0), GRADE_TONE.length - 1)]; };
const Stars: React.FC<{ n: number; onSet?: (n: number) => void }> = ({ n, onSet }) => (
  <span className="inline-flex gap-0.5" dir="ltr">{[1, 2, 3, 4, 5].map((i) => <button key={i} type="button" disabled={!onSet} onClick={() => onSet?.(n === i ? 0 : i)} aria-label={`امتیاز ${i}`} className={`${onSet ? 'cursor-pointer' : 'cursor-default'}`}><Star className={`w-4 h-4 ${i <= n ? 'fill-amber-400 text-amber-400' : 'text-[#D9C9BE]'}`} /></button>)}</span>
);
const publicUrl = (path: string) => `${window.location.origin}${path}`;

// ---------------- one applicant ----------------
const CandidateDialog: React.FC<{ id: string; jobs: RecruitJob[]; onClose: () => void; onChanged: () => void }> = ({ id, jobs, onClose, onChanged }) => {
  const { showToast } = useAppContext();
  const [c, setC] = useState<RecruitCandidate | null>(null);
  const [note, setNote] = useState('');
  const [iv, setIv] = useState({ date: '', time: '', place: '', note: '' });
  const [manual, setManual] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const apply = (n: RecruitCandidate) => {
    setC(n);
    setManual(Object.fromEntries(Object.entries(n.exam?.manual || {}).map(([k, v]) => [k, String(v)])));
    const [d = '', t = ''] = (n.interview?.at || '').split(' ');
    setIv({ date: d, time: t, place: n.interview?.place || '', note: n.interview?.note || '' });
  };
  useEffect(() => { api.recruitCandidate(id).then(apply).catch(() => showToast('پروندهٔ متقاضی باز نشد.')); }, [id, showToast]);
  const job = jobs.find((j) => j.id === c?.jobId);
  const upd = async (b: Parameters<typeof api.recruitUpdate>[1], msg?: string) => {
    setBusy(true);
    try { apply(await api.recruitUpdate(id, b)); if (msg) showToast(msg); onChanged(); } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(false); }
  };
  const openResume = async () => { try { const b = await api.recruitResumeBlob(id); window.open(URL.createObjectURL(b), '_blank'); } catch (e) { showToast(e instanceof Error ? e.message : 'باز نشد.'); } };
  const saveGrades = async () => {
    if (!c?.exam?.questions) return;
    setBusy(true);
    try {
      const m: Record<string, number | null> = {};
      for (const q of c.exam.questions) if (q.type === 'TEXT') m[q.id] = manual[q.id] === undefined || manual[q.id] === '' ? null : Math.min(q.points ?? 1, numOf(manual[q.id]));
      apply(await api.recruitGrade(id, m)); showToast('نمره‌ها ذخیره شد.'); onChanged();
    } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!c || !(await askConfirm(`پروندهٔ «${c.form.fullName}» با رزومه و آزمونش برای همیشه حذف شود؟`))) return;
    try { await api.recruitDelete(id); onChanged(); onClose(); } catch (e) { showToast(e instanceof Error ? e.message : 'حذف نشد.'); }
  };
  if (!c) return <Modal wide onTop="max" title="پروندهٔ متقاضی" onClose={onClose} footer={<span />}><div className="text-center text-xs text-[#8C6F66] py-10">در حال بارگذاری…</div></Modal>;
  const ex = c.exam;
  const grades = job?.exam.grades;
  return (
    <Modal wide onTop="max" title={c.form.fullName} onClose={onClose} footer={<><button type="button" onClick={() => void remove()} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-black cursor-pointer"><Trash2 className="w-4 h-4" /><span className="max-sm:sr-only">حذف پرونده</span></button><button type="button" onClick={onClose} className="px-5 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بستن</button></>}>
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={STATUS[c.status]?.cls}>{STATUS[c.status]?.t || c.status}</Chip><Chip>{c.jobTitle}</Chip><Chip>{when(c.createdAt)}</Chip>
        <Stars n={c.rating || 0} onSet={(n) => void upd({ rating: n })} />
        {c.form.mobile && <a href={`tel:${c.form.mobile}`} className="text-[11px] font-black text-[#6E1B1B]" dir="ltr">{toPersianDigits(c.form.mobile)}</a>}
      </div>

      <div className="space-y-1.5"><div className={label}>مرحلهٔ استخدام</div>
        <div className="flex flex-wrap gap-1.5">{Object.entries(STATUS).map(([k, v]) => <button key={k} type="button" disabled={busy} onClick={() => k !== c.status && void upd({ status: k })} aria-pressed={k === c.status} data-recruit-status={k} className={`px-3 py-1.5 rounded-xl border text-[11px] font-black cursor-pointer ${k === c.status ? v.cls + ' ring-2 ring-[#6E1B1B]/30' : 'bg-white border-[#EBDBCE] text-[#8C6F66]'}`}>{v.t}</button>)}</div>
      </div>

      <div className="rounded-2xl border border-[#EBDBCE] bg-white p-3.5">
        <div className="text-[11px] font-black text-[#3A241F] mb-2">اطلاعات فرم</div>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
          {FORM_LABEL.filter(([k]) => c.form[k]).map(([k, t]) => {
            const v = k === 'gender' ? (c.form[k] === 'F' ? 'زن' : 'مرد') : c.form[k];
            const long = ['experience', 'skills', 'about', 'address'].includes(k);
            return <div key={k} className={long ? 'sm:col-span-2' : ''}><dt className="text-[10px] font-black text-[#8C6F66]">{t}</dt><dd className="text-[12px] font-bold text-[#3A241F] whitespace-pre-line break-words">{/^\d+$/.test(v) ? toPersianDigits(v) : v}</dd></div>;
          })}
        </dl>
        <div className="mt-3">{c.resume ? <button type="button" onClick={() => void openResume()} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#EBDBCE] bg-[#FAF5F1] text-[11px] font-black cursor-pointer" data-recruit-resume><FileText className="w-4 h-4" />دیدن رزومهٔ پیوست ({c.resume.name})<ExternalLink className="w-3.5 h-3.5" /></button> : <span className="text-[11px] font-bold text-[#8C6F66]">رزومه‌ای پیوست نکرده است.</span>}</div>
      </div>

      <div className="rounded-2xl border border-[#EBDBCE] bg-white p-3.5 space-y-2.5" data-recruit-exam>
        <div className="flex flex-wrap items-center gap-2"><span className="text-[11px] font-black text-[#3A241F]">نتیجهٔ آزمون آنلاین</span>
          {ex?.state === 'done' ? (ex.percent !== undefined ? <><Chip tone={gradeTone(grades, ex.grade)}>درجهٔ {ex.grade} · {ex.gradeLabel}</Chip><Chip>{toPersianDigits(ex.percent)}٪</Chip><Chip>{toPersianDigits(ex.earned ?? 0)} از {toPersianDigits(ex.max ?? 0)}</Chip></> : <Chip>بدون نمره</Chip>) : ex?.state === 'running' ? <Chip tone="bg-amber-50 text-amber-800 border-amber-200">در حال پاسخ دادن…</Chip> : <Chip>آزمون نداده</Chip>}
          {ex?.late && <Chip tone="bg-rose-50 text-rose-800 border-rose-200">پس از پایان وقت ثبت شد</Chip>}
          {(ex?.pending || 0) > 0 && <Chip tone="bg-amber-50 text-amber-800 border-amber-200">{toPersianDigits(ex!.pending!)} پاسخ تشریحی منتظر نمره</Chip>}
        </div>
        {ex?.state === 'done' && ex.questions && (
          <div className="space-y-2">
            {ex.questions.map((q: ExamQuestion, i: number) => {
              const ans = ex.answers?.[q.id];
              const correct = new Set((q.options || []).map((o, k) => (o.correct ? k : -1)).filter((k) => k >= 0));
              const mine = new Set<number>(q.type === 'SINGLE' && typeof ans === 'number' ? [ans] : q.type === 'MULTI' && Array.isArray(ans) ? (ans as number[]) : []);
              return (
                <div key={q.id} className="rounded-xl border border-[#EBDBCE]/70 bg-[#FAF5F1]/50 p-2.5 space-y-1">
                  <div className="text-[11.5px] font-black text-[#3A241F] leading-6">{toPersianDigits(i + 1)}. {q.text}</div>
                  {(q.type === 'SINGLE' || q.type === 'MULTI') ? <div className="space-y-0.5">{(q.options || []).map((o, k) => <div key={k} className={`text-[11px] font-bold rounded-lg px-2 py-0.5 ${mine.has(k) ? (correct.size === 0 ? 'bg-sky-50 text-sky-900' : correct.has(k) ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800') : correct.has(k) ? 'border border-dashed border-emerald-300 text-emerald-700' : 'text-[#8C6F66]'}`}>{mine.has(k) ? '● ' : '○ '}{o.text}{correct.has(k) ? ' ✓' : ''}</div>)}{mine.size === 0 && <div className="text-[11px] font-bold text-[#8C6F66]">بدون پاسخ</div>}</div>
                    : <div className="text-[11.5px] font-bold text-[#3A241F] bg-white rounded-lg px-2.5 py-1.5 whitespace-pre-line">{ans === undefined || ans === '' ? 'بدون پاسخ' : q.type === 'SCALE' ? `${toPersianDigits(Number(ans))} از ۵` : String(ans)}</div>}
                  {q.type === 'TEXT' && typeof ans === 'string' && ans.trim() && (q.points ?? 1) > 0 && <div className="flex items-center gap-2 text-[11px] font-black text-[#8C6F66]">نمره (از {toPersianDigits(q.points ?? 1)}): <input className={field + ' !w-20 text-center'} dir="ltr" inputMode="numeric" value={manual[q.id] === undefined ? '' : toPersianDigits(manual[q.id])} onChange={(e) => setManual({ ...manual, [q.id]: e.target.value })} /></div>}
                </div>
              );
            })}
            {ex.questions.some((q) => q.type === 'TEXT') && <button type="button" disabled={busy} onClick={() => void saveGrades()} className="px-4 py-2 rounded-xl bg-[#6E1B1B] text-white text-[11px] font-black cursor-pointer disabled:opacity-50">ذخیرهٔ نمرهٔ پاسخ‌های تشریحی</button>}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-[#EBDBCE] bg-white p-3.5 space-y-2">
        <div className="text-[11px] font-black text-[#3A241F]">مصاحبه</div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div><label className={label}>تاریخ</label><JalaliDateField value={iv.date} onChange={(d) => setIv({ ...iv, date: d || "" })} /></div>
          <div><label className={label}>ساعت</label><input type="time" className={field} value={iv.time} onChange={(e) => setIv({ ...iv, time: e.target.value })} dir="ltr" /></div>
          <div className="col-span-2"><label className={label}>مکان یا لینک</label><input className={field} value={iv.place} onChange={(e) => setIv({ ...iv, place: e.target.value })} /></div>
        </div>
        <input className={field} placeholder="توضیح مصاحبه (اختیاری)" value={iv.note} onChange={(e) => setIv({ ...iv, note: e.target.value })} />
        <button type="button" disabled={busy || !iv.date} onClick={() => void upd({ interview: { at: `${iv.date} ${iv.time}`.trim(), place: iv.place, note: iv.note }, status: c.status === 'INTERVIEW' ? undefined : 'INTERVIEW' }, 'مصاحبه ثبت شد.')} className="px-4 py-2 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer disabled:opacity-50">ثبت زمان مصاحبه</button>
      </div>

      <div className="rounded-2xl border border-[#EBDBCE] bg-white p-3.5 space-y-2">
        <div className="text-[11px] font-black text-[#3A241F]">یادداشت‌های مدیر (برای متقاضی دیده نمی‌شود)</div>
        {(c.notes || []).map((n, i) => <div key={i} className="rounded-xl bg-[#FAF5F1] border border-[#EBDBCE] p-2.5 text-[11.5px] leading-6"><div className="text-[10px] font-black text-[#8C6F66]">{n.by} · {when(n.at)}</div><div className="font-bold text-[#3A241F] whitespace-pre-wrap">{n.text}</div></div>)}
        <textarea className={field + ' min-h-[60px]'} value={note} onChange={(e) => setNote(e.target.value)} placeholder="یادداشت تازه…" />
        <button type="button" disabled={busy || !note.trim()} onClick={() => { const t = note; setNote(''); void upd({ note: t }); }} className="px-4 py-2 rounded-xl bg-[#6E1B1B] text-white text-[11px] font-black cursor-pointer disabled:opacity-50">افزودن یادداشت</button>
      </div>

      {(c.history || []).length > 0 && (
        <div className="space-y-1"><div className="text-[11px] font-black text-[#8C6F66]">تاریخچه</div>
          {c.history!.map((h, i) => <div key={i} className="text-[11px] font-bold text-[#6B514A]">{when(h.at)} — {h.by}: {h.action === 'applied' ? 'فرم را فرستاد' : h.action === 'exam' ? 'آزمون را تمام کرد' : h.action === 'interview' ? 'مصاحبه تعیین شد ' + (h.note || '') : h.action.startsWith('status:') ? 'وضعیت شد «' + (STATUS[h.action.slice(7)]?.t || h.action) + '»' : h.action}</div>)}
        </div>
      )}
    </Modal>
  );
};

// ---------------- the applicants ----------------
const CandidatesTab: React.FC<{ jobs: RecruitJob[]; cands: RecruitCandidate[]; reload: () => void }> = ({ jobs, cands, reload }) => {
  const [st, setSt] = useState('');
  const [jobId, setJobId] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'new' | 'score'>('new');
  const [open, setOpen] = useState('');
  const counts = useMemo(() => { const m: Record<string, number> = {}; cands.forEach((c) => { m[c.status] = (m[c.status] || 0) + 1; }); return m; }, [cands]);
  const list = useMemo(() => {
    const k = q.trim();
    const l = cands.filter((c) => (!st || c.status === st) && (!jobId || c.jobId === jobId) && (!k || [c.form.fullName, c.form.mobile, c.form.city, c.form.nationalId].some((x) => (x || '').includes(k))));
    return [...l].sort((a, b) => (sort === 'score' ? (b.exam?.percent ?? -1) - (a.exam?.percent ?? -1) : b.createdAt.localeCompare(a.createdAt)));
  }, [cands, st, jobId, q, sort]);
  const exportCsv = () => downloadCsv('متقاضیان-استخدام', [['نام', 'موبایل', 'شهر', 'شغل', 'وضعیت', 'درصد آزمون', 'درجه', 'امتیاز', 'تحصیلات', 'سابقه (سال)', 'حقوق درخواستی', 'تاریخ ثبت'], ...list.map((c) => [c.form.fullName, c.form.mobile, c.form.city || '', c.jobTitle, STATUS[c.status]?.t || c.status, String(c.exam?.percent ?? ''), c.exam?.grade || '', String(c.rating || ''), c.form.education || '', c.form.experienceYears || '', c.form.expectedSalary || '', when(c.createdAt)])]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" data-recruit-stages>
        <button type="button" onClick={() => setSt('')} className={`px-3 py-1.5 rounded-xl border text-[11px] font-black cursor-pointer ${!st ? 'bg-[#6E1B1B] text-white border-[#6E1B1B]' : 'bg-white border-[#EBDBCE] text-[#8C6F66]'}`}>همه ({toPersianDigits(cands.length)})</button>
        {Object.entries(STATUS).map(([k, v]) => <button key={k} type="button" onClick={() => setSt(st === k ? '' : k)} className={`px-3 py-1.5 rounded-xl border text-[11px] font-black cursor-pointer ${st === k ? 'bg-[#6E1B1B] text-white border-[#6E1B1B]' : 'bg-white border-[#EBDBCE] text-[#8C6F66]'}`}>{v.t} ({toPersianDigits(counts[k] || 0)})</button>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative flex-1 min-w-[180px]"><Search className="w-4 h-4 text-[#8C6F66] absolute right-3 top-1/2 -translate-y-1/2" /><input className={field + ' !pr-9'} placeholder="جستجوی نام، موبایل، شهر، کد ملی…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select className={field + ' !w-auto'} value={jobId} onChange={(e) => setJobId(e.target.value)}><option value="">همهٔ شغل‌ها</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select>
        <select className={field + ' !w-auto'} value={sort} onChange={(e) => setSort(e.target.value as 'new' | 'score')}><option value="new">تازه‌ترین</option><option value="score">بیشترین نمرهٔ آزمون</option></select>
        <button type="button" onClick={exportCsv} disabled={!list.length} className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#EBDBCE] bg-white text-[11px] font-black cursor-pointer disabled:opacity-50"><Download className="w-4 h-4" /><span className="max-sm:sr-only">خروجی اکسل</span></button>
      </div>
      {list.length === 0 && <div className="text-center text-[11px] font-bold text-gray-400 py-10 border border-dashed border-[#EBDBCE] rounded-2xl bg-white">{cands.length ? 'متقاضی‌ای با این فیلتر نیست.' : 'هنوز کسی ثبت‌نام نکرده است. پیوند صفحهٔ عمومی هر شغل را در زبانهٔ «موقعیت‌های شغلی» کپی و منتشر کنید.'}</div>}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5" data-recruit-list>
        {list.map((c) => (
          <button key={c.id} type="button" onClick={() => setOpen(c.id)} className="text-right bg-white border border-[#EBDBCE] rounded-2xl p-3.5 space-y-2 cursor-pointer hover:border-[#6E1B1B]/40">
            <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="font-black text-[13px] text-[#3A241F] truncate">{c.form.fullName}</div><div className="text-[11px] font-bold text-[#8C6F66] truncate">{c.jobTitle}{c.form.city ? ` · ${c.form.city}` : ''}</div></div><Chip tone={STATUS[c.status]?.cls}>{STATUS[c.status]?.t || c.status}</Chip></div>
            <div className="flex flex-wrap items-center gap-1.5">
              {c.exam?.state === 'done' ? (c.exam.percent !== undefined ? <><Chip tone={gradeTone(jobs.find((j) => j.id === c.jobId)?.exam.grades, c.exam.grade)}>{c.exam.grade} · {c.exam.gradeLabel}</Chip><Chip>{toPersianDigits(c.exam.percent)}٪</Chip></> : <Chip>آزمون داده</Chip>) : <Chip>آزمون ندارد</Chip>}
              {(c.exam?.pending || 0) > 0 && <Chip tone="bg-amber-50 text-amber-800 border-amber-200">منتظر نمره‌دهی</Chip>}
              {c.form.education && <Chip>{c.form.education}</Chip>}
              {c.form.experienceYears && <Chip>{toPersianDigits(c.form.experienceYears)} سال سابقه</Chip>}
              {(c.rating || 0) > 0 && <Stars n={c.rating || 0} />}
              <span className="mr-auto text-[10px] font-bold text-[#8C6F66]">{when(c.createdAt)}</span>
            </div>
          </button>
        ))}
      </div>
      {open && <CandidateDialog id={open} jobs={jobs} onClose={() => setOpen('')} onChanged={reload} />}
    </div>
  );
};

// ---------------- the jobs ----------------
const JobDialog: React.FC<{ job: RecruitJob; questions: ExamQuestion[]; isNew: boolean; onClose: () => void; onSaved: () => void }> = ({ job: j0, questions, isNew, onClose, onSaved }) => {
  const { showToast } = useAppContext();
  const [j, setJ] = useState<RecruitJob>(j0);
  const [busy, setBusy] = useState(false);
  const [qs, setQs] = useState('');
  const p = (x: Partial<RecruitJob>) => setJ((c) => ({ ...c, ...x }));
  const pe = (x: Partial<RecruitJob['exam']>) => setJ((c) => ({ ...c, exam: { ...c.exam, ...x } }));
  const [aiBusy, setAiBusy] = useState(false);
  const aiWrite = async () => {
    if (!j.title.trim()) { showToast('اول عنوان شغل را بنویسید.'); return; }
    setAiBusy(true);
    try {
      const r = await api.recruitAiJob({ title: j.title, department: j.department, type: j.type, location: j.location, note: [j.description, j.requirements].filter(Boolean).join(' / ').slice(0, 500) });
      p({ description: r.description || j.description, requirements: r.requirements || j.requirements, benefits: r.benefits || j.benefits });
      showToast('پیش‌نویس نوشته شد؛ بخوانید و ویرایش کنید.');
    } catch (e) { showToast(e instanceof Error ? e.message : 'انجام نشد.'); } finally { setAiBusy(false); }
  };
  const poolAll = j.exam.pool.length === 0;
  const grades = j.exam.grades.length ? j.exam.grades : DEFAULT_GRADES;
  const save = async () => {
    setBusy(true);
    try { await api.recruitJobSave({ ...j, exam: { ...j.exam, grades } }); showToast('شغل ذخیره شد.'); onSaved(); } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(false); }
  };
  const del = async () => {
    if (!(await askConfirm(`شغل «${j.title}» حذف شود؟`))) return;
    try { await api.recruitJobDelete(j.id); onSaved(); } catch (e) { showToast(e instanceof Error ? e.message : 'حذف نشد.'); }
  };
  return (
    <Modal wide onTop="max" title={isNew ? 'موقعیت شغلی تازه' : 'ویرایش موقعیت شغلی'} onClose={onClose} footer={<>{isNew ? <span /> : <button type="button" onClick={() => void del()} className="px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-black cursor-pointer">حذف</button>}<div className="flex gap-2"><button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button><button type="button" disabled={busy || !j.title.trim()} onClick={() => void save()} data-recruit-job-save className="px-5 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer disabled:opacity-50">ذخیره</button></div></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className={label}>عنوان شغل *</label><input className={field} value={j.title} onChange={(e) => p({ title: e.target.value })} placeholder="مثلاً کارشناس فروش" /></div>
        <div><label className={label}>واحد / دپارتمان</label><input className={field} value={j.department || ''} onChange={(e) => p({ department: e.target.value })} /></div>
        <div><label className={label}>محل کار</label><input className={field} value={j.location || ''} onChange={(e) => p({ location: e.target.value })} /></div>
        <div><label className={label}>نوع همکاری</label><select className={field} value={j.type || ''} onChange={(e) => p({ type: e.target.value })}><option value="">—</option>{['تمام‌وقت', 'پاره‌وقت', 'پروژه‌ای', 'دورکاری', 'کارآموزی'].map((x) => <option key={x}>{x}</option>)}</select></div>
        <div><label className={label}>تعداد نیرو</label><input className={field} dir="ltr" inputMode="numeric" value={j.openings ? toPersianDigits(j.openings) : ''} onChange={(e) => p({ openings: numOf(e.target.value) })} /></div>
        <div className="sm:col-span-2"><label className={label}>حقوق / مزایا (فقط برای یادداشت شما؛ به متقاضی نشان داده نمی‌شود)</label><input className={field} value={toPersianDigits(j.salaryNote || '')} inputMode="text" onChange={(e) => p({ salaryNote: groupDigits(e.target.value) })} placeholder="مثلاً طبق قرارداد · پورسانت فروش" /></div>
      </div>
      <button type="button" disabled={aiBusy} onClick={() => void aiWrite()} data-recruit-ai className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-800 text-xs font-black cursor-pointer disabled:opacity-50"><Sparkles className="w-4 h-4" />{aiBusy ? 'در حال نوشتن…' : 'نوشتن شرح، شرایط و مزایا با هوش مصنوعی'}</button>
      <div><label className={label}>شرح شغل</label><textarea className={field + ' min-h-[80px]'} value={j.description || ''} onChange={(e) => p({ description: e.target.value })} /></div>
      <div><label className={label}>شرایط و مهارت‌های لازم</label><textarea className={field + ' min-h-[80px]'} value={j.requirements || ''} onChange={(e) => p({ requirements: e.target.value })} /></div>
      <div><label className={label}>مزایا (اختیاری)</label><textarea className={field + ' min-h-[60px]'} value={j.benefits || ''} onChange={(e) => p({ benefits: e.target.value })} /></div>
      <div><label className={label}>وضعیت</label><select className={field} value={j.status} onChange={(e) => p({ status: e.target.value as RecruitJob['status'] })}><option value="OPEN">باز (ثبت‌نام می‌پذیرد)</option><option value="CLOSED">بسته</option></select></div>

      <div className="rounded-2xl border border-[#EBDBCE] bg-[#FAF5F1]/60 p-3.5 space-y-3" data-recruit-exam-cfg>
        <label className="flex items-center gap-2 text-xs font-black cursor-pointer"><input type="checkbox" checked={j.exam.on} onChange={(e) => pe({ on: e.target.checked })} />پس از پر کردن فرم، از متقاضی آزمون گرفته شود (در صفحهٔ جدا)</label>
        {j.exam.on && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div><label className={label}>چند سؤال برای هر نفر؟ (خالی = همه)</label><input className={field} dir="ltr" inputMode="numeric" value={j.exam.count ? toPersianDigits(j.exam.count) : ''} onChange={(e) => pe({ count: numOf(e.target.value) })} /></div>
              <div><label className={label}>مهلت پاسخ‌دادن (دقیقه، خالی = بدون محدودیت)</label><input className={field} dir="ltr" inputMode="numeric" value={j.exam.minutes ? toPersianDigits(j.exam.minutes) : ''} onChange={(e) => pe({ minutes: numOf(e.target.value) })} /></div>
            </div>
            <div><label className={label}>متن بالای آزمون (اختیاری)</label><textarea className={field + ' min-h-[50px]'} value={j.exam.intro || ''} onChange={(e) => pe({ intro: e.target.value })} /></div>
            <div className="space-y-2">
              <div className="flex items-center justify-between"><label className={label}>سؤال‌ها (از «بانک سؤال» بخش آزمون پرسنل)</label><label className="flex items-center gap-2 text-[11px] font-black cursor-pointer"><input type="checkbox" checked={poolAll} onChange={(e) => pe({ pool: e.target.checked ? [] : questions.map((x) => x.id) })} />همهٔ بانک ({toPersianDigits(questions.length)})</label></div>
              {!poolAll && (<><input className={field} placeholder="جستجو…" value={qs} onChange={(e) => setQs(e.target.value)} /><div className="max-h-48 overflow-y-auto border border-[#EBDBCE] rounded-xl divide-y divide-[#EBDBCE]/60 bg-white">{questions.filter((x) => !qs || x.text.includes(qs)).map((x) => <label key={x.id} className="flex items-start gap-2 px-3 py-2 text-xs font-bold cursor-pointer hover:bg-[#FAF5F1]"><input type="checkbox" className="mt-1" checked={j.exam.pool.includes(x.id)} onChange={() => pe({ pool: j.exam.pool.includes(x.id) ? j.exam.pool.filter((i) => i !== x.id) : [...j.exam.pool, x.id] })} /><span className="leading-5">{x.text}</span></label>)}</div></>)}
              {questions.length === 0 && <p className="text-[11px] font-black text-rose-600">بانک سؤال خالی است؛ اول در «آزمون پرسنل ← بانک سؤال» سؤال بسازید (یا با هوش مصنوعی بنویسید).</p>}
            </div>
            <div className="space-y-2"><label className={label}>درجه‌بندی (درصد)</label>
              {grades.map((g, i) => <div key={i} className="grid grid-cols-[88px_64px_1fr] gap-2 items-center"><div className="flex items-center gap-1"><span className="text-[10px] font-bold text-[#8C6F66]">از</span><input className={field} dir="ltr" inputMode="numeric" value={toPersianDigits(g.min)} onChange={(e) => pe({ grades: grades.map((x, k) => (k === i ? { ...x, min: numOf(e.target.value) } : x)) })} /></div><input className={field} value={g.code} onChange={(e) => pe({ grades: grades.map((x, k) => (k === i ? { ...x, code: e.target.value } : x)) })} /><input className={field} value={g.label} onChange={(e) => pe({ grades: grades.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) })} /></div>)}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

const JobsTab: React.FC<{ jobs: RecruitJob[]; cands: RecruitCandidate[]; questions: ExamQuestion[]; reload: () => void }> = ({ jobs, cands, questions, reload }) => {
  const { showToast } = useAppContext();
  const [edit, setEdit] = useState<{ job: RecruitJob; isNew: boolean } | null>(null);
  const copy = (text: string) => { void navigator.clipboard?.writeText(text).then(() => showToast('پیوند کپی شد.')).catch(() => showToast(text)); };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setEdit({ isNew: true, job: { id: newId('job'), status: 'OPEN', title: '', exam: { on: true, count: 20, minutes: 30, pool: [], grades: DEFAULT_GRADES } } })} data-recruit-new-job className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer"><Plus className="w-4 h-4" />موقعیت شغلی تازه</button>
        <button type="button" onClick={() => copy(publicUrl('/jobs'))} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#EBDBCE] bg-white text-xs font-black cursor-pointer"><Link2 className="w-4 h-4" />پیوند صفحهٔ همهٔ فرصت‌های شغلی</button>
      </div>
      {jobs.length === 0 && <div className="text-center text-[11px] font-bold text-gray-400 py-10 border border-dashed border-[#EBDBCE] rounded-2xl bg-white">هنوز موقعیت شغلی‌ای تعریف نشده است.</div>}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {jobs.map((j) => {
          const mine = cands.filter((c) => c.jobId === j.id);
          const url = publicUrl('/jobs/' + j.key);
          return (
            <div key={j.id} className="bg-white border border-[#EBDBCE] rounded-2xl p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2"><div><div className="font-black text-sm text-[#3A241F]">{j.title}</div><div className="text-[11px] font-bold text-[#8C6F66]">{[j.department, j.location, j.type].filter(Boolean).join(' · ')}</div></div><Chip tone={j.status === 'OPEN' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}>{j.status === 'OPEN' ? 'باز' : 'بسته'}</Chip></div>
              <div className="flex flex-wrap gap-1.5"><Chip>{toPersianDigits(mine.length)} متقاضی</Chip><Chip tone="bg-indigo-50 text-indigo-800 border-indigo-200">{toPersianDigits(mine.filter((c) => c.exam?.state === 'done').length)} آزمون داده</Chip>{j.exam.on ? <Chip tone="bg-amber-50 text-amber-800 border-amber-200">آزمون دارد{j.exam.minutes ? ` · ${toPersianDigits(j.exam.minutes)} دقیقه` : ''}</Chip> : <Chip>بدون آزمون</Chip>}</div>
              <div className="flex items-center gap-1.5 rounded-xl bg-[#FAF5F1] border border-[#EBDBCE] px-2.5 py-1.5"><span className="flex-1 min-w-0 text-[10.5px] font-bold text-[#6B514A] truncate" dir="ltr" data-keep-digits>{url}</span><button type="button" onClick={() => copy(url)} aria-label="کپی پیوند" className="p-1.5 cursor-pointer"><Copy className="w-4 h-4 text-[#6E1B1B]" /></button><a href={url} target="_blank" rel="noreferrer" aria-label="باز کردن صفحه" className="p-1.5"><ExternalLink className="w-4 h-4 text-[#6E1B1B]" /></a></div>
              <button type="button" onClick={() => setEdit({ job: j, isNew: false })} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer"><Pencil className="w-3.5 h-3.5" />ویرایش</button>
            </div>
          );
        })}
      </div>
      {edit && <JobDialog job={edit.job} isNew={edit.isNew} questions={questions} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
};

// ---------------- the page ----------------
export const RecruitView: React.FC = () => {
  const [tab, setTab] = useState<'cands' | 'jobs'>('cands');
  const [jobs, setJobs] = useState<RecruitJob[]>([]);
  const [cands, setCands] = useState<RecruitCandidate[]>([]);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const loadCands = useCallback(() => { api.recruitCandidates().then((r) => setCands(r.candidates)).catch(() => {}); }, []);
  const load = useCallback(() => {
    api.recruitJobs().then((r) => setJobs(r.jobs)).catch(() => {});
    api.examQuestions().then((r) => setQuestions(r.questions)).catch(() => {});
    loadCands();
  }, [loadCands]);
  useEffect(load, [load]);
  useEffect(() => { const t = window.setInterval(loadCands, 30000); return () => window.clearInterval(t); }, [loadCands]); // new applicants and exam results appear by themselves
  const waiting = cands.filter((c) => (c.exam?.pending || 0) > 0).length;
  return (
    <div className="px-4 sm:px-6 pb-8 space-y-4" data-recruit-view>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div><h2 className="font-black text-base text-[#3A241F] flex items-center gap-2"><UserPlus className="w-5 h-5 text-[#6E1B1B]" />استخدام</h2><p className="text-[11px] font-bold text-[#8C6F66] mt-0.5">موقعیت شغلی بسازید، پیوند را منتشر کنید؛ متقاضی فرم را پر می‌کند و آزمون آنلاین می‌دهد و نتیجه همین‌جا می‌آید.</p></div>
        <div className="flex rounded-2xl border border-[#EBDBCE] bg-white p-1">
          {([['cands', `متقاضیان (${toPersianDigits(cands.length)})${waiting ? ' •' : ''}`, Users], ['jobs', `موقعیت‌های شغلی (${toPersianDigits(jobs.length)})`, Briefcase]] as const).map(([id, t, Icon]) => <button key={id} type="button" onClick={() => setTab(id)} className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${tab === id ? 'bg-[#6E1B1B] text-white' : 'text-[#8C6F66]'}`}><Icon className="w-4 h-4" />{t}</button>)}
        </div>
      </div>
      {cands.length > 0 && tab === 'cands' && <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8C6F66]"><BarChart3 className="w-4 h-4" />{toPersianDigits(cands.filter((c) => c.exam?.state === 'done').length)} نفر آزمون را تمام کرده‌اند · {toPersianDigits(cands.filter((c) => c.status === 'HIRED').length)} نفر استخدام شده‌اند</div>}
      {tab === 'cands' ? <CandidatesTab jobs={jobs} cands={cands} reload={loadCands} /> : <JobsTab jobs={jobs} cands={cands} questions={questions} reload={load} />}
    </div>
  );
};
