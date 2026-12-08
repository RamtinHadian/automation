import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { askConfirm } from '../../lib/confirmDialog';
import { Bell, BellRing, Check, Clock, ListTodo, Paperclip, Loader2, Pencil, Plus, Repeat, Trash2 } from 'lucide-react';
import { api, Deadline, Reminder } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { toPersianDigits } from '../../lib/jalali';
import { formatTaskDate, todayIso } from '../../lib/taskDates';
import { isAudioReady, isSoundEnabled, playSound } from '../../lib/notifications';
import { JalaliDateField } from '../tasks/TasksView';
import { Modal, field, label } from '../crm/crmUi';
import { PersonPickerMulti } from '../common/PersonPicker';
import { AttachmentThumb, AttachmentViewer } from '../common/AttachmentViewer';
import { toWebpIfImage } from '../../lib/imageWebp';
import { Task, TaskPriority, User } from '../../types';
import { adminMenuHidden } from '../../lib/permissions';

const REPEAT_LABEL: Record<string, string> = { none: 'یک‌بار', daily: 'هر روز', weekly: 'هر هفته' };
const SNOOZE: [string, number][] = [['۵ دقیقه', 5], ['۱۰ دقیقه', 10], ['۳۰ دقیقه', 30], ['۱ ساعت', 60], ['۳ ساعت', 180], ['فردا', 24 * 60]];
const CHANGED = 'reminders-changed';
const pad = (n: number) => String(n).padStart(2, '0');
const PRIORITY_LABEL: [TaskPriority, string][] = [['LOW', 'کم'], ['MEDIUM', 'متوسط'], ['HIGH', 'زیاد'], ['URGENT', 'فوری']];

/** A reminder written down as a task: the title, the note and the day come with it; who does it and how important it is can be chosen. */
const reminderTask = (r: Reminder, me: User, over: Partial<Task> = {}): Task => {
  const now = new Date().toISOString();
  return {
    id: 'task-' + Math.random().toString(36).substring(2, 10),
    title: r.title,
    description: r.note || '',
    status: 'TODO',
    priority: 'MEDIUM',
    creatorId: me.id,
    creatorName: me.fullName,
    assigneeIds: [me.id],
    dueDate: r.date,
    checklist: [],
    comments: [],
    createdAt: now,
    updatedAt: now,
    ...over,
  };
};

/** may this person make tasks (the same right as the «وظایف» menu) */
const canMakeTasks = (u: User) => (u.canUseTasks === true || u.role === 'SUPER_ADMIN') && !adminMenuHidden(u, 'tasks');

/** The reminders of the signed-in person, refreshed by itself (every half minute, when the window gets focus, and after any change). */
function useReminders() {
  const [list, setList] = useState<Reminder[] | null>(null);
  const load = useCallback(() => {
    api.reminders().then((r) => setList(r.reminders)).catch(() => undefined);
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 30000);
    window.addEventListener(CHANGED, load);
    window.addEventListener('focus', load);
    return () => {
      window.clearInterval(t);
      window.removeEventListener(CHANGED, load);
      window.removeEventListener('focus', load);
    };
  }, [load]);
  return { list, reload: () => window.dispatchEvent(new Event(CHANGED)) };
}

// ---------- the pop-up in the middle of the page ----------

