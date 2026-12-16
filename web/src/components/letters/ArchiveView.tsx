import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, ChevronDown, ChevronLeft, Folder, FolderOpen, FolderPlus, Pencil, Search, Trash2, X } from 'lucide-react';
import { api, ArchiveFolder, ArchiveItem } from '../../lib/api';
import { askConfirm } from '../../lib/confirmDialog';
import { toPersianDigits } from '../../lib/jalali';
import { formatTaskDate } from '../../lib/taskDates';

const field = 'w-full px-3.5 py-2.5 bg-white border border-[#E8D6C8] rounded-xl text-xs font-semibold text-[#3A241F] focus:ring-2 focus:ring-[#D34A32]/20 focus:border-[#D34A32] focus:outline-none';
const KIND: Record<ArchiveItem['kind'], { t: string; c: string }> = {
  incoming: { t: 'وارده', c: 'bg-amber-50 text-amber-800 border-amber-200' },
  internal: { t: 'داخلی', c: 'bg-violet-50 text-violet-700 border-violet-200' },
  official: { t: 'رسمی', c: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
};
const norm = (s: string) => s.replace(/ي/g, 'ی').replace(/ك/g, 'ک').toLowerCase();

const Shell: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-[110] bg-[#2a1511]/50 backdrop-blur-[2px] flex items-center justify-center p-3" onClick={onClose}>
    <div className="bg-[#FFFDFB] rounded-3xl shadow-2xl w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto" dir="rtl" onClick={(e) => e.stopPropagation()}>
      <div className="sticky top-0 flex items-center justify-between gap-2 px-5 py-3.5 bg-gradient-to-l from-[#6E1B1B] to-[#8E2A22] text-white rounded-t-3xl">
        <h3 className="font-black text-sm truncate">{title}</h3>
        <button type="button" onClick={onClose} className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer shrink-0" aria-label="بستن"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-5 space-y-3">{children}</div>
    </div>
  </div>
);

/** the folders in tree order with their full path («بایگانی نامه‌ها ‹ شرکت آلفا ‹ ۱۴۰۵») and depth */
const flatten = (folders: ArchiveFolder[]) => {
  const out: { f: ArchiveFolder; path: string; depth: number }[] = [];
  const walk = (parent: string, prefix: string, depth: number) => {
    folders.filter((f) => f.parentId === parent).sort((a, b) => a.name.localeCompare(b.name, 'fa')).forEach((f) => {
      const path = prefix ? `${prefix} ‹ ${f.name}` : f.name;
      out.push({ f, path, depth });
      walk(f.id, path, depth + 1);
    });
  };
  walk('', '', 0);
  return out;
};

/** «بایگانی» button of a letter: opens the window that files it in a folder (a new folder can be made right there). */
export const ArchiveButton: React.FC<{ kind: ArchiveItem['kind']; refId: string; className?: string }> = ({ kind, refId, className }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className || 'flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-white border border-[#EBDBCE] text-[#3A241F] cursor-pointer'} data-archive-open><Archive className="w-3.5 h-3.5" />بایگانی در پوشه</button>
      {open && <FileDialog kind={kind} refId={refId} onClose={() => setOpen(false)} />}
    </>
  );
};

