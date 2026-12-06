import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { ContractsConfig, SystemSettings } from '../../types';
import { useAppContext } from '../../context/AppContext';
import { PersonPicker, staffItems } from '../common/PersonPicker';
import { MoneyInput } from '../common/MoneyInput';
import { toPersianDigits } from '../../lib/jalali';

const input = 'w-full p-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] focus:border-[#6E1B1B] focus:outline-none';
const lab = 'block text-[11px] font-black text-[#3A241F] mb-1';
const box = 'bg-white border border-[#EBDBCE] rounded-3xl p-5 sm:p-6 space-y-4';

const sample = (c: ContractsConfig, seq: number) => {
  const pattern = (c.pattern || '').trim() || '{PREFIX}-{YYYY}-{NNNN}';
  let out = pattern.replace('{PREFIX}', (c.prefix || '').trim() || 'ق').replace('{YYYY}', '1405').replace('{YY}', '05');
  for (let l = 8; l >= 1; l--) out = out.replace(`{${'N'.repeat(l)}}`, String(seq).padStart(l, '0'));
  return toPersianDigits(out);
};

/** «تنظیمات ← قراردادها»: numbering of the secretariat's register and the circulation steps (who reviews a contract, in which order). */
export const ContractsSettingsCard: React.FC<{ settings: SystemSettings; setSettings: React.Dispatch<React.SetStateAction<SystemSettings>> }> = ({ settings, setSettings }) => {
  const { staffList } = useAppContext();
  const cfg: ContractsConfig = settings.contractsConfig || {};
  const flow = cfg.flow || [];
  const write = (u: Partial<ContractsConfig>) => setSettings((p) => ({ ...p, contractsConfig: { ...(p.contractsConfig || {}), ...u } }));
  const setStep = (i: number, u: Partial<{ title: string; personId: string }>) => write({ flow: flow.map((s, k) => (k === i ? { ...s, ...u } : s)) });
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= flow.length) return;
    const n = [...flow];
    [n[i], n[j]] = [n[j], n[i]];
    write({ flow: n });
  };
  const active = staffList.filter((u) => u.isActive !== false);
  return (
    <div className="space-y-5" data-contracts-settings>
      <div className={box}>
        <h3 className="font-black text-sm text-[#3A241F]">شماره‌گذاری دبیرخانهٔ قراردادها</h3>
        <p className="text-[11px] text-[#8C6F66] leading-6">
          شمارهٔ ثبت هر قرارداد هنگام ثبت در دبیرخانه خودکار ساخته می‌شود. نشانه‌ها: <span dir="ltr">{'{PREFIX} {YYYY} {YY} {NNNN}'}</span> (هر N یک رقم شمارهٔ ترتیبی؛ سال شمسی است و شماره هر سال از نو شروع می‌شود). فقط مدیرعامل و فرد تعیین‌شده («دبیرخانهٔ قراردادها» در جدول دسترسی‌ها) ثبت می‌کنند.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-1"><span className={lab}>الگوی شماره</span><input className={input} dir="ltr" value={cfg.pattern ?? ''} onChange={(e) => write({ pattern: e.target.value })} placeholder="{PREFIX}-{YYYY}-{NNNN}" /></div>
          <div><span className={lab}>پیشوند</span><input className={input} value={cfg.prefix ?? ''} onChange={(e) => write({ prefix: e.target.value })} placeholder="ق" /></div>
          <div><span className={lab}>شمارهٔ شروع هر سال</span><MoneyInput unit={false} className={input} value={cfg.start ? String(cfg.start) : ''} onChange={(d) => write({ start: d ? Number(d) : undefined })} placeholder="۱" /></div>
        </div>
        <div className="rounded-2xl bg-[#FAF5F1] border border-[#EBDBCE] p-3 text-[11px] font-bold text-[#3A241F]">نمونه: <b dir="ltr">{sample(cfg, Math.max(1, cfg.start || 1))}</b></div>
      </div>

      <div className={box}>
        <h3 className="font-black text-sm text-[#3A241F]">گردش قرارداد</h3>
        <p className="text-[11px] text-[#8C6F66] leading-6">
          مراحل را به‌ترتیب تعریف کنید (مثلاً حقوقی ← مالی ← مدیرعامل). نویسنده قرارداد را «به گردش» می‌دهد؛ هر نفر به نوبت تأیید می‌کند یا با دلیل برمی‌گرداند و پس از تأیید آخرین نفر، قرارداد برای ثبت به دبیرخانه می‌رود. هر شرکت‌کننده می‌تواند کامنت بگذارد؛ کامنت‌ها قابل ویرایش و حذف نیستند.
        </p>
        {flow.length === 0 && <div className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">هنوز مرحله‌ای تعریف نشده؛ تا آن زمان دکمهٔ «به گردش بده» کار نمی‌کند.</div>}
        <div className="space-y-2">
          {flow.map((s, i) => (
            <div key={i} className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-2xl border border-[#EBDBCE] p-2.5" data-flow-step>
              <span className="w-6 h-6 rounded-full bg-[#6E1B1B] text-white text-[11px] font-black flex items-center justify-center shrink-0">{toPersianDigits(i + 1)}</span>
              <input className={`${input} sm:w-44`} value={s.title} onChange={(e) => setStep(i, { title: e.target.value })} placeholder="عنوان مرحله (مثلاً حقوقی)" />
              <div className="flex-1 min-w-[160px]"><PersonPicker title="انتخاب فرد این مرحله" items={staffItems(active)} value={s.personId} onChange={(id) => setStep(i, { personId: id })} emptyLabel="انتخاب فرد" /></div>
              <button type="button" aria-label="بالا" title="بالا" onClick={() => move(i, -1)} disabled={i === 0} className="p-2 rounded-xl border border-[#EBDBCE] disabled:opacity-30 cursor-pointer"><ArrowUp className="w-4 h-4" /></button>
              <button type="button" aria-label="پایین" title="پایین" onClick={() => move(i, 1)} disabled={i === flow.length - 1} className="p-2 rounded-xl border border-[#EBDBCE] disabled:opacity-30 cursor-pointer"><ArrowDown className="w-4 h-4" /></button>
              <button type="button" aria-label="حذف مرحله" title="حذف مرحله" onClick={() => write({ flow: flow.filter((_, k) => k !== i) })} className="p-2 rounded-xl border border-rose-200 text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => write({ flow: [...flow, { title: '', personId: '' }] })} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#EBDBCE] text-xs font-black text-[#3A241F] cursor-pointer hover:bg-[#FAF5F1]" data-add-flow-step>
          <Plus className="w-4 h-4" /><span className="max-sm:sr-only">افزودن مرحله</span>
        </button>
      </div>
    </div>
  );
};