export const ReminderPopup: React.FC = () => {
  const { list, reload } = useReminders();
  const { notifications, showToast, currentUser, setTasks } = useAppContext();
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  // a reminder that fires reaches the page as a notification as well: fetch at once instead of waiting for the next round
  const lastNote = notifications.find((n) => n.ref?.type === 'reminder')?.id;
  useEffect(() => {
    if (lastNote) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastNote]);
  const fired = useMemo(() => (list || []).filter((r) => r.status === 'fired' && !hidden.has(r.id)), [list, hidden]);
  const r = fired[0];
  const rid = r?.id;
  const [audioOk, setAudioOk] = useState(true);
  // the chime repeats every eight seconds (up to ten times) until the person answers, and phones vibrate; a reminder is something the person asked for, so quiet hours do not mute it
  useEffect(() => {
    if (!rid) return;
    let n = 0;
    const ring = () => {
      if (isSoundEnabled()) playSound('bell', 1);
      try {
        navigator.vibrate?.([250, 120, 250]);
      } catch {
        /* not supported */
      }
      setAudioOk(!isSoundEnabled() || isAudioReady());
      n++;
    };
    ring();
    const t = window.setInterval(() => (n < 10 ? ring() : window.clearInterval(t)), 8000);
    return () => window.clearInterval(t);
  }, [rid]);
  if (!r) return null;

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      showToast(ok);
      reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
    }
  };
  return createPortal(
    <div className="fixed inset-0 z-[500] flex items-center justify-center p-4 bg-[radial-gradient(circle_at_50%_30%,rgba(124,58,237,.55),rgba(20,6,31,.88))] backdrop-blur-md" dir="rtl" data-reminder-popup onPointerDown={() => { if (!audioOk && isSoundEnabled()) { playSound('bell', 1); setAudioOk(true); } }}>
      <div className="relative w-full max-w-md rounded-[2rem] bg-white shadow-[0_30px_90px_rgba(0,0,0,.55)] border border-white/60 overflow-hidden text-center animate-[remIn_.35s_ease-out]">
        <style>{`@keyframes remIn{from{opacity:0;transform:translateY(20px) scale(.94)}to{opacity:1;transform:none}}@keyframes remRing{0%{transform:scale(.8);opacity:.7}100%{transform:scale(1.9);opacity:0}}@keyframes remShake{0%,100%{transform:rotate(0)}15%{transform:rotate(14deg)}30%{transform:rotate(-12deg)}45%{transform:rotate(9deg)}60%{transform:rotate(-6deg)}75%{transform:rotate(3deg)}}`}</style>
        <div className="bg-gradient-to-br from-[#7C3AED] via-[#BE123C] to-[#F97316] pt-9 pb-12 px-6 text-white relative">
          <div className="relative mx-auto w-20 h-20 flex items-center justify-center">
            <span className="absolute inset-0 rounded-full bg-white/40 animate-[remRing_1.8s_ease-out_infinite]" />
            <span className="absolute inset-0 rounded-full bg-white/30 animate-[remRing_1.8s_ease-out_.6s_infinite]" />
            <span className="relative w-20 h-20 rounded-full bg-white/20 border-2 border-white/60 flex items-center justify-center backdrop-blur">
              <BellRing className="w-10 h-10 animate-[remShake_1.4s_ease-in-out_infinite]" />
            </span>
          </div>
          <div className="mt-4 text-[11px] font-black tracking-wide opacity-90">{r.kind === 'payment' ? 'یادآور پرداخت مالی' : 'یادآور'}</div>
          <h2 className="mt-1 text-xl font-black leading-8 break-words">{r.title}</h2>
        </div>
        <div className="relative z-10 -mt-6 mx-5 rounded-2xl bg-white shadow-md border border-[#EBDBCE] px-4 py-3 text-xs font-bold text-[#3A241F] flex items-center justify-center gap-2">
          <Clock className="w-4 h-4 text-[#BE123C]" />
          {formatTaskDate(r.date)} · {toPersianDigits(r.time)}
          {r.repeat !== 'none' && <span className="text-[#7C3AED]">· {REPEAT_LABEL[r.repeat]}</span>}
        </div>
        {!audioOk && <div className="mx-5 mt-4 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] font-black text-amber-900">برای شنیدن صدای یادآور، یک‌بار روی همین پنجره بزنید.</div>}
        {r.note && <p className="px-6 pt-4 text-[13px] leading-7 font-semibold text-[#3A241F] whitespace-pre-wrap break-words">{r.note}</p>}
        <div className="px-5 pt-5 pb-2">
          <button type="button" onClick={() => act(() => api.reminderDone(r.id), r.repeat === 'none' ? 'یادآور انجام‌شده ثبت شد.' : 'یادآور انجام شد؛ نوبت بعدی ثبت است.')} className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-gradient-to-l from-[#0D9488] to-[#16A34A] text-white text-sm font-black shadow-lg cursor-pointer active:scale-[.98]">
            <Check className="w-5 h-5" /> انجام شد
          </button>
          {canMakeTasks(currentUser) && (
            <button type="button" onClick={() => act(async () => { setTasks((prev) => [reminderTask(r, currentUser), ...prev]); if (r.repeat === 'none') await api.reminderDone(r.id); else await api.reminderSnooze(r.id, 24 * 60); }, 'به وظیفه تبدیل شد؛ در منوی «وظایف» است.')} className="mt-2 w-full py-2.5 rounded-xl border border-[#7C3AED]/40 bg-violet-50 hover:bg-violet-100 text-violet-800 text-xs font-black cursor-pointer flex items-center justify-center gap-1.5" data-reminder-to-task-quick>
              <ListTodo className="w-4 h-4" /> تبدیل به وظیفه
            </button>
          )}
          <div className="mt-4 text-[11px] font-black text-[#8C6F66]">یادم بینداز بعد از:</div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {SNOOZE.map(([t, m]) => (
              <button key={m} type="button" onClick={() => act(() => api.reminderSnooze(r.id, m), `یادآور ${t} دیگر تکرار می‌شود.`)} className="py-2.5 rounded-xl border border-[#EBDBCE] bg-[#FAF5F1] text-[12px] font-black text-[#3A241F] hover:bg-[#F6D9CD] cursor-pointer">
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="px-5 pb-5 pt-2 flex items-center justify-between text-[11px] font-bold text-[#8C6F66]">
          <button type="button" onClick={() => setHidden((h) => new Set(h).add(r.id))} className="underline cursor-pointer">فعلاً ببند</button>
          {fired.length > 1 && <span>{toPersianDigits(fired.length - 1)} یادآور دیگر هم منتظر است</span>}
        </div>
      </div>
    </div>,
    document.body,
  );
};

// ---------- the page «یادآور» in «امور اداری» ----------

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

const ReminderForm: React.FC<{ r: Partial<Reminder>; onClose: () => void; onSaved: () => void }> = ({ r, onClose, onSaved }) => {
  const { showToast } = useAppContext();
  const base = useMemo(() => {
    const d = new Date(Date.now() + 3600000);
    return { date: todayIso(), h: d.getHours(), m: Math.ceil(d.getMinutes() / 5) * 5 === 60 ? 0 : Math.ceil(d.getMinutes() / 5) * 5 };
  }, []);
  const [title, setTitle] = useState(r.title || '');
  const [note, setNote] = useState(r.note || '');
  const [date, setDate] = useState<string | undefined>(r.date || base.date);
  const [h, setH] = useState(r.time ? Number(r.time.slice(0, 2)) : base.h);
  const [m, setM] = useState(r.time ? Number(r.time.slice(3, 5)) : base.m);
  const [repeat, setRepeat] = useState(r.repeat || 'none');
  const [busy, setBusy] = useState(false);

  const quick = (mins: number) => {
    const d = new Date(Date.now() + mins * 60000);
    setDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    setH(d.getHours());
    setM(Math.round(d.getMinutes() / 5) * 5 === 60 ? 55 : Math.round(d.getMinutes() / 5) * 5);
  };
  const at = (dayOffset: number, hour: number) => {
    const d = new Date(Date.now() + dayOffset * 86400000);
    setDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    setH(hour);
    setM(0);
  };
  const save = async () => {
    if (!title.trim()) return showToast('عنوان یادآور را بنویسید.');
    if (!date) return showToast('تاریخ را انتخاب کنید.');
    setBusy(true);
    try {
      const body = { title: title.trim(), note: note.trim(), date, time: `${pad(h)}:${pad(m)}`, repeat };
      if (r.id) await api.reminderUpdate(r.id, body);
      else await api.reminderCreate(body);
      showToast('یادآور ذخیره شد.');
      onSaved();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
      setBusy(false);
    }
  };
  const chip = 'px-3 py-1.5 rounded-lg border border-[#EBDBCE] bg-white text-[11px] font-black text-[#3A241F] hover:bg-[#FAF5F1] cursor-pointer';
  return (
    <Modal title={r.id ? 'ویرایش یادآور' : 'یادآور تازه'} onClose={onClose} footer={
      <>
        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
        <button type="button" disabled={busy} onClick={save} className="px-5 py-2.5 rounded-xl bg-[#7C3AED] text-white text-xs font-black cursor-pointer disabled:opacity-60">ذخیره</button>
      </>
    }>
      <div><span className={label}>چه چیزی یادم بیندازد؟</span><input value={title} onChange={(e) => setTitle(e.target.value)} className={field} autoFocus placeholder="مثلاً تماس با مشتری، پرداخت قسط…" /></div>
      <div>
        <span className={label}>کی؟ (انتخاب سریع)</span>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={chip} onClick={() => quick(10)}>۱۰ دقیقه دیگر</button>
          <button type="button" className={chip} onClick={() => quick(60)}>۱ ساعت دیگر</button>
          <button type="button" className={chip} onClick={() => at(0, 18)}>امروز ساعت ۱۸</button>
          <button type="button" className={chip} onClick={() => at(1, 9)}>فردا ساعت ۹</button>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><span className={label}>تاریخ</span><JalaliDateField value={date} onChange={setDate} /></div>
        <div>
          <span className={label}>ساعت</span>
          <div className="flex items-center gap-2" dir="ltr">
            <select value={h} onChange={(e) => setH(Number(e.target.value))} className={field + ' text-center'}>{HOURS.map((x) => <option key={x} value={x}>{toPersianDigits(pad(x))}</option>)}</select>
            <b>:</b>
            <select value={m} onChange={(e) => setM(Number(e.target.value))} className={field + ' text-center'}>{(MINUTES.includes(m) ? MINUTES : [...MINUTES, m].sort((a, b) => a - b)).map((x) => <option key={x} value={x}>{toPersianDigits(pad(x))}</option>)}</select>
          </div>
        </div>
      </div>
      <div>
        <span className={label}>تکرار</span>
        <div className="flex gap-1.5">
          {Object.entries(REPEAT_LABEL).map(([k, t]) => (
            <button key={k} type="button" onClick={() => setRepeat(k as Reminder['repeat'])} className={`${chip} ${repeat === k ? '!bg-[#7C3AED] !text-white !border-[#7C3AED]' : ''}`}>{t}</button>
          ))}
        </div>
      </div>
      <div><span className={label}>توضیح (اختیاری)</span><textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={field} /></div>
    </Modal>
  );
};

const ToTaskDialog: React.FC<{ r: Reminder; onClose: () => void; onDone: () => void }> = ({ r, onClose, onDone }) => {
  const { currentUser, staffList, setTasks, showToast } = useAppContext();
  const [title, setTitle] = useState(r.title);
  const [due, setDue] = useState<string | undefined>(r.date);
  const [priority, setPriority] = useState<TaskPriority>('MEDIUM');
  const [who, setWho] = useState<string[]>([currentUser.id]);
  const [busy, setBusy] = useState(false);
  const people = staffList.filter((u) => u.isActive !== false);
  const make = async () => {
    if (!title.trim()) return showToast('عنوان وظیفه را بنویسید.');
    if (who.length === 0) return showToast('دست‌کم یک نفر را برای انجام وظیفه انتخاب کنید.');
    setBusy(true);
    setTasks((prev) => [reminderTask({ ...r, title: title.trim(), date: due || r.date }, currentUser, { priority, assigneeIds: who, dueDate: due }), ...prev]);
    try {
      if (r.repeat === 'none') await api.reminderDone(r.id); // a repeating reminder keeps going as it was
      showToast(r.repeat === 'none' ? 'به وظیفه تبدیل شد و یادآور انجام‌شده ثبت شد؛ وظیفه در منوی «وظایف» است.' : 'وظیفه ساخته شد؛ یادآور تکرارشونده سر جایش ماند.');
    } catch {
      showToast('وظیفه ساخته شد، ولی یادآور انجام‌شده ثبت نشد.');
    }
    onDone();
  };
  return (
    <Modal title="تبدیل یادآور به وظیفه" onClose={onClose} footer={
      <>
        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
        <button type="button" disabled={busy} onClick={make} className="px-5 py-2.5 rounded-xl bg-[#7C3AED] text-white text-xs font-black cursor-pointer disabled:opacity-60" data-reminder-to-task-make>ساخت وظیفه</button>
      </>
    }>
      <div><span className={label}>عنوان وظیفه</span><input value={title} onChange={(e) => setTitle(e.target.value)} className={field} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><span className={label}>مهلت انجام</span><JalaliDateField value={due} onChange={setDue} /></div>
        <div>
          <span className={label}>اهمیت</span>
          <select value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className={field}>{PRIORITY_LABEL.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
        </div>
      </div>
      <div>
        <span className={label}>انجام‌دهنده</span>
        <PersonPickerMulti title="انجام‌دهندهٔ وظیفه" items={people.map((u) => ({ id: u.id, name: u.fullName, sub: u.departmentName }))} values={who} onChange={setWho} placeholder="انتخاب کنید…" />
      </div>
      {r.note && <div><span className={label}>توضیح (از یادآور می‌آید)</span><div className="text-[11px] font-bold text-[#8C6F66] bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl px-3 py-2 leading-6 whitespace-pre-wrap">{r.note}</div></div>}
      <p className="text-[11px] font-bold text-[#8C6F66] leading-6">{r.repeat === 'none' ? 'بعد از ساخت وظیفه، این یادآور انجام‌شده حساب می‌شود و دیگر زنگ نمی‌زند.' : 'این یادآور تکرارشونده است و بعد از ساخت وظیفه هم طبق برنامه ادامه دارد.'}</p>
    </Modal>
  );
};

const DEADLINE_KINDS = ['بیمهٔ بدنهٔ خودرو', 'بیمهٔ شخص ثالث خودرو', 'بیمهٔ مسئولیت', 'بیمهٔ آتش‌سوزی و ساختمان', 'بیمهٔ تجهیزات و کارگران', 'معاینهٔ فنی خودرو', 'عوارض و مالیات', 'گواهینامه و مجوز', 'اجاره و قرارداد', 'دامنه، سرور و لایسنس', 'سایر'];
const WARN_CHOICES: [number, string][] = [[60, '۶۰ روز'], [30, '۳۰ روز'], [14, '۱۴ روز'], [7, '۷ روز'], [3, '۳ روز'], [1, '۱ روز'], [0, 'روز سررسید']];
const daysTo = (date: string) => Math.round((new Date(date + 'T12:00:00').getTime() - new Date(todayIso() + 'T12:00:00').getTime()) / 86400000);

/** One deadline: what, which day it expires, which warnings (days before) and at what time they pop up. */
const DeadlineForm: React.FC<{ d: Partial<Deadline>; renew?: boolean; onClose: () => void; onSaved: () => void }> = ({ d, renew, onClose, onSaved }) => {
  const { showToast } = useAppContext();
  const [f, setF] = useState({ title: d.title || '', category: d.category || DEADLINE_KINDS[0], date: renew ? '' : d.date || '', time: d.time || '09:00', warnDays: d.warnDays || [30, 7, 1, 0], note: d.note || '' });
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ file: File; url: string }[]>([]);
  const [viewPending, setViewPending] = useState<number | null>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  useEffect(() => () => pendingRef.current.forEach((p) => p.url && URL.revokeObjectURL(p.url)), []);
  // a picture is turned into WebP the moment it is chosen, so the thumbnail and the size shown are those of the file that will be saved
  const addPending = async (got: File[]) => {
    const conv = await Promise.all(got.map((g) => toWebpIfImage(g)));
    setPending((x) => [...x, ...conv.map((file) => ({ file, url: file.type.startsWith('image/') ? URL.createObjectURL(file) : '' }))]);
  };
  const loadPending = useCallback((id: string) => Promise.resolve<Blob>(pendingRef.current[Number(id)].file), []);
  const removePending = (k: number) => setPending((x) => { if (x[k]?.url) URL.revokeObjectURL(x[k].url); return x.filter((_, i) => i !== k); });
  const toggle = (n: number) => setF((x) => ({ ...x, warnDays: x.warnDays.includes(n) ? x.warnDays.filter((k) => k !== n) : [...x.warnDays, n] }));
  const save = async () => {
    if (!f.title.trim() || !f.date) return showToast('عنوان و تاریخ سررسید را بنویسید.');
    setBusy(true);
    try {
      const id = d.id || 'dl-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      await api.deadlineSave({ id, ...f, title: f.title.trim() });
      let failed = 0;
      for (const { file } of pending) { try { await api.deadlineFileAdd(id, file); } catch { failed++; } } // pictures are turned into WebP on the way
      showToast(failed ? `سررسید ثبت شد، ولی ${toPersianDigits(failed)} مدرک پیوست نشد (حجم یا نوع فایل)؛ از دکمهٔ «مدارک» دوباره امتحان کنید.` : renew ? 'تمدید ثبت شد و هشدارهای تازه ساخته شد.' : pending.length ? 'سررسید و مدارک ثبت شد.' : 'سررسید ثبت شد؛ سر وقت به شما هشدار می‌دهد.');
      onSaved();
    } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(false); }
  };
  return (
    <Modal title={renew ? 'تمدید سررسید' : d.id ? 'ویرایش سررسید' : 'سررسید تازه'} onClose={onClose} footer={<><button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button><button type="button" disabled={busy} onClick={save} className="px-5 py-2.5 rounded-xl bg-[#7C3AED] text-white text-xs font-black cursor-pointer disabled:opacity-60" data-deadline-save>ذخیره</button></>}>
      <div><span className={label}>نوع</span><select className={field} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{DEADLINE_KINDS.map((k) => <option key={k}>{k}</option>)}</select></div>
      <div><span className={label}>عنوان (مثلاً نام خودرو و پلاک، شمارهٔ بیمه‌نامه)</span><input className={field} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><span className={label}>{renew ? 'تاریخ سررسید تازه' : 'تاریخ سررسید'}</span><JalaliDateField value={f.date} onChange={(date) => setF({ ...f, date: date || '' })} /></div>
        <div><span className={label}>ساعت هشدار</span><input type="time" className={field} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></div>
      </div>
      <div>
        <span className={label}>چند روز مانده هشدار بدهد؟</span>
        <div className="flex flex-wrap gap-1.5">{WARN_CHOICES.map(([n, t]) => <button key={n} type="button" onClick={() => toggle(n)} aria-pressed={f.warnDays.includes(n)} className={`px-3 py-1.5 rounded-full text-[11px] font-black border cursor-pointer ${f.warnDays.includes(n) ? 'bg-[#7C3AED] text-white border-[#7C3AED]' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`}>{t}</button>)}</div>
      </div>
      <div><span className={label}>توضیح (اختیاری)</span><input className={field} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="مثلاً شرکت بیمه، شمارهٔ تماس نمایندگی" /></div>
      <div data-deadline-form-files>
        <span className={label}>پیوست مدارک (اسکن بیمه‌نامه، کارت خودرو … — PDF یا عکس){d.files?.length ? ` · ${toPersianDigits(d.files.length)} مدرک از قبل دارد` : ''}</span>
        <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-2xl border-2 border-dashed border-[#C4B5FD] bg-violet-50/50 text-xs font-black text-violet-800 cursor-pointer">
          <Paperclip className="w-4 h-4" />انتخاب فایل
          <input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const got = Array.from(e.target.files || []); if (got.length) void addPending(got); e.target.value = ''; }} data-deadline-form-attach />
        </label>
        {pending.length > 0 && (
          <div className="flex flex-wrap gap-2.5 mt-2.5">
            {pending.map((p, k) => (
              <div key={k} className="relative" data-deadline-pending>
                <button type="button" onClick={() => setViewPending(k)} className="block w-24 h-24 rounded-xl overflow-hidden border border-[#EBDBCE] bg-[#FAF5F1] cursor-pointer hover:shadow-md" title={p.file.name} aria-label={`نمایش ${p.file.name}`}>
                  {p.url ? <img src={p.url} alt={p.file.name} className="w-full h-full object-cover" /> : <span className="flex flex-col items-center justify-center h-full gap-1 text-[#6E1B1B]"><Paperclip className="w-6 h-6" /><span className="text-[10px] font-black">PDF</span></span>}
                </button>
                <button type="button" aria-label="برداشتن" onClick={() => removePending(k)} className="absolute top-1 left-1 w-5 h-5 rounded-full bg-white/90 text-rose-600 text-xs font-black leading-none cursor-pointer">×</button>
                <div className="text-[10px] font-bold text-[#6B514A] w-24 truncate mt-0.5" dir="auto">{p.file.name}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    {viewPending !== null && <AttachmentViewer items={pending.map((p, k) => ({ id: String(k), name: p.file.name, mime: p.file.type }))} start={viewPending} load={loadPending} onClose={() => setViewPending(null)} />}
    </Modal>
  );
};

/** The scanned papers of a deadline (the policy, the car card …): add, click to open the gallery, remove. */
const DeadlineFiles: React.FC<{ d: Deadline; onClose: () => void; onChanged: () => void }> = ({ d, onClose, onChanged }) => {
  const { showToast } = useAppContext();
  const [files, setFiles] = useState(d.files || []);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<number | null>(null);
  const load = useCallback((fid: string) => api.deadlineFileBlob(d.id, fid), [d.id]);
  const add = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(list)) { const it = await api.deadlineFileAdd(d.id, f); setFiles((x) => [...x, { ...it, at: new Date().toISOString() }]); }
      showToast('مدرک پیوست شد.'); onChanged();
    } catch (e) { showToast(e instanceof Error ? e.message : 'پیوست نشد.'); } finally { setBusy(false); }
  };
  const del = async (fid: string) => {
    if (!(await askConfirm('این مدرک حذف شود؟', { tone: 'danger', confirmText: 'حذف' }))) return;
    try { await api.deadlineFileDelete(d.id, fid); setFiles((x) => x.filter((k) => k.id !== fid)); onChanged(); } catch (e) { showToast(e instanceof Error ? e.message : 'حذف نشد.'); }
  };
  return (
    <Modal title={`مدارک «${d.title}»`} onClose={onClose} footer={<button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بستن</button>}>
      <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-2xl border-2 border-dashed border-[#C4B5FD] bg-violet-50/50 text-xs font-black text-violet-800 cursor-pointer" data-deadline-attach>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Paperclip className="w-4 h-4" />}پیوست اسکن مدرک (PDF یا عکس)
        <input type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(e) => { void add(e.target.files); e.target.value = ''; }} />
      </label>
      {files.length === 0 ? <p className="text-center text-[11px] font-bold text-[#8C6F66] py-4">هنوز مدرکی پیوست نشده است.</p> : (
        <div className="flex flex-wrap gap-3">
          {files.map((f, k) => <AttachmentThumb key={f.id} item={f} load={load} onOpen={() => setView(k)} extra={<button type="button" aria-label="حذف مدرک" onClick={() => void del(f.id)} className="absolute top-1 left-1 p-1 rounded-full bg-white/90 text-rose-600 cursor-pointer"><Trash2 className="w-3 h-3" /></button>} />)}
        </div>
      )}
      {view !== null && <AttachmentViewer items={files} start={view} load={load} onClose={() => setView(null)} />}
    </Modal>
  );
};

/** «سررسیدها»: insurance, inspection, licences … with their warnings. */
const DeadlinesSection: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
  const { showToast } = useAppContext();
  const [list, setList] = useState<Deadline[] | null>(null);
  const [form, setForm] = useState<{ d: Partial<Deadline>; renew?: boolean } | null>(null);
  const [filesOf, setFilesOf] = useState<Deadline | null>(null);
  const load = useCallback(() => { api.deadlines().then((r) => setList(r.deadlines)).catch(() => setList([])); }, []);
  useEffect(() => { load(); }, [load]);
  const remove = async (d: Deadline) => {
    if (!(await askConfirm(`سررسید «${d.title}» و هشدارهای آن حذف شود؟`))) return;
    try { await api.deadlineDelete(d.id); load(); onChanged(); } catch (e) { showToast(e instanceof Error ? e.message : 'خطا'); }
  };
  return (
    <div className="space-y-3 pt-2" data-deadlines>
      <div className="flex items-center gap-3">
        <div>
          <h3 className="text-sm font-black text-[#3A241F]">سررسیدها (بیمه، معاینه، مجوز …)</h3>
          <p className="text-[11px] font-bold text-[#8C6F66]">تاریخ پایان بیمهٔ خودروها، بیمهٔ مسئولیت و مواردی مثل آن را ثبت کنید؛ چند روز مانده و روز سررسید، پنجرهٔ یادآور به شما هشدار می‌دهد.</p>
        </div>
        <button type="button" onClick={() => setForm({ d: {} })} className="mr-auto flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl border border-[#7C3AED] text-[#7C3AED] text-xs font-black cursor-pointer" data-deadline-new>
          <Plus className="w-4 h-4" /><span className="max-sm:sr-only">سررسید تازه</span>
        </button>
      </div>
      {list && list.length === 0 && <div className="bg-white rounded-2xl border border-dashed border-[#EBDBCE] p-8 text-center text-xs font-bold text-[#8C6F66]">هنوز سررسیدی ثبت نشده است.</div>}
      {list && list.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#EBDBCE] divide-y divide-[#F3E8DF] overflow-hidden">
          {list.map((d) => {
            const n = daysTo(d.date);
            return (
              <div key={d.id} className="px-4 py-3 flex items-center gap-3" data-deadline-row>
                <span className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 text-white text-[11px] font-black ${n < 0 ? 'bg-rose-600' : n <= 7 ? 'bg-orange-500' : n <= 30 ? 'bg-amber-500' : 'bg-emerald-600'}`}>{n < 0 ? '!' : toPersianDigits(n)}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-black text-[#3A241F] truncate">{d.title}</div>
                  <div className="text-[10px] font-bold text-[#8C6F66]">{d.category} · سررسید {formatTaskDate(d.date)} · {n < 0 ? `${toPersianDigits(-n)} روز گذشته` : n === 0 ? 'امروز' : `${toPersianDigits(n)} روز مانده`}</div>
                </div>
                <button type="button" onClick={() => setFilesOf(d)} className="px-2.5 py-1.5 rounded-xl border border-violet-200 text-violet-800 text-[11px] font-black cursor-pointer flex items-center gap-1" title="مدارک پیوست" aria-label="مدارک پیوست" data-deadline-files><Paperclip className="w-3.5 h-3.5" />{(d.files || []).length > 0 && <span>{toPersianDigits((d.files || []).length)}</span>}</button>
                <button type="button" onClick={() => setForm({ d, renew: true })} className="px-3 py-1.5 rounded-xl border border-emerald-200 text-emerald-800 text-[11px] font-black cursor-pointer" title="تمدید" aria-label="تمدید"><Repeat className="w-3.5 h-3.5 inline ml-1" /><span className="max-sm:sr-only">تمدید</span></button>
                <button type="button" onClick={() => setForm({ d })} className="p-2 text-[#8C6F66] hover:text-[#3A241F] cursor-pointer" aria-label="ویرایش"><Pencil className="w-4 h-4" /></button>
                <button type="button" onClick={() => remove(d)} className="p-2 text-[#8C6F66] hover:text-rose-700 cursor-pointer" aria-label="حذف"><Trash2 className="w-4 h-4" /></button>
              </div>
            );
          })}
        </div>
      )}
      {filesOf && <DeadlineFiles d={filesOf} onClose={() => setFilesOf(null)} onChanged={load} />}
      {form && <DeadlineForm d={form.d} renew={form.renew} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); onChanged(); }} />}
    </div>
  );
};

export const RemindersView: React.FC = () => {
  const { list, reload } = useReminders();
  const { showToast, currentUser } = useAppContext();
  const [edit, setEdit] = useState<Partial<Reminder> | null>(null);
  const [toTask, setToTask] = useState<Reminder | null>(null);
  const [showDone, setShowDone] = useState(false);

  const active = (list || []).filter((r) => r.status !== 'done');
  const done = (list || []).filter((r) => r.status === 'done');
  const remove = async (r: Reminder) => {
    if (!(await askConfirm(`یادآور «${r.title}» حذف شود؟`))) return;
    try {
      await api.reminderDelete(r.id);
      reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
    }
  };
  const row = (r: Reminder) => (
    <div key={r.id} className={`px-4 py-3 flex items-center gap-3 ${r.status === 'done' ? 'opacity-55' : ''}`}>
      <span className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 text-white ${r.status === 'fired' ? 'bg-gradient-to-br from-[#BE123C] to-[#F97316]' : r.status === 'done' ? 'bg-[#B9A9A2]' : 'bg-gradient-to-br from-[#7C3AED] to-[#6366F1]'}`}>
        {r.status === 'fired' ? <BellRing className="w-5 h-5" /> : r.status === 'done' ? <Check className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-black text-[#3A241F] truncate">{r.title}</div>
        <div className="text-[10px] font-bold text-[#8C6F66] flex items-center gap-1.5 flex-wrap">
          {r.kind === 'payment' && <span className="px-1.5 py-px rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-black" data-reminder-payment>پرداخت مالی</span>}
          <span>{formatTaskDate(r.date)} · {toPersianDigits(r.time)}</span>
          {r.repeat !== 'none' && <span className="flex items-center gap-0.5 text-[#7C3AED]"><Repeat className="w-3 h-3" />{REPEAT_LABEL[r.repeat]}</span>}
          {r.status === 'fired' && <span className="text-[#BE123C]">زمانش رسیده</span>}
        </div>
        {r.note && <div className="text-[11px] text-[#8C6F66] truncate mt-0.5">{r.note}</div>}
      </div>
      {r.status !== 'done' && canMakeTasks(currentUser) && (
        <button type="button" onClick={() => setToTask(r)} title="تبدیل به وظیفه" className="p-2 text-[#8C6F66] hover:text-violet-700 cursor-pointer" aria-label="تبدیل به وظیفه" data-reminder-to-task><ListTodo className="w-4 h-4" /></button>
      )}
      {r.status !== 'done' && (
        <button type="button" onClick={() => setEdit(r)} className="p-2 text-[#8C6F66] hover:text-[#3A241F] cursor-pointer" aria-label="ویرایش"><Pencil className="w-4 h-4" /></button>
      )}
      <button type="button" onClick={() => remove(r)} className="p-2 text-[#8C6F66] hover:text-rose-700 cursor-pointer" aria-label="حذف"><Trash2 className="w-4 h-4" /></button>
    </div>
  );

  return (
    <div className="p-4 sm:p-6 space-y-4" dir="rtl">
      <div className="flex items-center gap-3">
        <div>
          <h3 className="text-sm font-black text-[#3A241F]">یادآورهای من</h3>
          <p className="text-[11px] font-bold text-[#8C6F66]">در زمان تعیین‌شده، یک پنجرهٔ بزرگ وسط صفحه به شما یادآوری می‌کند. فقط خودتان آن‌ها را می‌بینید.</p>
        </div>
        <button type="button" onClick={() => setEdit({})} className="mr-auto flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl bg-gradient-to-l from-[#7C3AED] to-[#BE123C] text-white text-xs font-black shadow-md cursor-pointer">
          <Plus className="w-4 h-4" /> یادآور تازه
        </button>
      </div>
      {!list ? (
        <div className="p-8 text-center text-xs font-bold text-[#8C6F66]">در حال دریافت…</div>
      ) : active.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-[#EBDBCE] p-10 text-center text-xs font-bold text-[#8C6F66]">یادآوری ثبت نشده است. با «یادآور تازه» شروع کنید.</div>
      ) : (
        <div className="bg-white rounded-2xl border border-[#EBDBCE] divide-y divide-[#F3E8DF] overflow-hidden">{active.map(row)}</div>
      )}
      {done.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowDone((v) => !v)} className="text-[11px] font-black text-[#8C6F66] underline cursor-pointer">
            {showDone ? 'پنهان‌کردن' : 'نمایش'} انجام‌شده‌های دو هفتهٔ اخیر ({toPersianDigits(done.length)})
          </button>
          {showDone && <div className="mt-2 bg-white rounded-2xl border border-[#EBDBCE] divide-y divide-[#F3E8DF] overflow-hidden">{done.map(row)}</div>}
        </div>
      )}
      <DeadlinesSection onChanged={reload} />
      {toTask && <ToTaskDialog r={toTask} onClose={() => setToTask(null)} onDone={() => { setToTask(null); reload(); }} />}
      {edit && <ReminderForm r={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
};
