import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, ClipboardList, Download, Lock, Pencil, Plus, Sparkles, Trash2, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { askConfirm } from '../../lib/confirmDialog';
import { toPersianDigits } from '../../lib/jalali';
import { downloadCsv } from '../../lib/csv';
import { Modal, field, label } from '../crm/crmUi';
import { Exam, ExamAttempt, ExamGrade, ExamQuestion } from '../../types';

const newId = (p: string) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const TYPE_LABEL: Record<string, string> = { SINGLE: 'تک‌پاسخ', MULTI: 'چندپاسخ', TEXT: 'تشریحی', SCALE: 'مقیاس ۱ تا ۵' };
const AUD_LABEL: Record<string, string> = { ALL: 'همه', F: 'فقط خانم‌ها', M: 'فقط آقایان' };
const DEFAULT_GRADES: ExamGrade[] = [{ min: 90, code: 'الف', label: 'عالی' }, { min: 75, code: 'ب', label: 'خوب' }, { min: 60, code: 'ج', label: 'متوسط' }, { min: 40, code: 'د', label: 'ضعیف' }, { min: 0, code: 'ه', label: 'نیازمند آموزش' }];
const GRADE_TONE = ['bg-emerald-100 text-emerald-800 border-emerald-300', 'bg-sky-100 text-sky-800 border-sky-300', 'bg-amber-100 text-amber-800 border-amber-300', 'bg-orange-100 text-orange-800 border-orange-300', 'bg-rose-100 text-rose-800 border-rose-300'];
const numOf = (s: string) => Number(s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[^0-9.]/g, '')) || 0;
const when = (iso?: string) => { try { return iso ? new Date(iso).toLocaleString('fa-IR') : ''; } catch { return ''; } };

