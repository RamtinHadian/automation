import React, { useMemo, useState } from 'react';
import { BookUser, Briefcase, Check, ChevronDown, Contact, Truck, User, UserCheck, Copy, Download, Pencil, PhoneCall, Printer, Search, Smartphone, Phone, Star } from 'lucide-react';
import { Customer } from '../../types';
import { fold } from '../../lib/customerSearch';
import { downloadCsv } from '../../lib/csv';
import { toPersianDigits } from '../../lib/jalali';
import { isMobileNumber } from '../../lib/customerImport';
import { matchesAll } from '../../lib/searchAll';
import { Modal, field } from './crmUi';
import { searchLine } from '../../lib/searchAll';
import { CONTACT_TYPES, contactTypeOf } from '../../lib/contactTypes';
import { useAppContext } from '../../context/AppContext';
import { CustomerForm } from './CustomerForm';
import { askConfirm } from '../../lib/confirmDialog';

// one fixed set of columns for every row, so names, types, kinds, numbers and buttons line up in straight columns
const GRID = 'grid grid-cols-[30px_minmax(0,1fr)_30px_104px_28px_28px_28px] items-center gap-1';
// without the right to call there is no call column: the rest moves to the left edge, so the names get all the room
const GRID_NO_CALL = 'grid grid-cols-[30px_minmax(0,1fr)_30px_104px_28px_28px] items-center gap-1';

const TYPE_ICON: Record<string, React.ElementType> = { CUSTOMER: User, SUPPLIER: Truck, COLLEAGUE: Briefcase, AGENT: UserCheck, OTHER: Contact };

/** The type of the person (customer, supplier, colleague…) as a small icon; for a phone-book entry a click changes the type (the list of types opens over the icon). */
const TypeBadge: React.FC<{ c: Customer; onChange?: (id: string) => void }> = ({ c, onChange }) => {
  const id = contactTypeOf(c);
  const t = CONTACT_TYPES.find((x) => x.id === id);
  const Icon = TYPE_ICON[id] || User;
  return (
    <span title={t?.label} aria-label={t?.label} className={`relative justify-self-start w-7 h-7 flex items-center justify-center rounded-full border ${t?.cls || ''}`} data-type-badge={id}>
      <Icon className="w-3.5 h-3.5" />
      {c.contactType && onChange && (
        <select value={id} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" data-contact-type-select>
          {CONTACT_TYPES.map((x) => (<option key={x.id} value={x.id}>{x.label}</option>))}
        </select>
      )}
    </span>
  );
};

type Row = { key: string; customer: Customer; number: string; kind: 'mobile' | 'landline' | 'fax'; main: boolean; line: string };

