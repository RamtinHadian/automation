import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { CampaignPackage } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { field, label } from './crmUi';

const latinNum = (s: string) => Number(s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[^0-9.]/g, '')) || 0;
const newId = () => 'pk' + Math.random().toString(36).slice(2, 8);

/**
 * «بسته‌های کمپین»: the designer of a campaign writes the packages in his own words (a name, how many months it lasts, how much discount it gives). They become the choices when a
 * subscriber is added to the campaign and when an invoice or a proforma is issued under it. Months 0 means «until the end of the campaign». Without any package the standard
 * 1 / 3 / 6 / 12 months stay.
 */
export const CampaignPackagesEditor: React.FC<{ packages: CampaignPackage[]; defaultPercent: number; onChange: (p: CampaignPackage[]) => void }> = ({ packages, defaultPercent, onChange }) => {
  const set = (id: string, u: Partial<CampaignPackage>) => onChange(packages.map((p) => (p.id === id ? { ...p, ...u } : p)));
  return (
    <div className="space-y-2" data-campaign-packages>
      <div className="text-xs font-black text-[#3A241F]">بسته‌های کمپین</div>
      <p className="text-[11px] font-bold text-[#8C6F66] leading-6">بسته‌ها را خودتان طراحی کنید: نام، مدت (به ماه) و درصد تخفیف. هنگام افزودن مشترک و هنگام صدور فاکتور همین‌ها برای انتخاب نشان داده می‌شود. مدت «۰» یعنی تا پایان کمپین. اگر بسته‌ای ننویسید، بسته‌های ۱، ۳، ۶ و ۱۲ ماهه می‌ماند.</p>
      {packages.map((p) => (
        <div key={p.id} className="grid grid-cols-[1fr_5.5rem_5.5rem_auto] gap-2 items-end">
          <div><label className={label}>نام بسته</label><input className={field} value={p.name} placeholder="مثلاً بستهٔ طلایی" onChange={(e) => set(p.id, { name: e.target.value })} /></div>
          <div><label className={label}>مدت (ماه)</label><input className={field} inputMode="numeric" dir="ltr" value={String(p.months)} onChange={(e) => set(p.id, { months: Math.min(120, Math.floor(latinNum(e.target.value))) })} /></div>
          <div><label className={label}>درصد</label><input className={field} inputMode="decimal" dir="ltr" value={p.percent ? String(p.percent) : ''} onChange={(e) => set(p.id, { percent: Math.min(100, latinNum(e.target.value)) })} /></div>
          <button type="button" onClick={() => onChange(packages.filter((x) => x.id !== p.id))} aria-label="حذف بسته" className="p-2.5 text-rose-600 hover:bg-rose-50 rounded-xl cursor-pointer"><Trash2 className="w-4 h-4" /></button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...packages, { id: newId(), name: '', months: 1, percent: defaultPercent || 0 }])} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-fuchsia-300 text-fuchsia-800 text-xs font-black cursor-pointer hover:bg-fuchsia-50" data-campaign-package-add><Plus className="w-3.5 h-3.5" />افزودن بسته{packages.length ? ` (${toPersianDigits(packages.length)} بسته)` : ''}</button>
    </div>
  );
};