const Chip: React.FC<{ tone?: string; children: React.ReactNode }> = ({ tone = 'bg-[#FAF5F1] text-[#8C6F66] border-[#EBDBCE]', children }) => <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${tone}`}>{children}</span>;

// ---------------- the question bank ----------------
const QuestionDialog: React.FC<{ q: ExamQuestion; onClose: () => void; onSaved: () => void }> = ({ q: q0, onClose, onSaved }) => {
  const { showToast } = useAppContext();
  const [q, setQ] = useState<ExamQuestion>(q0);
  const [busy, setBusy] = useState(false);
  const p = (x: Partial<ExamQuestion>) => setQ((c) => ({ ...c, ...x }));
  const opts = q.options || [];
  const choice = q.type === 'SINGLE' || q.type === 'MULTI';
  const setOpt = (i: number, x: Partial<{ text: string; correct: boolean }>) => p({ options: opts.map((o, k) => (k === i ? { ...o, ...x } : q.type === 'SINGLE' && x.correct ? { ...o, correct: false } : o)) });
  const save = async () => {
    setBusy(true);
    try { await api.examQuestionSave({ ...q, options: choice ? opts.filter((o) => o.text.trim()) : undefined }); showToast('سؤال ذخیره شد.'); onSaved(); } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(false); }
  };
  const del = async () => {
    if (!(await askConfirm('این سؤال از بانک حذف شود؟ (آزمون‌های گذشته همان سؤال را نگه می‌دارند.)'))) return;
    try { await api.examQuestionDelete(q.id); onSaved(); } catch (e) { showToast(e instanceof Error ? e.message : 'حذف نشد.'); }
  };
  return (
    <Modal wide onTop="max" title={q0.text ? 'ویرایش سؤال' : 'سؤال تازه'} onClose={onClose} footer={<>
      {q0.text ? <button type="button" onClick={del} className="px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-black cursor-pointer">حذف</button> : <span />}
      <div className="flex gap-2"><button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button><button type="button" disabled={busy || !q.text.trim()} onClick={save} data-exam-q-save className="px-5 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer disabled:opacity-50">ذخیره</button></div></>}>
      <div><label className={label}>متن سؤال *</label><textarea className={field + ' min-h-[80px]'} value={q.text} onChange={(e) => p({ text: e.target.value })} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div><label className={label}>نوع سؤال</label><select className={field} value={q.type} onChange={(e) => { const t = e.target.value as ExamQuestion['type']; p({ type: t, options: t === 'SINGLE' || t === 'MULTI' ? (opts.length >= 2 ? opts : [{ text: '' }, { text: '' }, { text: '' }, { text: '' }]) : undefined }); }}>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className={label}>این سؤال برای چه کسانی؟</label><select className={field} value={q.audience || 'ALL'} onChange={(e) => p({ audience: e.target.value as ExamQuestion['audience'] })}>{Object.entries(AUD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className={label}>نمرهٔ سؤال</label><input className={field} inputMode="numeric" dir="ltr" value={toPersianDigits(String(q.points ?? 1))} onChange={(e) => p({ points: numOf(e.target.value) })} /></div>
      </div>
      <div><label className={label}>دسته (اختیاری، مثلاً «فروش»، «سلامت»، «منطق»)</label><input className={field} value={q.category || ''} onChange={(e) => p({ category: e.target.value })} /></div>
      {choice && (
        <div className="space-y-2" data-exam-options>
          <div className="text-[11px] font-black text-[#3A241F]">گزینه‌ها — گزینهٔ درست را تیک بزنید (اگر هیچ‌کدام تیک نخورد، سؤال نمره ندارد و فقط جمع‌آوری نظر است)</div>
          {opts.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type={q.type === 'SINGLE' ? 'radio' : 'checkbox'} name={'ok-' + q.id} checked={!!o.correct} onChange={(e) => setOpt(i, { correct: q.type === 'SINGLE' ? true : e.target.checked })} aria-label="گزینهٔ درست" className="w-4 h-4 accent-emerald-600 shrink-0" />
              <input className={field} value={o.text} onChange={(e) => setOpt(i, { text: e.target.value })} placeholder={`گزینهٔ ${toPersianDigits(i + 1)}`} />
              {opts.length > 2 && <button type="button" aria-label="حذف گزینه" onClick={() => p({ options: opts.filter((_, k) => k !== i) })} className="p-2 text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button>}
            </div>
          ))}
          {opts.length < 10 && <button type="button" onClick={() => p({ options: [...opts, { text: '' }] })} className="text-[11px] font-black text-[#6E1B1B] cursor-pointer">+ گزینهٔ دیگر</button>}
          {q.type === 'SINGLE' && opts.some((o) => o.correct) && <button type="button" onClick={() => p({ options: opts.map((o) => ({ ...o, correct: false })) })} className="block text-[11px] font-black text-[#8C6F66] cursor-pointer">برداشتن گزینهٔ درست</button>}
        </div>
      )}
      {q.type === 'TEXT' && <p className="text-[11px] font-bold text-[#8C6F66]">پاسخ تشریحی را خودِ مدیر نمره می‌دهد (در صفحهٔ نتایج).</p>}
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" checked={!!q.optional} onChange={(e) => p({ optional: e.target.checked })} />اختیاری (می‌شود پاسخ نداد)</label>
        <label className="flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" checked={!!q.sensitive} onChange={(e) => p({ sensitive: e.target.checked })} />خصوصی (به فرد می‌گوید فقط مدیر پاسخ را می‌بیند)</label>
      </div>
      {(q.audience === 'F' || q.audience === 'M') && <p className="text-[11px] font-bold text-sky-800 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2">این سؤال فقط به کسانی می‌رسد که جنسیتشان در کارت کاربری (پنل مدیریت ← کاربران ← ویرایش) مشخص شده باشد. برای پرسش‌های شخصی بهتر است «خصوصی» و «اختیاری» هم تیک بخورد.</p>}
    </Modal>
  );
};

const QuestionsTab: React.FC<{ questions: ExamQuestion[]; reload: () => void }> = ({ questions, reload }) => {
  const [edit, setEdit] = useState<ExamQuestion | null>(null);
  const [q, setQ] = useState('');
  const list = questions.filter((x) => !q || x.text.includes(q) || (x.category || '').includes(q));
  return (
    <div className="space-y-3">
      <div className="flex gap-2"><input className={field + ' flex-1'} placeholder="جستجو در سؤال‌ها…" value={q} onChange={(e) => setQ(e.target.value)} /><button type="button" onClick={() => setEdit({ id: newId('q'), text: '', type: 'SINGLE', options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], points: 1, audience: 'ALL' })} data-exam-new-q className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer shrink-0"><Plus className="w-4 h-4" /><span className="max-sm:sr-only">سؤال تازه</span></button></div>
      {questions.length === 0 && <div className="text-center text-[11px] font-bold text-gray-400 py-10 border border-dashed border-[#EBDBCE] rounded-2xl bg-white">هنوز سؤالی در بانک نیست. با «سؤال تازه» شروع کنید.</div>}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
        {list.map((x) => (
          <button key={x.id} type="button" onClick={() => setEdit(x)} className="text-right bg-white border border-[#EBDBCE] rounded-2xl p-3.5 space-y-2 cursor-pointer hover:border-[#6E1B1B]/40">
            <div className="text-[12.5px] font-black text-[#3A241F] leading-6 line-clamp-3">{x.text}</div>
            <div className="flex flex-wrap gap-1.5"><Chip>{TYPE_LABEL[x.type]}</Chip>{x.audience && x.audience !== 'ALL' && <Chip tone="bg-pink-50 text-pink-800 border-pink-200">{AUD_LABEL[x.audience]}</Chip>}{x.category && <Chip>{x.category}</Chip>}{x.sensitive && <Chip tone="bg-sky-50 text-sky-800 border-sky-200">خصوصی</Chip>}{x.optional && <Chip>اختیاری</Chip>}<Chip>{toPersianDigits(x.points ?? 1)} نمره</Chip></div>
          </button>
        ))}
      </div>
      {edit && <QuestionDialog q={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
};

// ---------------- AI writes questions (the manager looks at them before they enter the bank) ----------------
const AiQuestionsDialog: React.FC<{ onClose: () => void; onAdded: (ids: string[]) => void }> = ({ onClose, onAdded }) => {
  const { showToast } = useAppContext();
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState(10);
  const [audience, setAudience] = useState('ALL');
  const [kinds, setKinds] = useState('');
  const [level, setLevel] = useState('متوسط');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<ExamQuestion[]>([]);
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const ask = async () => {
    setBusy(true);
    try {
      const r = await api.examAiQuestions({ topic, count, audience, kinds, level, note });
      const qs = r.questions.map((q) => ({ ...q, id: newId('q'), points: q.points ?? 1, audience: audience as ExamQuestion['audience'], optional: !!q.sensitive })) as ExamQuestion[];
      setList(qs);
      setPick(Object.fromEntries(qs.map((q) => [q.id, true])));
    } catch (e) { showToast(e instanceof Error ? e.message : 'ساخت سؤال انجام نشد.'); } finally { setBusy(false); }
  };
  const add = async () => {
    setBusy(true);
    try {
      const chosen = list.filter((q) => pick[q.id]);
      for (const q of chosen) await api.examQuestionSave(q);
      showToast(`${toPersianDigits(chosen.length)} سؤال به بانک اضافه شد.`);
      onAdded(chosen.map((q) => q.id));
    } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(false); }
  };
  return (
    <Modal wide onTop="max" title="ساخت سؤال با هوش مصنوعی" onClose={onClose} footer={list.length === 0
      ? <><span /><button type="button" disabled={busy || !topic.trim()} onClick={() => void ask()} data-exam-ai-run className="px-5 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer disabled:opacity-50">{busy ? 'در حال نوشتن…' : 'بنویس'}</button></>
      : <><button type="button" onClick={() => setList([])} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">دوباره با تنظیم دیگر</button><button type="button" disabled={busy || !Object.values(pick).some(Boolean)} onClick={() => void add()} className="px-5 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer disabled:opacity-50">افزودن انتخاب‌شده‌ها به بانک</button></>}>
      {list.length === 0 ? (
        <>
          <div><label className={label}>موضوع آزمون *</label><input className={field} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثلاً مهارت فروش حضوری · تست هوش و منطق · آگاهی از سلامت بانوان" /></div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div><label className={label}>چند سؤال؟</label><input className={field} dir="ltr" inputMode="numeric" value={toPersianDigits(count)} onChange={(e) => setCount(Math.min(30, numOf(e.target.value)))} /></div>
            <div><label className={label}>برای چه کسانی؟</label><select className={field} value={audience} onChange={(e) => setAudience(e.target.value)}>{Object.entries(AUD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
            <div><label className={label}>سختی</label><select className={field} value={level} onChange={(e) => setLevel(e.target.value)}>{['ساده', 'متوسط', 'سخت'].map((x) => <option key={x}>{x}</option>)}</select></div>
          </div>
          <div><label className={label}>نوع سؤال‌ها (اختیاری)</label><select className={field} value={kinds} onChange={(e) => setKinds(e.target.value)}><option value="">هر نوع مناسب</option><option value="فقط تک‌پاسخ چهارگزینه‌ای">فقط تک‌پاسخ</option><option value="فقط چندپاسخ">فقط چندپاسخ</option><option value="فقط تشریحی">فقط تشریحی</option><option value="فقط مقیاس ۱ تا ۵ (میزان موافقت)">فقط مقیاس ۱ تا ۵</option></select></div>
          <div><label className={label}>توضیح بیشتر برای هوش مصنوعی (اختیاری)</label><textarea className={field + ' min-h-[60px]'} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً مخصوص کارمند فروش شرکت قطعات یدکی؛ سؤال‌ها کاربردی باشد" /></div>
          <p className="text-[10.5px] font-bold text-[#8C6F66] leading-5">سؤال‌ها هنوز ذخیره نمی‌شوند؛ بعد از نوشتن، خودتان می‌بینید و فقط آنچه می‌خواهید به بانک می‌رود. برای موضوع‌های شخصی و سلامت، سؤال‌ها بدون نمره، اختیاری و خصوصی نوشته می‌شوند و تشخیص پزشکی نیستند.</p>
        </>
      ) : (
        <div className="space-y-2" data-exam-ai-list>
          {list.map((q, i) => (
            <label key={q.id} className="flex items-start gap-2.5 bg-white border border-[#EBDBCE] rounded-2xl p-3 cursor-pointer">
              <input type="checkbox" className="mt-1.5" checked={!!pick[q.id]} onChange={(e) => setPick({ ...pick, [q.id]: e.target.checked })} />
              <span className="min-w-0 space-y-1">
                <span className="block text-[12px] font-black text-[#3A241F] leading-6">{toPersianDigits(i + 1)}. {q.text}</span>
                {(q.options || []).map((o, k) => <span key={k} className={`block text-[11px] font-bold ${o.correct ? 'text-emerald-700' : 'text-[#8C6F66]'}`}>{o.correct ? '✓ ' : '○ '}{o.text}</span>)}
                <span className="flex flex-wrap gap-1.5"><Chip>{TYPE_LABEL[q.type]}</Chip>{q.category && <Chip>{q.category}</Chip>}{q.sensitive && <Chip tone="bg-sky-50 text-sky-800 border-sky-200">خصوصی</Chip>}</span>
              </span>
            </label>
          ))}
        </div>
      )}
    </Modal>
  );
};

// ---------------- an exam ----------------
const ExamDialog: React.FC<{ exam: Exam; questions: ExamQuestion[]; onClose: () => void; onSaved: () => void; reloadBank: () => void }> = ({ exam: e0, questions, onClose, onSaved, reloadBank }) => {
  const { showToast, staffList } = useAppContext();
  const [e, setE] = useState<Exam>(e0);
  const [busy, setBusy] = useState(false);
  const [qs, setQs] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [newQ, setNewQ] = useState<ExamQuestion | null>(null);
  const addToPool = (ids: string[]) => { setE((c) => (c.pool.length ? { ...c, pool: [...c.pool, ...ids] } : c)); reloadBank(); };
  const p = (x: Partial<Exam>) => setE((c) => ({ ...c, ...x }));
  const staff = (staffList || []).filter((u) => u.isActive !== false && u.role !== 'SUPER_ADMIN');
  const poolAll = e.pool.length === 0;
  const poolSize = poolAll ? questions.length : e.pool.length;
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const grades = e.grades.length ? e.grades : DEFAULT_GRADES;
  const save = async () => {
    setBusy(true);
    try { await api.examSave({ ...e, grades }); showToast(e0.createdAt ? 'آزمون ذخیره شد.' : 'آزمون شروع شد؛ پرسنل با ورود بعدی (یا تا چند دقیقهٔ دیگر) آن را اولین صفحه می‌بینند.'); onSaved(); } catch (er) { showToast(er instanceof Error ? er.message : 'ذخیره نشد.'); } finally { setBusy(false); }
  };
  return (
    <Modal wide onTop="max" title={e0.createdAt ? 'ویرایش آزمون' : 'آزمون تازه'} onClose={onClose} footer={<><button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button><button type="button" disabled={busy || !e.title.trim() || questions.length === 0} onClick={save} data-exam-save className="px-5 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer disabled:opacity-50">{e0.createdAt ? 'ذخیره' : 'شروع آزمون'}</button></>}>
      <div><label className={label}>عنوان آزمون *</label><input className={field} value={e.title} onChange={(e2) => p({ title: e2.target.value })} placeholder="مثلاً آزمون مهارت فروش" /></div>
      <div><label className={label}>متن بالای آزمون (اختیاری)</label><textarea className={field + ' min-h-[60px]'} value={e.intro || ''} onChange={(e2) => p({ intro: e2.target.value })} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label className={label}>هر نفر چند سؤال بگیرد؟ (خالی = همهٔ سؤال‌ها)</label><input className={field} inputMode="numeric" dir="ltr" value={e.count ? toPersianDigits(e.count) : ''} onChange={(e2) => p({ count: numOf(e2.target.value) })} placeholder={`حداکثر ${toPersianDigits(poolSize)}`} data-exam-count /><p className="text-[10.5px] font-bold text-[#8C6F66] mt-1">سؤال‌ها برای هر نفر تصادفی از میان سؤال‌های انتخاب‌شده برداشته می‌شود؛ سؤال‌های «فقط خانم‌ها / آقایان» فقط به همان جنسیت می‌رسد.</p></div>
        <div><label className={label}>وضعیت</label><select className={field} value={e.status} onChange={(e2) => p({ status: e2.target.value as Exam['status'] })}><option value="OPEN">باز (پرسنل باید پاسخ دهند)</option><option value="CLOSED">بسته</option></select></div>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between"><label className={label}>سؤال‌های این آزمون</label><label className="flex items-center gap-2 text-[11px] font-black cursor-pointer"><input type="checkbox" checked={poolAll} onChange={(e2) => p({ pool: e2.target.checked ? [] : questions.map((x) => x.id) })} />همهٔ بانک ({toPersianDigits(questions.length)})</label></div>
        {!poolAll && (
          <>
            <input className={field} placeholder="جستجو…" value={qs} onChange={(e2) => setQs(e2.target.value)} />
            <div className="max-h-52 overflow-y-auto border border-[#EBDBCE] rounded-xl divide-y divide-[#EBDBCE]/60">
              {questions.filter((x) => !qs || x.text.includes(qs)).map((x) => <label key={x.id} className="flex items-start gap-2 px-3 py-2 text-xs font-bold cursor-pointer hover:bg-[#FAF5F1]"><input type="checkbox" className="mt-1" checked={e.pool.includes(x.id)} onChange={() => p({ pool: toggle(e.pool, x.id) })} /><span className="leading-5">{x.text}{x.audience && x.audience !== 'ALL' && <span className="mr-1 text-pink-700">({AUD_LABEL[x.audience]})</span>}</span></label>)}
            </div>
          </>
        )}
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between"><label className={label}>چه کسانی؟</label><label className="flex items-center gap-2 text-[11px] font-black cursor-pointer"><input type="checkbox" checked={e.targetIds.length === 0} onChange={(e2) => p({ targetIds: e2.target.checked ? [] : staff.map((u) => u.id) })} />همهٔ پرسنل ({toPersianDigits(staff.length)})</label></div>
        {e.targetIds.length > 0 && <div className="max-h-44 overflow-y-auto border border-[#EBDBCE] rounded-xl divide-y divide-[#EBDBCE]/60">{staff.map((u) => <label key={u.id} className="flex items-center gap-2 px-3 py-1.5 text-xs font-bold cursor-pointer hover:bg-[#FAF5F1]"><input type="checkbox" checked={e.targetIds.includes(u.id)} onChange={() => p({ targetIds: toggle(e.targetIds, u.id) })} /><span className="truncate">{u.fullName}</span>{u.gender === 'F' ? <Chip tone="bg-pink-50 text-pink-800 border-pink-200">زن</Chip> : u.gender === 'M' ? <Chip>مرد</Chip> : <Chip tone="bg-amber-50 text-amber-800 border-amber-200">جنسیت نامشخص</Chip>}</label>)}</div>}
      </div>
      <div className="space-y-2">
        <label className={label}>درجه‌بندی (بر اساس درصد نمره)</label>
        {grades.map((g, i) => (
          <div key={i} className="grid grid-cols-[88px_64px_1fr] gap-2 items-center">
            <div className="flex items-center gap-1"><span className="text-[10px] font-bold text-[#8C6F66] shrink-0">از</span><input className={field} dir="ltr" inputMode="numeric" value={toPersianDigits(g.min)} onChange={(e2) => p({ grades: grades.map((x, k) => (k === i ? { ...x, min: numOf(e2.target.value) } : x)) })} /></div>
            <input className={field} value={g.code} placeholder="رمز" onChange={(e2) => p({ grades: grades.map((x, k) => (k === i ? { ...x, code: e2.target.value } : x)) })} />
            <input className={field} value={g.label} onChange={(e2) => p({ grades: grades.map((x, k) => (k === i ? { ...x, label: e2.target.value } : x)) })} />
          </div>
        ))}
        <p className="text-[10.5px] font-bold text-[#8C6F66]">هر ردیف: از چند درصد به بالا، رمز درجه و نام آن. پایین‌ترین ردیف باید «از ۰» باشد.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setNewQ({ id: newId('q'), text: '', type: 'SINGLE', options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], points: 1, audience: 'ALL' })} data-exam-inline-q className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer"><Plus className="w-4 h-4" />سؤال تازه</button>
        <button type="button" onClick={() => setAiOpen(true)} data-exam-ai-open className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#FBEFEA] border border-[#6E1B1B]/30 text-[#6E1B1B] text-[11px] font-black cursor-pointer"><Sparkles className="w-4 h-4" />ساخت سؤال با هوش مصنوعی</button>
      </div>
      {aiOpen && <AiQuestionsDialog onClose={() => setAiOpen(false)} onAdded={(ids) => { addToPool(ids); setAiOpen(false); }} />}
      {newQ && <QuestionDialog q={newQ} onClose={() => setNewQ(null)} onSaved={() => { addToPool([newQ.id]); setNewQ(null); }} />}
      {questions.length === 0 && <p className="text-xs font-black text-rose-600">اول در «بانک سؤال» چند سؤال بسازید.</p>}
    </Modal>
  );
};

// ---------------- the results (only the manager) ----------------
const gradeTone = (exam: Exam, code?: string) => { const gs = [...(exam.grades.length ? exam.grades : DEFAULT_GRADES)].sort((a, b) => b.min - a.min); const i = gs.findIndex((g) => g.code === code); return GRADE_TONE[Math.min(Math.max(i, 0), GRADE_TONE.length - 1)]; };
const showAnswer = (q: ExamQuestion, a: unknown) => {
  if (a === undefined || a === null || a === '') return 'بدون پاسخ';
  if (q.type === 'SCALE') return `${toPersianDigits(Number(a))} از ۵`;
  return String(a);
};

const AttemptDialog: React.FC<{ exam: Exam; a: ExamAttempt; onClose: () => void; onChanged: (a: ExamAttempt) => void }> = ({ exam, a, onClose, onChanged }) => {
  const { showToast } = useAppContext();
  const [manual, setManual] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(a.manual || {}).map(([k, v]) => [k, String(v)])));
  const [note, setNote] = useState(a.managerNote || '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const m: Record<string, number | null> = {};
      for (const q of a.questions) if (q.type === 'TEXT') m[q.id] = manual[q.id] === undefined || manual[q.id] === '' ? null : Math.min(q.points ?? 1, numOf(manual[q.id]));
      onChanged(await api.examGrade(exam.id, a.userId, m, note));
      showToast('نمره‌ها ذخیره شد.');
    } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(false); }
  };
  return (
    <Modal wide onTop="max" title={`پاسخ‌های ${a.userName}`} onClose={onClose} footer={<><span className="text-[11px] font-bold text-[#8C6F66]">{when(a.submittedAt)}</span><div className="flex gap-2"><button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بستن</button><button type="button" disabled={busy} onClick={save} className="px-5 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer disabled:opacity-50">ذخیرهٔ نمره‌ها</button></div></>}>
      <div className="flex flex-wrap items-center gap-2">
        {a.percent !== undefined ? <><Chip tone={gradeTone(exam, a.grade)}>درجهٔ {a.grade} · {a.gradeLabel}</Chip><Chip>{toPersianDigits(a.percent)}٪</Chip><Chip>{toPersianDigits(a.earned ?? 0)} از {toPersianDigits(a.max ?? 0)}</Chip></> : <Chip>بدون نمره</Chip>}
        {(a.pending || 0) > 0 && <Chip tone="bg-amber-50 text-amber-800 border-amber-200">{toPersianDigits(a.pending!)} پاسخ تشریحی منتظر نمره</Chip>}
      </div>
      <div className="space-y-2.5">
        {a.questions.map((q, i) => {
          const ans = a.answers?.[q.id];
          const correct = new Set((q.options || []).map((o, k) => (o.correct ? k : -1)).filter((k) => k >= 0));
          const mine = new Set<number>(q.type === 'SINGLE' && typeof ans === 'number' ? [ans] : q.type === 'MULTI' && Array.isArray(ans) ? (ans as number[]) : []);
          return (
            <div key={q.id} className="rounded-2xl border border-[#EBDBCE] bg-white p-3 space-y-1.5">
              <div className="text-[12px] font-black text-[#3A241F] leading-6">{toPersianDigits(i + 1)}. {q.text} {q.sensitive && <Chip tone="bg-sky-50 text-sky-800 border-sky-200">خصوصی</Chip>}</div>
              {(q.type === 'SINGLE' || q.type === 'MULTI') ? (
                <div className="space-y-1">{(q.options || []).map((o, k) => <div key={k} className={`text-[11.5px] font-bold rounded-lg px-2.5 py-1 ${mine.has(k) ? (correct.size === 0 ? 'bg-sky-50 text-sky-900' : correct.has(k) ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800') : correct.has(k) ? 'border border-dashed border-emerald-300 text-emerald-700' : 'text-[#8C6F66]'}`}>{mine.has(k) ? '● ' : '○ '}{o.text}{correct.has(k) ? ' ✓' : ''}</div>)}{mine.size === 0 && <div className="text-[11px] font-bold text-[#8C6F66]">بدون پاسخ</div>}</div>
              ) : <div className="text-[12px] font-bold text-[#3A241F] bg-[#FAF5F1] rounded-xl px-3 py-2 whitespace-pre-line">{showAnswer(q, ans)}</div>}
              {q.type === 'TEXT' && typeof ans === 'string' && ans.trim() && (q.points ?? 1) > 0 && (
                <div className="flex items-center gap-2 text-[11px] font-black text-[#8C6F66]">نمره (از {toPersianDigits(q.points ?? 1)}): <input className={field + ' !w-20 text-center'} dir="ltr" inputMode="numeric" value={manual[q.id] === undefined ? '' : toPersianDigits(manual[q.id])} onChange={(e) => setManual({ ...manual, [q.id]: e.target.value })} /></div>
              )}
            </div>
          );
        })}
      </div>
      <div><label className={label}>یادداشت مدیر (فقط برای خودتان)</label><textarea className={field + ' min-h-[60px]'} value={note} onChange={(e) => setNote(e.target.value)} /></div>
    </Modal>
  );
};