const KIND: Record<Row['kind'], { label: string; icon: React.ElementType; cls: string }> = {
  mobile: { label: 'موبایل', icon: Smartphone, cls: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  landline: { label: 'ثابت', icon: Phone, cls: 'text-sky-700 bg-sky-50 border-sky-200' },
  fax: { label: 'فکس', icon: Printer, cls: 'text-violet-700 bg-violet-50 border-violet-200' },
};

/** The phone book: every number of every customer on one searchable list. */
export const PhoneBook: React.FC<{ newPhone?: string | null; onNewDone?: () => void; customers: Customer[]; canCall: boolean; onCall: (number: string, name: string) => void; onOpenCustomer: (id: string) => void; onClose: () => void }> = ({ newPhone, onNewDone, customers, canCall, onCall, onOpenCustomer, onClose }) => {
  const [q, setQ] = useState('');
  const { setCustomers, staffList, showToast } = useAppContext();
  // a phone-book entry that is not a customer is changed here in the same full form it was made in; a customer opens its own page
  const [editing, setEditing] = useState<Customer | null>(null);
  const [kind, setKind] = useState<'all' | Row['kind']>('all');
  const [typeF, setTypeF] = useState<string>('all');
  // adding to the phone book goes through the one window of choices (customer, supplier, colleague, other) with its full forms
  const addEntry = (number: string) => {
    onClose();
    window.dispatchEvent(new CustomEvent('open-unknown-dialog', { detail: { kind: 'choose', number } }));
  };
  React.useEffect(() => {
    if (newPhone !== null && newPhone !== undefined) {
      onNewDone?.();
      addEntry(newPhone);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [copied, setCopied] = useState('');

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const c of customers) {
      (c.phones || []).forEach((p, i) => {
        const k: Row['kind'] = c.faxNumber === p ? 'fax' : isMobileNumber(p) ? 'mobile' : 'landline';
        const digits = p.replace(/\D/g, '');
        const line = fold(CONTACT_TYPES.find((t) => t.id === contactTypeOf(c))?.label || '') + ' ' + searchLine(c) + ' ' + fold(`${c.name} ${c.company || ''} ${c.firstName || ''} ${c.lastName || ''} ${p} ${digits.replace(/^0+/, '')} ${c.city || ''} ${c.province || ''} ${c.email || ''} ${(c.tags || []).join(' ')} ${c.address || ''} ${c.repName || ''} ${c.notes || ''}`);
        out.push({ key: c.id + '|' + p, customer: c, number: p, kind: k, main: i === 0, line });
      });
    }
    return out.sort((a, b) => a.customer.name.localeCompare(b.customer.name, 'fa') || Number(b.main) - Number(a.main));
  }, [customers]);

  // the search is the one used everywhere else (every field of the entry, words in any order, partial numbers, dates): it decides per person, then the number rows of those people are listed
  const found = useMemo(() => {
    if (!fold(q).trim()) return null;
    const ids = new Set<string>();
    for (const c of customers) if (matchesAll(c, q, CONTACT_TYPES.find((t) => t.id === contactTypeOf(c))?.label || '')) ids.add(c.id);
    return ids;
  }, [customers, q]);
  const searched = useMemo(() => (found ? rows.filter((r) => found.has(r.customer.id)) : rows), [rows, found]);
  const shown = useMemo(() => searched.filter((r) => (kind === 'all' || r.kind === kind) && (typeF === 'all' || contactTypeOf(r.customer) === typeF)), [searched, kind, typeF]);

  // one line per person: somebody with several numbers is shown once, with a badge «N شماره»; a click opens all his numbers
  const groups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of shown) {
      const a = m.get(r.customer.id);
      if (a) a.push(r);
      else m.set(r.customer.id, [r]);
    }
    return [...m.values()];
  }, [shown]);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const toggleOpen = (id: string) => setOpenIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const counts = { all: rows.length, mobile: rows.filter((r) => r.kind === 'mobile').length, landline: rows.filter((r) => r.kind === 'landline').length, fax: rows.filter((r) => r.kind === 'fax').length };
  const copy = (n: string) => {
    void navigator.clipboard?.writeText(n).catch(() => undefined);
    setCopied(n);
    window.setTimeout(() => setCopied(''), 1500);
  };

  let lastLetter = '';
  return (
    <>
    <Modal
      wide
      onTop
      title="دفتر تلفن مشتریان"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={() => downloadCsv('دفتر-تلفن.csv', [['نام', 'شرکت', 'شماره', 'نوع', 'اصلی', 'شهر'], ...shown.map((r) => [r.customer.name, r.customer.company || '', r.number, KIND[r.kind].label, r.main ? 'بله' : '', r.customer.city || ''])])} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-emerald-800 bg-emerald-50 border border-emerald-200 cursor-pointer">
            <Download className="w-4 h-4" />
            خروجی اکسل ({toPersianDigits(shown.length)})
          </button>
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer">بستن</button>
        </>
      }
    >
      <div className="relative">
        <Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} className={`${field} pr-10`} placeholder="جستجو با نام، شرکت، بخشی از شماره، شهر، برچسب، نشانی…" />
      </div>
      <div className="flex flex-wrap items-center gap-1.5" data-contact-filter>
        <button type="button" onClick={() => addEntry('')} className="px-3 py-1.5 rounded-xl text-[11px] font-black border border-[#6E1B1B] bg-[#6E1B1B] text-white cursor-pointer" data-phonebook-add>+ افزودن به دفتر تلفن</button>
        {[{ id: 'all', label: 'همه', cls: '' }, ...CONTACT_TYPES].map((t) => (
          <button key={t.id} type="button" onClick={() => setTypeF(t.id)} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${typeF === t.id ? 'bg-[#3A241F] text-white border-[#3A241F]' : 'bg-white border-[#EBDBCE] text-[#3A241F]'}`}>{t.label} ({toPersianDigits(t.id === 'all' ? rows.length : rows.filter((r) => contactTypeOf(r.customer) === t.id).length)})</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {(['all', 'mobile', 'landline', 'fax'] as const).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${kind === k ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`}>
            {k === 'all' ? 'همه' : KIND[k].label} ({toPersianDigits(counts[k])})
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <div className="h-[52vh] flex flex-col items-center justify-center text-center text-xs font-bold text-gray-400 border border-dashed border-[#EBDBCE] rounded-2xl">
          <BookUser className="w-8 h-8 mx-auto mb-2 opacity-40" />
          شماره‌ای پیدا نشد.
          {searched.length > 0 && <span className="mt-1 text-[11px] font-bold text-violet-700">با فیلترهای بالا نشد؛ در «همه» {toPersianDigits(searched.length)} مورد پیدا می‌شود.</span>}
        </div>
      ) : (
        <div className="border border-[#EBDBCE] rounded-2xl overflow-hidden divide-y divide-[#F3E8DF] h-[52vh] overflow-y-auto bg-white">
          {groups.slice(0, 600).map((g) => {
            const r = g[0];
            const letter = (r.customer.name.trim()[0] || '').toUpperCase();
            const head = letter !== lastLetter ? ((lastLetter = letter), letter) : '';
            const K = KIND[r.kind];
            if (g.length > 1) {
              const isOpen = openIds.has(r.customer.id);
              return (
                <React.Fragment key={r.customer.id}>
                  {head && <div className="px-4 py-1 bg-[#FAF5F1] text-[11px] font-black text-violet-700 sticky top-0">{head}</div>}
                  <div className={`pl-1 pr-3 h-[74px] ${canCall ? GRID : GRID_NO_CALL}`} data-phonebook-group>
                    <TypeBadge c={r.customer} />
                    <button type="button" onClick={() => toggleOpen(r.customer.id)} className="min-w-0 -mr-1 text-right cursor-pointer flex items-center gap-1" aria-expanded={isOpen} data-phonebook-row>
                      <ChevronDown className={`w-4 h-4 shrink-0 text-violet-600 transition-transform ${isOpen ? '' : '-rotate-90'}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-black text-[#3A241F] leading-5 break-words line-clamp-2">{r.customer.name}</span>
                        <span className="block text-[10px] font-bold text-[#8C6F66] truncate">{[r.customer.company && r.customer.company !== r.customer.name ? r.customer.company : '', r.customer.city].filter(Boolean).join(' · ')}</span>
                      </span>
                    </button>
                    <button type="button" onClick={() => toggleOpen(r.customer.id)} className="col-span-2 justify-self-start flex items-center gap-1 text-[10px] font-black px-2.5 py-1 rounded-full border border-amber-300 bg-amber-50 text-amber-800 cursor-pointer" data-phonebook-count>
                      <Phone className="w-3 h-3" />
                      {toPersianDigits(g.length)} شماره
                    </button>
                    <button type="button" onClick={() => (r.customer.contactType ? setEditing(r.customer) : onOpenCustomer(r.customer.id))} title={r.customer.contactType ? 'ویرایش' : 'باز کردن پروندهٔ مشتری'} className="shrink-0 w-7 h-8 flex items-center justify-center rounded-lg text-[#8C6F66] hover:bg-[#FAF5F1] cursor-pointer" data-phonebook-edit>
                      <Pencil className="w-4 h-4" />
                    </button>
                    <span />
                    {canCall && <span />}
                  </div>
                  {isOpen && (
                    <div className="px-3 py-2.5 bg-[#FDFAF7] grid grid-cols-2 gap-2" data-phonebook-numbers>
                      {g.map((x) => {
                        const KK = KIND[x.kind];
                        return (
                          <div key={x.key} className="flex items-center gap-1.5 rounded-xl border border-[#EBDBCE] bg-white pl-1 pr-2.5 py-1 min-w-0" data-phonebook-number>
                            {x.main && <Star className="w-3 h-3 fill-amber-400 text-amber-500 shrink-0" />}
                            <span title={KK.label} aria-label={KK.label} className={`shrink-0 w-7 h-7 flex items-center justify-center rounded-full border ${KK.cls}`}><KK.icon className="w-3.5 h-3.5" /></span>
                            <span className="flex-1 whitespace-nowrap text-[13px] font-black text-[#3A241F] text-right" dir="ltr">{toPersianDigits(x.number)}</span>
                            <button type="button" onClick={() => copy(x.number)} title="کپی شماره" className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg text-[#8C6F66] hover:bg-[#FAF5F1] cursor-pointer">
                              {copied === x.number ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                            </button>
                            {canCall && x.kind !== 'fax' ? (
                              <button type="button" onClick={() => onCall(x.number, x.customer.name)} title="تماس با یک کلیک" className="shrink-0 w-7 h-7 flex items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer">
                                <PhoneCall className="w-4 h-4" />
                              </button>
                            ) : <span className="w-7 h-7 shrink-0" />}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </React.Fragment>
              );
            }
            return (
              <React.Fragment key={r.key}>
                {head && <div className="px-4 py-1 bg-[#FAF5F1] text-[11px] font-black text-violet-700 sticky top-0">{head}</div>}
                <div className={`pl-1 pr-3 h-[74px] ${canCall ? GRID : GRID_NO_CALL}`}>
                  <TypeBadge c={r.customer} onChange={(v) => setCustomers((prev) => prev.map((x) => (x.id === r.customer.id ? { ...x, contactType: v === 'CUSTOMER' ? undefined : (v as Customer['contactType']), updatedAt: new Date().toISOString() } : x)))} />
                  <button type="button" onClick={() => (r.customer.contactType ? setEditing(r.customer) : onOpenCustomer(r.customer.id))} className="min-w-0 -mr-1 text-right cursor-pointer" data-phonebook-row>
                    <div className="text-xs font-black text-[#3A241F] leading-5 flex items-start gap-0.5">
                      {r.main && <Star className="w-3 h-3 mt-1 fill-amber-400 text-amber-500 shrink-0" />}
                      <span className="min-w-0 break-words line-clamp-2">{r.customer.name}</span>
                    </div>
                    <div className="text-[10px] font-bold text-[#8C6F66] truncate">{[r.customer.company && r.customer.company !== r.customer.name ? r.customer.company : '', r.customer.city].filter(Boolean).join(' · ')}</div>
                  </button>
                  <span title={K.label} aria-label={K.label} className={`justify-self-start w-7 h-7 flex items-center justify-center rounded-full border ${K.cls}`}><K.icon className="w-3.5 h-3.5" /></span>
                  <span className="justify-self-end whitespace-nowrap text-xs font-black text-[#3A241F]" dir="ltr">{toPersianDigits(r.number)}</span>
                  <button type="button" onClick={() => (r.customer.contactType ? setEditing(r.customer) : onOpenCustomer(r.customer.id))} title={r.customer.contactType ? 'ویرایش' : 'باز کردن پروندهٔ مشتری'} className="shrink-0 w-7 h-8 flex items-center justify-center rounded-lg text-[#8C6F66] hover:bg-[#FAF5F1] cursor-pointer" data-phonebook-edit>
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button type="button" onClick={() => copy(r.number)} title="کپی شماره" className="shrink-0 w-7 h-8 flex items-center justify-center rounded-lg text-[#8C6F66] hover:bg-[#FAF5F1] cursor-pointer">
                    {copied === r.number ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                  {canCall && r.kind !== 'fax' && (
                    <button type="button" onClick={() => onCall(r.number, r.customer.name)} title="تماس با یک کلیک" className="shrink-0 w-7 h-8 flex items-center justify-center rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer">
                      <PhoneCall className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </React.Fragment>
            );
          })}
        </div>
      )}
      {groups.length > 600 && <div className="text-[11px] font-bold text-[#8C6F66] text-center">۶۰۰ نفر اول نشان داده شد؛ جستجو را دقیق‌تر کنید یا خروجی اکسل بگیرید.</div>}
    </Modal>
    {editing && (
      <CustomerForm
        initial={editing}
        isNew={false}
        staff={staffList}
        customers={customers}
        canDelete
        contactKind={(editing.contactType || 'OTHER') as 'SUPPLIER' | 'COLLEAGUE' | 'AGENT' | 'OTHER'}
        onClose={() => setEditing(null)}
        onSave={(c) => {
          setCustomers((prev) => prev.map((x) => (x.id === c.id ? { ...c, name: c.name.trim(), updatedAt: new Date().toISOString() } : x)));
          showToast(`تغییرات «${c.name.trim()}» ذخیره شد.`);
          setEditing(null);
        }}
        onDelete={async () => {
          if (!(await askConfirm(`«${editing.name}» از دفتر تلفن حذف شود؟`, { tone: 'danger', confirmText: 'حذف از دفتر تلفن' }))) return;
          setCustomers((prev) => prev.filter((x) => x.id !== editing.id));
          setEditing(null);
        }}
      />
    )}
    </>
  );
};
