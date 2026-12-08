import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, BookMarked, CheckCircle2, ChevronDown, Download, FileSignature, FilePlus2, FileText, Bell, PenLine, Table2, UserPlus, Gavel, Library, BookCopy, Loader2, MessageSquarePlus, Paperclip, Repeat2, Undo2, Lock, Pencil, Plus, Printer, Search, Send, Sparkles, Stamp, Trash2, Wand2, X, XCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { askConfirm } from '../../lib/confirmDialog';
import { toPersianDigits } from '../../lib/jalali';
import { fold } from '../../lib/customerSearch';
import { formatTaskDate, formatDateTime, todayIso } from '../../lib/taskDates';
import { downloadCsv } from '../../lib/csv';
import { formatMoney, unitName, fromDisplay, toDisplay } from '../../lib/money';
import { canSub } from '../../lib/permissions';
import { Contract, ContractSigner, ContractStatus, ContractTemplate } from '../../types';
import { buildContractHtml, buildRegisterHtml, printHtml } from '../../lib/contractHtml';
import { Modal, field, label } from '../crm/crmUi';
import { PersonPicker, customerItems, staffItems } from '../common/PersonPicker';
import { MoneyInput, digitsOf, groupedFa } from '../common/MoneyInput';
import { SubTabs } from '../common/SubTabs';
import { AttachmentThumb, AttachmentViewer } from '../common/AttachmentViewer';
import { JalaliDateField } from '../tasks/TasksView';
import { ContractPayments } from './ContractPayments';

/** Numbers typed inside a line of text (an amount in the payment terms …) get a separator every three digits, in Persian digits: 1000000 → ۱٬۰۰۰٬۰۰۰. Short numbers (years, days, percentages) stay as they are. */
const groupNumbersInText = (t: string) =>
  t.replace(/[0-9۰-۹٠-٩](?:[0-9۰-۹٠-٩٬,،]*[0-9۰-۹٠-٩])?/g, (run) => {
    const d = digitsOf(run);
    return d.length >= 4 ? groupedFa(d) : run;
  });

const uid = () => 'ct-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const CONTRACT_KINDS: { id: string; label: string }[] = [
  { id: 'sale', label: 'فروش کالا یا خدمات' },
  { id: 'purchase', label: 'خرید کالا یا خدمات' },
  { id: 'service', label: 'خدمات و پشتیبانی' },
  { id: 'contractor', label: 'پیمانکاری و اجرا' },
  { id: 'agency', label: 'نمایندگی و بازاریابی' },
  { id: 'partnership', label: 'همکاری و مشارکت' },
  { id: 'rent', label: 'اجاره' },
  { id: 'employment', label: 'کار و استخدام' },
  { id: 'nda', label: 'محرمانگی (NDA)' },
  { id: 'other', label: 'سایر' },
];
const kindLabel = (id: string) => CONTRACT_KINDS.find((k) => k.id === id)?.label || id || '—';