type ResultsData = { exam: Exam; attempts: ExamAttempt[]; waiting: { userId: string; userName: string }[] };
const ResultsDialog: React.FC<{ exam: Exam; onClose: () => void }> = ({ exam, onClose }) => {
  const [data, setData] = useState<ResultsData | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => { api.examResults(exam.id).then((r) => setData(r as ResultsData)).catch(() => setData({ exam, attempts: [], waiting: [] })); }, [exam]);
  useEffect(load, [load]);
  const done = useMemo(() => (data?.attempts || []).filter((a) => a.submitted).sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1)), [data]);
  const started = (data?.attempts || []).filter((a) => !a.submitted);
  const ex = data?.exam || exam;
  const counts = useMemo(() => { const m = new Map<string, number>(); done.forEach((a) => { if (a.grade) m.set(a.grade, (m.get(a.grade) || 0) + 1); }); return m; }, [done]);
  const exportCsv = () => downloadCsv(`آزمون-${ex.title}`, [['رتبه', 'نام', 'درصد', 'درجه', 'عنوان درجه', 'نمره', 'از', 'منتظر نمره', 'زمان پاسخ'], ...done.map((a, i) => [String(i + 1), a.userName, String(a.percent ?? ''), a.grade ?? '', a.gradeLabel ?? '', String(a.earned ?? ''), String(a.max ?? ''), String(a.pending ?? 0), when(a.submittedAt)])]);
  const cur = done.find((a) => a.userId === open);
  return (
    <Modal wide onTop="max" title={`نتایج: ${ex.title}`} onClose={onClose} footer={<><button type="button" onClick={exportCsv} disabled={done.length === 0} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer disabled:opacity-50"><Download className="w-4 h-4" />خروجی اکسل</button><button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بستن</button></>}>
      <p className="text-[11px] font-bold text-[#8C6F66] flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" />این نتایج را فقط مدیر می‌بیند؛ خودِ فرد نمره و پاسخ‌ها را نمی‌بیند.</p>
      {!data ? <div className="text-center text-xs text-[#8C6F66] py-8">در حال بارگذاری…</div> : (
        <>
          <div className="flex flex-wrap gap-2">{(ex.grades.length ? ex.grades : DEFAULT_GRADES).map((g) => <Chip key={g.code} tone={gradeTone(ex, g.code)}>{g.code} · {g.label}: {toPersianDigits(counts.get(g.code) || 0)}</Chip>)}</div>
          <div className="space-y-2" data-exam-results>
            {done.map((a, i) => (
              <button key={a.userId} type="button" onClick={() => setOpen(a.userId)} className="w-full flex items-center gap-3 text-right bg-white border border-[#EBDBCE] rounded-2xl px-3.5 py-2.5 cursor-pointer hover:border-[#6E1B1B]/40">
                <span className="w-7 h-7 shrink-0 rounded-lg bg-[#FAF5F1] text-[11px] font-black flex items-center justify-center">{toPersianDigits(i + 1)}</span>
                <span className="flex-1 min-w-0"><span className="block text-[12.5px] font-black text-[#3A241F] truncate">{a.userName}</span><span className="block text-[10.5px] font-bold text-[#8C6F66]">{when(a.submittedAt)}{(a.pending || 0) > 0 ? ` · ${toPersianDigits(a.pending!)} پاسخ تشریحی منتظر نمره` : ''}</span></span>
                {a.percent !== undefined ? <><span className="text-sm font-black text-[#3A241F]">{toPersianDigits(a.percent)}٪</span><Chip tone={gradeTone(ex, a.grade)}>{a.grade} · {a.gradeLabel}</Chip></> : <Chip>بدون نمره</Chip>}
              </button>
            ))}
            {done.length === 0 && <div className="text-center text-[11px] font-bold text-gray-400 py-6 border border-dashed border-[#EBDBCE] rounded-2xl">هنوز کسی پاسخ نداده است.</div>}
          </div>
          {(started.length > 0 || data.waiting.length > 0) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3 text-[11.5px] font-bold text-amber-900 leading-6"><Users className="w-3.5 h-3.5 inline ml-1" />هنوز پاسخ نداده‌اند: {[...started.map((a) => a.userName), ...data.waiting.map((w) => w.userName)].join('، ')}</div>
          )}
        </>
      )}
      {cur && <AttemptDialog exam={ex} a={cur} onClose={() => setOpen(null)} onChanged={(n) => setData((d) => (d ? { ...d, attempts: d.attempts.map((x) => (x.userId === n.userId ? n : x)) } : d))} />}
    </Modal>
  );
};

