import React, { useEffect } from 'react';
import { Campaign } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { CampaignPick, memberState, pickWindow, useJoinableCampaigns } from '../../lib/campaignDiscount';
import { formatTaskDate } from '../../lib/taskDates';
import { field, label } from './crmUi';

const PACKAGES = [1, 3, 6, 12];

/**
 * «کمپین»: on a proforma or an invoice the person can put the customer into a running discount campaign (made in بازاریابی). The customer becomes a subscriber with his own
 * percent and his own window (the package: 1, 3, 6, 12 months or until the campaign's end), the percent is given on this document, and the report of the campaigns counts it.
 * A customer who already is a subscriber with a running window keeps it.
 */
export const CampaignChoice: React.FC<{ customerId?: string; value: CampaignPick | null; onChange: (v: CampaignPick | null) => void; disabled?: boolean }> = ({ customerId, value, onChange, disabled }) => {
  const campaigns = useJoinableCampaigns();
  // a campaign that stopped being joinable while it is chosen is dropped
  useEffect(() => { if (value && campaigns.length && !campaigns.some((c) => c.id === value.id)) onChange(null); }, [campaigns]); // eslint-disable-line react-hooks/exhaustive-deps
  if (campaigns.length === 0) return null;
  const chosen = value ? campaigns.find((c) => c.id === value.id) : undefined;

  const choose = (id: string) => {
    if (!id) return onChange(null);
    const c = campaigns.find((x) => x.id === id) as Campaign;
    const mem = (c.discountMembers || []).find((m) => m.customerId === customerId);
    if (mem && memberState(mem) === 'ACTIVE') return onChange({ id: c.id, name: c.name, percent: mem.percent, months: mem.months || 0, servicesOnly: !!c.discountServicesOnly, keep: true });
    onChange({ id: c.id, name: c.name, percent: c.discountPercent || 0, months: 1, servicesOnly: !!c.discountServicesOnly });
  };
  const w = chosen && value && !value.keep ? pickWindow(chosen, value.months) : null;
  const mem = chosen && value?.keep ? (chosen.discountMembers || []).find((m) => m.customerId === customerId) : undefined;

  return (
    <div className="rounded-2xl border border-fuchsia-200 bg-fuchsia-50/40 p-3 space-y-2.5" data-campaign-choice>
      <div className="text-[11px] font-black text-fuchsia-900">کمپین تخفیف</div>
      <select className={field} value={value?.id || ''} onChange={(e) => choose(e.target.value)} disabled={disabled}>
        <option value="">بدون کمپین</option>
        {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}{c.discountPercent ? ` — ${toPersianDigits(c.discountPercent)}٪` : ''}</option>)}
      </select>
      {value && chosen && (
        <>
          {value.keep ? (
            <p className="text-[11px] font-bold text-emerald-800 leading-6" data-campaign-keep>این مشتری الان مشترک این کمپین است{mem ? ` (تا ${formatTaskDate(mem.to)} ${toPersianDigits(mem.toTime || '23:59')})` : ''}؛ مدتش دوباره شروع نمی‌شود و همان درصدش روی این سند می‌نشیند.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5" data-campaign-choice-packages>
                {(chosen.discountPackages || []).filter((x) => x.name.trim() || x.months > 0).length > 0 ? (
                  (chosen.discountPackages || []).filter((x) => x.name.trim() || x.months > 0).map((pk) => (
                    <button key={pk.id} type="button" onClick={() => onChange({ ...value, months: pk.months, percent: pk.percent || value.percent })} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${value.months === pk.months && value.percent === pk.percent ? 'bg-fuchsia-600 text-white border-fuchsia-600' : 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-[#FAF5F1]'}`}>{pk.name.trim() || (pk.months > 0 ? `${toPersianDigits(pk.months)} ماهه` : 'تا پایان کمپین')}{pk.percent ? ` · ${toPersianDigits(pk.percent)}٪` : ''}</button>
                  ))
                ) : (
                  <>
                    {PACKAGES.map((n) => (
                      <button key={n} type="button" onClick={() => onChange({ ...value, months: n })} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${value.months === n ? 'bg-fuchsia-600 text-white border-fuchsia-600' : 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-[#FAF5F1]'}`}>{toPersianDigits(n)} ماهه</button>
                    ))}
                    <button type="button" onClick={() => onChange({ ...value, months: 0 })} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${value.months === 0 ? 'bg-fuchsia-600 text-white border-fuchsia-600' : 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-[#FAF5F1]'}`}>تا پایان کمپین</button>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="w-28"><label className={label}>درصد (٪)</label>
                  <input className={field} inputMode="decimal" dir="ltr" value={value.percent ? String(value.percent) : ''} onChange={(e) => { const n = Number(e.target.value.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[^0-9.]/g, '')); onChange({ ...value, percent: Math.min(100, Number.isFinite(n) ? n : 0) }); }} />
                </div>
                {w && <p className="text-[11px] font-bold text-[#6B4A40] leading-6 flex-1 min-w-[14rem]">تخفیف این مشتری از همین الان تا {formatTaskDate(w.to)} {toPersianDigits(w.toTime)} است و با ثبت این سند به کمپین اضافه می‌شود.</p>}
              </div>
            </>
          )}
          {value.servicesOnly && <p className="text-[11px] font-black text-fuchsia-700">این کمپین فقط روی ردیف‌های «خدمت» تخفیف می‌دهد.</p>}
        </>
      )}
    </div>
  );
};
