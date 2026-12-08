import React, { useMemo, useState } from 'react';
import { Check, Copy, Phone, PhoneCall } from 'lucide-react';
import type { Customer } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { useAppContext } from '../../context/AppContext';
import { callPartyName } from '../common/UnknownNumber';

interface Entry { number: string; tag?: string; fax?: boolean }

/** Every number of a customer (his own and his representatives') in tidy chips: one tap to call, one to copy. Shown under the customer in forms. */
export const CustomerPhoneStrip: React.FC<{
  customer?: Customer;
  canCall: boolean;
  onCall: (number: string, name: string) => void;
  /** a customer shown without numbers: the company phone rings the user's mobile and connects them */
  onCallHidden?: (c: Customer) => void;
}> = ({ customer: c, canCall, onCall, onCallHidden }) => {
  const { showToast } = useAppContext();
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState('');
  const list = useMemo<Entry[]>(() => {
    if (!c || c.hiddenContact) return [];
    const seen = new Set<string>();
    const out: Entry[] = [];
    const add = (number: string | undefined, tag?: string, fax?: boolean) => {
      const n = (number || '').trim();
      if (!n || seen.has(n)) return;
      seen.add(n);
      out.push({ number: n, tag, fax });
    };
    // a company or shop: every number shows «company - name · نماینده: …» (the representative whose mobile it is, else the main one)
    const isCo = c.kind === 'COMPANY' || c.kind === 'SHOP' || !!c.company;
    const who = (n: string) => (isCo ? callPartyName(c, n) : undefined);
    c.phones.forEach((p, i) => add(p, [i === 0 ? 'اصلی' : '', who(p)].filter(Boolean).join(' · ') || undefined, c.faxNumber === p));
    add(c.repMobile, who(c.repMobile || '') || (c.repName ? `نماینده · ${c.repName}` : 'نماینده'));
    (c.reps || []).forEach((r) => add(r.mobile, who(r.mobile || '') || (r.name ? `نماینده · ${r.name}` : 'نماینده')));
    return out;
  }, [c]);

  if (!c) return null;
  if (c.hiddenContact) {
    return onCallHidden ? (
      <div className="mt-2 flex items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/60 px-3 py-2" data-deal-phones>
        <span className="text-[11px] font-bold text-emerald-900">شمارهٔ این مشتری مخفی است</span>
        <button type="button" onClick={() => onCallHidden(c)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-black cursor-pointer"><PhoneCall className="w-3.5 h-3.5" /><span>تماس</span></button>
      </div>
    ) : null;
  }
  if (list.length === 0) return <div className="mt-2 text-[11px] text-[#8C6F66]" data-deal-phones>برای این مشتری شماره‌ای ثبت نشده است.</div>;

  const shown = all ? list : list.slice(0, 4);
  const copy = async (n: string) => {
    try { await navigator.clipboard.writeText(n); setCopied(n); window.setTimeout(() => setCopied(''), 1500); showToast('شماره کپی شد.'); } catch { showToast('کپی نشد؛ شماره را با دست بنویسید.'); }
  };
  return (
    <div className="mt-2 space-y-1.5" data-deal-phones>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {shown.map((e) => (
          <div key={e.number} className="flex items-center gap-1.5 rounded-2xl border border-emerald-200 bg-gradient-to-l from-emerald-50 to-white pl-1.5 pr-3 py-1.5 min-w-0">
            <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <div className="min-w-0 flex-1 leading-tight">
              <div className="text-[13px] font-black text-[#3A241F] tabular-nums" dir="ltr" style={{ textAlign: 'right' }}>{toPersianDigits(e.number)}</div>
              {(e.tag || e.fax) && <div className="text-[10px] font-bold text-emerald-800 leading-snug" data-phone-who>{e.fax ? 'فکس' : ''}{e.fax && e.tag ? ' · ' : ''}{e.tag}</div>}
            </div>
            <button type="button" onClick={() => copy(e.number)} className="p-2 rounded-xl text-[#8C6F66] hover:bg-[#FAF5F1] cursor-pointer" title="کپی شماره" aria-label="کپی شماره" data-phone-copy>
              {copied === e.number ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            </button>
            {!e.fax && (canCall ? (
              <button type="button" onClick={() => onCall(e.number, c.name)} className="flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 text-white text-[11px] font-black cursor-pointer" title="تماس با یک کلیک" aria-label="تماس" data-phone-call>
                <PhoneCall className="w-4 h-4" /><span className="max-sm:sr-only">تماس</span>
              </button>
            ) : (
              <a href={`tel:${e.number}`} className="sm:hidden flex items-center px-3 py-2 rounded-xl bg-emerald-600 text-white cursor-pointer" aria-label="تماس" data-phone-call><PhoneCall className="w-4 h-4" /></a>
            ))}
          </div>
        ))}
      </div>
      {list.length > 4 && <button type="button" onClick={() => setAll((v) => !v)} className="text-[11px] font-black text-emerald-700 hover:underline cursor-pointer">{all ? 'نمایش کمتر' : `همهٔ شماره‌ها (${toPersianDigits(list.length)})`}</button>}
    </div>
  );
};