const FileDialog: React.FC<{ kind: ArchiveItem['kind']; refId: string; onClose: () => void }> = ({ kind, refId, onClose }) => {
  const [folders, setFolders] = useState<ArchiveFolder[]>([]);
  const [keeper, setKeeper] = useState(false);
  const [mine, setMine] = useState<ArchiveItem | null>(null);
  const [folderId, setFolderId] = useState('');
  const [fresh, setFresh] = useState('');
  const [freshParent, setFreshParent] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => { api.arList().then((r) => { setFolders(r.folders); setKeeper(r.keeper); const it = r.items.find((x) => x.kind === kind && x.refId === refId); if (it) { setMine(it); setFolderId(it.folderId); } }).catch(() => {}); }, [kind, refId]);
  const flat = useMemo(() => flatten(folders), [folders]);
  const save = async () => {
    setBusy(true); setErr('');
    try {
      let target = folderId;
      if (fresh.trim()) target = (await api.arFolderAdd(fresh.trim(), freshParent)).id;
      await api.arItemAdd({ kind, refId, folderId: target, note });
      setDone(true);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <Shell title="بایگانی نامه" onClose={onClose}>
      {done ? <div className="text-xs font-black text-emerald-700 py-4 text-center">نامه در بایگانی ثبت شد.</div> : (
        <>
          {mine && <div className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">این نامه قبلاً بایگانی شده است؛ ثبت دوباره آن را به پوشهٔ تازه می‌برد.</div>}
          <label className="block space-y-1"><span className="text-[11px] font-black text-[#6B4F47]">پوشه</span>
            <select className={field} value={folderId} disabled={!!fresh.trim()} onChange={(e) => setFolderId(e.target.value)}>
              <option value="">بدون پوشه (فقط بایگانی)</option>
              {flat.map(({ f, path }) => <option key={f.id} value={f.id}>{path}</option>)}
            </select>
          </label>
          {keeper && (
            <div className="rounded-2xl border border-dashed border-[#E3CDBB] bg-[#FFFAF5] p-3 space-y-2">
              <div className="text-[11px] font-black text-[#8C5A3C]">یا پوشهٔ تازه بسازید</div>
              <input className={field} value={fresh} onChange={(e) => setFresh(e.target.value)} placeholder="نام پوشه یا زیرپوشه" />
              {fresh.trim() && <select className={field} value={freshParent} onChange={(e) => setFreshParent(e.target.value)}><option value="">در ریشه (دستهٔ اصلی)</option>{flat.filter((x) => x.depth < 2).map(({ f, path }) => <option key={f.id} value={f.id}>زیر «{path}»</option>)}</select>}
            </div>
          )}
          <label className="block space-y-1"><span className="text-[11px] font-black text-[#6B4F47]">یادداشت (اختیاری)</span><input className={field} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
          {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
          <button type="button" disabled={busy} onClick={save} className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">{busy ? 'در حال ثبت…' : 'بایگانی کن'}</button>
        </>
      )}
    </Shell>
  );
};

/** The archive tab: the folder tree on one side, the filed letters (newest first, searchable) on the other. */
export const ArchiveView: React.FC = () => {
  const [folders, setFolders] = useState<ArchiveFolder[]>([]);
  const [items, setItems] = useState<ArchiveItem[]>([]);
  const [keeper, setKeeper] = useState(false);
  const [canDelete, setCanDelete] = useState(false);
  const [sel, setSel] = useState<string>('*'); // '*' all, '' unfiled, else a folder id
  const [openSet, setOpenSet] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [kindF, setKindF] = useState<'' | ArchiveItem['kind']>('');
  const [err, setErr] = useState('');
  const [dlg, setDlg] = useState<null | { t: 'add'; parent: string } | { t: 'rename'; f: ArchiveFolder } | { t: 'del'; f: ArchiveFolder }>(null);
  const load = useCallback(() => { api.arList().then((r) => { setFolders(r.folders); setItems(r.items); setKeeper(r.keeper); setCanDelete(r.canDelete); }).catch((e) => setErr(e.message)); }, []);
  useEffect(load, [load]);

  const flat = useMemo(() => flatten(folders), [folders]);
  const pathOf = useMemo(() => { const m = new Map<string, string>(); flat.forEach((x) => m.set(x.f.id, x.path)); return m; }, [flat]);
  const kidsOf = (id: string) => folders.filter((f) => f.parentId === id);
  const descendants = useCallback((id: string): string[] => [id, ...kidsOf(id).flatMap((k) => descendants(k.id))], [folders]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = (id: string) => { const ids = new Set(descendants(id)); return items.filter((i) => ids.has(i.folderId)).length; };

  const shown = useMemo(() => {
    const ids = sel === '*' || sel === '' ? null : new Set(descendants(sel));
    const w = norm(q).split(' ').filter(Boolean);
    return items.filter((i) => {
      if (sel === '' && i.folderId) return false;
      if (ids && !ids.has(i.folderId)) return false;
      if (kindF && i.kind !== kindF) return false;
      if (!w.length) return true;
      const h = norm([i.number, i.subject, i.party, i.note, pathOf.get(i.folderId)].join(' '));
      return w.every((x) => h.includes(x));
    }).sort((a, b) => b.at.localeCompare(a.at));
  }, [items, sel, q, kindF, descendants, pathOf]);

  const node = (f: ArchiveFolder, depth: number): React.ReactNode => {
    const kids = kidsOf(f.id).sort((a, b) => a.name.localeCompare(b.name, 'fa'));
    const open = openSet.has(f.id);
    return (
      <div key={f.id}>
        <div className={`group flex items-center gap-1 rounded-xl pr-1 pl-1.5 py-1 ${sel === f.id ? 'bg-[#6E1B1B] text-white' : 'hover:bg-[#FAF5F1] text-[#3A241F]'}`} style={{ marginRight: depth * 14 }}>
          <button type="button" onClick={() => setOpenSet((s) => { const n = new Set(s); if (n.has(f.id)) n.delete(f.id); else n.add(f.id); return n; })} className={`w-5 h-5 flex items-center justify-center shrink-0 ${kids.length ? '' : 'opacity-0 pointer-events-none'}`} aria-label="باز و بسته">{open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}</button>
          <button type="button" onClick={() => { setSel(f.id); setOpenSet((s) => new Set(s).add(f.id)); }} className="flex-1 min-w-0 flex items-center gap-1.5 text-right text-[12px] font-black cursor-pointer py-1" data-ar-folder={f.id}>
            {sel === f.id ? <FolderOpen className="w-4 h-4 shrink-0" /> : <Folder className="w-4 h-4 shrink-0 text-[#C98B6A]" />}<span className="truncate">{f.name}</span><span className="opacity-70 text-[10px]">({toPersianDigits(count(f.id))})</span>
          </button>
          {keeper && <span className="flex items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 max-sm:opacity-100">
            {depth < 2 && <button type="button" title="زیرپوشه" onClick={() => setDlg({ t: 'add', parent: f.id })} className="p-1 cursor-pointer"><FolderPlus className="w-3.5 h-3.5" /></button>}
            <button type="button" title="ویرایش نام" onClick={() => setDlg({ t: 'rename', f })} className="p-1 cursor-pointer"><Pencil className="w-3.5 h-3.5" /></button>
            {canDelete && <button type="button" title="پاک کردن (فقط مدیر ارشد)" onClick={() => setDlg({ t: 'del', f })} className="p-1 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>}
          </span>}
        </div>
        {open && kids.map((k) => node(k, depth + 1))}
      </div>
    );
  };

  const move = async (it: ArchiveItem, folderId: string) => { try { await api.arItemMove(it.id, folderId); load(); } catch (e) { setErr((e as Error).message); } };
  const remove = async (it: ArchiveItem) => { if (!(await askConfirm('این نامه از بایگانی بیرون بیاید؟ خود نامه سر جایش می‌ماند.'))) return; try { await api.arItemDel(it.id); load(); } catch (e) { setErr((e as Error).message); } };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-4" dir="rtl" data-archive>
      {err && <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{err}</div>}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <aside className="lg:col-span-4 rounded-2xl border border-[#EBDBCE] bg-[#FDFAF7] p-3 space-y-1 self-start">
          <div className="flex items-center justify-between px-1 pb-1.5"><span className="text-[11px] font-black text-[#8C5A3C]">دسته‌ها و زیردسته‌ها</span>{keeper && <button type="button" onClick={() => setDlg({ t: 'add', parent: '' })} className="flex items-center gap-1 text-[11px] font-black text-[#6E1B1B] cursor-pointer" data-ar-add><FolderPlus className="w-3.5 h-3.5" />دستهٔ تازه</button>}</div>
          <button type="button" onClick={() => setSel('*')} className={`w-full text-right rounded-xl px-2.5 py-2 text-[12px] font-black cursor-pointer ${sel === '*' ? 'bg-[#6E1B1B] text-white' : 'hover:bg-[#FAF5F1] text-[#3A241F]'}`}>همهٔ نامه‌های بایگانی‌شده <span className="opacity-70 text-[10px]">({toPersianDigits(items.length)})</span></button>
          {folders.filter((f) => !f.parentId).sort((a, b) => a.name.localeCompare(b.name, 'fa')).map((f) => node(f, 0))}
          {items.some((i) => !i.folderId) && <button type="button" onClick={() => setSel('')} className={`w-full text-right rounded-xl px-2.5 py-2 text-[12px] font-black cursor-pointer ${sel === '' ? 'bg-[#6E1B1B] text-white' : 'hover:bg-[#FAF5F1] text-[#3A241F]'}`}>بدون پوشه <span className="opacity-70 text-[10px]">({toPersianDigits(items.filter((i) => !i.folderId).length)})</span></button>}
          {folders.length === 0 && <div className="text-[11px] font-bold text-[#8C6F66] px-2 py-3 leading-6">{keeper ? 'هنوز دسته‌ای ساخته نشده؛ «دستهٔ تازه» را بزنید.' : 'هنوز دسته‌ای ساخته نشده است.'}</div>}
        </aside>
        <section className="lg:col-span-8 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[12rem]"><Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در شماره، موضوع، طرف نامه، یادداشت و نام پوشه…" className={`${field} pr-10`} aria-label="جستجو در بایگانی" /></div>
            <select className={`${field} !w-auto`} value={kindF} onChange={(e) => setKindF(e.target.value as typeof kindF)}><option value="">همهٔ نوع‌ها</option><option value="incoming">وارده</option><option value="internal">داخلی</option><option value="official">رسمی</option></select>
          </div>
          <div className="text-[11px] font-black text-[#6E1B1B]">{toPersianDigits(shown.length)} نامه{sel !== '*' && sel ? ` در «${pathOf.get(sel) || ''}»` : ''}</div>
          {shown.length === 0 && <div className="text-center text-xs font-bold text-[#8C6F66] py-10">نامه‌ای در بایگانی نیست. در هر نامه دکمهٔ «بایگانی در پوشه» را بزنید.</div>}
          <div className="grid gap-2.5">
            {shown.map((i) => (
              <div key={i.id} className="bg-white border border-[#EBDBCE] rounded-2xl p-3 space-y-1.5 min-w-0" data-ar-item>
                <div className="flex items-start justify-between gap-2">
                  <div className="font-black text-[13px] text-[#3A241F] [overflow-wrap:anywhere] min-w-0">{i.subject || '—'}</div>
                  <span className="shrink-0 flex items-center gap-1.5"><span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${KIND[i.kind].c}`}>{KIND[i.kind].t}</span>{i.number && <span className="text-[10px] font-black px-2 py-0.5 rounded-full border bg-[#FAF5F1] border-[#EBDBCE]">{toPersianDigits(i.number)}</span>}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold text-[#6B4F47]">
                  {i.party && <span>{i.party}</span>}
                  {i.date && <span>{formatTaskDate(i.date.slice(0, 10))}</span>}
                  <span className="text-violet-700">{i.folderId ? pathOf.get(i.folderId) || '—' : 'بدون پوشه'}</span>
                  <span className="text-[#A8928B]">بایگانی توسط {i.byName} · {formatTaskDate(i.at.slice(0, 10))}</span>
                </div>
                {i.note && <div className="text-[11px] font-semibold text-[#5A3D35] bg-[#FAF5F1] rounded-xl px-2.5 py-1.5">{i.note}</div>}
                {(i.mine || keeper) && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <select className={`${field} !w-auto !py-1.5 !text-[11px]`} value={i.folderId} onChange={(e) => move(i, e.target.value)} aria-label="جابه‌جایی به پوشه"><option value="">بدون پوشه</option>{flat.map(({ f, path }) => <option key={f.id} value={f.id}>{path}</option>)}</select>
                    <button type="button" onClick={() => remove(i)} className="text-[11px] font-black text-rose-700 cursor-pointer">بیرون آوردن از بایگانی</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
      {dlg?.t === 'add' && <AddFolder parent={dlg.parent} flat={flat} onClose={() => setDlg(null)} onDone={(id) => { setDlg(null); setOpenSet((s) => new Set(s).add(dlg.parent)); setSel(id); load(); }} />}
      {dlg?.t === 'rename' && <RenameFolder f={dlg.f} onClose={() => setDlg(null)} onDone={() => { setDlg(null); load(); }} />}
      {dlg?.t === 'del' && <DeleteFolder f={dlg.f} count={items.filter((i) => i.folderId === dlg.f.id).length} hasKids={kidsOf(dlg.f.id).length > 0} others={flat.filter((x) => x.f.id !== dlg.f.id)} onClose={() => setDlg(null)} onDone={() => { if (sel === dlg.f.id) setSel('*'); setDlg(null); load(); }} />}
    </div>
  );
};

const AddFolder: React.FC<{ parent: string; flat: ReturnType<typeof flatten>; onClose: () => void; onDone: (id: string) => void }> = ({ parent, flat, onClose, onDone }) => {
  const [name, setName] = useState('');
  const [par, setPar] = useState(parent);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setErr(''); try { onDone((await api.arFolderAdd(name.trim(), par)).id); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <Shell title={par ? 'زیردستهٔ تازه' : 'دستهٔ تازه'} onClose={onClose}>
      <label className="block space-y-1"><span className="text-[11px] font-black text-[#6B4F47]">نام (مثلاً نام یک شرکت، سازمان یا سال)</span><input autoFocus className={field} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) go(); }} /></label>
      <label className="block space-y-1"><span className="text-[11px] font-black text-[#6B4F47]">جایگاه</span><select className={field} value={par} onChange={(e) => setPar(e.target.value)}><option value="">دستهٔ اصلی (ریشه)</option>{flat.filter((x) => x.depth < 2).map(({ f, path }) => <option key={f.id} value={f.id}>زیر «{path}»</option>)}</select></label>
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
      <button type="button" disabled={busy || !name.trim()} onClick={go} className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">ساختن</button>
    </Shell>
  );
};

const RenameFolder: React.FC<{ f: ArchiveFolder; onClose: () => void; onDone: () => void }> = ({ f, onClose, onDone }) => {
  const [name, setName] = useState(f.name);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setErr(''); try { await api.arFolderRename(f.id, name.trim()); onDone(); } catch (e) { setErr((e as Error).message); setBusy(false); } };
  return (
    <Shell title="ویرایش نام دسته" onClose={onClose}>
      <input autoFocus className={field} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim() && name.trim() !== f.name) go(); }} />
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
      <button type="button" disabled={busy || !name.trim() || name.trim() === f.name} onClick={go} className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">ذخیرهٔ نام</button>
    </Shell>
  );
};

/** deleting a folder: the letters in it get their place first (another folder, a new one, or «no folder»); only then it is removed. Sub-folders must be moved or deleted before. */
const DeleteFolder: React.FC<{ f: ArchiveFolder; count: number; hasKids: boolean; others: ReturnType<typeof flatten>; onClose: () => void; onDone: () => void }> = ({ f, count, hasKids, others, onClose, onDone }) => {
  const [mode, setMode] = useState<'' | 'exist' | 'new' | 'none'>('');
  const [exist, setExist] = useState('');
  const [fresh, setFresh] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ready = !hasKids && (count === 0 || mode === 'none' || (mode === 'exist' && !!exist) || (mode === 'new' && !!fresh.trim()));
  const go = async () => {
    if (!(await askConfirm(`دستهٔ «${f.name}» پاک شود${count ? ` و ${toPersianDigits(count)} نامهٔ آن منتقل شوند` : ''}؟`))) return;
    setBusy(true); setErr('');
    try {
      let dest: { moveTo?: string; none?: boolean } = { none: true };
      if (count > 0 && mode === 'exist') dest = { moveTo: exist };
      if (count > 0 && mode === 'new') dest = { moveTo: (await api.arFolderAdd(fresh.trim(), '')).id };
      await api.arFolderDel(f.id, dest); onDone();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const opt = (m: typeof mode, t: string, body?: React.ReactNode) => (
    <label className={`block rounded-xl border p-3 cursor-pointer ${mode === m ? 'border-[#6E1B1B] bg-white' : 'border-[#EBDBCE] bg-white/60'}`}>
      <span className="flex items-center gap-2 text-xs font-black text-[#3A241F]"><input type="radio" checked={mode === m} onChange={() => setMode(m)} />{t}</span>
      {mode === m && body && <span className="block mt-2">{body}</span>}
    </label>
  );
  return (
    <Shell title="پاک کردن دسته" onClose={onClose}>
      {hasKids ? <div className="text-xs font-black text-rose-700 leading-6">دستهٔ «{f.name}» زیردسته دارد. اول زیردسته‌ها را پاک یا جابه‌جا کنید.</div> : (
        <>
          <div className="text-xs font-black text-[#3A241F] leading-6">{count > 0 ? <>دستهٔ «{f.name}» <b>{toPersianDigits(count)} نامه</b> دارد. اول تکلیف نامه‌ها را مشخص کنید؛ بعد از انتقال کامل، دسته پاک می‌شود.</> : <>دستهٔ «{f.name}» نامه‌ای ندارد و می‌تواند پاک شود.</>}</div>
          {count > 0 && (
            <div className="space-y-2">
              {others.length > 0 && opt('exist', 'بردن به یک دستهٔ دیگر', <select className={field} value={exist} onChange={(e) => setExist(e.target.value)}><option value="">یک دسته را انتخاب کنید…</option>{others.map(({ f: o, path }) => <option key={o.id} value={o.id}>{path}</option>)}</select>)}
              {opt('new', 'ساختن دستهٔ تازه و بردن نامه‌ها به آن', <input className={field} value={fresh} onChange={(e) => setFresh(e.target.value)} placeholder="نام دستهٔ تازه" />)}
              {opt('none', 'دسته‌بندی نمی‌خواهم (نامه‌ها «بدون پوشه» شوند)')}
            </div>
          )}
        </>
      )}
      {err && <div className="text-xs font-bold text-rose-700">{err}</div>}
      <div className="flex gap-2">
        <button type="button" disabled={busy || !ready} onClick={go} className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer">{count > 0 ? 'منتقل کن و پاک کن' : 'پاک کردن'}</button>
        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
      </div>
    </Shell>
  );
};
