import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FilePlus2, Paperclip, Pencil, Search, Share2, X } from 'lucide-react';
import { api, getToken, IncomingLetter } from '../../lib/api';
import { PersonPickerMulti, staffItems } from '../common/PersonPicker';
import { JalaliDateField } from '../tasks/TasksView';
import { useAppContext } from '../../context/AppContext';
import { formatTaskDate, todayIso, jalaliPartsToIso } from '../../lib/taskDates';
import { canSub } from '../../lib/permissions';
import { toPersianDigits } from '../../lib/jalali';
import { saveFile } from '../../lib/letterExport';
import { Trash2 } from 'lucide-react';
import { askConfirm } from '../../lib/confirmDialog';
import { prepareScan, sizeText, PreparedScan } from '../../lib/scanPrep';
import { ScanThumb, ScanViewer } from './ScanViewer';
import { ArchiveButton } from './ArchiveView';

const field = 'w-full px-3.5 py-2.5 bg-white border border-[#E8D6C8] rounded-xl text-xs font-semibold text-[#3A241F] focus:ring-2 focus:ring-[#D34A32]/20 focus:border-[#D34A32] focus:outline-none';
const norm = (s: string) => s.replace(/[ي]/g, 'ی').replace(/[ك]/g, 'ک').toLowerCase();

/** Incoming letters («نامه‌های وارده»): the register of official letters that come from outside the company. */
type Sort = 'recv-desc' | 'recv-asc' | 'num' | 'sender' | 'subject';
const SORTS: [Sort, string][] = [['recv-desc', 'جدیدترین (تاریخ رسیدن)'], ['recv-asc', 'قدیمی‌ترین'], ['num', 'شمارهٔ ورود'], ['sender', 'نام فرستنده'], ['subject', 'موضوع']];
const NONE = '\u0000none';

