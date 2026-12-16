import React, { useEffect, useMemo, useState } from 'react';
import { Link2, Search, X } from 'lucide-react';
import { api, IncomingLetter } from '../../lib/api';
import { formatTaskDate } from '../../lib/taskDates';
import { toPersianDigits } from '../../lib/jalali';

export type RefKind = 'عطف' | 'پیرو';

/** The opening line of a letter that refers to an incoming letter: «عطف به نامهٔ شمارهٔ … مورخ … از …» / «پیرو نامهٔ …». */
export const refLine = (kind: RefKind, l: IncomingLetter): string => {
  const no = toPersianDigits(l.senderLetterNo || l.number);
  const date = l.letterDate || l.receivedDate;
  return `${kind === 'عطف' ? 'عطف به' : 'پیرو'} نامهٔ شمارهٔ ${no}${date ? ` مورخ ${formatTaskDate(date)}` : ''} ${l.senderName}${l.subject ? ` با موضوع «${l.subject}»` : ''}،`;
};

/** «عطف / پیرو»: picks one of the incoming letters (the ones this person may see) and hands back the line to put at the top of the letter. */
export const IncomingRefPicker: React.FC<{ onPick: (line: string, letter: IncomingLetter, kind: RefKind) => void; className?: string }> = ({ onPick, className }) => {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<IncomingLetter[] | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<RefKind>('عطف');
  useEffect(() => { if (open && !list) api.inList().then((r) => setList(r.letters)).catch(() => setList([])); }, [open, list]);
  const shown = useMemo(() => {
    const w = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (list || []).filter((l) => { const h = [l.number, l.senderLetterNo, l.subject, l.senderName, l.summary].join(' ').toLowerCase(); return w.every((x) => h.includes(x)); }).slice(0, 60);
  }, [q, list]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className || 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-black text-amber-900 cursor-pointer'} data-ref-open><Link2 className="w-3.5 h-3.5" />عطف / پیرو نامهٔ وارده</button>
      {open && (
        <div className="fixed inset-0 z-[120] bg-[#2a1511]/50 backdrop-blur-[2px] flex items-center justify-center p-3" onClick={() => setOpen(false)} dir="rtl">
          <div className="bg-[#FFFDFB] rounded-3xl shadow-2xl w-full max-w-lg max-h-[calc(100dvh-1.5rem)] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-3.5 bg-gradient-to-l from-[#6E1B1B] to-[#8E2A22] text-white">
              <h3 className="font-black text-sm">عطف / پیرو به یک نامهٔ وارده</h3>
              <button type="button" onClick={() => setOpen(false)} className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer" aria-label="بستن"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto">
              <div className="flex gap-2">{(['عطف', 'پیرو'] as RefKind[]).map((k) => <button key={k} type="button" onClick={() => setKind(k)} className={`flex-1 py-2 rounded-xl border text-xs font-black cursor-pointer ${kind === k ? 'bg-[#6E1B1B] text-white border-[#6E1B1B]' : 'bg-white border-[#EBDBCE] text-[#3A241F]'}`}>{k === 'عطف' ? 'عطف به نامه' : 'پیرو نامه'}</button>)}</div>
              <div className="relative"><Search className="w-4 h-4 text-[#8C6F66] absolute right-3 top-1/2 -translate-y-1/2" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در شماره، فرستنده، موضوع…" className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-[#E8D6C8] bg-white text-xs font-semibold focus:outline-none focus:border-[#D34A32]" /></div>
              {list === null && <div className="text-center text-xs font-bold text-[#8C6F66] py-6">در حال بارگیری…</div>}
              {list && shown.length === 0 && <div className="text-center text-xs font-bold text-[#8C6F66] py-6">نامهٔ واردهٔ مناسبی پیدا نشد.</div>}
              <div className="space-y-1.5">
                {shown.map((l) => (
                  <button key={l.id} type="button" onClick={() => { onPick(refLine(kind, l), l, kind); setOpen(false); }} className="w-full text-right rounded-2xl border border-[#EBDBCE] bg-white hover:border-[#C98B6A] p-3 cursor-pointer">
                    <div className="flex items-start justify-between gap-2"><span className="font-black text-xs text-[#3A241F] [overflow-wrap:anywhere]">{l.subject}</span><span className="shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">{toPersianDigits(l.number)}</span></div>
                    <div className="mt-1 text-[11px] font-bold text-[#6B4F47]">از: {l.senderName}{l.receivedDate ? ` · رسیده ${formatTaskDate(l.receivedDate)}` : ''}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
