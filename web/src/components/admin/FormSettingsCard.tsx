import React, { useEffect, useRef, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { CustomerForm } from '../crm/CustomerForm';
import { DealForm } from '../crm/CrmView';
import { FullRegForm, SelfField } from '../crm/FullRegForm';
import { api } from '../../lib/api';
import { Customer, Deal } from '../../types';
import { TUNABLE_FORMS } from '../../lib/formConfig';
import { toPersianDigits } from '../../lib/jalali';
const RecruitFormSample = React.lazy(() => import('../../pages/RecruitPage').then((m) => ({ default: m.RecruitFormSample })));
import { askConfirm } from '../../lib/confirmDialog';
import { getFormDraft, removeFromFormDraft, setFormDraft, updateFormDraft, useFormDraft } from '../../lib/formDraft';

const blankDeal = (): Deal => ({
  id: 'design-sample-deal', title: '', customerId: '', customerName: '', amount: 0, stage: 'NEW', ownerId: '', ownerName: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
});

const blankCustomer = (): Customer => ({
  id: 'design-sample', name: '', phones: [], status: 'LEAD', tags: [], ownerId: '', ownerName: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
});

/**
 * Tuning of the forms: the administrator opens a form (here «مشتری جدید»), and every field shows a small bar with three choices: whether
 * it exists, whether it is required, and where Enter goes from it. Each tick is saved on the spot; users see it from their next opening.
 */
export const FormSettingsCard: React.FC = () => {
  const { settings, setSettings, staffList, showToast } = useAppContext();
  const [open, setOpen] = useState<string | null>(null);
  const draft = useFormDraft();
  // nothing changes in the program until «ذخیره»: every tick goes to the draft
  useEffect(() => () => setFormDraft(null), []);
  const [selfSpec, setSelfSpec] = useState<SelfField[]>([]);
  // the long registration form: its fields come from the server; until the administrator chooses, some of them are hidden (his choice starts from that)
  useEffect(() => {
    if (open !== 'selfreg' && open !== 'field') return;
    const id = open;
    api.fieldSelfFields().then((r) => {
      setSelfSpec(r.fields as SelfField[]);
      const start = id === 'field' ? r.quickDefaultHidden : r.defaultHidden;
      if (settingsRef.current.formConfig?.[id]?.hidden === undefined && getFormDraft()?.[id]?.hidden === undefined) updateFormDraft(settingsRef.current.formConfig, id, (cc) => ({ ...cc, hidden: start }));
    }).catch(() => showToast('فهرست فیلدها خوانده نشد.'));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const cfgOf = (id: string) => (draft ?? settings.formConfig ?? {})[id] || {};
  const save = () => { if (!draft) return; setSettings((prev) => ({ ...prev, formConfig: draft })); setFormDraft(null); showToast('تنظیم فرم‌ها ذخیره شد و اعمال می‌شود.'); };

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('hoormand-form-design', { detail: open }));
    return () => { window.dispatchEvent(new CustomEvent('hoormand-form-design', { detail: null })); };
  }, [open]);

  return (
    <div className="space-y-4" data-form-settings>
      {draft && (
        <div className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[34rem] z-[300] flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 shadow-md" data-form-draft-bar>
          <span className="text-[12px] font-black text-amber-900">تغییرها هنوز ذخیره نشده‌اند و اعمال نمی‌شوند.</span>
          <span className="flex gap-2"><button type="button" onClick={() => setFormDraft(null)} className="px-4 py-2 rounded-xl border border-amber-300 bg-white text-xs font-black text-amber-900 cursor-pointer">انصراف</button><button type="button" onClick={save} className="px-5 py-2 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer" data-form-draft-save>ذخیره</button></span>
        </div>
      )}
      <section className="bg-white border border-[#EBDBCE] rounded-3xl p-5 space-y-3">
        <h3 className="font-black text-sm text-[#3A241F] flex items-center gap-2"><ListChecks className="w-4 h-4 text-[#6E1B1B]" />فرم‌ها و کلید Enter</h3>
        <p className="text-[12px] font-bold text-[#8C6F66] leading-7">فرم را باز کنید؛ زیر هر فیلد سه گزینه می‌آید: <b>نمایش</b> (این فیلد در فرم باشد یا نه)، <b>اجباری</b> (بدون پر کردنش ذخیره نشود) و <b>Enter برود به</b> (بعد از این فیلد Enter به کدام فیلد برود). تیک‌ها تا وقتی «ذخیره» را نزنید هیچ‌چیز را عوض نمی‌کنند؛ بعد از ذخیره، کاربران از دفعهٔ بعد که فرم را باز کنند اثرش را می‌بینند. فیلدهای خاموش‌شده فقط پنهان می‌شوند و اطلاعات ثبت‌شده‌شان پاک نمی‌شود.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {TUNABLE_FORMS.map((f) => {
            const c = cfgOf(f.id);
            return (
              <div key={f.id} className="border border-[#EBDBCE] rounded-2xl p-4 space-y-2 bg-[#FAF5F1]/60">
                <div className="font-black text-xs text-[#3A241F]">{f.title}</div>
                <div className="text-[11px] font-bold text-[#8C6F66]">{f.hint}</div>
                <div className="text-[11px] font-bold text-[#8C6F66]">{toPersianDigits((c.hidden || []).length)} فیلد پنهان · {toPersianDigits((c.required || []).length)} اجباری · {toPersianDigits(Object.keys(c.enterTo || {}).length)} مسیر Enter</div>
                <label className="flex items-center gap-2 text-[11px] font-black text-[#3A241F] cursor-pointer">
                  <input type="checkbox" className="accent-violet-600" checked={!!c.enterNext} onChange={(e) => updateFormDraft(settings.formConfig, f.id, (cc) => ({ ...cc, enterNext: e.target.checked }))} />
                  Enter در هر فیلد یک‌خطی، به فیلد بعدی برود (به‌جای ذخیرهٔ فرم)
                </label>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setOpen(f.id)} className="px-4 py-2 rounded-xl text-xs font-black text-white bg-[#6E1B1B] hover:opacity-90 cursor-pointer">باز کردن فرم برای تنظیم</button>
                  <button type="button" onClick={async () => {
                    if (!(await askConfirm('همهٔ تنظیم‌های این فرم (فیلدهای پنهان، اجباری‌ها و مسیر Enter) پاک شود و فرم به حالت اول برگردد؟', { title: 'بازگشت به حالت اول؟', confirmText: 'بله، پاک شود' }))) return;
                    removeFromFormDraft(settings.formConfig, f.id);
                  }} className="px-4 py-2 rounded-xl text-xs font-black text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 cursor-pointer">بازگشت به حالت اول</button>
                </div>
              </div>
            );
          })}
        </div>
        <p className="text-[11px] font-bold text-[#8C6F66]">فعلاً فرم مشتری و فرم فرصت فروش قابل تنظیم‌اند. فرم‌های دیگر (پیش‌فاکتور، نامه…) را هر کدام بخواهید، به همین روش اضافه می‌کنم.</p>
      </section>
      {open === 'deal' && (
        <DealForm initial={blankDeal()} isNew customers={[]} staff={staffList} canDelete={false} onClose={() => setOpen(null)} onSave={() => showToast('این فرم نمونه است؛ فقط تیک‌ها ذخیره می‌شوند.')} onProforma={() => undefined} onDelete={() => undefined} onCreateCustomer={() => undefined} />
      )}
      {(open === 'selfreg' || open === 'field') && (
        <div className="fixed inset-0 z-[80] bg-[#FAF5F1] overflow-y-auto" dir="rtl">
          <div className="max-w-lg mx-auto p-4 pb-32 space-y-3">
            <div className="flex items-center justify-between gap-2"><div className="font-black text-sm text-[#3A241F]">{open === 'field' ? 'ثبت سریع مشتری (نمونه)' : 'فرم کامل ثبت مشخصات (نمونه)'}</div><button type="button" onClick={() => setOpen(null)} className="px-4 py-2 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer">بستن</button></div>
            <p className="text-[11px] font-bold text-[#8C6F66] leading-6">زیر هر فیلد تنظیم می‌آید: نمایش، اجباری بودن و ترتیب Enter. نام شرکت و موبایل همیشه هستند.</p>
            <div className="bg-white rounded-3xl border border-[#EBDBCE] p-5">{selfSpec.length ? <FullRegForm spec={selfSpec} formId={open || 'selfreg'} onSubmit={async () => null} /> : <div className="text-xs font-bold text-[#8C6F66]">در حال خواندن…</div>}</div>
          </div>
        </div>
      )}
      {open === 'recruit' && (
        <div className="fixed inset-0 z-[80] bg-[#FAF5F1] overflow-y-auto" dir="rtl">
          <div className="max-w-2xl mx-auto p-4 pb-32 space-y-3">
            <div className="flex items-center justify-between gap-2"><div className="font-black text-sm text-[#3A241F]">فرم درخواست استخدام (نمونه)</div><button type="button" onClick={() => setOpen(null)} className="px-4 py-2 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer">بستن</button></div>
            <p className="text-[11px] font-bold text-[#8C6F66] leading-6">زیر هر فیلد تنظیم می‌آید: نمایش، اجباری بودن و ترتیب Enter. نام و موبایل همیشه هستند.</p>
            <React.Suspense fallback={null}><RecruitFormSample /></React.Suspense>
          </div>
        </div>
      )}
      {open === 'customer' && (
        <CustomerForm initial={blankCustomer()} isNew staff={staffList} customers={[]} canDelete={false} onClose={() => setOpen(null)} onSave={() => showToast('این فرم نمونه است؛ فقط تیک‌ها ذخیره می‌شوند.')} onDelete={() => undefined} />
      )}
    </div>
  );
};