export const IncomingLettersView: React.FC<{ onCount?: (pending: number) => void; onCirculate?: () => void }> = ({ onCount, onCirculate }) => {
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
  const countMap = useMemo(() => { const m: Record<string, number> = {}; letters.forEach((l) => { if (l.category) m[l.category] = (m[l.category] || 0) + 1; }); return m; }, [letters]);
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
  const [catDlg, setCatDlg] = useState<{ kind: 'rename' | 'delete'; name: string } | null>(null);
  const chip = (id: string, label: string, n: number) => (
    <span key={id} className={`inline-flex items-center rounded-xl border text-[11px] font-black ${cat === id ? 'bg-[#6E1B1B] text-white border-[#6E1B1B]' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`}>
      <button type="button" onClick={() => setCat(id)} className="px-3 py-1.5 cursor-pointer" data-in-cat={id}>{label} <span className="opacity-70">({toPersianDigits(n)})</span></button>
      {registrar && id && id !== NONE && <button type="button" onClick={() => setCatDlg({ kind: 'rename', name: id })} className="px-1 py-1.5 opacity-70 hover:opacity-100 cursor-pointer" title="ویرایش نام دسته" aria-label="ویرایش نام دسته"><Pencil className="w-3 h-3" /></button>}
      {canDelete && id && id !== NONE && <button type="button" onClick={() => setCatDlg({ kind: 'delete', name: id })} className="pl-2 pr-0.5 py-1.5 opacity-70 hover:opacity-100 cursor-pointer" title="پاک کردن دسته (فقط مدیر ارشد)" aria-label="پاک کردن دسته"><X className="w-3 h-3" /></button>}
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
      <div className="rounded-2xl border border-[#EBDBCE] bg-[#FDFAF7] p-3 sm:p-4 space-y-3" data-in-filters>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px] font-black text-[#6B4F47]">
          <label className="space-y-1 block"><span>مرتب‌سازی</span><select className={`${field} !py-2`} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>{SORTS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
          <label className="space-y-1 block"><span>وضعیت ارجاع</span><select className={`${field} !py-2`} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}><option value="">همه</option><option value="none">ارجاع نشده</option><option value="pending">منتظر اقدام</option><option value="done">اقدام شده</option></select></label>
          <div className="space-y-1 min-w-0"><span className="block">رسیده از تاریخ</span><JalaliDateField value={from} onChange={setFrom} /></div>
          <div className="space-y-1 min-w-0"><span className="block">تا تاریخ</span><JalaliDateField value={to} onChange={setTo} /></div>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] font-black text-[#6B4F47]">
          <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={scanOnly} onChange={(e) => setScanOnly(e.target.checked)} />فقط دارای فایل</label>
          {filtered && <button type="button" onClick={() => { setQ(''); setCat(''); setStatus(''); setScanOnly(false); setFrom(undefined); setTo(undefined); }} className="text-rose-700 cursor-pointer">پاک کردن فیلترها</button>}
        </div>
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
              {l.files && l.files.length > 0 && <ScanThumb id={l.id} fid={l.files[0].id} has={!!l.files[0].hasThumb} />}
              <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="font-black text-[13px] text-[#3A241F] [overflow-wrap:anywhere] min-w-0">{l.subject}</div>
                <span className="shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">{toPersianDigits(l.number)}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-[#6B4F47]">
                <span>از: {l.senderName}</span>
                {l.category && <span className="px-1.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200">{l.category}</span>}
                {l.receivedDate && <span>رسیده: {formatTaskDate(l.receivedDate)}</span>}
                {l.files && l.files.length > 0 && <span className="flex items-center gap-1"><Paperclip className="w-3 h-3" />{l.files.length > 1 ? `${toPersianDigits(l.files.length)} فایل` : 'اسکن'}</span>}
                {l.referrals.length > 0 && <span>ارجاع: {l.referrals.map((x) => x.toName).join('، ')}</span>}
                {mine && <span className={mine.status === 'DONE' ? 'text-emerald-700' : 'text-violet-700'}>{mine.status === 'DONE' ? 'اقدام شد' : 'منتظر اقدام شما'}</span>}
              </div>
              </div>
            </button>
          );
        })}
      </div>
      {catDlg?.kind === 'rename' && <RenameCat name={catDlg.name} onClose={() => setCatDlg(null)} onDone={(n) => { if (cat === catDlg.name) setCat(n); setCatDlg(null); load(); }} />}
      {catDlg?.kind === 'delete' && <DeleteCat name={catDlg.name} count={count(catDlg.name)} others={allCats.filter((c) => c !== catDlg.name)} onClose={() => setCatDlg(null)} onDone={() => { if (cat === catDlg.name) setCat(''); setCatDlg(null); load(); }} />}
      {adding && <AddDialog cats={allCats} counts={countMap} defaultCat={cat && cat !== NONE ? cat : ''} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} />}
      {open && <Detail l={open} onCirculate={onCirculate} registrar={registrar} canDelete={canDelete} cats={allCats} counts={countMap} meId={currentUser.id} staff={staffList.filter((u) => u.isActive !== false)} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
};

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-[80] bg-[#2a1511]/50 backdrop-blur-[2px] flex items-center justify-center p-3" onClick={onClose}>
    <div className="bg-[#FFFDFB] rounded-3xl shadow-2xl w-full max-w-xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto" dir="rtl" onClick={(e) => e.stopPropagation()}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 px-5 py-3.5 bg-gradient-to-l from-[#6E1B1B] to-[#8E2A22] text-white rounded-t-3xl">
        <h3 className="font-black text-sm truncate">{title}</h3>
        <button type="button" onClick={onClose} className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer shrink-0" aria-label="بستن"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-5 space-y-4">{children}</div>
    </div>
  </div>
);

const Card: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="rounded-2xl border border-[#EBDBCE] bg-[#FDFAF7] p-3.5 space-y-3">
    {title && <div className="text-[11px] font-black text-[#8C5A3C] tracking-wide">{title}</div>}
    {children}
  </section>
);

const L: React.FC<{ t: string; children: React.ReactNode }> = ({ t, children }) => <label className="block space-y-1"><span className="text-[11px] font-black text-[#6B4F47]">{t}</span>{children}</label>;

const RenameCat: React.FC<{ name: string; onClose: () => void; onDone: (n: string) => void }> = ({ name, onClose, onDone }) => {
  const [v, setV] = useState(name);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const go = async () => { setBusy(true); setErr(''); try { await api.inCatRename(name, v.trim()); onDone(v.trim()); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <Modal title="ویرایش نام دسته" onClose={onClose}>
      <Card>
        <L t={`نام تازه برای «${name}»`}><input autoFocus className={field} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && v.trim() && v.trim() !== name) go(); }} /></L>
        <p className="text-[11px] font-bold text-[#8C6F66] leading-5">نامهٔ همهٔ نامه‌های این دسته هم عوض می‌شود. اگر نامی را بنویسید که از قبل هست، دو دسته یکی می‌شوند.</p>
      </Card>
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
      <button type="button" disabled={busy || !v.trim() || v.trim() === name} onClick={go} className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">ذخیرهٔ نام</button>
    </Modal>
  );
};