// ---------------- the page ----------------
export const ExamsView: React.FC = () => {
  const { showToast } = useAppContext();
  const [tab, setTab] = useState<'exams' | 'bank'>('exams');
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [edit, setEdit] = useState<Exam | null>(null);
  const [results, setResults] = useState<Exam | null>(null);
  const load = useCallback(() => {
    api.examQuestions().then((r) => setQuestions(r.questions)).catch(() => {});
    api.examList().then((r) => setExams(r.exams)).catch(() => {});
  }, []);
  useEffect(load, [load]);
  const del = async (e: Exam) => {
    if (!(await askConfirm(`آزمون «${e.title}» و همهٔ پاسخ‌هایش حذف شود؟`))) return;
    try { await api.examDelete(e.id); load(); } catch (er) { showToast(er instanceof Error ? er.message : 'حذف نشد.'); }
  };
  const toggle = async (e: Exam) => { try { await api.examSave({ ...e, status: e.status === 'OPEN' ? 'CLOSED' : 'OPEN' }); load(); } catch (er) { showToast(er instanceof Error ? er.message : 'انجام نشد.'); } };
  return (
    <div className="px-4 sm:px-6 pb-8 space-y-4" data-exams-view>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div><h2 className="font-black text-base text-[#3A241F] flex items-center gap-2"><ClipboardList className="w-5 h-5 text-[#6E1B1B]" />آزمون پرسنل</h2><p className="text-[11px] font-bold text-[#8C6F66] mt-0.5">هر وقت خواستید آزمون بگذارید؛ تا پاسخ ندهند اولین و تنها صفحهٔ پرسنل است. نتایج فقط برای شما دیده می‌شود.</p></div>
        <div className="flex rounded-2xl border border-[#EBDBCE] bg-white p-1">{([['exams', 'آزمون‌ها'], ['bank', `بانک سؤال (${toPersianDigits(questions.length)})`]] as const).map(([id, t]) => <button key={id} type="button" onClick={() => setTab(id)} className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${tab === id ? 'bg-[#6E1B1B] text-white' : 'text-[#8C6F66]'}`}>{t}</button>)}</div>
      </div>
      {tab === 'bank' ? <QuestionsTab questions={questions} reload={load} /> : (
        <div className="space-y-3">
          <button type="button" onClick={() => setEdit({ id: newId('ex'), title: '', count: 0, pool: [], targetIds: [], status: 'OPEN', grades: DEFAULT_GRADES })} data-exam-new className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer"><Plus className="w-4 h-4" />آزمون تازه</button>
          {exams.length === 0 && <div className="text-center text-[11px] font-bold text-gray-400 py-10 border border-dashed border-[#EBDBCE] rounded-2xl bg-white">هنوز آزمونی نگذاشته‌اید. اول در «بانک سؤال» سؤال بسازید، بعد «آزمون تازه».</div>}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {exams.map((e) => (
              <div key={e.id} className="bg-white border border-[#EBDBCE] rounded-2xl p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2"><div className="font-black text-sm text-[#3A241F]">{e.title}</div><Chip tone={e.status === 'OPEN' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}>{e.status === 'OPEN' ? 'باز' : 'بسته'}</Chip></div>
                <div className="flex flex-wrap gap-1.5"><Chip>{e.count ? `${toPersianDigits(e.count)} سؤال برای هر نفر` : 'همهٔ سؤال‌ها'}</Chip><Chip>{e.targetIds.length ? `${toPersianDigits(e.targetIds.length)} نفر` : 'همهٔ پرسنل'}</Chip></div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setResults(e)} data-exam-results-open className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#6E1B1B] text-white text-[11px] font-black cursor-pointer"><BarChart3 className="w-4 h-4" />نتایج و درجه‌بندی</button>
                  <button type="button" onClick={() => setEdit(e)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer"><Pencil className="w-3.5 h-3.5" />ویرایش</button>
                  <button type="button" onClick={() => void toggle(e)} className="px-3 py-2 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer">{e.status === 'OPEN' ? 'بستن آزمون' : 'باز کردن'}</button>
                  <button type="button" aria-label="حذف آزمون" onClick={() => void del(e)} className="p-2 rounded-xl border border-rose-200 text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {edit && <ExamDialog exam={edit} questions={questions} reloadBank={load} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      {results && <ResultsDialog exam={results} onClose={() => setResults(null)} />}
    </div>
  );
};
