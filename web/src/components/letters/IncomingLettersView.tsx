import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FilePlus2, Paperclip, Search, Share2, X } from 'lucide-react';
import { api, getToken, IncomingLetter } from '../../lib/api';
import { PersonPickerMulti, staffItems } from '../common/PersonPicker';
import { JalaliDateField } from '../tasks/TasksView';
import { useAppContext } from '../../context/AppContext';
import { formatTaskDate, todayIso } from '../../lib/taskDates';
import { toPersianDigits } from '../../lib/jalali';
import { saveFile } from '../../lib/letterExport';

const field = 'w-full px-3.5 py-2.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-semibold text-[#3A241F] focus:ring-2 focus:ring-[#D34A32]/20 focus:border-[#D34A32] focus:outline-none';
const norm = (s: string) => s.replace(/[ي]/g, 'ی').replace(/[ك]/g, 'ک').toLowerCase();

/** Incoming letters («نامه‌های وارده»): the register of official letters that come from outside the company. */
export const IncomingLettersView: React.FC<{ onCount?: (pending: number) => void }> = ({ onCount }) => {
  const { currentUser, staffList } = useAppContext() as { currentUser: { id: string }; staffList: { id: string; fullName: string; departmentName?: string; isActive?: boolean }[] };
  const [letters, setLetters] = useState<IncomingLetter[]>([]);
  const [registrar, setRegistrar] = useState(false);
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(() => {
    api.inList().then((r) => {
      setLetters(r.letters);
      setRegistrar(r.registrar);
      onCount?.(r.letters.filter((l) => l.referrals.some((x) => x.toId === currentUser.id && x.status === 'PENDING')).length);
    }).catch((e) => setErr(e.message || 'بارگیری نشد.'));
  }, [currentUser.id, onCount]);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    const w = norm(q).split(' ').filter(Boolean);
    if (!w.length) return letters;
    return letters.filter((l) => { const h = norm([l.number, l.subject, l.senderName, l.senderLetterNo, l.summary].join(' ')); return w.every((x) => h.includes(x)); });
  }, [q, letters]);
  const open = letters.find((l) => l.id === openId) || null;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-4" dir="rtl" data-incoming-letters>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[12rem]">
          <Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در شمارهٔ ورود، فرستنده، موضوع…" className={`${field} pr-10`} aria-label="جستجوی نامهٔ وارده" />
        </div>
        {registrar && (
          <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer" data-in-new>
            <FilePlus2 className="w-4 h-4" /><span className="max-sm:sr-only">ثبت نامهٔ وارده</span>
          </button>
        )}
      </div>
      {err && <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{err}</div>}
      {!registrar && <p className="text-[11px] font-bold text-[#8C6F66]">اینجا فقط نامه‌های واردهٔ ارجاع‌شده به شما دیده می‌شود.</p>}
      <div className="grid gap-2.5">
        {shown.length === 0 && <div className="text-center text-xs font-bold text-[#8C6F66] py-10">{letters.length ? 'نامه‌ای با این مشخصات پیدا نشد.' : 'هنوز نامهٔ واردهٔ ثبت‌شده‌ای نیست.'}</div>}
        {shown.map((l) => {
          const mine = l.referrals.find((x) => x.toId === currentUser.id);
          return (
            <button key={l.id} type="button" onClick={() => setOpenId(l.id)} className="text-right bg-white border border-[#EBDBCE] rounded-2xl p-3.5 hover:shadow-md transition-all cursor-pointer min-w-0" data-in-card>
              <div className="flex items-start justify-between gap-2">
                <div className="font-black text-[13px] text-[#3A241F] [overflow-wrap:anywhere] min-w-0">{l.subject}</div>
                <span className="shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">{toPersianDigits(l.number)}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-[#6B4F47]">
                <span>از: {l.senderName}</span>
                {l.receivedDate && <span>رسیده: {formatTaskDate(l.receivedDate)}</span>}
                {l.hasFile && <span className="flex items-center gap-1"><Paperclip className="w-3 h-3" />اسکن</span>}
                {l.referrals.length > 0 && <span>ارجاع: {l.referrals.map((x) => x.toName).join('، ')}</span>}
                {mine && <span className={mine.status === 'DONE' ? 'text-emerald-700' : 'text-violet-700'}>{mine.status === 'DONE' ? 'اقدام شد' : 'منتظر اقدام شما'}</span>}
              </div>
            </button>
          );
        })}
      </div>
      {adding && <AddDialog onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
      {open && <Detail l={open} registrar={registrar} meId={currentUser.id} staff={staffList.filter((u) => u.isActive !== false)} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
};

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-[80] bg-black/40 flex items-center justify-center p-3" onClick={onClose}>
    <div className="bg-white rounded-2xl w-full max-w-lg max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 space-y-3" dir="rtl" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between"><h3 className="font-black text-sm text-[#3A241F]">{title}</h3><button type="button" onClick={onClose} className="w-7 h-7 rounded-lg hover:bg-[#FAF5F1] flex items-center justify-center cursor-pointer" aria-label="بستن"><X className="w-4 h-4" /></button></div>
      {children}
    </div>
  </div>
);

const L: React.FC<{ t: string; children: React.ReactNode }> = ({ t, children }) => <label className="block space-y-1"><span className="text-[11px] font-black text-[#6B4F47]">{t}</span>{children}</label>;

const AddDialog: React.FC<{ onClose: () => void; onDone: () => void }> = ({ onClose, onDone }) => {
  const [f, setF] = useState({ number: '', senderName: '', senderLetterNo: '', subject: '', summary: '', letterDate: '', receivedDate: todayIso() });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pick = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api.inCreate(f);
      if (file) {
        const res = await fetch(`/api/inletters/${encodeURIComponent(r.id)}/file?name=${encodeURIComponent(file.name)}`, { method: 'PUT', headers: { Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/octet-stream' }, body: file });
        if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error('نامه ثبت شد (شمارهٔ ورود ' + r.number + ') ولی اسکن ذخیره نشد: ' + (j.error || res.status)); }
      }
      onDone();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Modal title="ثبت نامهٔ وارده" onClose={onClose}>
      <L t="شمارهٔ ورود (اگر خالی بماند خودکار «و-۱، و-۲…» می‌شود)"><input className={field} value={f.number} onChange={set('number')} /></L>
      <L t="فرستنده (شخص یا سازمان) *"><input className={field} value={f.senderName} onChange={set('senderName')} /></L>
      <L t="موضوع *"><input className={field} value={f.subject} onChange={set('subject')} /></L>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <L t="شمارهٔ نامه نزد فرستنده"><input className={field} value={f.senderLetterNo} onChange={set('senderLetterNo')} /></L>
        <L t="تاریخ نامه"><JalaliDateField value={f.letterDate || undefined} onChange={(v) => setF((p) => ({ ...p, letterDate: v || '' }))} /></L>
      </div>
      <L t="تاریخ رسیدن به شرکت"><JalaliDateField value={f.receivedDate || undefined} onChange={(v) => setF((p) => ({ ...p, receivedDate: v || '' }))} /></L>
      <L t="خلاصهٔ نامه"><textarea className={field} rows={3} value={f.summary} onChange={set('summary')} /></L>
      <div>
        <input ref={pick} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <button type="button" onClick={() => pick.current?.click()} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] text-xs font-black text-[#3A241F] cursor-pointer"><Paperclip className="w-4 h-4" />{file ? file.name : 'گذاشتن فایل اسکن (PDF یا عکس)'}</button>
      </div>
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
      <button type="button" disabled={busy || !f.senderName.trim() || !f.subject.trim()} onClick={save} className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">{busy ? 'در حال ثبت…' : 'ثبت نامه'}</button>
    </Modal>
  );
};

const Detail: React.FC<{ l: IncomingLetter; registrar: boolean; meId: string; staff: { id: string; fullName: string; departmentName?: string }[]; onClose: () => void; onChanged: () => void }> = ({ l, registrar, meId, staff, onClose, onChanged }) => {
  const [to, setTo] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const mine = l.referrals.find((x) => x.toId === meId);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); setTo([]); setNote(''); onChanged(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  const download = async () => {
    try {
      const res = await fetch(`/api/inletters/${encodeURIComponent(l.id)}/file`, { headers: { Authorization: `Bearer ${getToken() || ''}` } });
      if (!res.ok) throw new Error('فایل روی سرور نیست.');
      await saveFile(await res.blob(), l.fileName || `${l.number}.pdf`, false);
    } catch (e) { setErr((e as Error).message); }
  };
  const row = (t: string, v?: string) => v ? <div className="flex gap-2 text-xs"><span className="font-black text-[#6B4F47] shrink-0">{t}:</span><span className="font-bold text-[#3A241F] [overflow-wrap:anywhere]">{v}</span></div> : null;
  return (
    <Modal title={`نامهٔ وارده ${toPersianDigits(l.number)}`} onClose={onClose}>
      <div className="font-black text-sm text-[#3A241F] [overflow-wrap:anywhere]">{l.subject}</div>
      {row('فرستنده', l.senderName)}{row('شمارهٔ نامه نزد فرستنده', l.senderLetterNo && toPersianDigits(l.senderLetterNo))}
      {row('تاریخ نامه', l.letterDate && formatTaskDate(l.letterDate))}{row('رسیده در', l.receivedDate && formatTaskDate(l.receivedDate))}
      {row('ثبت‌کننده', l.registeredByName)}
      {l.summary && <p className="text-xs font-semibold leading-6 text-[#5A3D35] bg-[#FAF5F1] rounded-xl p-3 whitespace-pre-wrap">{l.summary}</p>}
      {l.hasFile && <button type="button" onClick={download} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] text-xs font-black text-[#3A241F] cursor-pointer"><Download className="w-4 h-4" />دریافت اسکن{l.fileName ? ` (${l.fileName})` : ''}</button>}
      <div className="space-y-1.5">
        <div className="text-[11px] font-black text-[#6B4F47]">ارجاع‌ها</div>
        {l.referrals.length === 0 && <div className="text-[11px] font-bold text-[#8C6F66]">هنوز به کسی ارجاع نشده است.</div>}
        {l.referrals.map((x) => (
          <div key={x.toId} className="text-[11px] font-bold rounded-xl border border-[#EBDBCE] p-2.5 space-y-0.5">
            <div className="flex items-center justify-between gap-2"><span className="text-[#3A241F]">{x.toName}</span><span className={x.status === 'DONE' ? 'text-emerald-700' : 'text-violet-700'}>{x.status === 'DONE' ? 'اقدام شد' : 'منتظر اقدام'}</span></div>
            {x.note && <div className="text-[#6B4F47]">دستور: {x.note}</div>}
            {x.doneNote && <div className="text-emerald-800">پاسخ: {x.doneNote}</div>}
          </div>
        ))}
      </div>
      {mine && mine.status === 'PENDING' && (
        <div className="space-y-2 border-t border-[#EBDBCE] pt-3">
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="توضیح اقدام (اختیاری)" />
          <button type="button" disabled={busy} onClick={() => run(() => api.inActed(l.id, { note }))} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer"><CheckCircle2 className="w-4 h-4" />اقدام شد</button>
        </div>
      )}
      {registrar && (
        <div className="space-y-2 border-t border-[#EBDBCE] pt-3">
          <PersonPickerMulti title="ارجاع به…" items={staffItems(staff.filter((u) => !l.referrals.some((x) => x.toId === u.id)))} values={to} onChange={setTo} placeholder="یک یا چند همکار را انتخاب کنید…" />
          <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="دستور یا توضیح برای ارجاع (اختیاری)" />
          <button type="button" disabled={busy || to.length === 0} onClick={() => run(() => api.inRefer(l.id, { toIds: to, note }))} className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer"><Share2 className="w-4 h-4" />ارجاع به {toPersianDigits(to.length)} نفر</button>
        </div>
      )}
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
    </Modal>
  );
};
