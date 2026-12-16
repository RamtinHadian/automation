import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FilePlus2, Paperclip, Search, Share2, X } from 'lucide-react';
import { api, getToken, IncomingLetter } from '../../lib/api';
import { PersonPickerMulti, staffItems } from '../common/PersonPicker';
import { JalaliDateField } from '../tasks/TasksView';
import { useAppContext } from '../../context/AppContext';
import { formatTaskDate, todayIso } from '../../lib/taskDates';
import { toPersianDigits } from '../../lib/jalali';
import { saveFile } from '../../lib/letterExport';
import { askConfirm } from '../../lib/confirmDialog';
import { prepareScan, sizeText, PreparedScan } from '../../lib/scanPrep';
import { ScanThumb, ScanViewer } from './ScanViewer';

const field = 'w-full px-3.5 py-2.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-semibold text-[#3A241F] focus:ring-2 focus:ring-[#D34A32]/20 focus:border-[#D34A32] focus:outline-none';
const norm = (s: string) => s.replace(/[ي]/g, 'ی').replace(/[ك]/g, 'ک').toLowerCase();

/** Incoming letters («نامه‌های وارده»): the register of official letters that come from outside the company. */
type Sort = 'recv-desc' | 'recv-asc' | 'num' | 'sender' | 'subject';
const SORTS: [Sort, string][] = [['recv-desc', 'جدیدترین (تاریخ رسیدن)'], ['recv-asc', 'قدیمی‌ترین'], ['num', 'شمارهٔ ورود'], ['sender', 'نام فرستنده'], ['subject', 'موضوع']];
const NONE = '\u0000none';

