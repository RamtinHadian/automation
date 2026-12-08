import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from '../lib/router';
import { Briefcase, CheckCircle2, ClipboardCheck, Clock, FileUp, Loader2, MapPin, Send } from 'lucide-react';
import { toPersianDigits } from '../lib/jalali';
import { toWebpIfImage } from '../lib/imageWebp';
import { ExamQuestions, examFilled } from '../components/exams/ExamQuestions';
import type { ExamQuestion } from '../types';

// The public pages of recruitment (nobody is logged in): the open jobs (/jobs), one job with its application form (/jobs/<key>) and, after the form,
// the exam on a page of its own (/exam/<token>). The applicant never sees a score; the result goes to the HR people in the program.

interface PubJob { key: string; title: string; department?: string; location?: string; type?: string; openings?: number; salaryNote?: string; description?: string; requirements?: string; benefits?: string; hasExam: boolean; examMinutes?: number; form?: RecruitFormCfg }

const inp = 'w-full rounded-xl border border-[#EBDBCE] bg-[#FAF5F1] px-3.5 py-3 text-[14px] font-semibold text-[#3A241F] outline-none focus:border-[#6E1B1B] focus:bg-white';
const lab = 'block text-[12px] font-black text-[#3A241F] mb-1.5';

const Shell: React.FC<{ title?: string; sub?: string; children: React.ReactNode }> = ({ title, sub, children }) => (
  <div className="min-h-[100dvh] bg-[#FAF5F1] text-[#3A241F]" dir="rtl" data-recruit-public>
    <header className="bg-white border-b border-[#EBDBCE]"><div className="max-w-2xl mx-auto px-4 py-4 flex items-center gap-3"><img src="/api/public/logo" alt="" className="h-9 w-auto" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} /><div className="min-w-0"><div className="font-black text-[15px] truncate">{title || 'فرصت‌های شغلی'}</div>{sub && <div className="text-[11.5px] font-bold text-[#8C6F66]">{sub}</div>}</div></div></header>
    <main className="max-w-2xl mx-auto px-4 py-5 pb-24">{children}</main>
  </div>
);

const Done: React.FC<{ title: string; text: string; children?: React.ReactNode }> = ({ title, text, children }) => (
  <div className="text-center space-y-3 py-10 bg-white border border-[#EBDBCE] rounded-3xl px-5"><CheckCircle2 className="w-14 h-14 mx-auto text-emerald-600" /><p className="text-[17px] font-black">{title}</p><p className="text-[13px] font-bold text-[#6B514A] leading-7">{text}</p>{children}</div>
);

// ---------------- the list of open jobs ----------------
const JobList: React.FC = () => {
  const nav = useNavigate();
  const [jobs, setJobs] = useState<PubJob[] | null>(null);
  useEffect(() => { fetch('/api/public/jobs', { cache: 'no-store' }).then((r) => r.json()).then((j) => setJobs(j.jobs || [])).catch(() => setJobs([])); }, []);
  return (
    <Shell sub="موقعیت‌های شغلی باز">
      {!jobs ? <div className="py-16 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-[#8C6F66]" /></div> : jobs.length === 0 ? <div className="text-center text-[13px] font-bold text-[#8C6F66] py-16 bg-white border border-dashed border-[#EBDBCE] rounded-3xl">در حال حاضر موقعیت شغلی بازی نداریم.</div> : (
        <div className="space-y-3">{jobs.map((j) => (
          <button key={j.key} type="button" onClick={() => nav('/jobs/' + j.key)} className="w-full text-right bg-white border border-[#EBDBCE] rounded-3xl p-4 space-y-1.5 cursor-pointer hover:border-[#6E1B1B]/40">
            <div className="font-black text-[15px] flex items-center gap-2"><Briefcase className="w-4 h-4 text-[#6E1B1B]" />{j.title}</div>
            <div className="text-[12px] font-bold text-[#8C6F66]">{[j.department, j.type, j.location].filter(Boolean).join(' · ')}</div>
            {j.description && <p className="text-[12.5px] font-semibold text-[#6B514A] leading-7 line-clamp-2">{j.description}</p>}
            <div className="text-[12px] font-black text-[#6E1B1B]">مشاهده و ارسال رزومه ←</div>
          </button>
        ))}</div>
      )}
    </Shell>
  );
};