const STATUS: Record<ContractStatus, { label: string; cls: string }> = {
  DRAFT: { label: 'پیش‌نویس', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  REVIEW: { label: 'در گردش', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  SUBMITTED: { label: 'در انتظار ثبت دبیرخانه', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  REGISTERED: { label: 'ثبت‌شده', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  ACTIVE: { label: 'جاری', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  COMPLETED: { label: 'خاتمه‌یافته', cls: 'bg-violet-50 text-violet-800 border-violet-200' },
  TERMINATED: { label: 'فسخ‌شده', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
};
const HISTORY_TEXT: Record<string, string> = { created: 'ساخته شد', circulated: 'به گردش داده شد', approved: 'تأیید کرد', returned: 'برگرداند', submitted: 'برای دبیرخانه فرستاده شد', registered: 'در دبیرخانه ثبت شد', 'status:ACTIVE': 'جاری شد (امضا شده)', 'status:COMPLETED': 'خاتمه یافت', 'status:TERMINATED': 'فسخ شد', 'terminate:requested': 'درخواست فسخ داد', 'terminate:approved1': 'فسخ را تأیید کرد (تأیید اول)', 'terminate:cancelled': 'درخواست فسخ را لغو کرد', 'flow:blocked': 'گردش متوقف شد (فرد مرحله دیگر نیست)', 'flow:resumed': 'گردش ادامه یافت', 'flow:reassigned': 'جایگزین مرحله تعیین شد', 'payment:added': 'پرداخت تازه ثبت کرد', 'payment:paid': 'پرداخت را «پرداخت‌شده» زد', 'payment:unpaid': 'پرداخت را برگرداند', 'payment:removed': 'پرداختی را حذف کرد' };

const isRegistered = (s: ContractStatus) => s !== 'DRAFT' && s !== 'SUBMITTED' && s !== 'REVIEW';
const daysLeft = (c: Contract): number | null => {
  if (!c.endDate || c.status === 'COMPLETED' || c.status === 'TERMINATED') return null;
  return Math.round((new Date(c.endDate + 'T12:00:00').getTime() - new Date(todayIso() + 'T12:00:00').getTime()) / 86400000);
};

const blank = (me: { id: string; fullName: string }): Contract => ({ id: uid(), title: '', kind: 'sale', partyName: '', partyContact: '', subject: '', body: '', notes: '', status: 'DRAFT', authorId: me.id, authorName: me.fullName, createdAt: new Date().toISOString(), ownerId: me.id, ownerName: me.fullName });

/** The icon button of a phone: an icon only (the name stays for screen readers and as a tooltip). */
const Ib: React.FC<{ icon: React.ElementType; text: string; onClick: () => void; tone?: string; disabled?: boolean; busy?: boolean; data?: string }> = ({ icon: Icon, text, onClick, tone = 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-[#FAF5F1]', disabled, busy, data }) => (
  <button type="button" onClick={onClick} disabled={disabled || busy} title={text} aria-label={text} data-ct={data} className={`flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl border text-xs font-black cursor-pointer disabled:opacity-50 ${tone}`}>
    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4 shrink-0" />}
    <span className="max-sm:sr-only">{text}</span>
  </button>
);

/** The AI helper: a draft from a short brief, a check of the written contract, and a rewrite of the selected part. */
const AiPanel: React.FC<{ c: Contract; company: string; onDraft: (title: string, body: string) => void; bodyRef: React.RefObject<HTMLTextAreaElement | null>; onReplace: (text: string, from: number, to: number) => void }> = ({ c, company, onDraft, bodyRef, onReplace }) => {
  const { showToast } = useAppContext();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'' | 'draft' | 'review' | 'improve'>('');
  const [brief, setBrief] = useState({ duration: '', payment: '', terms: '' });
  const [check, setCheck] = useState<string[]>([]);
  const [review, setReview] = useState<{ summary?: string; risks?: { level?: string; where?: string; text?: string; suggestion?: string }[]; missing?: string[] } | null>(null);
  const [inst, setInst] = useState('');
  const run = async (mode: 'draft' | 'review' | 'improve') => {
    setBusy(mode);
    try {
      if (mode === 'draft') {
        if (c.body.trim().length > 40 && !(await askConfirm('متن فعلی قرارداد با پیش‌نویس هوش مصنوعی جایگزین شود؟', { title: 'پیش‌نویس تازه', confirmText: 'بله، جایگزین شود', tone: 'warning' }))) return;
        const r = await api.contractsAi({ mode, kind: kindLabel(c.kind), ourName: company, partyName: c.partyName, partyContact: c.partyContact, subject: c.subject, amount: c.amount ? `${formatMoney(c.amount)} ${unitName()}` : '', ...brief });
        if (r.draft?.body) { onDraft(r.draft.title || c.title, r.draft.body); setCheck(r.draft.check || []); showToast('پیش‌نویس نوشته شد؛ آن را بخوانید و ویرایش کنید.'); }
      } else if (mode === 'review') {
        const r = await api.contractsAi({ mode, kind: kindLabel(c.kind), ourName: company, partyName: c.partyName, text: c.body });
        setReview(r.review || null);
      } else {
        const el = bodyRef.current;
        const from = el?.selectionStart ?? 0;
        const to = el?.selectionEnd ?? 0;
        if (!el || to - from < 10) { showToast('اول بخشی از متن قرارداد را در کادر انتخاب کنید.'); return; }
        const r = await api.contractsAi({ mode, text: c.body.slice(from, to), instruction: inst });
        if (r.text) { onReplace(r.text, from, to); showToast('بخش انتخاب‌شده بازنویسی شد.'); }
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'دستیار هوش مصنوعی جواب نداد.');
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="rounded-2xl border border-violet-200 bg-violet-50/50" data-contract-ai>
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-black text-violet-800 cursor-pointer">
        <span className="flex items-center gap-1.5"><Sparkles className="w-4 h-4" />دستیار هوش مصنوعی برای نوشتن قرارداد</span>
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 space-y-3">
          <p className="text-[10.5px] font-bold text-violet-900/80 leading-5">دستیار فقط کمک نویسنده است: متن را بخوانید و ویرایش کنید، و برای قراردادهای مهم حتماً وکیل متن را ببیند. اطلاعاتی که ندارد را «……» خالی می‌گذارد.</p>
          <div className="grid sm:grid-cols-3 gap-2">
            <div><label className={label}>مدت یا تاریخ‌ها</label><input className={field} value={brief.duration} onChange={(e) => setBrief({ ...brief, duration: groupNumbersInText(e.target.value) })} placeholder="مثلاً یک‌ساله از ابتدای ۱۴۰۶" /></div>
            <div><label className={label}>نحوهٔ پرداخت</label><input className={field} value={brief.payment} onChange={(e) => setBrief({ ...brief, payment: groupNumbersInText(e.target.value) })} placeholder="مثلاً ۵۰٪ پیش‌پرداخت، بقیه هنگام تحویل" /></div>
            <div><label className={label}>شرایط خاص</label><input className={field} value={brief.terms} onChange={(e) => setBrief({ ...brief, terms: groupNumbersInText(e.target.value) })} placeholder="گارانتی، جریمه، محرمانگی…" /></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Ib icon={Wand2} text="نوشتن پیش‌نویس از روی مشخصات" onClick={() => void run('draft')} busy={busy === 'draft'} disabled={!!busy} tone="bg-violet-600 text-white border-violet-600 hover:bg-violet-700" data="ai-draft" />
            <Ib icon={Gavel} text="بررسی ریسک و بندهای ناقص" onClick={() => void run('review')} busy={busy === 'review'} disabled={!!busy || c.body.trim().length < 80} tone="bg-white text-violet-800 border-violet-300 hover:bg-violet-100" data="ai-review" />
          </div>
          <div className="flex flex-wrap gap-2 items-end">
            <div className="flex-1 min-w-[160px]"><label className={label}>بازنویسی بخش انتخاب‌شده</label><input className={field} value={inst} onChange={(e) => setInst(e.target.value)} placeholder="دستور (اختیاری): مثلاً رسمی‌تر و کوتاه‌تر" /></div>
            <Ib icon={Pencil} text="بازنویسی متن انتخاب‌شده" onClick={() => void run('improve')} busy={busy === 'improve'} disabled={!!busy} tone="bg-white text-violet-800 border-violet-300 hover:bg-violet-100" data="ai-improve" />
          </div>
          {check.length > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5" data-ai-check>
              <div className="text-[11px] font-black text-amber-900 mb-1">قبل از امضا بررسی یا پر کنید:</div>
              <ul className="text-[11px] font-bold text-amber-900 leading-5 list-disc pr-4 space-y-0.5">{check.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          )}
          {review && (
            <div className="rounded-xl bg-white border border-violet-200 p-3 space-y-2" data-ai-review>
              {review.summary && <p className="text-[11.5px] font-bold text-[#3A241F] leading-6">{review.summary}</p>}
              {(review.risks || []).map((r, i) => (
                <div key={i} className={`rounded-lg border p-2 text-[11px] leading-5 ${r.level === 'high' ? 'bg-rose-50 border-rose-200' : r.level === 'medium' ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200'}`}>
                  <div className="font-black flex items-center gap-1.5"><AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${r.level === 'high' ? 'text-rose-600' : r.level === 'medium' ? 'text-amber-600' : 'text-slate-500'}`} />{r.where ? `${r.where}: ` : ''}{r.text}</div>
                  {r.suggestion && <div className="mt-0.5 font-bold text-[#503730]">پیشنهاد: {r.suggestion}</div>}
                </div>
              ))}
              {(review.missing || []).length > 0 && (
                <div className="text-[11px] font-bold text-[#503730] leading-5"><b>بندهای ناقص:</b> {(review.missing || []).join('، ')}</div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/** A sample contract: written by hand, or by the AI from a demo brief (kind, subject, terms), and kept to start new contracts from. */
const TemplateDialog: React.FC<{ company: string; onClose: () => void; onSaved: () => void }> = ({ company, onClose, onSaved }) => {
  const { currentUser, showToast } = useAppContext();
  const [t, setT] = useState({ id: uid().replace('ct-', 'tp-'), title: '', kind: 'sale', body: '', byAi: false });
  const [brief, setBrief] = useState({ subject: '', amount: '', duration: '', payment: '', terms: '' });
  const [busy, setBusy] = useState('');
  const canAi = canSub(currentUser, 'ai.contracts');
  const write = async () => {
    setBusy('ai');
    try {
      const r = await api.contractsAi({ mode: 'draft', kind: kindLabel(t.kind), ourName: company, partyName: 'طرف دوم', ...brief });
      if (r.draft?.body) { setT((x) => ({ ...x, title: x.title.trim() || r.draft?.title || kindLabel(x.kind), body: r.draft!.body!, byAi: true })); showToast('نمونه نوشته شد؛ بخوانید، ویرایش کنید و ذخیره کنید.'); }
    } catch (e) { showToast(e instanceof Error ? e.message : 'هوش مصنوعی جواب نداد.'); } finally { setBusy(''); }
  };
  const save = async () => {
    if (!t.title.trim() || t.body.trim().length < 20) { showToast('عنوان و متن نمونه را بنویسید.'); return; }
    setBusy('save');
    try { await api.contractTemplateSave(t); showToast('نمونه در سامانه ذخیره شد.'); onSaved(); onClose(); } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(''); }
  };
  return (
    <Modal wide onTop title={<span className="flex items-center gap-2"><BookCopy className="w-5 h-5 text-[#6E1B1B]" />نمونهٔ تازهٔ قرارداد</span>} onClose={onClose}
      footer={<div className="flex gap-2 w-full justify-end"><Ib icon={X} text="انصراف" onClick={onClose} /><Ib icon={BookCopy} text="ذخیره به‌عنوان نمونه" onClick={() => void save()} busy={busy === 'save'} tone="bg-[#6E1B1B] text-white border-[#6E1B1B] hover:bg-[#581717]" data="save-template" /></div>}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className={label}>عنوان نمونه *</label><input className={field} value={t.title} onChange={(e) => setT({ ...t, title: e.target.value })} placeholder="مثلاً نمونه قرارداد فروش لایسنس نرم‌افزار" /></div>
        <div><label className={label}>نوع قرارداد</label><select className={field} value={t.kind} onChange={(e) => setT({ ...t, kind: e.target.value })}>{CONTRACT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></div>
        <div><label className={label}>موضوع (برای هوش مصنوعی)</label><input className={field} value={brief.subject} onChange={(e) => setBrief({ ...brief, subject: groupNumbersInText(e.target.value) })} placeholder="مثلاً واگذاری لایسنس مادام‌العمر نرم‌افزار" /></div>
        <div><label className={label}>مبلغ و پرداخت</label><input className={field} value={brief.payment} onChange={(e) => setBrief({ ...brief, payment: groupNumbersInText(e.target.value) })} placeholder="مثلاً ۵۰٪ پیش‌پرداخت، بقیه سه قسط" /></div>
        <div><label className={label}>مدت</label><input className={field} value={brief.duration} onChange={(e) => setBrief({ ...brief, duration: groupNumbersInText(e.target.value) })} placeholder="مثلاً یک‌ساله" /></div>
        <div className="sm:col-span-2"><label className={label}>شرایط خاص</label><input className={field} value={brief.terms} onChange={(e) => setBrief({ ...brief, terms: groupNumbersInText(e.target.value) })} placeholder="گارانتی، جریمه، محرمانگی…" /></div>
      </div>
      {canAi && <Ib icon={Wand2} text="بنویس (هوش مصنوعی)" onClick={() => void write()} busy={busy === 'ai'} tone="bg-violet-600 text-white border-violet-600 hover:bg-violet-700" data="template-ai" />}
      <div><label className={label}>متن نمونه *</label><textarea className={`${field} min-h-[280px] leading-7`} value={t.body} onChange={(e) => setT({ ...t, body: e.target.value, byAi: t.byAi })} placeholder="متن را بنویسید یا با «بنویس» از هوش مصنوعی بخواهید." /></div>
      <p className="text-[10.5px] font-bold text-[#8C6F66]">جاهای خالی «……» هنگام استفاده از نمونه، برای هر قرارداد پر می‌شود.</p>
    </Modal>
  );
};

const SIGNER_ROLES = ['طرف اول', 'طرف دوم', 'شاهد', 'ضامن', 'نمایندهٔ حقوقی'];

/** The people who sign: name, position and particulars (national code, ID, mobile …) are printed in the signature boxes of the contract. */
const SignersEditor: React.FC<{ c: Contract; set: (p: Partial<Contract>) => void; disabled: boolean }> = ({ c, set, disabled }) => {
  const { settings } = useAppContext();
  const signers = c.signers || [];
  const upd = (i: number, p: Partial<ContractSigner>) => set({ signers: signers.map((s, k) => (k === i ? { ...s, ...p } : s)) });
  const fillAuto = () => {
    const ours: ContractSigner = { role: 'طرف اول', name: settings?.ceoName || '', position: settings?.ceoTitle || 'مدیرعامل', details: settings?.companyName ? `${settings.companyName}${settings.companyEconomicCode ? ' — کد اقتصادی ' + settings.companyEconomicCode : ''}` : '' };
    const theirs: ContractSigner = { role: 'طرف دوم', name: c.partyName || '', position: '', details: c.partyContact || '' };
    set({ signers: [ours, theirs] });
  };
  return (
    <div className="rounded-2xl border border-[#EBDBCE] bg-white p-3 space-y-2" data-contract-signers>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-black text-[#3A241F] flex items-center gap-1.5"><PenLine className="w-4 h-4" />امضاکنندگان ({toPersianDigits(signers.length)})</span>
        {!disabled && (
          <div className="flex gap-2">
            <Ib icon={Wand2} text="پر کردن خودکار (شرکت و طرف قرارداد)" onClick={fillAuto} data="signers-auto" />
            <Ib icon={UserPlus} text="افزودن امضاکننده" onClick={() => set({ signers: [...signers, { role: signers.length === 0 ? 'طرف اول' : signers.length === 1 ? 'طرف دوم' : 'شاهد', name: '', position: '', details: '' }] })} data="signer-add" />
          </div>
        )}
      </div>
      <p className="text-[10.5px] font-bold text-[#8C6F66] leading-5">نام و مشخصات هر نفر زیر کادر امضای خودش در برگهٔ چاپی می‌آید و جای امضا خالی می‌ماند. اگر خالی بگذارید، فقط دو کادر «طرف اول» و «طرف دوم» چاپ می‌شود.</p>
      {signers.map((s, i) => (
        <div key={i} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-start rounded-xl bg-[#FAF5F1] p-2" data-signer>
          <select className={`${field} col-span-2 sm:col-span-2`} value={SIGNER_ROLES.includes(s.role) ? s.role : 'سایر'} disabled={disabled} onChange={(e) => upd(i, { role: e.target.value === 'سایر' ? '' : e.target.value })}>{[...SIGNER_ROLES, 'سایر'].map((r) => <option key={r}>{r}</option>)}</select>
          <input className={`${field} sm:col-span-3`} value={s.name} disabled={disabled} onChange={(e) => upd(i, { name: e.target.value })} placeholder="نام و نام خانوادگی" />
          <input className={`${field} sm:col-span-2`} value={s.position || ''} disabled={disabled} onChange={(e) => upd(i, { position: e.target.value })} placeholder="سمت" />
          <input className={`${field} col-span-2 sm:col-span-4`} value={s.details || ''} disabled={disabled} onChange={(e) => upd(i, { details: e.target.value })} placeholder="مشخصات: کد ملی، شناسه ملی، موبایل …" />
          {!disabled && <button type="button" aria-label="حذف امضاکننده" onClick={() => set({ signers: signers.filter((_, k) => k !== i) })} className="p-2 text-rose-600 cursor-pointer justify-self-end"><Trash2 className="w-4 h-4" /></button>}
        </div>
      ))}
    </div>
  );
};

/** A table for the text of the contract: type the cells, then it is put into the text where the cursor is (as lines that start with |); the printed contract draws it as a table. */
const TableDialog: React.FC<{ onInsert: (text: string) => void; onClose: () => void }> = ({ onInsert, onClose }) => {
  const [cells, setCells] = useState<string[][]>([['عنوان ۱', 'عنوان ۲', 'عنوان ۳'], ['', '', ''], ['', '', '']]);
  const cols = cells[0].length;
  const set = (r: number, k: number, v: string) => setCells((m) => m.map((row, i) => (i === r ? row.map((x, j) => (j === k ? v.replace(/\|/g, '/') : x)) : row)));
  const insert = () => {
    const rows = cells.map((r) => '| ' + r.map((x) => x.trim() || ' ').join(' | ') + ' |');
    rows.splice(1, 0, '|' + Array(cols).fill('---').join('|') + '|');
    onInsert('\n' + rows.join('\n') + '\n');
  };
  return (
    <Modal wide onTop title={<span className="flex items-center gap-2"><Table2 className="w-5 h-5 text-[#6E1B1B]" />درج جدول در متن قرارداد</span>} onClose={onClose}
      footer={<div className="flex gap-2 w-full justify-end"><Ib icon={X} text="انصراف" onClick={onClose} /><Ib icon={Table2} text="درج جدول" onClick={insert} tone="bg-[#6E1B1B] text-white border-[#6E1B1B] hover:bg-[#581717]" data="table-insert" /></div>}>
      <p className="text-[11px] font-bold text-[#8C6F66] leading-6">ردیف اول سرستون‌ها است. سلول‌ها را بنویسید؛ ردیف و ستون اضافه یا کم کنید.</p>
      <div className="overflow-x-auto"><table className="w-full border-collapse" data-table-grid>
        <tbody>{cells.map((row, r) => (
          <tr key={r}>{row.map((x, k) => <td key={k} className="p-1"><input className={`${field} ${r === 0 ? 'font-black bg-[#F6D9CD]/40' : ''}`} value={x} onChange={(e) => set(r, k, e.target.value)} /></td>)}</tr>
        ))}</tbody>
      </table></div>
      <div className="flex flex-wrap gap-2">
        <Ib icon={Plus} text="ردیف" onClick={() => setCells((m) => [...m, Array(cols).fill('')])} />
        <Ib icon={Trash2} text="حذف آخرین ردیف" onClick={() => setCells((m) => (m.length > 2 ? m.slice(0, -1) : m))} />
        <Ib icon={Plus} text="ستون" onClick={() => setCells((m) => (cols < 8 ? m.map((r, i) => [...r, i === 0 ? `عنوان ${cols + 1}` : '']) : m))} />
        <Ib icon={Trash2} text="حذف آخرین ستون" onClick={() => setCells((m) => (cols > 2 ? m.map((r) => r.slice(0, -1)) : m))} />
      </div>
    </Modal>
  );
};

/** One contract: written (while it is a draft or waits for a number) or read (after it is registered) with its history. */

/** The picture / PDF of the SIGNED contract: attached to the registered contract, shown as a gallery. The contract itself stays locked. */
const SignedScans: React.FC<{ c: Contract; canRemove: boolean; onChanged: () => void }> = ({ c, canRemove, onChanged }) => {
  const { showToast } = useAppContext();
  const [busy, setBusy] = useState(false);
  const [scans, setScans] = useState(c.scans || []);
  const [view, setView] = useState<number | null>(null);
  const load = useCallback((sid: string) => api.contractScanBlob(c.id, sid), [c.id]);
  const add = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(list)) { const it = await api.contractScanAdd(c.id, f); setScans((x) => [...x, it]); }
      showToast('تصویر قرارداد امضاشده پیوست شد.');
      onChanged();
    } catch (e) { showToast(e instanceof Error ? e.message : 'پیوست نشد.'); } finally { setBusy(false); }
  };
  const del = async (sid: string) => {
    if (!(await askConfirm('این پیوست حذف شود؟', { tone: 'danger', confirmText: 'حذف' }))) return;
    try { await api.contractScanDelete(c.id, sid); setScans((x) => x.filter((y) => y.id !== sid)); onChanged(); } catch (e) { showToast(e instanceof Error ? e.message : 'حذف نشد.'); }
  };
  return (
    <div className="rounded-2xl border border-emerald-200 bg-gradient-to-l from-emerald-50 to-white p-3 space-y-2" data-contract-scans>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-black text-emerald-900 flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" />تصویر قرارداد امضاشده ({toPersianDigits(scans.length)})</span>
        <label className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-[11px] font-black bg-white border border-emerald-200 hover:bg-emerald-50 cursor-pointer" title="پیوست تصویر یا PDF قرارداد امضاشده">
          <Paperclip className="w-4 h-4" /><span className="max-sm:sr-only">{busy ? 'در حال بارگذاری…' : 'پیوست تصویر امضاشده'}</span>
          <input type="file" multiple accept="application/pdf,image/*,.heic,.heif,.hif,.avif,.bmp,.jfif" className="sr-only" disabled={busy} onChange={(e) => { void add(e.target.files); e.target.value = ''; }} data-contract-scan-input />
        </label>
      </div>
      <p className="text-[10.5px] font-bold text-emerald-900 leading-5">قرارداد ثبت‌شده هیچ تغییری نمی‌پذیرد. نسخهٔ کاغذیِ امضاشده را عکس بگیرید یا اسکن کنید و اینجا بگذارید (چند صفحه هم می‌شود؛ هر فرمت عکس، از جمله عکس آیفون، پذیرفته و خودکار WebP و کوچک می‌شود).</p>
      {scans.length > 0 && (
        <div className="flex flex-wrap gap-3 pt-1" data-contract-scan-grid>
          {scans.map((s, k) => (
            <AttachmentThumb key={s.id} large item={s} load={load} onOpen={() => setView(k)} extra={canRemove ? <button type="button" aria-label="حذف پیوست" onClick={() => void del(s.id)} className="absolute top-1 left-1 p-1 rounded-full bg-white/90 text-rose-600 cursor-pointer"><Trash2 className="w-3 h-3" /></button> : null} />
          ))}
        </div>
      )}
      {view !== null && <AttachmentViewer items={scans} start={view} load={load} onClose={() => setView(null)} />}
    </div>
  );
};

const ContractDialog: React.FC<{ initial: Contract; rights: { secretariat: boolean; seeAll: boolean }; templates: ContractTemplate[]; onClose: () => void; onChanged: () => void; onTemplateSaved: () => void }> = ({ initial, rights, templates, onClose, onChanged, onTemplateSaved }) => {
  const { currentUser, staffList, customers, settings, showToast } = useAppContext();
  const [c, setC] = useState<Contract>(initial);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const body = useRef<HTMLTextAreaElement | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const insertAtCaret = (text: string) => {
    const el = body.current;
    const at = el ? el.selectionStart : c.body.length;
    const to = el ? el.selectionEnd : at;
    set({ body: c.body.slice(0, at) + text + c.body.slice(to) });
    setTableOpen(false);
  };
  const company = settings?.companyName || 'شرکت';
  const exists = !!initial.createdAt && !!initial.history?.length;
  const mine = !initial.authorId || initial.authorId === currentUser.id;
  const editable = (c.status === 'DRAFT' || c.status === 'SUBMITTED') && (mine || rights.secretariat);
  const canAi = canSub(currentUser, 'ai.contracts');
  const set = (p: Partial<Contract>) => setC((x) => ({ ...x, ...p }));

  const save = async (status: 'DRAFT' | 'SUBMITTED') => {
    if (!c.title.trim()) { showToast('عنوان قرارداد را بنویسید.'); return false; }
    setBusy(status);
    try {
      await api.contractSave({ ...c, status });
      showToast(status === 'SUBMITTED' ? 'قرارداد برای دبیرخانه فرستاده شد.' : 'پیش‌نویس ذخیره شد.');
      onChanged();
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'ذخیره نشد.');
      return false;
    } finally {
      setBusy('');
    }
  };
  const register = async () => {
    // the register number is given on the saved text: what is on the screen is saved first
    if (editable && !(await save(c.status === 'SUBMITTED' ? 'SUBMITTED' : 'DRAFT'))) return;
    if (!(await askConfirm('قرارداد در دفتر ثبت دبیرخانه شماره می‌گیرد و پس از آن متنش قفل می‌شود. ثبت شود؟', { title: 'ثبت در دبیرخانه', confirmText: 'بله، ثبت شود', tone: 'warning' }))) return;
    setBusy('register');
    try {
      const r = await api.contractRegister(c.id);
      showToast(`در دبیرخانه ثبت شد: ${toPersianDigits(r.number)}`);
      onChanged();
      onClose();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'ثبت نشد.');
    } finally {
      setBusy('');
    }
  };
  // A registered contract keeps its status. Only «فسخ» is possible, and it takes the secretariat's request plus two DIFFERENT confirmations (the first from the CEO).
  const isCeo = currentUser.role === 'SUPER_ADMIN' || currentUser.canSignOfficialLetters === true;
  const tr = c.terminationRequest;
  const terminate = async (action: 'request' | 'approve' | 'cancel') => {
    if (action === 'request' && !note.trim()) { showToast('دلیل فسخ را در کادر توضیح بنویسید.'); return; }
    const q = action === 'request' ? 'درخواست فسخ این قرارداد ثبت شود؟ برای فسخ شدن، مدیرعامل و یک نفر دیگر باید جداگانه تأیید کنند.'
      : action === 'approve' ? (tr && tr.approvals.length >= 1 ? 'تأیید دوم: با این تأیید قرارداد برای همیشه «فسخ‌شده» می‌شود. تأیید می‌کنید؟' : 'تأیید اول (مدیرعامل): فسخ این قرارداد تأیید شود؟') : 'درخواست فسخ لغو شود؟';
    if (!(await askConfirm(q, { tone: 'danger', title: 'فسخ قرارداد', confirmText: action === 'request' ? 'بله، درخواست شود' : action === 'approve' ? 'بله، تأیید می‌کنم' : 'بله، لغو شود' }))) return;
    setBusy('term-' + action);
    try {
      await api.contractStatus(c.id, action, note);
      showToast(action === 'approve' && tr && tr.approvals.length >= 1 ? 'قرارداد فسخ شد.' : 'انجام شد.');
      onChanged();
      onClose();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'انجام نشد.');
    } finally {
      setBusy('');
    }
  };
  const circulate = async () => {
    if (!(await save('DRAFT'))) return;
    if (!(await askConfirm('قرارداد به‌ترتیب برای افراد گردش فرستاده می‌شود و تا پایان گردش متنش قفل است. به گردش داده شود؟', { title: 'گردش قرارداد', confirmText: 'بله، به گردش برود', tone: 'warning' }))) return;
    setBusy('circulate');
    try { await api.contractCirculate(c.id); showToast('قرارداد به گردش رفت.'); onChanged(); onClose(); } catch (e) { showToast(e instanceof Error ? e.message : 'به گردش نرفت.'); } finally { setBusy(''); }
  };
  const decide = async (decision: 'approve' | 'return') => {
    if (decision === 'return' && !note.trim()) { showToast('برای برگرداندن، دلیل را در کادر توضیح بنویسید.'); return; }
    setBusy('step');
    try { await api.contractStep(c.id, decision, note); showToast(decision === 'approve' ? 'تأیید شد.' : 'قرارداد برگردانده شد.'); onChanged(); onClose(); } catch (e) { showToast(e instanceof Error ? e.message : 'ثبت نشد.'); } finally { setBusy(''); }
  };
  const [cText, setCText] = useState('');
  const [sub, setSub] = useState('');
  const reassign = async () => {
    if (!sub) { showToast('جایگزین را انتخاب کنید.'); return; }
    setBusy('reassign');
    try { await api.contractReassign(c.id, sub); showToast('جایگزین تعیین شد و گردش ادامه یافت.'); onChanged(); onClose(); } catch (e) { showToast(e instanceof Error ? e.message : 'انجام نشد.'); } finally { setBusy(''); }
  };
  const [cQuote, setCQuote] = useState('');
  const quoteSelection = () => {
    const el = body.current;
    const t = el ? c.body.slice(el.selectionStart, el.selectionEnd).trim() : '';
    if (t.length < 3) { showToast('اول بخشی از متن قرارداد را در کادر انتخاب کنید.'); return; }
    setCQuote(t.slice(0, 400));
  };
  const addComment = async () => {
    if (!cText.trim()) return;
    setBusy('comment');
    try {
      await api.contractComment(c.id, cText.trim(), cQuote || undefined);
      setC((x) => ({ ...x, comments: [...(x.comments || []), { id: 'new-' + Date.now(), at: new Date().toISOString(), by: currentUser.fullName, byId: currentUser.id, text: cText.trim(), quote: cQuote || undefined }] }));
      setCText(''); setCQuote(''); onChanged();
    } catch (e) { showToast(e instanceof Error ? e.message : 'کامنت ثبت نشد.'); } finally { setBusy(''); }
  };
  const remindRenewal = async () => {
    if (!c.endDate) { showToast('اول تاریخ پایان قرارداد را بنویسید و ذخیره کنید.'); return; }
    setBusy('renew');
    try {
      await api.deadlineSave({ id: 'dl-' + c.id, title: `تمدید قرارداد: ${c.title}${c.number ? ' (' + c.number + ')' : ''}`, category: 'اجاره و قرارداد', date: c.endDate, time: '09:00', warnDays: [60, 30, 14, 7, 0], note: c.partyName ? `طرف قرارداد: ${c.partyName}` : '' });
      showToast('یادآور تمدید ساخته شد؛ در «یادآور ← سررسیدها» می‌توانید مدارک را هم پیوست کنید.');
    } catch (e) { showToast(e instanceof Error ? e.message : 'ساخته نشد.'); } finally { setBusy(''); }
  };
  const saveAsTemplate = async () => {
    if (c.body.trim().length < 20) { showToast('اول متن قرارداد را بنویسید.'); return; }
    setBusy('tpl');
    try { await api.contractTemplateSave({ id: uid().replace('ct-', 'tp-'), title: c.title.trim() || kindLabel(c.kind), kind: c.kind, body: c.body }); showToast('به‌عنوان نمونه ذخیره شد.'); onTemplateSaved(); } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(''); }
  };
  const remove = async () => {
    if (!(await askConfirm('این پیش‌نویس حذف شود؟', { tone: 'danger', confirmText: 'حذف' }))) return;
    try { await api.contractDelete(c.id); onChanged(); onClose(); } catch (e) { showToast(e instanceof Error ? e.message : 'حذف نشد.'); }
  };

  const st = STATUS[c.status];
  return (
    <Modal
      wide
      onTop
      title={<span className="flex items-center gap-2"><FileSignature className="w-5 h-5 text-[#6E1B1B]" />{c.number ? `قرارداد ${toPersianDigits(c.number)}` : initial.title ? 'قرارداد' : 'قرارداد تازه'}</span>}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center gap-2 w-full max-sm:flex-nowrap max-sm:justify-between" data-icon-footer>
          {exists && !isRegistered(c.status) && <Ib icon={Trash2} text="حذف پیش‌نویس" onClick={() => void remove()} tone="bg-white text-rose-700 border-rose-200 hover:bg-rose-50" />}
          {exists && c.endDate ? <Ib icon={Bell} text="یادآور تمدید" onClick={() => void remindRenewal()} busy={busy === 'renew'} /> : null}
          {exists || c.body.trim().length >= 20 ? <Ib icon={BookCopy} text="ذخیره به‌عنوان نمونه" onClick={() => void saveAsTemplate()} busy={busy === 'tpl'} disabled={c.body.trim().length < 20} /> : null}
          <Ib icon={Printer} text="چاپ" onClick={() => printHtml(buildContractHtml(c, settings, kindLabel(c.kind)))} disabled={!c.body.trim()} />
          <span className="flex-1 max-sm:hidden" />
          {editable && <Ib icon={FileText} text="ذخیره پیش‌نویس" onClick={() => void save('DRAFT')} busy={busy === 'DRAFT'} data="save-draft" />}
          {editable && c.status === 'DRAFT' && exists && <Ib icon={Repeat2} text="به گردش بده" onClick={() => void circulate()} busy={busy === 'circulate'} tone="bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100" data="circulate" />}
          {editable && <Ib icon={Send} text="ارسال به دبیرخانه" onClick={() => void save('SUBMITTED').then((ok) => ok && onClose())} busy={busy === 'SUBMITTED'} tone="bg-violet-50 text-violet-800 border-violet-200 hover:bg-violet-100" data="submit" />}
          {editable && rights.secretariat && <Ib icon={Stamp} text="ثبت در دبیرخانه" onClick={() => void register()} busy={busy === 'register'} tone="bg-[#6E1B1B] text-white border-[#6E1B1B] hover:bg-[#581717]" data="register" />}
          {!editable && <Ib icon={X} text="بستن" onClick={onClose} />}
        </div>
      }
    >
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-black">
        <span className={`px-2.5 py-1 rounded-full border ${st.cls}`}>{st.label}</span>
        {c.number && <span className="px-2.5 py-1 rounded-full border border-[#6E1B1B]/30 text-[#6E1B1B] bg-[#FAF5F1]" dir="ltr">{toPersianDigits(c.number)}</span>}
        {c.registeredAt && <span className="text-[#8C6F66]">ثبت: {formatTaskDate(c.registeredAt.slice(0, 10))}</span>}
        {c.authorName && <span className="text-[#8C6F66]">نویسنده: {c.authorName}</span>}
      </div>

      {editable && !exists && templates.length > 0 && (
        <div data-start-template><label className={label}>شروع از نمونه</label>
          <select className={field} value="" onChange={(e) => { const tp = templates.find((x) => x.id === e.target.value); if (tp) set({ title: c.title.trim() ? c.title : tp.title, kind: tp.kind || c.kind, body: tp.body }); }}>
            <option value="">انتخاب نمونه (اختیاری)…</option>{templates.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select></div>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className={label}>عنوان قرارداد *</label><input className={field} value={c.title} disabled={!editable} onChange={(e) => set({ title: e.target.value })} placeholder="مثلاً قرارداد پشتیبانی سالانهٔ شبکه" /></div>
        <div><label className={label}>نوع قرارداد</label>
          <select className={field} value={c.kind} disabled={!editable} onChange={(e) => set({ kind: e.target.value })}>{CONTRACT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></div>
        <div><label className={label}>طرف قرارداد *</label><input className={field} value={c.partyName} disabled={!editable} onChange={(e) => set({ partyName: e.target.value })} placeholder="نام شرکت یا شخص" /></div>
        <div className="sm:col-span-2"><label className={label}>مشخصات و نشانی طرف قرارداد</label><input className={field} value={c.partyContact || ''} disabled={!editable} onChange={(e) => set({ partyContact: e.target.value })} placeholder="شمارهٔ ثبت یا کد ملی، نشانی، تلفن" /></div>
        <div className="sm:col-span-2"><label className={label}>موضوع قرارداد</label><input className={field} value={c.subject || ''} disabled={!editable} onChange={(e) => set({ subject: groupNumbersInText(e.target.value) })} placeholder="خلاصه در یک خط" /></div>
        <div><label className={label}>مبلغ قرارداد ({unitName()})</label>
          <MoneyInput value={c.amount ? String(toDisplay(c.amount)) : ''} disabled={!editable} onChange={(d) => set({ amount: d ? fromDisplay(Number(d)) : undefined })} className={field} /></div>
        <div><label className={label}>مشتری مرتبط (اختیاری)</label>
          <PersonPicker title="انتخاب مشتری" items={customerItems(customers)} value={c.customerId || ''} onChange={(id) => { const cu = customers.find((x) => x.id === id); set({ customerId: id || undefined, partyName: c.partyName || cu?.name || '' }); }} emptyLabel="بدون مشتری" /></div>
        <div><label className={label}>تاریخ شروع</label><JalaliDateField value={c.startDate} onChange={(d) => set({ startDate: d })} disabled={!editable} /></div>
        <div><label className={label}>تاریخ پایان</label><JalaliDateField value={c.endDate} onChange={(d) => set({ endDate: d })} disabled={!editable} /></div>
        <div className="sm:col-span-2"><label className={label}>مسئول پیگیری در شرکت</label>
          <PersonPicker title="انتخاب همکار" items={staffItems(staffList.filter((u) => u.isActive !== false))} value={c.ownerId || ''} onChange={(id) => set({ ownerId: id || undefined, ownerName: staffList.find((u) => u.id === id)?.fullName })} emptyLabel="انتخاب همکار" /></div>
      </div>

      {editable && canAi && <AiPanel c={c} company={company} bodyRef={body} onDraft={(t, b) => set({ title: c.title.trim() ? c.title : t, body: b })} onReplace={(text, from, to) => set({ body: c.body.slice(0, from) + text + c.body.slice(to) })} />}

      <div>
        <div className="flex items-center justify-between gap-2"><label className={label}>متن قرارداد</label>{editable && <Ib icon={Table2} text="درج جدول" onClick={() => setTableOpen(true)} data="insert-table" />}</div>
        <textarea ref={body} className={`${field} min-h-[260px] leading-7`} value={c.body} readOnly={!editable} onChange={(e) => { if (editable) set({ body: e.target.value }); }} placeholder="متن قرارداد را اینجا بنویسید، یا از «دستیار هوش مصنوعی» بخواهید پیش‌نویس بنویسد." data-contract-body />
        {!editable && <div className="mt-1 text-[10.5px] font-bold text-[#8C6F66] flex items-center gap-1"><Lock className="w-3 h-3" />{c.status === 'REVIEW' ? 'قرارداد در گردش است و متنش قفل است؛ نظرتان را کامنت بگذارید.' : 'قرارداد ثبت‌شده قفل است؛ برای اصلاح، قرارداد تازه یا الحاقیه بسازید.'}</div>}
      </div>
      {exists && (!isRegistered(c.status) || (c.comments || []).length > 0) && (
        <div className="rounded-2xl border border-[#EBDBCE] bg-white p-3 space-y-2" data-contract-comments>
          <div className="text-[11px] font-black text-[#3A241F] flex items-center gap-1.5"><MessageSquarePlus className="w-4 h-4" />کامنت‌ها ({toPersianDigits((c.comments || []).length)})</div>
          <p className="text-[10.5px] font-bold text-[#8C6F66] leading-5">{isRegistered(c.status) ? 'قرارداد ثبت و امضا شده است؛ کامنت تازه گذاشته نمی‌شود (کامنت‌های قبلی همین‌جا می‌ماند).' : 'کامنت پس از ثبت قابل ویرایش و حذف نیست.'}</p>
          {(c.comments || []).map((m) => (
            <div key={m.id} className="rounded-xl bg-[#FAF5F1] border border-[#EBDBCE] p-2.5 text-[11.5px] leading-6" data-comment>
              <div className="flex flex-wrap gap-x-2 text-[10.5px] font-black text-[#8C6F66]"><span className="text-[#3A241F]">{m.by}</span><span>{formatDateTime(m.at)}</span></div>
              {m.quote && <div className="my-1 pr-2 border-r-2 border-[#C98B6A] text-[#6B4A40] font-bold">«{m.quote}»</div>}
              <div className="font-bold text-[#3A241F] whitespace-pre-wrap">{m.text}</div>
            </div>
          ))}
          {!isRegistered(c.status) && (
            <>
          {cQuote && <div className="flex items-start gap-2 text-[11px] font-bold text-[#6B4A40] pr-2 border-r-2 border-[#C98B6A]"><span className="flex-1">«{cQuote}»</span><button type="button" aria-label="برداشتن بخش انتخاب‌شده" onClick={() => setCQuote('')} className="cursor-pointer text-[#8C6F66]"><X className="w-3.5 h-3.5" /></button></div>}
          <textarea className={`${field} min-h-[64px]`} value={cText} onChange={(e) => setCText(e.target.value)} placeholder="کامنت تازه…" data-comment-input />
          <div className="flex flex-wrap gap-2">
            <Ib icon={MessageSquarePlus} text="ثبت کامنت" onClick={() => void addComment()} busy={busy === 'comment'} disabled={!cText.trim()} tone="bg-[#6E1B1B] text-white border-[#6E1B1B] hover:bg-[#581717]" data="add-comment" />
            <Ib icon={Pencil} text="کامنت روی بخش انتخاب‌شدهٔ متن" onClick={quoteSelection} />
          </div>
            </>
          )}
        </div>
      )}

      <div><label className={label}>یادداشت داخلی</label><textarea className={`${field} min-h-[60px]`} value={c.notes || ''} disabled={!editable} onChange={(e) => set({ notes: e.target.value })} placeholder="فقط برای خودتان؛ چاپ نمی‌شود" /></div>

      {isRegistered(c.status) && c.status !== 'TERMINATED' && (rights.secretariat || isCeo) && (
        <div className="rounded-2xl border border-[#EBDBCE] bg-[#FAF5F1]/70 p-3 space-y-2" data-contract-status>
          <div className="text-[11px] font-black text-[#3A241F] flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" />وضعیت قرارداد ثبت‌شده تغییر نمی‌کند؛ فقط «فسخ» ممکن است</div>
          {!tr ? (
            <>
              <p className="text-[10.5px] font-bold text-[#8C6F66] leading-5">فسخ دو تأییدیهٔ جدا از دو نفر مختلف می‌خواهد: تأیید اول با مدیرعامل است و تأیید دوم با یک نفر دیگر از دبیرخانه.</p>
              <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="دلیل فسخ (الزامی)" />
              <Ib icon={XCircle} text="درخواست فسخ" onClick={() => void terminate('request')} busy={busy === 'term-request'} tone="bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100" />
            </>
          ) : (
            <div className="space-y-2" data-contract-terminate>
              <div className="text-[11.5px] font-bold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 leading-6">درخواست فسخ از «{tr.byName}»: {tr.reason}</div>
              <div className="text-[11px] font-bold text-[#3A241F] space-y-1">
                <div>{tr.approvals[0] ? `✓ تأیید اول: ${tr.approvals[0].byName}` : '○ تأیید اول: منتظر مدیرعامل'}</div>
                <div>{tr.approvals[1] ? `✓ تأیید دوم: ${tr.approvals[1].byName}` : '○ تأیید دوم: منتظر یک نفر دیگر'}</div>
              </div>
              <div className="flex flex-wrap gap-2">
                {((tr.approvals.length === 0 && isCeo) || (tr.approvals.length === 1 && tr.approvals[0].byId !== currentUser.id && (rights.secretariat || isCeo))) && <Ib icon={CheckCircle2} text={tr.approvals.length === 0 ? 'تأیید اول (مدیرعامل)' : 'تأیید دوم'} onClick={() => void terminate('approve')} busy={busy === 'term-approve'} tone="bg-rose-600 text-white border-rose-600 hover:bg-rose-700" />}
                {(tr.byId === currentUser.id || isCeo) && <Ib icon={X} text="لغو درخواست" onClick={() => void terminate('cancel')} busy={busy === 'term-cancel'} tone="bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-[#FAF5F1]" />}
              </div>
              {tr.approvals.length === 1 && tr.approvals[0].byId === currentUser.id && <p className="text-[10.5px] font-bold text-[#8C6F66]">تأیید دوم باید از شخص دیگری باشد.</p>}
            </div>
          )}
        </div>
      )}


      {isRegistered(c.status) && <SignedScans c={c} canRemove={rights.secretariat || currentUser.role === 'SUPER_ADMIN'} onChanged={onChanged} />}
      <ContractPayments c={c} set={set} editable={editable} canManage={mine || rights.secretariat || c.ownerId === currentUser.id} onChanged={onChanged} />
      <SignersEditor c={c} set={set} disabled={!editable} />
      {tableOpen && <TableDialog onInsert={insertAtCaret} onClose={() => setTableOpen(false)} />}

      {(c.flow || c.flowLast) && (() => {
        const f = c.flow || c.flowLast!;
        const mineNow = c.status === 'REVIEW' && c.flow?.steps[c.flow.current]?.personId === currentUser.id;
        return (
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-3 space-y-2" data-contract-flow>
            <div className="text-[11px] font-black text-indigo-900 flex items-center gap-1.5"><Repeat2 className="w-4 h-4" />{c.flow ? 'گردش قرارداد' : 'آخرین گردش (برگشت خورد)'}</div>
            <ol className="space-y-1">
              {f.steps.map((st, i) => (
                <li key={i} className="flex flex-wrap items-center gap-x-2 text-[11px] font-bold text-[#503730]">
                  <span className={`w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center ${st.status === 'approved' ? 'bg-emerald-500 text-white' : st.status === 'returned' ? 'bg-rose-500 text-white' : c.flow && i === c.flow.current ? 'bg-indigo-600 text-white' : 'bg-white border border-indigo-200 text-indigo-700'}`}>{toPersianDigits(i + 1)}</span>
                  <span className="font-black">{st.title || 'مرحله'}</span><span>{st.personName}</span>
                  <span className="text-[#8C6F66]">{st.status === 'approved' ? 'تأیید کرد' : st.status === 'returned' ? 'برگرداند' : c.flow && i === c.flow.current ? (c.flow.blocked ? 'متوقف (فرد نیست)' : 'نوبت اوست') : 'در انتظار'}</span>
                  {st.note && <span className="basis-full pr-7 text-[#6B4A40]">«{st.note}»</span>}
                </li>
              ))}
            </ol>
            {c.flow?.blocked && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 space-y-2 text-[11px] font-bold text-amber-900" data-flow-blocked>
                <div>گردش موقتاً متوقف است: «{c.flow.blocked.personName}» دیگر در سیستم نیست. مدیر سیستم برای تعیین جایگزین پیگیری می‌کند و با تعیین او، قرارداد خودکار نزد او می‌آید.</div>
                {currentUser.role === 'SUPER_ADMIN' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select className={field + ' max-w-xs'} value={sub} onChange={(e) => setSub(e.target.value)}>
                      <option value="">به‌جای او چه کسی باشد؟</option>
                      {staffList.filter((u) => u.isActive !== false && u.id !== c.flow!.blocked!.personId).map((u) => <option key={u.id} value={u.id}>{u.fullName || u.id}</option>)}
                    </select>
                    <Ib icon={CheckCircle2} text="تعیین جایگزین" onClick={() => void reassign()} busy={busy === 'reassign'} tone="bg-amber-600 text-white border-amber-600 hover:bg-amber-700" data="flow-reassign" />
                  </div>
                )}
              </div>
            )}
            {mineNow && (
              <div className="space-y-2 pt-1">
                <input className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder="توضیح (برای برگرداندن لازم است)" />
                <div className="flex flex-wrap gap-2">
                  <Ib icon={CheckCircle2} text="تأیید و ادامهٔ گردش" onClick={() => void decide('approve')} busy={busy === 'step'} tone="bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700" data="flow-approve" />
                  <Ib icon={Undo2} text="برگرداندن به نویسنده" onClick={() => void decide('return')} busy={busy === 'step'} tone="bg-white text-rose-700 border-rose-200 hover:bg-rose-50" data="flow-return" />
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {(c.history || []).length > 0 && (
        <div className="space-y-1" data-contract-history>
          <div className="text-[11px] font-black text-[#8C6F66]">تاریخچه</div>
          {(c.history || []).map((h, i) => (
            <div key={i} className="flex flex-wrap gap-x-2 text-[11px] font-bold text-[#503730]">
              <span className="text-[#8C6F66]">{formatDateTime(h.at)}</span>
              <span>{h.by}: {HISTORY_TEXT[h.action] || h.action}{h.action === 'registered' && h.note ? ` (${toPersianDigits(h.note)})` : h.note ? ` — ${h.note}` : ''}</span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};

/** «قراردادها»: the contracts of the company, and the register («دفتر ثبت») of the secretariat. */
export const ContractsView: React.FC = () => {
  const { currentUser, settings } = useAppContext();
  const [list, setList] = useState<Contract[] | null>(null);
  const [rights, setRights] = useState({ secretariat: false, seeAll: false });
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<'list' | 'register' | 'templates'>('list');
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [tplOpen, setTplOpen] = useState(false);
  const [tplView, setTplView] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [st, setSt] = useState<'all' | ContractStatus>('all');
  const [kind, setKind] = useState('all');
  const [open, setOpen] = useState<Contract | null>(null);
  const [limit, setLimit] = useState(60);

  const load = useCallback(() => {
    api.contractsList().then((r) => { setList(r.contracts); setRights(r.rights); setErr(''); }).catch((e) => setErr(e instanceof Error ? e.message : 'دریافت قراردادها ممکن نشد.'));
  }, []);
  const loadTemplates = useCallback(() => { api.contractTemplates().then((r) => setTemplates(r.templates)).catch(() => { /* the samples are optional */ }); }, []);
  useEffect(() => { load(); loadTemplates(); }, [load, loadTemplates]);

  const all = list || [];
  const shown = useMemo(() => {
    const needle = fold(q).trim();
    return all.filter((c) => (st === 'all' || c.status === st) && (kind === 'all' || c.kind === kind)
      && (!needle || fold(`${c.title} ${c.partyName} ${c.number || ''} ${c.subject || ''} ${c.ownerName || ''} ${c.authorName || ''} ${kindLabel(c.kind)}`).includes(needle)));
  }, [all, q, st, kind]);
  const awaiting = all.filter((c) => c.status === 'SUBMITTED');
  const registered = useMemo(() => all.filter((c) => c.number).sort((a, b) => (a.registeredAt || '').localeCompare(b.registeredAt || '')), [all]);
  const stats = {
    total: all.length,
    active: all.filter((c) => c.status === 'ACTIVE' || c.status === 'REGISTERED').length,
    awaiting: awaiting.length,
    soon: all.filter((c) => { const d = daysLeft(c); return d !== null && d >= 0 && d <= 30; }).length,
  };
  const create = () => setOpen(blank(currentUser));

  const exportRegister = () => downloadCsv('دفتر-ثبت-قراردادها.csv', [['شمارهٔ ثبت', 'تاریخ ثبت', 'عنوان', 'طرف قرارداد', 'نوع', `مبلغ (${unitName()})`, 'شروع', 'پایان', 'وضعیت', 'ثبت‌کننده'], ...registered.map((c) => [c.number, (c.registeredAt || '').slice(0, 10), c.title, c.partyName, kindLabel(c.kind), c.amount ? toDisplay(c.amount) : '', c.startDate || '', c.endDate || '', STATUS[c.status].label, c.registeredByName || ''])]);
  const printRegister = () => printHtml(buildRegisterHtml(registered, settings, kindLabel, (st) => STATUS[st as ContractStatus]?.label || st));

  const card = (c: Contract) => {
    const d = daysLeft(c);
    const s = STATUS[c.status];
    return (
      <button key={c.id} type="button" onClick={() => setOpen(c)} className="text-right rounded-2xl border border-[#EBDBCE] bg-white p-3.5 hover:shadow-md hover:border-[#C98B6A] transition-all cursor-pointer space-y-1.5" data-contract-card>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[13px] font-black text-[#3A241F] leading-5 line-clamp-2">{c.title}</div>
            <div className="text-[11px] font-bold text-[#8C6F66] truncate">{c.partyName || '—'} · {kindLabel(c.kind)}</div>
          </div>
          <span className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border ${s.cls}`}>{s.label}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-bold text-[#503730]">
          {c.number && <span dir="ltr" className="font-black text-[#6E1B1B]">{toPersianDigits(c.number)}</span>}
          {c.amount ? <span>{formatMoney(c.amount)} {unitName()}</span> : null}
          {c.endDate && <span>تا {formatTaskDate(c.endDate)}</span>}
          {d !== null && d >= 0 && d <= 30 && <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-black">{d === 0 ? 'امروز تمام می‌شود' : `${toPersianDigits(d)} روز مانده`}</span>}
          {d !== null && d < 0 && <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-black">سررسید گذشته</span>}
        </div>
      </button>
    );
  };

  return (
    <div className="px-4 sm:px-6 pb-8 space-y-4" dir="rtl" data-contracts-view>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-black text-lg text-[#3A241F]">قراردادها</h2>
          <p className="text-xs text-[#8C6F66] mt-0.5">همهٔ قراردادهای شرکت و دفتر ثبت دبیرخانه.</p>
        </div>
        <Ib icon={FilePlus2} text="قرارداد تازه" onClick={create} tone="bg-[#6E1B1B] text-white border-[#6E1B1B] hover:bg-[#581717]" data="new-contract" />
      </div>

      <SubTabs menu="contracts" tone="maroon" value={tab} onChange={(k) => setTab(k as 'list' | 'register' | 'templates')} tabs={[{ id: 'list', label: 'قراردادها', Icon: FileSignature, count: all.length }, { id: 'templates', label: 'نمونه‌ها', Icon: Library, count: templates.length }, ...(rights.secretariat ? [{ id: 'register', label: 'دبیرخانه', Icon: Stamp, badge: awaiting.length }] : [])]} />

      {err && <div className="py-8 text-center text-xs font-bold text-rose-600">{err}</div>}
      {!err && list === null && <div className="py-12 text-center text-xs font-bold text-gray-400">در حال بارگذاری…</div>}

      {!err && list !== null && tab === 'list' && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {([['کل قراردادها', stats.total, 'text-[#3A241F]'], ['ثبت‌شده و جاری', stats.active, 'text-emerald-700'], ['در انتظار ثبت دبیرخانه', stats.awaiting, 'text-amber-700'], ['تا ۳۰ روز دیگر تمام می‌شود', stats.soon, 'text-rose-700']] as const).map(([t, n, cls]) => (
              <div key={t} className="rounded-2xl border border-[#EBDBCE] bg-white px-3 py-2.5"><div className={`text-xl font-black ${cls}`}>{toPersianDigits(n)}</div><div className="text-[10.5px] font-bold text-[#8C6F66] leading-4">{t}</div></div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[180px]"><Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2" /><input className={`${field} pr-10`} value={q} onChange={(e) => { setQ(e.target.value); setLimit(60); }} placeholder="جستجو: عنوان، طرف قرارداد، شماره…" /></div>
            <select className={`${field} sm:w-auto`} value={st} onChange={(e) => setSt(e.target.value as typeof st)}><option value="all">همهٔ وضعیت‌ها</option>{(Object.keys(STATUS) as ContractStatus[]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}</select>
            <select className={`${field} sm:w-auto`} value={kind} onChange={(e) => setKind(e.target.value)}><option value="all">همهٔ انواع</option>{CONTRACT_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
          </div>
          {shown.length === 0 ? (
            <div className="text-center text-xs font-bold text-gray-400 py-14 bg-white border border-dashed border-[#EBDBCE] rounded-3xl">{all.length === 0 ? 'هنوز قراردادی نیست. با «قرارداد تازه» شروع کنید؛ هوش مصنوعی هم می‌تواند پیش‌نویس بنویسد.' : 'قراردادی با این شرط پیدا نشد.'}</div>
          ) : (
            <>
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">{shown.slice(0, limit).map(card)}</div>
              {shown.length > limit && <button type="button" onClick={() => setLimit((n) => n + 60)} className="w-full py-3 rounded-2xl border border-dashed border-[#EBDBCE] bg-white text-xs font-black text-[#8C6F66] cursor-pointer">{toPersianDigits(limit)} از {toPersianDigits(shown.length)} نمایش داده شد؛ ادامه…</button>}
            </>
          )}
        </>
      )}

      {!err && list !== null && tab === 'register' && rights.secretariat && (
        <div className="space-y-4" data-contract-register>
          <div className="rounded-2xl border border-[#EBDBCE] bg-[#FAF5F1]/60 px-3.5 py-3 text-[11.5px] font-bold text-[#503730] leading-6">
            دبیرخانه هر قرارداد را در «دفتر ثبت» شماره می‌دهد (مثل <b dir="ltr">{toPersianDigits('ق-1405-0001')}</b>؛ شماره هر سال از نو شروع می‌شود). قرارداد ثبت‌شده قفل است، حذف نمی‌شود و تاریخچهٔ تغییر وضعیتش نگه داشته می‌شود.
            {!rights.secretariat && ' ثبت و تغییر وضعیت فقط با کارمندان دبیرخانه است.'}
          </div>
          {awaiting.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-black text-amber-800">در انتظار ثبت ({toPersianDigits(awaiting.length)})</div>
              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">{awaiting.map(card)}</div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-black text-[#3A241F]">دفتر ثبت ({toPersianDigits(registered.length)} قرارداد)</div>
            <div className="flex gap-2"><Ib icon={Download} text="خروجی اکسل" onClick={exportRegister} disabled={registered.length === 0} /><Ib icon={Printer} text="چاپ دفتر" onClick={printRegister} disabled={registered.length === 0} /></div>
          </div>
          {registered.length === 0 ? (
            <div className="text-center text-xs font-bold text-gray-400 py-10 bg-white border border-dashed border-[#EBDBCE] rounded-3xl">هنوز قراردادی در دفتر ثبت نشده است.</div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[#EBDBCE] bg-white max-sm:hidden">
              <table className="w-full text-xs">
                <thead><tr className="bg-[#FAF5F1] text-[#8C6F66] font-black text-[11px]"><th className="p-2.5 text-right">شمارهٔ ثبت</th><th className="p-2.5 text-right">تاریخ ثبت</th><th className="p-2.5 text-right">عنوان</th><th className="p-2.5 text-right">طرف قرارداد</th><th className="p-2.5 text-right">نوع</th><th className="p-2.5 text-right">وضعیت</th></tr></thead>
                <tbody>
                  {[...registered].reverse().map((c) => (
                    <tr key={c.id} onClick={() => setOpen(c)} className="border-t border-[#F3E8DF] hover:bg-[#FAF5F1]/60 cursor-pointer font-bold text-[#3A241F]" data-register-row>
                      <td className="p-2.5 font-black text-[#6E1B1B]" dir="ltr">{toPersianDigits(c.number || '')}</td>
                      <td className="p-2.5">{c.registeredAt ? formatTaskDate(c.registeredAt.slice(0, 10)) : ''}</td>
                      <td className="p-2.5">{c.title}</td><td className="p-2.5">{c.partyName}</td><td className="p-2.5">{kindLabel(c.kind)}</td>
                      <td className="p-2.5"><span className={`px-2 py-0.5 rounded-full border text-[10px] font-black ${STATUS[c.status].cls}`}>{STATUS[c.status].label}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {registered.length > 0 && <div className="sm:hidden grid gap-3">{[...registered].reverse().map(card)}</div>}
        </div>
      )}

      {!err && list !== null && tab === 'templates' && (
        <div className="space-y-3" data-contract-templates>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11.5px] font-bold text-[#8C6F66] flex-1 min-w-[200px]">نمونه‌ها متن آماده‌اند؛ هر وقت قرارداد تازه می‌نویسید می‌توانید از یکی شروع کنید. نمونه را می‌شود با هوش مصنوعی از روی یک خلاصهٔ آزمایشی ساخت.</p>
            <Ib icon={Plus} text="نمونهٔ تازه" onClick={() => setTplOpen(true)} tone="bg-[#6E1B1B] text-white border-[#6E1B1B] hover:bg-[#581717]" data="new-template" />
          </div>
          {templates.length === 0 ? (
            <div className="text-center text-xs font-bold text-gray-400 py-12 bg-white border border-dashed border-[#EBDBCE] rounded-3xl">هنوز نمونه‌ای نیست. با «نمونهٔ تازه» یکی بسازید.</div>
          ) : (
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
              {templates.map((tp) => (
                <div key={tp.id} className="rounded-2xl border border-[#EBDBCE] bg-white p-3.5 space-y-2" data-template-card>
                  <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="text-[13px] font-black text-[#3A241F] leading-5">{tp.title}</div><div className="text-[11px] font-bold text-[#8C6F66]">{kindLabel(tp.kind)}{tp.authorName ? ` · ${tp.authorName}` : ''}</div></div>{tp.byAi && <span className="shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border bg-violet-50 text-violet-800 border-violet-200">هوش مصنوعی</span>}</div>
                  <p className={`text-[11px] font-bold text-[#6B4A40] leading-6 whitespace-pre-wrap ${tplView === tp.id ? '' : 'line-clamp-3'}`}>{tp.body}</p>
                  <div className="flex flex-wrap gap-2">
                    <Ib icon={FilePlus2} text="استفاده برای قرارداد تازه" onClick={() => setOpen({ ...blank(currentUser), title: tp.title, kind: tp.kind || 'other', body: tp.body })} data="use-template" />
                    <Ib icon={FileText} text={tplView === tp.id ? 'بستن متن' : 'دیدن متن'} onClick={() => setTplView(tplView === tp.id ? null : tp.id)} />
                    {(tp.authorId === currentUser.id || rights.secretariat) && <Ib icon={Trash2} text="حذف نمونه" tone="bg-white text-rose-700 border-rose-200 hover:bg-rose-50" onClick={() => void (async () => { if (await askConfirm('این نمونه حذف شود؟', { tone: 'danger', confirmText: 'حذف' })) { await api.contractTemplateDelete(tp.id).catch(() => undefined); loadTemplates(); } })()} />}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tplOpen && <TemplateDialog company={settings?.companyName || 'شرکت'} onClose={() => setTplOpen(false)} onSaved={loadTemplates} />}
      {open && <ContractDialog initial={open} rights={rights} templates={templates} onClose={() => setOpen(null)} onChanged={load} onTemplateSaved={loadTemplates} />}
    </div>
  );
};