export const IncomingLettersView: React.FC<{ onCount?: (pending: number) => void }> = ({ onCount }) => {
  const { currentUser, staffList } = useAppContext() as { currentUser: { id: string }; staffList: { id: string; fullName: string; departmentName?: string; isActive?: boolean }[] };
  const [letters, setLetters] = useState<IncomingLetter[]>([]);
  const [cats, setCats] = useState<string[]>([]);
  const [registrar, setRegistrar] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState<Sort>('recv-desc');
  const [status, setStatus] = useState<'' | 'none' | 'pending' | 'done'>('');
  const [from, setFrom] = useState<string | undefined>();
  const [to, setTo] = useState<string | undefined>();
  const [scanOnly, setScanOnly] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(() => {
    api.inList().then((r) => {
      setLetters(r.letters);
      setRegistrar(r.registrar);
      setCats(r.categories || []);
      setCanDelete(!!r.canDelete);
      onCount?.(r.letters.filter((l) => l.referrals.some((x) => x.toId === currentUser.id && x.status === 'PENDING')).length);
    }).catch((e) => setErr(e.message || 'بارگیری نشد.'));
  }, [currentUser.id, onCount]);
  useEffect(load, [load]);

  const allCats = useMemo(() => Array.from(new Set([...cats, ...letters.map((l) => l.category || '').filter(Boolean)])).sort((a, b) => a.localeCompare(b, 'fa')), [cats, letters]);
  const count = (c: string) => letters.filter((l) => (c === NONE ? !l.category : l.category === c)).length;

  const shown = useMemo(() => {
    const w = norm(q).split(' ').filter(Boolean);
    const list = letters.filter((l) => {
      if (cat && (cat === NONE ? !!l.category : l.category !== cat)) return false;
      if (status === 'none' && l.referrals.length) return false;
      if (status === 'pending' && !l.referrals.some((x) => x.status === 'PENDING')) return false;
      if (status === 'done' && !(l.referrals.length && l.referrals.every((x) => x.status === 'DONE'))) return false;
      if (scanOnly && !l.hasFile) return false;
      const d = l.receivedDate || l.createdAt.slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      if (!w.length) return true;
      const h = norm([l.number, l.subject, l.senderName, l.senderLetterNo, l.summary, l.category, l.registeredByName, ...l.referrals.flatMap((x) => [x.toName, x.note, x.doneNote])].join(' '));
      return w.every((x) => h.includes(x));
    });
    const day = (l: IncomingLetter) => (l.receivedDate || l.createdAt.slice(0, 10)) + l.createdAt;
    const cmp: Record<Sort, (a: IncomingLetter, b: IncomingLetter) => number> = {
      'recv-desc': (a, b) => day(b).localeCompare(day(a)),
      'recv-asc': (a, b) => day(a).localeCompare(day(b)),
      num: (a, b) => a.number.localeCompare(b.number, 'fa', { numeric: true }),
      sender: (a, b) => a.senderName.localeCompare(b.senderName, 'fa'),
      subject: (a, b) => a.subject.localeCompare(b.subject, 'fa'),
    };
    return [...list].sort(cmp[sort]);
  }, [q, letters, cat, status, scanOnly, from, to, sort]);
  const open = letters.find((l) => l.id === openId) || null;
  const filtered = !!(q || cat || status || scanOnly || from || to);

  const addCat = async () => {
    const n = window.prompt('نام دستهٔ تازه (مثلاً نام یک شرکت یا سازمان):')?.trim();
    if (!n) return;
    try { await api.inCatAdd(n); load(); setCat(n); } catch (e) { setErr((e as Error).message); }
  };
  const delCat = async (c: string) => {
    if (!(await askConfirm(`دستهٔ «${c}» پاک شود؟ نامه‌های آن پاک نمی‌شوند و «بدون دسته» می‌شوند.`))) return;
    try { await api.inCatDel(c); if (cat === c) setCat(''); load(); } catch (e) { setErr((e as Error).message); }
  };
  const chip = (id: string, label: string, n: number) => (
    <span key={id} className={`inline-flex items-center rounded-xl border text-[11px] font-black ${cat === id ? 'bg-[#6E1B1B] text-white border-[#6E1B1B]' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`}>
      <button type="button" onClick={() => setCat(id)} className="px-3 py-1.5 cursor-pointer" data-in-cat={id}>{label} <span className="opacity-70">({toPersianDigits(n)})</span></button>
      {canDelete && id && id !== NONE && <button type="button" onClick={() => delCat(id)} className="pl-2 pr-0.5 py-1.5 opacity-70 hover:opacity-100 cursor-pointer" title="پاک کردن دسته (فقط مدیر ارشد)" aria-label="پاک کردن دسته"><X className="w-3 h-3" /></button>}
    </span>
  );

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-4" dir="rtl" data-incoming-letters>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[12rem]">
          <Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در موضوع، متن نامه، شمارهٔ ورود، شمارهٔ نامه، نام فرستنده، دسته و ارجاع‌ها…" className={`${field} pr-10`} aria-label="جستجوی نامهٔ وارده" />
        </div>
        {registrar && (
          <button type="button" onClick={() => setAdding(true)} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer" data-in-new>
            <FilePlus2 className="w-4 h-4" /><span className="max-sm:sr-only">ثبت نامهٔ وارده</span>
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" data-in-cats>
        {chip('', 'همهٔ نامه‌ها', letters.length)}
        {allCats.map((c) => chip(c, c, count(c)))}
        {letters.some((l) => !l.category) && allCats.length > 0 && chip(NONE, 'بدون دسته', count(NONE))}
        {registrar && <button type="button" onClick={addCat} className="px-3 py-1.5 rounded-xl border border-dashed border-[#C98B6A] text-[11px] font-black text-[#8C5A3C] cursor-pointer" data-in-cat-add>+ دستهٔ تازه</button>}
      </div>
      <div className="flex flex-wrap items-end gap-2 text-[11px] font-black text-[#6B4F47]" data-in-filters>
        <label className="space-y-1 block"><span>مرتب‌سازی</span><select className={`${field} !py-2`} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>{SORTS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label className="space-y-1 block"><span>وضعیت ارجاع</span><select className={`${field} !py-2`} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}><option value="">همه</option><option value="none">ارجاع نشده</option><option value="pending">منتظر اقدام</option><option value="done">اقدام شده</option></select></label>
        <div className="space-y-1"><span className="block">رسیده از</span><div className="min-w-[15rem]"><JalaliDateField value={from} onChange={setFrom} /></div></div>
        <div className="space-y-1"><span className="block">تا</span><div className="min-w-[15rem]"><JalaliDateField value={to} onChange={setTo} /></div></div>
        <label className="flex items-center gap-1.5 pb-2.5 cursor-pointer"><input type="checkbox" checked={scanOnly} onChange={(e) => setScanOnly(e.target.checked)} />فقط دارای اسکن</label>
        {filtered && <button type="button" onClick={() => { setQ(''); setCat(''); setStatus(''); setScanOnly(false); setFrom(undefined); setTo(undefined); }} className="pb-2.5 text-rose-700 cursor-pointer">پاک کردن فیلترها</button>}
      </div>
      {err && <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{err}</div>}
      {!registrar && <p className="text-[11px] font-bold text-[#8C6F66]">اینجا فقط نامه‌های واردهٔ ارجاع‌شده به شما دیده می‌شود.</p>}
      <div className="text-[11px] font-black text-[#6E1B1B]" data-in-count>{toPersianDigits(shown.length)} نامه{filtered ? ` از ${toPersianDigits(letters.length)}` : ''}</div>
      <div className="grid gap-2.5">
        {shown.length === 0 && <div className="text-center text-xs font-bold text-[#8C6F66] py-10">{letters.length ? 'نامه‌ای با این مشخصات پیدا نشد.' : 'هنوز نامهٔ واردهٔ ثبت‌شده‌ای نیست.'}</div>}
        {shown.map((l) => {
          const mine = l.referrals.find((x) => x.toId === currentUser.id);
          return (
            <button key={l.id} type="button" onClick={() => setOpenId(l.id)} className="text-right bg-white border border-[#EBDBCE] rounded-2xl p-3 hover:shadow-md transition-all cursor-pointer min-w-0 flex items-start gap-3" data-in-card>
              {l.hasFile && <ScanThumb id={l.id} has={!!l.hasThumb} />}
              <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="font-black text-[13px] text-[#3A241F] [overflow-wrap:anywhere] min-w-0">{l.subject}</div>
                <span className="shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">{toPersianDigits(l.number)}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-[#6B4F47]">
                <span>از: {l.senderName}</span>
                {l.category && <span className="px-1.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200">{l.category}</span>}
                {l.receivedDate && <span>رسیده: {formatTaskDate(l.receivedDate)}</span>}
                {l.hasFile && <span className="flex items-center gap-1"><Paperclip className="w-3 h-3" />اسکن</span>}
                {l.referrals.length > 0 && <span>ارجاع: {l.referrals.map((x) => x.toName).join('، ')}</span>}
                {mine && <span className={mine.status === 'DONE' ? 'text-emerald-700' : 'text-violet-700'}>{mine.status === 'DONE' ? 'اقدام شد' : 'منتظر اقدام شما'}</span>}
              </div>
              </div>
            </button>
          );
        })}
      </div>
      {adding && <AddDialog cats={allCats} defaultCat={cat && cat !== NONE ? cat : ''} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
      {open && <Detail l={open} registrar={registrar} canDelete={canDelete} cats={allCats} meId={currentUser.id} staff={staffList.filter((u) => u.isActive !== false)} onClose={() => setOpenId(null)} onChanged={load} />}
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

const AddDialog: React.FC<{ cats: string[]; defaultCat: string; onClose: () => void; onDone: () => void }> = ({ cats, defaultCat, onClose, onDone }) => {
  const [f, setF] = useState({ number: '', senderName: '', senderLetterNo: '', subject: '', summary: '', category: defaultCat, letterDate: '', receivedDate: todayIso() });
  const [prep, setPrep] = useState<PreparedScan | null>(null);
  const [prepping, setPrepping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pick = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api.inCreate(f);
      if (prep) {
        const put = (qs: string, body: Blob) => fetch(`/api/inletters/${encodeURIComponent(r.id)}/file?${qs}`, { method: 'PUT', headers: { Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/octet-stream' }, body });
        const res = await put(`name=${encodeURIComponent(prep.name)}&type=${encodeURIComponent(prep.type)}&orig=${prep.originalSize}`, prep.scan);
        if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error('نامه ثبت شد (شمارهٔ ورود ' + r.number + ') ولی اسکن ذخیره نشد: ' + (j.error || res.status)); }
        if (prep.thumb) await put('kind=thumb', prep.thumb).catch(() => {});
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
      <L t="دسته (مثلاً نام شرکت یا سازمان فرستنده؛ برای دستهٔ تازه بنویسید)"><input className={field} list="in-cats" value={f.category} onChange={set('category')} /><datalist id="in-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist></L>
      <L t="متن یا خلاصهٔ نامه (در جستجو هم می‌آید)"><textarea className={field} rows={5} value={f.summary} onChange={set('summary')} /></L>
      <div>
        <input ref={pick} type="file" accept="image/*,application/pdf" className="hidden" onChange={async (e) => {
          const fl = e.target.files?.[0]; e.target.value = '';
          if (!fl) return;
          setPrepping(true); setErr('');
          try { setPrep(await prepareScan(fl)); } catch { setErr('این فایل خوانده نشد؛ یک PDF یا عکس دیگر بگذارید.'); setPrep(null); }
          setPrepping(false);
        }} />
        <button type="button" disabled={prepping} onClick={() => pick.current?.click()} className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] text-xs font-black text-[#3A241F] cursor-pointer disabled:opacity-60"><Paperclip className="w-4 h-4" />{prepping ? 'در حال آماده‌سازی و کم‌کردن حجم…' : prep ? prep.name : 'گذاشتن فایل اسکن (PDF یا عکس)'}</button>
        {prep && <div className="mt-1.5 text-[11px] font-bold text-emerald-700">{prep.note || sizeText(prep.scan.size)}</div>}
      </div>
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
      <button type="button" disabled={busy || prepping || !f.senderName.trim() || !f.subject.trim()} onClick={save} className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">{busy ? 'در حال ثبت…' : 'ثبت نامه'}</button>
    </Modal>
  );
};

const Detail: React.FC<{ l: IncomingLetter; registrar: boolean; canDelete: boolean; cats: string[]; meId: string; staff: { id: string; fullName: string; departmentName?: string }[]; onClose: () => void; onChanged: () => void }> = ({ l, registrar, canDelete, cats, meId, staff, onClose, onChanged }) => {
  const [to, setTo] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [view, setView] = useState(false);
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
      {registrar ? (
        <label className="flex items-center gap-2 text-xs"><span className="font-black text-[#6B4F47] shrink-0">دسته:</span>
          <select className={`${field} !py-1.5`} value={l.category || ''} disabled={busy} onChange={(e) => run(() => api.inSetCat(l.id, e.target.value))}><option value="">بدون دسته</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </label>
      ) : row('دسته', l.category)}
      {l.summary && <p className="text-xs font-semibold leading-6 text-[#5A3D35] bg-[#FAF5F1] rounded-xl p-3 whitespace-pre-wrap">{l.summary}</p>}
      {l.hasFile && (
        <div className="flex items-center gap-3 rounded-2xl border border-[#EBDBCE] p-2.5" data-in-scan>
          <button type="button" onClick={() => setView(true)} className="cursor-pointer" aria-label="دیدن اسکن"><ScanThumb id={l.id} has={!!l.hasThumb} /></button>
          <div className="flex-1 min-w-0 space-y-1.5">
            <div className="text-[11px] font-bold text-[#6B4F47] truncate" dir="ltr">{l.fileName}{l.fileSize ? ` · ${sizeText(l.fileSize)}` : ''}</div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" onClick={() => setView(true)} className="px-3 py-1.5 rounded-lg bg-[#6E1B1B] text-white text-[11px] font-black cursor-pointer">دیدن اسکن</button>
              <button type="button" onClick={download} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#EBDBCE] text-[11px] font-black text-[#3A241F] cursor-pointer"><Download className="w-3.5 h-3.5" />دریافت</button>
            </div>
          </div>
        </div>
      )}
      {view && <ScanViewer id={l.id} title={`${l.number} · ${l.subject}`} fileName={l.fileName} type={l.fileType} onClose={() => setView(false)} />}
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
      {canDelete && (
        <button type="button" disabled={busy} onClick={async () => { if (await askConfirm(`نامهٔ وارده ${l.number} برای همیشه پاک شود؟ (اسکن آن هم پاک می‌شود)`)) { await run(() => api.inDelete(l.id)); onClose(); } }} className="w-full py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-black cursor-pointer disabled:opacity-50" data-in-delete>پاک کردن نامه (فقط مدیر ارشد)</button>
      )}
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
    </Modal>
  );
};