// ---------------- one job + the form ----------------
type F = { k: string; l: string; req?: boolean; type?: 'text' | 'textarea' | 'select' | 'tel' | 'number'; opts?: string[]; ph?: string; ltr?: boolean; only?: 'M' };
const SECTIONS: { t: string; fields: F[] }[] = [
  { t: 'مشخصات شخصی', fields: [
    { k: 'fullName', l: 'نام و نام خانوادگی', req: true }, { k: 'fatherName', l: 'نام پدر' },
    { k: 'gender', l: 'جنسیت', req: true, type: 'select', opts: ['F|زن', 'M|مرد'] }, { k: 'birthYear', l: 'سال تولد (شمسی)', type: 'number', ltr: true, ph: 'مثلاً ۱۳۷۵' },
    { k: 'nationalId', l: 'کد ملی', type: 'number', ltr: true }, { k: 'marital', l: 'وضعیت تأهل', type: 'select', opts: ['مجرد', 'متأهل'] },
    { k: 'mobile', l: 'شمارهٔ موبایل', req: true, type: 'tel', ltr: true, ph: '09123456789' }, { k: 'phone', l: 'تلفن ثابت', type: 'tel', ltr: true },
    { k: 'email', l: 'ایمیل', ltr: true }, { k: 'city', l: 'شهر محل سکونت' }, { k: 'address', l: 'نشانی', type: 'textarea' },
    { k: 'military', l: 'وضعیت نظام وظیفه', type: 'select', opts: ['پایان خدمت', 'معافیت', 'در حال خدمت', 'مشمول'], only: 'M' },
  ] },
  { t: 'تحصیلات', fields: [
    { k: 'education', l: 'آخرین مدرک', type: 'select', opts: ['زیر دیپلم', 'دیپلم', 'کاردانی', 'کارشناسی', 'کارشناسی ارشد', 'دکتری'] }, { k: 'field', l: 'رشتهٔ تحصیلی' },
    { k: 'university', l: 'دانشگاه / مؤسسه' }, { k: 'gpa', l: 'معدل', ltr: true },
  ] },
  { t: 'سوابق کاری', fields: [
    { k: 'experienceYears', l: 'سال سابقهٔ کار', type: 'number', ltr: true }, { k: 'lastEmployer', l: 'آخرین محل کار' },
    { k: 'lastTitle', l: 'آخرین سمت' }, { k: 'lastSalary', l: 'آخرین حقوق (تومان)' },
    { k: 'experience', l: 'شرح سوابق کاری', type: 'textarea', ph: 'محل کار، سمت، مدت و شرح وظایف…' },
  ] },
  { t: 'مهارت‌ها', fields: [
    { k: 'skills', l: 'مهارت‌ها و توانمندی‌ها', type: 'textarea' }, { k: 'languages', l: 'زبان‌های خارجی و سطح' }, { k: 'software', l: 'نرم‌افزارهای آشنا' },
  ] },
  { t: 'شرایط همکاری', fields: [
    { k: 'expectedSalary', l: 'حقوق درخواستی (تومان)' }, { k: 'availability', l: 'زمان شروع به کار', type: 'select', opts: ['بلافاصله', 'یک هفته بعد', 'دو هفته بعد', 'یک ماه بعد', 'بیش از یک ماه'] },
    { k: 'referral', l: 'از کجا با ما آشنا شدید؟' }, { k: 'linkedin', l: 'لینک پروفایل (لینکدین، گیت‌هاب…)', ltr: true },
    { k: 'about', l: 'دربارهٔ خودتان بنویسید', type: 'textarea' },
  ] },
];

/** the questions of the application form; the console shows it as a sample (no cfg) to tune which fields exist and which are required */
export interface RecruitFormCfg { hidden?: string[]; required?: string[] }
export const RECRUIT_DEFAULT_REQUIRED = ['نام و نام خانوادگی', 'جنسیت', 'شمارهٔ موبایل'];
const FieldsBlock: React.FC<{ v: Record<string, string>; set: (k: string, val: string) => void; miss: string[]; cfg?: RecruitFormCfg }> = ({ v, set, miss, cfg }) => {
  const male = v.gender === 'M';
  const hidden = cfg?.hidden || [];
  const isReq = (f: F) => !!cfg && (cfg.required ?? RECRUIT_DEFAULT_REQUIRED).includes(f.l);
  return (
    <>
        {SECTIONS.map((s) => (
          <section key={s.t} className="bg-white border border-[#EBDBCE] rounded-3xl p-4 space-y-3">
            <h2 className="font-black text-[14px] text-[#6E1B1B]">{s.t}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {s.fields.filter((f) => (!f.only || (f.only === 'M' && male)) && !(cfg && hidden.includes(f.l))).map((f) => (
                <div key={f.k} data-f={f.k} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}>
                  <label className={lab}>{f.l}{isReq(f) && <span className="text-rose-600"> *</span>}</label>
                  {f.type === 'textarea' ? <textarea className={inp + ' min-h-[96px] leading-7'} value={v[f.k] || ''} onChange={(e) => set(f.k, e.target.value)} placeholder={f.ph} maxLength={2000} />
                    : f.type === 'select' ? <select className={inp + (miss.includes(f.k) ? ' !border-rose-400' : '')} value={v[f.k] || ''} onChange={(e) => set(f.k, e.target.value)}><option value="">انتخاب کنید</option>{f.opts!.map((o) => { const [val, text] = o.includes('|') ? o.split('|') : [o, o]; return <option key={val} value={val}>{text}</option>; })}</select>
                      : <input className={inp + (f.ltr ? ' text-left' : '') + (miss.includes(f.k) ? ' !border-rose-400' : '')} dir={f.ltr ? 'ltr' : undefined} inputMode={f.type === 'number' || f.type === 'tel' ? 'numeric' : undefined} value={v[f.k] || ''} onChange={(e) => set(f.k, e.target.value)} placeholder={f.ph} maxLength={200} />}
                </div>
              ))}
            </div>
          </section>
        ))}
    </>
  );
};

