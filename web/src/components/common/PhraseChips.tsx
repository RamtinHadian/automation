import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquareText, Plus, Search, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';

const DEFAULTS = [
  'تماس گرفتیم؛ در دسترس نبود.',
  'قیمت اعلام شد؛ منتظر تصمیم مشتری.',
  'درخواست پیش‌فاکتور دارد.',
  'بعداً دوباره تماس بگیریم.',
  'نیاز به مشاورهٔ فنی دارد.',
  'کالا موجود نبود؛ در صورت ورود اطلاع بدهیم.',
  'با معرفی یکی از مشتریان آشنا شده است.',
  'مبلغ پرداخت شد.',
];

/** The sentences people typed most often before (at least twice), most frequent first; the common ones fill the gaps. */
export function commonPhrases(sources: string[], limit = 12): string[] {
  const count = new Map<string, number>();
  for (const text of sources) {
    for (const raw of String(text || '').split(/[\n.!؟?]+/)) {
      const s = raw.replace(/\s+/g, ' ').trim();
      if (s.length < 6 || s.length > 90) continue;
      count.set(s, (count.get(s) || 0) + 1);
    }
  }
  const learned = [...count.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).map(([s]) => s);
  const out = [...learned];
  const norm = (x: string) => x.replace(/[.!؟?\s]+$/, '').trim();
  for (const d of DEFAULTS) if (out.length < limit && !out.some((o) => norm(o) === norm(d))) out.push(d);
  return out.slice(0, limit);
}

// the person's own sentences are kept on the server under HIS id (only he sees and changes them, on any device); the older copy on this browser is moved there once
const OLD_KEY = 'hoormand_my_phrases_v1';
const oldLocal = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(OLD_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, 60) : []; } catch { return []; }
};

/**
 * «پاسخ‌های آماده»: one small button under a text box. It opens a clean window over the page with the ready sentences: the ones the person wrote himself (he can add and remove them) and
 * the ones typed most often before. A tap on a sentence closes the window and puts that text into the box. The same button works in every text box that uses it.
 */
export const PhraseChips: React.FC<{ sources: string[]; onPick: (text: string) => void }> = ({ sources, onPick }) => {
  const learned = useMemo(() => commonPhrases(sources, 24), [sources]);
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const save = (list: string[]) => {
    setMine(list);
    api.saveMyPhrases(list).then((r) => setMine(r.phrases)).catch(() => {});
  };
  useEffect(() => {
    let live = true;
    api.myPhrases().then((r) => {
      if (!live) return;
      const old = oldLocal();
      if (r.phrases.length === 0 && old.length > 0) { setMine(old); api.saveMyPhrases(old).then((x) => { if (live) setMine(x.phrases); try { localStorage.removeItem(OLD_KEY); } catch { /* ignore */ } }).catch(() => {}); }
      else setMine(r.phrases);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    window.addEventListener('keydown', onKey, true);
    const t = window.setTimeout(() => search.current?.focus(), 50);
    return () => { window.removeEventListener('keydown', onKey, true); window.clearTimeout(t); };
  }, [open]);
  const match = (t: string) => !q.trim() || t.includes(q.trim());
  const mineShown = mine.filter(match);
  const learnedShown = learned.filter((p) => !mine.includes(p)).filter(match);
  const pick = (t: string) => { setOpen(false); setQ(''); onPick(t); };
  const add = () => {
    const t = draft.replace(/\s+/g, ' ').trim();
    if (!t) return;
    if (!mine.includes(t)) save([t, ...mine]);
    setDraft('');
  };
  const row = (t: string, own: boolean) => (
    <div key={(own ? 'm:' : 'l:') + t} className="flex items-stretch gap-1.5">
      <button type="button" onClick={() => pick(t)} className="flex-1 min-w-0 text-right px-3.5 py-2.5 rounded-xl border border-[#EBDBCE] bg-white hover:bg-violet-50 hover:border-violet-300 text-xs font-bold text-[#3A241F] leading-6 cursor-pointer transition-colors" data-phrase-item>{t}</button>
      {own && <button type="button" onClick={() => save(mine.filter((x) => x !== t))} aria-label="حذف این پاسخ" className="px-2.5 rounded-xl border border-[#EBDBCE] bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>}
    </div>
  );
  return (
    <div className="mb-2">
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-violet-200 bg-violet-50 text-[11px] font-black text-violet-800 hover:bg-violet-100 cursor-pointer" data-phrase-open>
        <MessageSquareText className="w-3.5 h-3.5" />پاسخ‌های آماده{mine.length + learned.length > 0 ? ` (${(mine.length + learned.length).toLocaleString('fa-IR')})` : ''}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[500] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4" onMouseDown={() => setOpen(false)} data-phrase-sheet>
          <div dir="rtl" role="dialog" aria-label="پاسخ‌های آماده" onMouseDown={(e) => e.stopPropagation()} className="w-full sm:max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#FDFAF8] border border-[#EBDBCE] shadow-2xl text-right">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#EBDBCE]">
              <h3 className="flex items-center gap-2 font-black text-sm text-[#3A241F]"><MessageSquareText className="w-4 h-4 text-violet-700" />پاسخ‌های آماده</h3>
              <button type="button" onClick={() => setOpen(false)} aria-label="بستن" className="p-1.5 rounded-xl text-[#8C6F66] hover:bg-[#FAF5F1] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="px-5 pt-3 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-[#8C6F66] absolute right-3 top-1/2 -translate-y-1/2" />
                <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجو در پاسخ‌ها…" className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-[#EBDBCE] bg-white text-xs font-medium text-[#3A241F] outline-hidden focus:ring-2 focus:ring-violet-500/20" />
              </div>
              <div className="flex gap-1.5">
                <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); } }} placeholder="پاسخ آمادهٔ خودتان را بنویسید…" maxLength={200} className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-dashed border-violet-300 bg-white text-xs font-medium text-[#3A241F] outline-hidden focus:ring-2 focus:ring-violet-500/20" data-phrase-new />
                <button type="button" onClick={add} disabled={!draft.trim()} className="flex items-center gap-1 px-3.5 rounded-xl bg-violet-600 text-white text-xs font-black cursor-pointer disabled:opacity-50"><Plus className="w-3.5 h-3.5" />افزودن</button>
              </div>
            </div>
            <div className="px-5 py-3 overflow-y-auto space-y-4">
              {mineShown.length > 0 && (
                <div className="space-y-1.5"><div className="text-[11px] font-black text-violet-800">پاسخ‌های من</div>{mineShown.map((t) => row(t, true))}</div>
              )}
              {learnedShown.length > 0 && (
                <div className="space-y-1.5"><div className="text-[11px] font-black text-[#8C6F66]">پرتکرار و پیشنهادی</div>{learnedShown.map((t) => row(t, false))}</div>
              )}
              {mineShown.length + learnedShown.length === 0 && <div className="text-center text-xs font-bold text-gray-400 py-8">پاسخی پیدا نشد؛ بالا می‌توانید پاسخ خودتان را اضافه کنید.</div>}
            </div>
            <div className="px-5 py-2.5 border-t border-[#EBDBCE] text-[10.5px] font-bold text-[#8C6F66]">با زدن روی هر پاسخ، پنجره بسته می‌شود و همان متن در کادر می‌نشیند. پاسخ‌های «من» فقط برای خود شما نمایش داده می‌شود و با دکمهٔ سطل زباله پاک می‌شود.</div>
          </div>
        </div>, document.body)}
    </div>
  );
};