/** Deleting a category: first it is decided where its letters go (another category, a new one, or none); only then the letters are moved and the category removed. */
const DeleteCat: React.FC<{ name: string; count: number; others: string[]; onClose: () => void; onDone: () => void }> = ({ name, count, others, onClose, onDone }) => {
  const [mode, setMode] = useState<'' | 'exist' | 'new' | 'none'>('');
  const [exist, setExist] = useState('');
  const [fresh, setFresh] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const dest = mode === 'exist' ? exist : mode === 'new' ? fresh.trim() : '';
  const ready = count === 0 || mode === 'none' || (mode !== '' && !!dest && dest !== name);
  const go = async () => {
    const where = count === 0 ? 'پاک شود.' : mode === 'none' ? `پاک شود و ${toPersianDigits(count)} نامهٔ آن «بدون دسته» شوند.` : `پاک شود و ${toPersianDigits(count)} نامهٔ آن به «${dest}» بروند.`;
    if (!(await askConfirm(`دستهٔ «${name}» ${where}`))) return;
    setBusy(true); setErr('');
    try { await api.inCatDel(name, count === 0 ? { none: true } : mode === 'none' ? { none: true } : { moveTo: dest }); onDone(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const opt = (m: typeof mode, t: string, body?: React.ReactNode) => (
    <label className={`block rounded-xl border p-3 cursor-pointer ${mode === m ? 'border-[#6E1B1B] bg-white' : 'border-[#EBDBCE] bg-white/60'}`}>
      <span className="flex items-center gap-2 text-xs font-black text-[#3A241F]"><input type="radio" name="in-del-dest" checked={mode === m} onChange={() => setMode(m)} />{t}</span>
      {mode === m && body && <span className="block mt-2">{body}</span>}
    </label>
  );
  return (
    <Modal title="پاک کردن دسته" onClose={onClose}>
      <Card>
        <div className="text-xs font-black text-[#3A241F] leading-6">{count > 0 ? <>دستهٔ «{name}» <b>{toPersianDigits(count)} نامه</b> دارد. قبل از پاک شدن، تکلیف این نامه‌ها را مشخص کنید؛ نامه‌ها اول منتقل می‌شوند و بعد دسته پاک می‌شود.</> : <>دستهٔ «{name}» نامه‌ای ندارد و می‌تواند پاک شود.</>}</div>
      </Card>
      {count > 0 && (
        <div className="space-y-2" data-in-del-opts>
          {others.length > 0 && opt('exist', 'بردن به یک دستهٔ دیگر', <select className={`${field} !py-2`} value={exist} onChange={(e) => setExist(e.target.value)}><option value="">یک دسته را انتخاب کنید…</option>{others.map((c) => <option key={c} value={c}>{c}</option>)}</select>)}
          {opt('new', 'ساختن دستهٔ تازه و بردن نامه‌ها به آن', <input autoFocus className={field} value={fresh} onChange={(e) => setFresh(e.target.value)} placeholder="نام دستهٔ تازه" />)}
          {opt('none', 'دسته‌بندی نمی‌خواهم (نامه‌ها «بدون دسته» شوند)')}
        </div>
      )}
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
      <div className="flex gap-2">
        <button type="button" disabled={busy || !ready} onClick={go} className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer"><Trash2 className="w-4 h-4" />{count > 0 ? 'منتقل کن و دسته را پاک کن' : 'پاک کردن دسته'}</button>
        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
      </div>
    </Modal>
  );
};

/** The category of a letter: a box that shows the chosen one; pressing it opens a table of all categories where exactly one can be chosen (or a new one made). */
const CategoryField: React.FC<{ value: string; cats: string[]; counts: Record<string, number>; onChange: (c: string) => void }> = ({ value, cats, counts, onChange }) => {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(value);
  const [fresh, setFresh] = useState('');
  const [q, setQ] = useState('');
  const list = useMemo(() => cats.filter((c) => norm(c).includes(norm(q.trim()))), [cats, q]);
  const openIt = () => { setPick(value); setFresh(''); setQ(''); setOpen(true); };
  const chosen = fresh.trim() || pick;
  return (
    <div className="space-y-1" data-in-catpick>
      <span className="text-[10px] font-black text-[#8C7468]">دسته (مثلاً نام شرکت یا سازمان فرستنده)</span>
      <div className="flex items-center gap-2">
        <button type="button" onClick={openIt} className="flex-1 px-2.5 py-1.5 bg-white border border-[#EFE2D7] rounded-lg text-[11px] font-semibold text-right cursor-pointer flex items-center justify-between gap-2">
          <span className={value ? 'text-[#3A241F]' : 'text-[#B9A59C]'}>{value || 'بدون دسته؛ برای انتخاب بزنید'}</span><span className="text-[10px] font-black text-[#8C5A3C] shrink-0">انتخاب ‹</span>
        </button>
        {value && <button type="button" onClick={() => onChange('')} className="text-[11px] font-black text-rose-700 cursor-pointer shrink-0">برداشتن</button>}
      </div>
      {open && (
        <div className="fixed inset-0 z-[130] bg-[#FFFDFB] flex flex-col" dir="rtl" data-in-catpage>
          <div className="flex items-center justify-between gap-2 px-5 py-3.5 bg-gradient-to-l from-[#6E1B1B] to-[#8E2A22] text-white shrink-0">
            <h3 className="font-black text-sm">انتخاب دسته (فقط یکی)</h3>
            <button type="button" onClick={() => setOpen(false)} className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer" aria-label="بستن"><X className="w-4 h-4" /></button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 max-w-3xl w-full mx-auto space-y-3">
            <div className="relative"><Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" /><input className={`${field} pr-10`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در دسته‌ها…" /></div>
            <div className="rounded-2xl border border-[#EBDBCE] overflow-hidden bg-white">
              <table className="w-full text-xs">
                <thead><tr className="bg-[#FAF5F1] text-[#6B4F47] font-black"><th className="w-12 py-2.5">انتخاب</th><th className="text-right py-2.5 px-3">نام دسته</th><th className="w-24 py-2.5">تعداد نامه</th></tr></thead>
                <tbody>
                  <tr onClick={() => { setPick(''); setFresh(''); }} className={`cursor-pointer border-t border-[#F1E6DC] ${!chosen ? 'bg-amber-50' : 'hover:bg-[#FDFAF7]'}`}><td className="text-center py-2.5"><input type="radio" readOnly checked={!chosen} /></td><td className="py-2.5 px-3 font-black text-[#8C6F66]">بدون دسته</td><td className="text-center">—</td></tr>
                  {list.map((c) => (
                    <tr key={c} onClick={() => { setPick(c); setFresh(''); }} className={`cursor-pointer border-t border-[#F1E6DC] ${!fresh.trim() && pick === c ? 'bg-amber-50' : 'hover:bg-[#FDFAF7]'}`} data-in-catrow>
                      <td className="text-center py-2.5"><input type="radio" readOnly checked={!fresh.trim() && pick === c} /></td><td className="py-2.5 px-3 font-black text-[#3A241F]">{c}</td><td className="text-center font-bold text-[#6B4F47]">{toPersianDigits(counts[c] || 0)}</td>
                    </tr>
                  ))}
                  {list.length === 0 && <tr><td colSpan={3} className="text-center py-6 font-bold text-[#8C6F66]">دسته‌ای پیدا نشد.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="rounded-2xl border border-dashed border-[#E3CDBB] bg-[#FFFAF5] p-3 space-y-1.5">
              <div className="text-[11px] font-black text-[#8C5A3C]">یا دستهٔ تازه بسازید (با نوشتن آن، انتخاب بالا کنار می‌رود)</div>
              <input className={field} value={fresh} onChange={(e) => setFresh(e.target.value)} placeholder="نام دستهٔ تازه" />
            </div>
          </div>
          <div className="shrink-0 border-t border-[#EBDBCE] p-3 sm:p-4 flex gap-2 max-w-3xl w-full mx-auto">
            <button type="button" onClick={() => { onChange(chosen); setOpen(false); }} className="flex-1 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer">تأیید: {chosen || 'بدون دسته'}</button>
            <button type="button" onClick={() => setOpen(false)} className="px-5 py-3 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
          </div>
        </div>
      )}
    </div>
  );
};

type Fields = { number: string; senderName: string; senderLetterNo: string; subject: string; summary: string; category: string; letterDate: string; receivedDate: string };

const LetterFields: React.FC<{ f: Fields; setF: React.Dispatch<React.SetStateAction<Fields>>; cats: string[]; counts: Record<string, number>; numberLabel: string }> = ({ f, setF, cats, counts, numberLabel }) => {
  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <>
      <Card title="مشخصات نامه">
      <L t={numberLabel}><input className={field} value={f.number} onChange={set('number')} /></L>
      <L t="فرستنده (شخص یا سازمان) *"><input className={field} value={f.senderName} onChange={set('senderName')} /></L>
      <L t="موضوع *"><input className={field} value={f.subject} onChange={set('subject')} /></L>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <L t="شمارهٔ نامه نزد فرستنده"><input className={field} value={f.senderLetterNo} onChange={set('senderLetterNo')} /></L>
        <L t="تاریخ نامه"><JalaliDateField value={f.letterDate || undefined} onChange={(v) => setF((p) => ({ ...p, letterDate: v || '' }))} /></L>
      </div>
      <L t="تاریخ رسیدن به شرکت"><JalaliDateField value={f.receivedDate || undefined} onChange={(v) => setF((p) => ({ ...p, receivedDate: v || '' }))} /></L>
      </Card>
      <div className="rounded-xl border border-[#EFE2D7] bg-[#FFFBF8] p-2.5 space-y-2" data-in-cattext>
      <CategoryField value={f.category} cats={cats} counts={counts} onChange={(c) => setF((p) => ({ ...p, category: c }))} />
      <textarea className="w-full px-2.5 py-1.5 bg-white border border-[#EFE2D7] rounded-lg text-[11px] font-semibold leading-5 text-[#3A241F] focus:outline-none focus:border-[#D34A32]" rows={3} placeholder="متن یا خلاصهٔ نامه (در جستجو هم می‌آید)" style={{ textAlign: 'justify' }} value={f.summary} onChange={set('summary')} />
      </div>
    </>
  );
};

/** Several scans at once: each is made light (WebP / lighter PDF) and gets its thumbnail, then they are sent one after the other. */
const FilePicker: React.FC<{ preps: PreparedScan[]; setPreps: React.Dispatch<React.SetStateAction<PreparedScan[]>>; setErr: (s: string) => void; busy: boolean; setBusyPrep: (b: boolean) => void; onFirst?: (pr: PreparedScan) => void }> = ({ preps, setPreps, setErr, busy, setBusyPrep, onFirst }) => {
  const pick = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2 rounded-2xl border-2 border-dashed border-[#E3CDBB] bg-[#FFFAF5] p-3">
      <input ref={pick} type="file" multiple accept="image/*,application/pdf" className="hidden" onChange={async (e) => {
        const list = Array.from(e.target.files || []); e.target.value = '';
        if (!list.length) return;
        setBusyPrep(true); setErr('');
        for (const fl of list) {
          try { const pr = await prepareScan(fl); setPreps((p) => [...p, pr]); if (preps.length === 0 && list[0] === fl) onFirst?.(pr); } catch { setErr(`فایل «${fl.name}» خوانده نشد (فقط PDF یا عکس).`); }
        }
        setBusyPrep(false);
      }} />
      <button type="button" disabled={busy} onClick={() => pick.current?.click()} className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white border border-[#EBDBCE] hover:border-[#C98B6A] text-xs font-black text-[#3A241F] cursor-pointer disabled:opacity-60"><Paperclip className="w-4 h-4" />{busy ? 'در حال آماده‌سازی و کم‌کردن حجم…' : preps.length ? 'گذاشتن فایل دیگر' : 'گذاشتن فایل اسکن (PDF یا عکس؛ چند فایل هم می‌شود)'}</button>
      {preps.map((pr, i) => (
        <div key={i} className="flex items-start gap-2 text-[11px] font-bold text-emerald-700">
          <span className="flex-1 min-w-0 [overflow-wrap:anywhere]"><span dir="ltr" className="text-[#3A241F]">{pr.name}</span> — {pr.note || sizeText(pr.scan.size)}</span>
          <button type="button" onClick={() => setPreps((p) => p.filter((_, j) => j !== i))} className="shrink-0 text-rose-600 cursor-pointer" aria-label="برداشتن"><X className="w-3.5 h-3.5" /></button>
        </div>
      ))}
    </div>
  );
};

/** sends the prepared scans of a letter; throws with a readable text on the first failure */
async function sendScans(id: string, preps: PreparedScan[]) {
  const put = (qs: string, body: Blob) => fetch(`/api/inletters/${encodeURIComponent(id)}/file?${qs}`, { method: 'PUT', headers: { Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/octet-stream' }, body });
  for (const pr of preps) {
    const res = await put(`name=${encodeURIComponent(pr.name)}&type=${encodeURIComponent(pr.type)}&orig=${pr.originalSize}`, pr.scan);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`فایل «${pr.name}» ذخیره نشد: ${j.error || res.status}`);
    if (pr.thumb && j.fid) await put(`kind=thumb&fid=${encodeURIComponent(j.fid)}`, pr.thumb).catch(() => {});
  }
}

const emptyFields = (cat: string): Fields => ({ number: '', senderName: '', senderLetterNo: '', subject: '', summary: '', category: cat, letterDate: '', receivedDate: todayIso() });

const AddDialog: React.FC<{ cats: string[]; counts: Record<string, number>; defaultCat: string; onClose: () => void; onDone: () => void }> = ({ cats, counts, defaultCat, onClose, onDone }) => {
  const [f, setF] = useState<Fields>(emptyFields(defaultCat));
  const [preps, setPreps] = useState<PreparedScan[]>([]);
  const [prepping, setPrepping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { currentUser } = useAppContext() as { currentUser: { role: string; hiddenSub?: string[] } };
  const canAi = canSub(currentUser as never, 'ai.incoming');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState('');
  // the AI reads the letter (the picture or text layer of the first scan, or the text typed in the box) and fills the fields
  const aiRead = async (pr?: PreparedScan) => {
    const src = pr || preps[0];
    const text = (src?.text || f.summary || '').trim();
    if (!src?.aiImage && !text) { setAiNote('اول اسکن نامه را بگذارید یا متن آن را در کادر متن بچسبانید.'); return; }
    setAiBusy(true); setAiNote('هوش مصنوعی در حال خواندن نامه…');
    try {
      const r = await api.inAiFill({ text: text || undefined, image: src?.aiImage, categories: cats });
      const m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(r.letterDate || '');
      setF((p) => ({
        ...p,
        senderName: r.senderName || p.senderName,
        subject: r.subject || p.subject,
        senderLetterNo: r.senderLetterNo ? toPersianDigits(r.senderLetterNo) : p.senderLetterNo,
        letterDate: m ? jalaliPartsToIso(+m[1], +m[2], +m[3]) : p.letterDate,
        summary: r.summary ? toPersianDigits(r.summary) : p.summary,
        category: r.category || p.category,
      }));
      setAiNote(r.urgent ? 'فیلدها پر شد. ⚠ نامه مهلت یا درخواست فوری دارد؛ پیش از ثبت بخوانید.' : 'فیلدها پر شد؛ پیش از ثبت یک بار بخوانید و اصلاح کنید.');
    } catch (e) { setAiNote((e as Error).message); }
    setAiBusy(false);
  };
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api.inCreate(f);
      try { await sendScans(r.id, preps); } catch (e) { throw new Error(`نامه ثبت شد (شمارهٔ ورود ${r.number}) ولی ${(e as Error).message} — از پنجرهٔ نامه دوباره بگذارید.`); }
      onDone();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Modal title="ثبت نامهٔ وارده" onClose={onClose}>
      {canAi && (
        <div className="rounded-2xl border border-violet-200 bg-violet-50/60 p-3 space-y-2" data-in-ai>
          <div className="text-[11px] font-black text-violet-800">هوش مصنوعی</div>
          <p className="text-[11px] font-bold text-[#6B4F47] leading-6 text-justify">اسکن نامه را بگذارید و دکمه را بزنید؛ هوش مصنوعی فقط با زدن این دکمه آن را می‌خواند و فرستنده، موضوع، شمارهٔ و تاریخ نامه، خلاصه و دسته را خودش پر می‌کند. اگر نامه فایل ندارد، متنش را در کادر «متن» بچسبانید و دکمه را بزنید.</p>
          <button type="button" disabled={aiBusy || prepping} onClick={() => aiRead()} className="w-full py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">{aiBusy ? 'در حال خواندن…' : 'با هوش مصنوعی بخوان و فیلدها را پر کن'}</button>
          {aiNote && <div className="text-[11px] font-bold text-violet-900 [overflow-wrap:anywhere]">{aiNote}</div>}
        </div>
      )}
      <FilePicker preps={preps} setPreps={setPreps} setErr={setErr} busy={prepping} setBusyPrep={setPrepping} />
      <LetterFields f={f} setF={setF} cats={cats} counts={counts} numberLabel="شمارهٔ ورود (اگر خالی بماند خودکار «و-۱، و-۲…» می‌شود)" />
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
      <button type="button" disabled={busy || prepping || !f.senderName.trim() || !f.subject.trim()} onClick={save} className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">{busy ? 'در حال ثبت…' : 'ثبت نامه'}</button>
    </Modal>
  );
};

const Detail: React.FC<{ l: IncomingLetter; onCirculate?: () => void; registrar: boolean; canDelete: boolean; cats: string[]; counts: Record<string, number>; meId: string; staff: { id: string; fullName: string; departmentName?: string }[]; onClose: () => void; onChanged: () => void }> = ({ l, onCirculate, registrar, canDelete, cats, counts, meId, staff, onClose, onChanged }) => {
  const [to, setTo] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [view, setView] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [ed, setEd] = useState<Fields>(emptyFields(''));
  const [preps, setPreps] = useState<PreparedScan[]>([]);
  const [prepping, setPrepping] = useState(false);
  const files = l.files || [];
  const mine = l.referrals.find((x) => x.toId === meId);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); setTo([]); setNote(''); onChanged(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  const startEdit = () => { setEd({ number: l.number, senderName: l.senderName, senderLetterNo: l.senderLetterNo || '', subject: l.subject, summary: l.summary || '', category: l.category || '', letterDate: l.letterDate || '', receivedDate: l.receivedDate || '' }); setEditing(true); };
  const download = async (fid: string, name?: string) => {
    try {
      const res = await fetch(`/api/inletters/${encodeURIComponent(l.id)}/file?fid=${encodeURIComponent(fid)}`, { headers: { Authorization: `Bearer ${getToken() || ''}` } });
      if (!res.ok) throw new Error('فایل روی سرور نیست.');
      await saveFile(await res.blob(), name || `${l.number}`, false);
    } catch (e) { setErr((e as Error).message); }
  };
  const row = (t: string, v?: string) => v ? <div className="flex gap-2 text-xs"><span className="font-black text-[#6B4F47] shrink-0">{t}:</span><span className="font-bold text-[#3A241F] [overflow-wrap:anywhere]">{v}</span></div> : null;
  const vf = view ? files.find((x) => x.id === view) : null;

  if (editing) {
    return (
      <Modal title={`ویرایش نامهٔ وارده ${toPersianDigits(l.number)}`} onClose={() => setEditing(false)}>
        <LetterFields f={ed} setF={setEd} cats={cats} counts={counts} numberLabel="شمارهٔ ورود" />
        {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
        <div className="flex gap-2">
          <button type="button" disabled={busy || !ed.senderName.trim() || !ed.subject.trim()} onClick={() => run(async () => { await api.inEdit(l.id, ed); setEditing(false); })} className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">ذخیرهٔ تغییرها</button>
          <button type="button" onClick={() => setEditing(false)} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={`نامهٔ وارده ${toPersianDigits(l.number)}`} onClose={onClose}>
      <div className="flex items-start justify-between gap-2">
        <div className="font-black text-sm text-[#3A241F] [overflow-wrap:anywhere]">{l.subject}</div>
        {registrar && <button type="button" onClick={startEdit} className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#EBDBCE] text-[11px] font-black text-[#3A241F] cursor-pointer" data-in-edit><Pencil className="w-3.5 h-3.5" />ویرایش</button>}
      </div>
      <Card>
      {row('فرستنده', l.senderName)}{row('شمارهٔ نامه نزد فرستنده', l.senderLetterNo && toPersianDigits(l.senderLetterNo))}
      {row('تاریخ نامه', l.letterDate && formatTaskDate(l.letterDate))}{row('رسیده در', l.receivedDate && formatTaskDate(l.receivedDate))}
      {row('ثبت‌کننده', l.registeredByName)}
      {registrar ? (
        <label className="flex items-center gap-2 text-xs"><span className="font-black text-[#6B4F47] shrink-0">دسته:</span>
          <select className={`${field} !py-1.5`} value={l.category || ''} disabled={busy} onChange={(e) => run(() => api.inSetCat(l.id, e.target.value))}><option value="">بدون دسته</option>{cats.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </label>
      ) : row('دسته', l.category)}
      </Card>
      {l.summary && <p className="text-xs font-semibold leading-6 text-justify text-[#5A3D35] bg-[#FAF5F1] rounded-xl p-3 whitespace-pre-wrap">{l.summary}</p>}
      <Card title={`فایل‌ها${files.length ? " (" + toPersianDigits(files.length) + ")" : ""}`}><div className="space-y-2" data-in-files>
        {files.length === 0 && <div className="text-[11px] font-bold text-[#8C6F66]">فایلی گذاشته نشده است.</div>}
        {files.map((x) => (
          <div key={x.id} className="flex items-center gap-3 rounded-2xl border border-[#EBDBCE] p-2.5" data-in-scan>
            <button type="button" onClick={() => setView(x.id)} className="cursor-pointer" aria-label="دیدن اسکن"><ScanThumb id={l.id} fid={x.id} has={!!x.hasThumb} /></button>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="text-[11px] font-bold text-[#6B4F47] truncate" dir="ltr">{x.name}{x.size ? ` · ${sizeText(x.size)}` : ''}</div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => setView(x.id)} className="px-3 py-1.5 rounded-lg bg-[#6E1B1B] text-white text-[11px] font-black cursor-pointer">دیدن</button>
                <button type="button" onClick={() => download(x.id, x.name)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#EBDBCE] text-[11px] font-black text-[#3A241F] cursor-pointer"><Download className="w-3.5 h-3.5" />دریافت</button>
                {canDelete && <button type="button" disabled={busy} onClick={async () => { if (await askConfirm('این فایل پاک شود؟')) run(() => api.inDelFile(l.id, x.id)); }} className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-[11px] font-black cursor-pointer disabled:opacity-50">پاک کردن</button>}
              </div>
            </div>
          </div>
        ))}
        {registrar && (
          <div className="space-y-2" data-in-addfiles>
            <FilePicker preps={preps} setPreps={setPreps} setErr={setErr} busy={prepping} setBusyPrep={setPrepping} />
            {preps.length > 0 && <button type="button" disabled={busy || prepping} onClick={() => run(async () => { await sendScans(l.id, preps); setPreps([]); })} className="w-full py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">{busy ? 'در حال ارسال…' : `افزودن ${toPersianDigits(preps.length)} فایل به نامه`}</button>}
          </div>
        )}
      </div></Card>
      {view && vf && <ScanViewer id={l.id} fid={vf.id} title={`${l.number} · ${l.subject}`} fileName={vf.name} type={vf.type} onClose={() => setView(null)} />}
      {onCirculate && (registrar || !!mine) && (
        <Card title="گردش در مکاتبات داخلی">
          <p className="text-[11px] font-bold text-[#6B4F47] leading-6">این نامه را در قالب نامهٔ داخلی سازمان و طبق چارت (مدیر واحد، مدیران بالاتر، مدیرعامل) به گردش بیندازید؛ هر ارجاع با پاراف، تاریخ ارسال و تاریخ مشاهده ثبت می‌شود.</p>
          <button type="button" onClick={() => { try { sessionStorage.setItem('hm_ic_prefill', JSON.stringify({ incomingId: l.id, subject: l.subject, body: `ارجاع نامهٔ وارده ${l.number}\nاز: ${l.senderName}${l.senderLetterNo ? `\nشمارهٔ نامه: ${l.senderLetterNo}` : ''}\n\n${l.summary || ''}`.trim() })); } catch { /* ignore */ } onClose(); onCirculate(); }} className="w-full py-2.5 rounded-xl bg-[#6E1B1B] hover:bg-[#8E2A22] text-white text-xs font-black cursor-pointer" data-in-circulate>به گردش درآوردن در مکاتبات داخلی</button>
          {(l.circulation || []).map((c) => <div key={c.icId} className="text-[11px] font-bold text-[#6B4F47] rounded-xl bg-white border border-[#EBDBCE] px-3 py-1.5">نامهٔ داخلی {toPersianDigits(c.number)} برای {c.toName} · {c.byName} · {new Date(c.at).toLocaleDateString('fa-IR')}</div>)}
        </Card>
      )}
      <Card title="ارجاع‌ها">
      <div className="space-y-1.5">
        {l.referrals.length === 0 && <div className="text-[11px] font-bold text-[#8C6F66]">هنوز به کسی ارجاع نشده است.</div>}
        {l.referrals.map((x) => (
          <div key={x.toId} className="text-[11px] font-bold rounded-xl border border-[#EBDBCE] p-2.5 space-y-0.5">
            <div className="flex items-center justify-between gap-2"><span className="text-[#3A241F]">{x.toName}</span><span className={x.status === 'DONE' ? 'text-emerald-700' : 'text-violet-700'}>{x.status === 'DONE' ? 'اقدام شد' : 'منتظر اقدام'}</span></div>
            {x.note && <div className="text-[#6B4F47]">دستور: {x.note}</div>}
            {x.doneNote && <div className="text-emerald-800">پاسخ: {x.doneNote}</div>}
          </div>
        ))}
      </div>
      </Card>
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
      {(registrar || !!mine) && <ArchiveButton kind="incoming" refId={l.id} className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl border border-[#EBDBCE] bg-white hover:border-[#C98B6A] text-xs font-black text-[#3A241F] cursor-pointer" />}
      {canDelete && (
        <button type="button" disabled={busy} onClick={async () => { if (await askConfirm(`نامهٔ وارده ${l.number} برای همیشه پاک شود؟ (فایل‌های آن هم پاک می‌شوند)`)) { await run(() => api.inDelete(l.id)); onClose(); } }} className="w-full py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-black cursor-pointer disabled:opacity-50" data-in-delete>پاک کردن نامه (فقط مدیر ارشد)</button>
      )}
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
    </Modal>
  );
};