const JobApply: React.FC<{ jobKey: string }> = ({ jobKey }) => {
  const [job, setJob] = useState<PubJob | null>(null);
  const [bad, setBad] = useState(false);
  const [v, setV] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [trap, setTrap] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [miss, setMiss] = useState<string[]>([]);
  const [sent, setSent] = useState<{ token: string; hasExam: boolean; examDone: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { fetch(`/api/public/jobs/${encodeURIComponent(jobKey)}`, { cache: 'no-store' }).then(async (r) => { if (!r.ok) throw new Error(); setJob(await r.json()); }).catch(() => setBad(true)); }, [jobKey]);
  const set = (k: string, val: string) => { setV((c) => ({ ...c, [k]: val })); setMiss((m) => m.filter((x) => x !== k)); };

  const submit = async () => {
    setErr('');
    const hid = job?.form?.hidden || [];
    const reqL = job?.form?.required ?? RECRUIT_DEFAULT_REQUIRED;
    const required = SECTIONS.flatMap((s) => s.fields).filter((f) => reqL.includes(f.l) && !hid.includes(f.l)).map((f) => f.k).concat(['fullName', 'mobile']).filter((k, i, a) => a.indexOf(k) === i);
    const missing = required.filter((k) => !(v[k] || '').trim());
    if (missing.length) { setMiss(missing); setErr('فیلدهای ستاره‌دار را پر کنید.'); document.querySelector(`[data-f="${missing[0]}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/public/jobs/${encodeURIComponent(jobKey)}/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: v, trap }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || 'ارسال نشد؛ دوباره امتحان کنید.'); return; }
      if (!j.token) { setSent({ token: '', hasExam: false, examDone: true }); return; }
      if (file) {
        try {
          const f = await toWebpIfImage(file);
          const rr = await fetch(`/api/public/recruit/resume/${j.token}?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f });
          if (!rr.ok) setErr((await rr.json().catch(() => ({}))).error || 'رزومه پیوست نشد.');
        } catch { setErr('رزومه پیوست نشد.'); }
      }
      if (j.hasExam && !j.examDone) { window.location.href = `/exam/${j.token}`; return; }
      setSent({ token: j.token, hasExam: !!j.hasExam, examDone: !!j.examDone });
    } catch { setErr('ارتباط با اینترنت برقرار نیست؛ دوباره امتحان کنید.'); } finally { setBusy(false); }
  };

  if (bad) return <Shell><Done title="این موقعیت شغلی بسته شده است" text="برای دیدن فرصت‌های دیگر به صفحهٔ فرصت‌های شغلی بروید."><a href="/jobs" className="inline-block mt-2 text-[13px] font-black text-[#6E1B1B]">فرصت‌های شغلی ←</a></Done></Shell>;
  if (!job) return <Shell><div className="py-16 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-[#8C6F66]" /></div></Shell>;
  if (sent) return <Shell title={job.title}><Done title="اطلاعات شما ثبت شد" text="سپاس از شما. همکاران ما رزومه و نتیجه را بررسی می‌کنند و در صورت تناسب با شما تماس می‌گیرند.">{sent.hasExam && !sent.examDone && <a href={`/exam/${sent.token}`} className="inline-block mt-2 px-5 py-3 rounded-2xl bg-[#6E1B1B] text-white text-[13px] font-black">ادامه: آزمون</a>}</Done></Shell>;

  return (
    <Shell title={job.title} sub={[job.department, job.type].filter(Boolean).join(' · ')}>
      <div className="bg-white border border-[#EBDBCE] rounded-3xl p-4 space-y-3 mb-4">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] font-bold text-[#6B514A]">{job.location && <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{job.location}</span>}{job.openings ? <span>{toPersianDigits(job.openings)} نیرو</span> : null}{job.hasExam && <span className="flex items-center gap-1 text-[#6E1B1B] font-black"><ClipboardCheck className="w-3.5 h-3.5" />پس از فرم، آزمون آنلاین{job.examMinutes ? ` (${toPersianDigits(job.examMinutes)} دقیقه)` : ''} دارد</span>}</div>
        {job.description && <div><div className="text-[12px] font-black mb-1">شرح شغل</div><p className="text-[13px] font-semibold leading-7 whitespace-pre-line text-[#4a3630]">{job.description}</p></div>}
        {job.requirements && <div><div className="text-[12px] font-black mb-1">شرایط و مهارت‌های لازم</div><p className="text-[13px] font-semibold leading-7 whitespace-pre-line text-[#4a3630]">{job.requirements}</p></div>}
        {job.benefits && <div><div className="text-[12px] font-black mb-1">مزایا</div><p className="text-[13px] font-semibold leading-7 whitespace-pre-line text-[#4a3630]">{job.benefits}</p></div>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4" noValidate>
        <div style={{ position: 'absolute', left: '-9999px' }} aria-hidden="true"><input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} /></div>
        <FieldsBlock v={v} set={set} miss={miss} cfg={job.form || {}} />
        <section className="bg-white border border-[#EBDBCE] rounded-3xl p-4 space-y-2">
          <h2 className="font-black text-[14px] text-[#6E1B1B]">رزومه (اختیاری)</h2>
          <input ref={fileRef} type="file" accept="application/pdf,image/*,.heic,.heif,.hif,.avif,.bmp,.jfif" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-2 px-4 py-3 rounded-2xl border border-dashed border-[#C98B6A] text-[13px] font-black text-[#6E1B1B] cursor-pointer w-full justify-center"><FileUp className="w-5 h-5" />{file ? file.name : 'انتخاب فایل رزومه (PDF یا عکس)'}</button>
          <p className="text-[11px] font-bold text-[#8C6F66]">هر فرمت عکس، از جمله عکس آیفون، پذیرفته می‌شود. حداکثر ۶ مگابایت.</p>
        </section>
        {err && <div className="rounded-2xl border border-rose-300 bg-rose-50 text-rose-800 text-[12.5px] font-black px-4 py-3" role="alert">{err}</div>}
        <button type="submit" disabled={busy} data-recruit-apply className="w-full flex items-center justify-center gap-2 px-6 py-4 rounded-2xl bg-[#6E1B1B] text-white text-[15px] font-black cursor-pointer disabled:opacity-60">{busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5 -scale-x-100" />}{job.hasExam ? 'ثبت و رفتن به آزمون' : 'ارسال اطلاعات'}</button>
      </form>
    </Shell>
  );
};

/** a link copied from the screen may carry Persian digits: turn them back */
const latin = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const JobsPage: React.FC = () => {
  const { key: rawKey } = useParams();
  const key = rawKey ? latin(rawKey) : rawKey;
  return key ? <JobApply jobKey={key} /> : <JobList />;
};

// ---------------- the exam page ----------------
interface ExamState { state: 'none' | 'ready' | 'done'; name?: string; jobTitle?: string; title?: string; intro?: string; minutes?: number; remainingSec?: number; questions?: ExamQuestion[] }
export const ExamPage: React.FC = () => {
  const { token: rawToken = '' } = useParams();
  const token = latin(rawToken);
  const [s, setS] = useState<ExamState | null>(null);
  const [bad, setBad] = useState(false);
  const [ans, setAns] = useState<Record<string, unknown>>({});
  const [miss, setMiss] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [left, setLeft] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);
  const ansRef = useRef(ans);
  ansRef.current = ans;

  useEffect(() => {
    fetch(`/api/public/recruit/exam/${encodeURIComponent(token)}`, { cache: 'no-store' }).then(async (r) => { if (!r.ok) throw new Error(); const j: ExamState = await r.json(); setS(j); if (j.remainingSec !== undefined) setLeft(j.remainingSec); }).catch(() => setBad(true));
  }, [token]);

  const send = useCallback(async (auto: boolean) => {
    if (!s?.questions) return;
    const a = ansRef.current;
    if (!auto) {
      const missing = s.questions.filter((q) => !q.optional && !examFilled(q, a)).map((q) => q.id);
      if (missing.length) { setMiss(missing); setErr('به همهٔ سؤال‌های اجباری پاسخ بدهید.'); document.querySelector(`[data-exam-q="${missing[0]}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    }
    setBusy(true); setErr('');
    try {
      const r = await fetch(`/api/public/recruit/exam/${encodeURIComponent(token)}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answers: a }) });
      if (!r.ok) { setErr((await r.json().catch(() => ({}))).error || 'ثبت نشد؛ دوباره تلاش کنید.'); return; }
      setFinished(true);
    } catch { setErr('ارتباط با اینترنت برقرار نیست؛ دوباره تلاش کنید.'); } finally { setBusy(false); }
  }, [s, token]);

  // the clock: when it reaches zero the answers so far are sent
  useEffect(() => {
    if (left === null || finished) return;
    if (left <= 0) { void send(true); return; }
    const t = window.setTimeout(() => setLeft((x) => (x === null ? x : x - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [left, finished, send]);
  // a half-written exam is not lost by a stray close of the tab
  useEffect(() => {
    if (!s || s.state !== 'ready' || finished) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [s, finished]);

  if (bad) return <Shell title="آزمون"><Done title="این پیوند آزمون معتبر نیست" text="پیوند را دوباره از همان صفحهٔ ثبت‌نام باز کنید یا با ما تماس بگیرید." /></Shell>;
  if (!s) return <Shell title="آزمون"><div className="py-16 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-[#8C6F66]" /></div></Shell>;
  if (finished || s.state === 'done') return <Shell title={s.jobTitle}><Done title="آزمون شما ثبت شد" text="سپاس از وقتی که گذاشتید. نتیجه به همکاران بخش استخدام می‌رسد و در صورت تناسب با شما تماس می‌گیرند." /></Shell>;
  if (s.state === 'none') return <Shell title={s.jobTitle}><Done title="اطلاعات شما ثبت شد" text="برای این موقعیت آزمونی لازم نیست. همکاران ما با شما تماس می‌گیرند." /></Shell>;

  const qs = s.questions || [];
  const answered = qs.filter((q) => examFilled(q, ans)).length;
  const mm = left === null ? '' : `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
  return (
    <Shell title={s.title} sub={s.name}>
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-[12.5px] font-bold text-amber-900 leading-7 mb-4">
        {s.intro || 'لطفاً در یک جای آرام و بدون کمک‌گرفتن از دیگران پاسخ دهید.'}
        <div className="mt-1 text-[11.5px] font-black">{toPersianDigits(qs.length)} سؤال · نتیجه فقط برای بخش استخدام دیده می‌شود.{s.minutes ? ` مهلت: ${toPersianDigits(s.minutes)} دقیقه؛ با تمام‌شدن وقت پاسخ‌های داده‌شده خودکار ثبت می‌شود.` : ''}</div>
      </div>
      <ExamQuestions questions={qs} ans={ans} set={(id, val) => { setAns((a) => ({ ...a, [id]: val })); setMiss((m) => m.filter((x) => x !== id)); }} miss={miss} privateNote="پاسخ آن فقط برای بخش استخدام دیده می‌شود" />
      {err && <div className="mt-4 rounded-2xl border border-rose-300 bg-rose-50 text-rose-800 text-[12.5px] font-black px-4 py-3" role="alert">{err}</div>}
      <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-[#EBDBCE] px-4 py-3" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}>
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <span className="text-[11.5px] font-black text-[#8C6F66] flex items-center gap-3">{toPersianDigits(answered)} از {toPersianDigits(qs.length)}{left !== null && <span className={`flex items-center gap-1 ${left < 60 ? 'text-rose-600' : ''}`} dir="ltr"><Clock className="w-4 h-4" />{toPersianDigits(mm)}</span>}</span>
          <button type="button" disabled={busy} onClick={() => void send(false)} data-exam-submit className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#6E1B1B] text-white text-sm font-black cursor-pointer disabled:opacity-60">{busy && <Loader2 className="w-4 h-4 animate-spin" />}ثبت پاسخ‌ها</button>
        </div>
      </div>
    </Shell>
  );
};

/** the sample of the application form for the console (nothing is sent); the tuning bars are added by FormConfigRuntime */
export const RecruitFormSample: React.FC = () => {
  const [v, setV] = useState<Record<string, string>>({});
  return (
    <form data-form-id="recruit" onSubmit={(e) => e.preventDefault()} className="space-y-4" noValidate>
      <FieldsBlock v={v} set={(k, val) => setV((c) => ({ ...c, [k]: val }))} miss={[]} />
    </form>
  );
};
