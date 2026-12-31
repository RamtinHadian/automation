import React, { useMemo, useState } from 'react';
import { Phone, Plus, Target, UserPlus, X } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { Campaign, Customer, Deal } from '../../types';
import { normPhone } from '../../lib/customerImport';
import { toPersianDigits } from '../../lib/jalali';

const STATUS: Record<string, { label: string; cls: string }> = {
  LEAD: { label: 'سرنخ', cls: 'bg-violet-50 text-violet-700 border-violet-200' },
  ACTIVE: { label: 'مشتری', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  INQUIRER: { label: 'پرسشگر', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  INACTIVE: { label: 'غیرفعال', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};
const SOURCES = ['تبلیغات', 'تماس سرد', 'وب‌سایت', 'نمایشگاه', 'همایش', 'معرفی دوستان', 'شبکه‌های اجتماعی', 'دیگر'];
const uid = (p: string) => p + '-' + Math.random().toString(36).substring(2, 10);
const field = 'w-full px-3 py-2 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] outline-hidden';

/**
 * The people of one campaign, one row each (name, number, status, city, owner, opportunities), plus «سرنخ تازه»: a new lead is made right here,
 * joins the campaign, and any lead (or customer) in the list turns into an opportunity with one tap; the opportunity remembers the campaign.
 */
export const CampaignLeads: React.FC<{ campaign: Campaign; customers: Customer[]; deals: Deal[]; onChange: (ids: string[]) => void }> = ({ campaign, customers, deals, onChange }) => {
  const { setCustomers, setDeals, currentUser, showToast } = useAppContext();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [source, setSource] = useState(SOURCES[0]);
  const ids = campaign.customerIds || [];
  const members = useMemo(() => ids.map((id) => customers.find((c) => c.id === id)).filter(Boolean) as Customer[], [ids, customers]);
  const dealsOf = (cid: string) => deals.filter((d) => d.customerId === cid);
  const fromHere = (cid: string) => deals.find((d) => d.customerId === cid && d.fromCampaignId === campaign.id);
  const leads = members.filter((m) => m.status === 'LEAD').length;

  const addLead = () => {
    const nm = name.trim();
    if (!nm) {
      showToast('نام سرنخ را بنویسید.');
      return;
    }
    const ph = phone.trim() ? normPhone(phone) || phone.trim() : '';
    const dup = ph ? customers.find((c) => (c.phones || []).some((x) => (normPhone(x) || x) === ph)) : undefined;
    if (dup) {
      if (!ids.includes(dup.id)) onChange([...ids, dup.id]);
      showToast(`این شماره از قبل برای «${dup.name}» ثبت است؛ همان به کمپین اضافه شد.`);
    } else {
      const now = new Date().toISOString();
      const c: Customer = {
        id: uid('cu'), name: nm, company: '', phones: ph ? [ph] : [], email: '', address: '', city: city.trim() || undefined, status: 'LEAD', source,
        tags: [], ownerId: currentUser.id, ownerName: currentUser.fullName, notes: `سرنخ از کمپین «${campaign.name}»`, createdAt: now, updatedAt: now,
      };
      setCustomers((prev) => [c, ...prev]);
      onChange([...ids, c.id]);
      showToast('سرنخ ساخته شد و عضو این کمپین است؛ برای ثبت عضویت «ذخیره» را بزنید.');
    }
    setName('');
    setPhone('');
    setCity('');
    setAdding(false);
  };

  const toDeal = (c: Customer) => {
    const now = new Date().toISOString();
    const d: Deal = {
      id: uid('dl'), title: `${c.name} — ${campaign.name}`, customerId: c.id, customerName: c.name, amount: 0, stage: 'NEW',
      ownerId: c.ownerId || currentUser.id, ownerName: c.ownerName || currentUser.fullName, createdById: currentUser.id, createdByName: currentUser.fullName,
      notes: `فرصت از سرنخ کمپین «${campaign.name}»`, createdAt: now, updatedAt: now, fromCampaignId: campaign.id, fromCampaignName: campaign.name,
    };
    setDeals((prev) => [d, ...prev]);
    showToast(`فرصت برای «${c.name}» ساخته شد؛ در «فرصت‌های فروش» می‌بینید.`);
  };

  const dropMember = (id: string) => onChange(ids.filter((x) => x !== id));

  return (
    <div className="rounded-2xl border border-violet-200 bg-violet-50/30 p-3 space-y-2.5" data-campaign-leads>
      <div className="flex flex-wrap items-center gap-2">
        <Target className="w-4 h-4 text-violet-700" />
        <span className="text-[11.5px] font-black text-[#3A241F]">افراد این کمپین</span>
        <span className="text-[10.5px] font-bold text-[#8C6F66]">{toPersianDigits(members.length)} نفر · {toPersianDigits(leads)} سرنخ</span>
        <button type="button" onClick={() => setAdding((v) => !v)} className="mr-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600 text-white text-[11px] font-black cursor-pointer hover:bg-violet-700" data-campaign-add-lead><UserPlus className="w-3.5 h-3.5" />سرنخ تازه در این کمپین</button>
      </div>
      {adding && (
        <div className="bg-white border border-[#EBDBCE] rounded-2xl p-3 grid grid-cols-1 sm:grid-cols-4 gap-2" data-campaign-lead-form>
          <input className={field} placeholder="نام و نام خانوادگی" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus />
          <input className={field} placeholder="شمارهٔ تماس" inputMode="tel" dir="ltr" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />
          <input className={field} placeholder="شهر (اختیاری)" value={city} maxLength={40} onChange={(e) => setCity(e.target.value)} />
          <select className={field} value={source} onChange={(e) => setSource(e.target.value)}>{SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
          <div className="sm:col-span-4 flex gap-2">
            <button type="button" onClick={addLead} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-[11px] font-black cursor-pointer inline-flex items-center gap-1" data-campaign-lead-save><Plus className="w-3 h-3" />ثبت سرنخ</button>
            <button type="button" onClick={() => setAdding(false)} className="px-4 py-2 rounded-xl text-[11px] font-black text-[#8C6F66] cursor-pointer">انصراف</button>
          </div>
        </div>
      )}
      {members.length === 0 ? (
        <div className="text-center text-[11px] font-bold text-[#8C6F66] py-5 border border-dashed border-[#EBDBCE] rounded-2xl bg-white">هنوز کسی در این کمپین نیست؛ از «مشتریان این کمپین» بالا یا «سرنخ تازه» اضافه کنید.</div>
      ) : (
        <div className="bg-white border border-[#EBDBCE] rounded-2xl divide-y divide-[#EBDBCE]/60 max-h-[340px] overflow-y-auto">
          {members.map((m) => {
            const st = STATUS[m.status] || STATUS.LEAD;
            const mine = dealsOf(m.id);
            const made = fromHere(m.id);
            return (
              <div key={m.id} className="px-3 py-2.5 flex flex-wrap items-center gap-2" data-campaign-member>
                <div className="min-w-0 flex-1 basis-[160px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-black text-xs text-[#3A241F] truncate">{m.name}</span>
                    <span className={`shrink-0 text-[9.5px] font-black rounded-full px-2 py-0.5 border ${st.cls}`}>{st.label}</span>
                  </div>
                  <div className="text-[10.5px] font-bold text-[#8C6F66] truncate flex items-center gap-1">
                    {m.phones?.[0] && !m.hiddenContact && <><Phone className="w-3 h-3 shrink-0" /><span dir="ltr">{toPersianDigits(m.phones[0])}</span><span>·</span></>}
                    <span className="truncate">{[m.city, m.source, m.ownerName && 'مسئول: ' + m.ownerName].filter(Boolean).join(' · ')}</span>
                  </div>
                </div>
                {mine.length > 0 && <span className="text-[10px] font-black text-sky-700 bg-sky-50 border border-sky-200 rounded-full px-2 py-0.5">{toPersianDigits(mine.length)} فرصت</span>}
                {made ? (
                  <span className="text-[10.5px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-2.5 py-1.5">فرصت ساخته شد</span>
                ) : (
                  <button type="button" onClick={() => toDeal(m)} className="px-3 py-1.5 rounded-xl bg-sky-600 text-white text-[10.5px] font-black cursor-pointer hover:bg-sky-700" data-campaign-to-deal>تبدیل به فرصت</button>
                )}
                <button type="button" onClick={() => dropMember(m.id)} aria-label="حذف از کمپین" title="حذف از کمپین" className="w-7 h-7 rounded-lg text-[#8C6F66] hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center cursor-pointer"><X className="w-3.5 h-3.5" /></button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
