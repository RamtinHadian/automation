import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Lock, Search, ShieldCheck } from 'lucide-react';
import { Department, User } from '../../types';
import { COLUMNS, Column, MENUS, adminHideId, colOn, colPatch, colPatchMany, isAdminUser } from '../../lib/permissions';
import { toPersianDigits } from '../../lib/jalali';
import { askConfirm } from '../../lib/confirmDialog';
import { useAppContext } from '../../context/AppContext';
import { PersonPicker, staffItems } from '../common/PersonPicker';
import { api, WhState } from '../../lib/api';
import { useSepidarConnected } from '../../lib/sepidarCustomerFields';
import { matchesAll } from '../../lib/searchAll';
import { InvoiceRightsDialog, invoiceSummary } from './InvoiceRightsDialog';
import { MenuRightsDialog } from './MenuRightsDialog';

const ROLE_LABEL: Record<string, string> = { SUPER_ADMIN: 'مدیر ارشد', DEPT_ADMIN: 'مدیر واحد', STAFF: 'کارمند' };

/**
 * One row per employee; the columns are every menu of the application, each followed by its sub-menus (lib/permissions.ts).
 * A tick gives the right and is saved at once. A sub-menu is open by default and a person sees it only when the menu itself is open for them.
 */
/** Under the name: whose customers this person works with (a tap re-opens the choosing window). */
/** Under the name of a person who may issue invoices: for whom, and how many limits; opens the window of all the invoice rights. */
const InvoiceChip: React.FC<{ u: User; users: User[]; onOpen: () => void }> = ({ u, users, onOpen }) => (
  <button type="button" onClick={onOpen} className="mt-1 ml-1 text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5 cursor-pointer" data-invoice-rights-chip>{invoiceSummary(u, users)}</button>
);

const TeamCrmChip: React.FC<{ u: User; users: User[]; onOpen: () => void }> = ({ u, users, onOpen }) => {
  const n = (u.crmTeamIds || []).filter((id) => users.some((x) => x.id === id)).length;
  const m = (u.crmCustomerIds || []).length;
  return (
    <button type="button" onClick={onOpen} className="mt-1 text-[10px] font-black text-violet-700 bg-violet-50 border border-violet-200 rounded-full px-2 py-0.5 cursor-pointer" data-team-crm-chip>
      {u.canSeeTeamCrm ? `مشتریان: ${n === 0 ? 'همهٔ همکاران' : `${toPersianDigits(n)} همکار`}` : 'مشتریان مشخص'}{m > 0 ? ` · ${toPersianDigits(m)} مشتری` : ''}
    </button>
  );
};

/** The window that opens in the middle of the page when «مشتریان همکاران» is ticked: «همهٔ همکاران», or the names whose customers are visible. */
const TeamCrmDialog: React.FC<{ u: User; users: User[]; onSave: (ids: string[], customerIds: string[], seesTeam: boolean) => void; onClose: () => void }> = ({ u, users, onSave, onClose }) => {
  const { customers } = useAppContext();
  const [tab, setTab] = useState<'people' | 'customers'>(u.canSeeTeamCrm ? 'people' : 'customers');
  const [cq, setCq] = useState('');
  const [cust, setCust] = useState<string[]>(u.crmCustomerIds || []);
  const custShown = (cq.trim() ? customers.filter((c) => matchesAll(c, cq)) : customers).slice(0, 200);
  const people = users.filter((x) => x.isActive !== false && x.id !== u.id);
  const [all, setAll] = useState(!!u.canSeeTeamCrm && (u.crmTeamIds || []).length === 0);
  const [picked, setPicked] = useState<string[]>((u.crmTeamIds || []).filter((id) => people.some((x) => x.id === id)));
  const [q, setQ] = useState('');
  const shown = q.trim() ? people.filter((x) => matchesAll(x, q)) : people;
  const toggle = (id: string) => {
    setAll(false);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  };
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return createPortal(
    <div className="fixed inset-0 z-[360] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3" onMouseDown={(e) => { stop(e); onClose(); }} onClick={stop} data-team-crm-dialog>
      <div dir="rtl" onMouseDown={stop} className="bg-white rounded-3xl shadow-2xl w-full max-w-md flex flex-col border border-[#EBDBCE] text-right max-h-[85vh]">
        <div className="px-5 py-3.5 border-b border-[#EBDBCE]">
          <h3 className="font-black text-sm text-[#3A241F]">مشتریان کدام همکاران برای «{u.fullName}» دیده شود؟</h3>
          <p className="text-[11px] text-[#8C6F66] mt-1">نام همکاران را انتخاب کنید یا «همهٔ همکاران» را بزنید.</p>
          <p className="text-[11px] font-black text-violet-700 mt-1.5" data-team-summary>
            «{u.fullName}» مشتریان {all ? 'همهٔ همکاران' : picked.length === 0 ? 'هیچ همکاری (فقط مشتری‌های خودش)' : people.filter((x) => picked.includes(x.id)).map((x) => x.fullName).slice(0, 5).join('، ') + (picked.length > 5 ? ` و ${toPersianDigits(picked.length - 5)} نفر دیگر` : '')} را می‌بیند (به‌علاوهٔ مشتریان خودش).
          </p>
        </div>
        <div className="px-4 pt-3 flex gap-1.5" data-team-tabs>
          {([['people', 'مشتریان همکاران'], ['customers', `مشتری‌های مشخص${cust.length ? ' (' + toPersianDigits(cust.length) + ')' : ''}`]] as const).map(([id, l]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`flex-1 px-3 py-2 rounded-xl text-[11px] font-black border cursor-pointer ${tab === id ? 'bg-[#6E1B1B] text-white border-[#6E1B1B]' : 'bg-white border-[#EBDBCE] text-[#3A241F]'}`}>{l}</button>
          ))}
        </div>
        {tab === 'people' ? (
          <>
        <div className="px-4 pt-3 space-y-2">
          <button type="button" onClick={() => { setAll(!all); setPicked([]); }} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-xs font-black cursor-pointer ${all ? 'bg-[#F6D9CD] border-[#C98B6A]' : 'bg-white border-[#EBDBCE] hover:bg-[#FAF5F1]'}`} data-team-all>
            <span className={`w-5 h-5 rounded-md flex items-center justify-center ${all ? 'bg-[#6E1B1B] text-white' : 'border border-[#EBDBCE]'}`}>{all && <Check className="w-3.5 h-3.5" />}</span>
            همهٔ همکاران
          </button>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجوی نام…" className="w-full px-3 py-2.5 min-h-[42px] bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs outline-hidden focus:border-[#6E1B1B]" />
        </div>
        <div className="p-3 overflow-y-auto flex-1 space-y-1">
          {shown.map((x) => {
            const on = picked.includes(x.id);
            return (
              <button key={x.id} type="button" onClick={() => toggle(x.id)} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-right cursor-pointer ${on ? 'bg-[#F6D9CD]' : 'hover:bg-[#FAF5F1]'}`}>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-black text-[#3A241F] truncate">{x.fullName}</span>
                  {x.departmentName && <span className="block text-[10px] text-[#8C6F66] truncate">{x.departmentName}</span>}
                </span>
                <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${on ? 'bg-[#6E1B1B] text-white' : 'border border-[#EBDBCE]'}`}>{on && <Check className="w-3.5 h-3.5" />}</span>
              </button>
            );
          })}
          {shown.length === 0 && <div className="py-6 text-center text-xs font-bold text-gray-400">موردی پیدا نشد.</div>}
        </div>
          </>
        ) : (
          <>
        <div className="px-4 pt-3 space-y-2">
          <p className="text-[11px] text-[#8C6F66] leading-5">علاوه بر مشتری‌هایی که خودش ساخته، به این مشتری‌ها هم دسترسی داشته باشد (مشتری، فرصت و پیگیری‌هایشان). به مشتریان همکاران نیازی نیست.</p>
          <input value={cq} onChange={(e) => setCq(e.target.value)} placeholder="جستجوی مشتری…" className="w-full px-3 py-2.5 min-h-[42px] bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs outline-hidden focus:border-[#6E1B1B]" />
        </div>
        <div className="p-3 overflow-y-auto flex-1 space-y-1" data-team-customers>
          {custShown.map((c) => {
            const on = cust.includes(c.id);
            return (
              <button key={c.id} type="button" onClick={() => setCust((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : [...p, c.id]))} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-right cursor-pointer ${on ? 'bg-[#F6D9CD]' : 'hover:bg-[#FAF5F1]'}`}>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-black text-[#3A241F] truncate">{c.name}</span>
                  {(c.company || c.ownerName) && <span className="block text-[10px] text-[#8C6F66] truncate">{[c.company && c.company !== c.name ? c.company : '', c.ownerName ? 'مسئول: ' + c.ownerName : ''].filter(Boolean).join(' · ')}</span>}
                </span>
                <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${on ? 'bg-[#6E1B1B] text-white' : 'border border-[#EBDBCE]'}`}>{on && <Check className="w-3.5 h-3.5" />}</span>
              </button>
            );
          })}
          {custShown.length === 0 && <div className="py-6 text-center text-xs font-bold text-gray-400">مشتری‌ای پیدا نشد.</div>}
        </div>
          </>
        )}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-[#EBDBCE]">
          <span className="text-[11px] font-bold text-[#8C6F66]">{tab === 'customers' ? `${toPersianDigits(cust.length)} مشتری انتخاب شده` : all ? 'همهٔ همکاران' : picked.length === 0 ? 'هیچ همکاری (فقط مشتری‌های خودش)' : `${toPersianDigits(picked.length)} همکار انتخاب شده`}</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-black border border-[#EBDBCE] cursor-pointer">انصراف</button>
            <button type="button" onClick={() => { onSave(all ? [] : picked, cust, all || picked.length > 0); onClose(); }} className="px-5 py-2 rounded-xl text-xs font-black text-white bg-[#6E1B1B] disabled:opacity-50 cursor-pointer" data-team-save>تأیید</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

/** Under the name of a person who may enter «انبار»: which warehouses, and which single products with their own ticks for the stock and the price. */
const WhChip: React.FC<{ u: User; onOpen: (tab: 'wh' | 'prod' | 'groups') => void }> = ({ u, onOpen }) => {
  const g = (u.whGroups || []).length;
  const w = (u.whWarehouseIds || []).length;
  const pr = (u.whProducts || []).length;
  const cls = 'mt-1 ml-1 text-[10px] font-black text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 cursor-pointer';
  return (
    <>
      {w > 0 && <button type="button" onClick={() => onOpen('wh')} className={cls} data-wh-chip>فقط {toPersianDigits(w)} انبار</button>}
      {g > 0 && <button type="button" onClick={() => onOpen('groups')} className={cls} data-group-chip>فقط {toPersianDigits(g)} گروه کالا</button>}
      {pr > 0 && <button type="button" onClick={() => onOpen('prod')} className={cls} data-prod-chip>فقط {toPersianDigits(pr)} کالا</button>}
    </>
  );
};

type WhRule = { id: string; qty: boolean; price: boolean };

const WhDialog: React.FC<{ u: User; tab0?: 'wh' | 'prod' | 'groups'; onSave: (warehouses: string[], products: WhRule[], groups: string[]) => void; onClose: () => void }> = ({ u, tab0 = 'wh', onSave, onClose }) => {
  const [grps, setGrps] = useState<string[]>(u.whGroups || []);
  const [gq, setGq] = useState('');
  const [data, setData] = useState<WhState | null>(null);
  const [wq, setWq] = useState('');
  const [err, setErr] = useState('');
  const tab = tab0;
  const [whs, setWhs] = useState<string[]>(u.whWarehouseIds || []);
  const [prods, setProds] = useState<WhRule[]>(u.whProducts || []);
  const [q, setQ] = useState('');
  React.useEffect(() => {
    api.warehouse().then(setData).catch((e) => setErr(e instanceof Error ? e.message : 'بارگیری نشد'));
  }, []);
  // the product groups of the warehouse (as Sepidar has them): how many products each holds and a few names, because a group is often only a number
  const groupList = useMemo(() => {
    const m = new Map<string, { name: string; count: number; samples: string[] }>();
    for (const p of data?.products || []) {
      const name = p.group || 'بدون گروه';
      const g = m.get(name) || { name, count: 0, samples: [] };
      g.count++;
      if (g.samples.length < 2) g.samples.push(p.title);
      m.set(name, g);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'fa', { numeric: true }));
  }, [data]);
  const shownGroups = groupList.filter((g) => !gq.trim() || matchesAll({ name: g.name, samples: g.samples.join(' ') }, gq));
  const allGroupsOn = groupList.length > 0 && groupList.every((g) => grps.includes(g.name));
  const allWhsOn = (data?.warehouses || []).length > 0 && (data?.warehouses || []).every((w) => whs.includes(w.id));
  // a person with no limit is shown with everything ticked (that is what «no limit» means); unticking some makes the limit
  React.useEffect(() => {
    if (!data) return;
    if ((u.whGroups || []).length === 0) setGrps(groupList.map((g) => g.name));
    if ((u.whWarehouseIds || []).length === 0) setWhs(data.warehouses.map((w) => w.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const list = (data?.products || []).filter((p) => !q.trim() || matchesAll(p, q)).slice(0, 300);
  const rule = (id: string) => prods.find((x) => x.id === id);
  const setRule = (id: string, patch: Partial<WhRule> | null) =>
    setProds((cur) => (patch === null ? cur.filter((x) => x.id !== id) : cur.some((x) => x.id === id) ? cur.map((x) => (x.id === id ? { ...x, ...patch } : x)) : [...cur, { id, qty: true, price: false, ...patch }]));
  const allQty = prods.length > 0 && prods.every((x) => x.qty);
  const allPrice = prods.length > 0 && prods.every((x) => x.price);
  const box = (on: boolean) => `w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${on ? 'bg-[#D97706] text-white' : 'border border-[#EBDBCE]'}`;
  return createPortal(
    <div className="fixed inset-0 z-[360] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3" onMouseDown={(e) => { stop(e); onClose(); }} onClick={stop} data-wh-dialog>
      <div dir="rtl" onMouseDown={stop} className="bg-white rounded-3xl shadow-2xl w-full max-w-lg flex flex-col border border-[#EBDBCE] text-right max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-[#EBDBCE]">
          <h3 className="font-black text-sm text-[#3A241F]">{tab0 === 'groups' ? 'گروه‌های کالای' : tab0 === 'wh' ? 'انبارهای' : 'کالاهای'} «{u.fullName}»</h3>
          <p className="text-[11px] text-[#8C6F66] mt-1 leading-5">{tab0 === 'groups' ? 'هیچ گروهی انتخاب نشود یعنی همهٔ گروه‌ها را می‌بیند. با انتخاب گروه، فقط کالاهای همان گروه‌ها (موجودی، اسناد و کارت کالا) برایش باز است.' : tab0 === 'wh' ? 'هیچ انباری انتخاب نشود یعنی همهٔ انبارها.' : 'هیچ کالایی انتخاب نشود یعنی همهٔ کالاها (به‌علاوهٔ گروه‌هایی که در ویرایش کاربر تیک خورده). برای هر کالا می‌توانید موجودی و قیمت را جدا باز کنید.'}</p>
        </div>
        {err && <div className="px-5 pt-3 text-xs font-bold text-rose-600">{err}</div>}
        {tab === 'groups' ? (
          <div className="p-3 overflow-y-auto flex-1 space-y-2" data-wh-groups-dialog>
            <input value={gq} onChange={(e) => setGq(e.target.value)} placeholder="جستجوی گروه (نام گروه یا نام یکی از کالاها)…" className="w-full px-3 py-2.5 min-h-[42px] bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] focus:border-[#D97706] focus:outline-none" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setGrps((c) => [...new Set([...c, ...shownGroups.map((g) => g.name)])])} className="px-3 py-1.5 rounded-lg text-[11px] font-black border border-amber-300 text-amber-800 cursor-pointer" data-wh-groups-all>انتخاب همه{gq.trim() ? ' (نتیجهٔ جست‌وجو)' : ''}</button>
              <button type="button" onClick={() => setGrps((c) => (gq.trim() ? c.filter((x) => !shownGroups.some((g) => g.name === x)) : []))} className="px-3 py-1.5 rounded-lg text-[11px] font-black border border-[#EBDBCE] text-[#8C6F66] cursor-pointer">برداشتن همه</button>
            </div>
            <button type="button" role="checkbox" aria-checked={allGroupsOn} onClick={() => setGrps(allGroupsOn ? [] : groupList.map((g) => g.name))} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-xs font-black cursor-pointer ${allGroupsOn ? 'bg-amber-50 border-amber-300 text-amber-900' : 'border-[#EBDBCE] text-[#3A241F]'}`} data-wh-groups-master>
              <span className={box(allGroupsOn)}>{allGroupsOn && <Check className="w-3.5 h-3.5" />}</span>
              همهٔ گروه‌ها (تیک بخورد همه انتخاب می‌شود، برداشته شود همه برداشته می‌شود)
            </button>
            {grps.length === 0 && groupList.length > 0 && <p className="text-[10.5px] font-bold text-amber-800 leading-5">هیچ گروهی تیک نخورده؛ اگر همین‌طور تأیید کنید، محدودیتی نیست و همهٔ گروه‌ها دیده می‌شود.</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {shownGroups.map((g) => {
                const on = grps.includes(g.name);
                return (
                  <button key={g.name} type="button" role="checkbox" aria-checked={on} onClick={() => setGrps((c) => (c.includes(g.name) ? c.filter((x) => x !== g.name) : [...c, g.name]))} className={`flex items-center gap-3 px-3 py-2.5 rounded-xl border text-right cursor-pointer ${on ? 'bg-amber-50 border-amber-300' : 'border-[#EBDBCE] hover:bg-[#FAF5F1]'}`} data-wh-group={g.name}>
                    <span className={box(on)}>{on && <Check className="w-3.5 h-3.5" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-black text-[#3A241F] truncate">{g.name}</span>
                      <span className="block text-[10px] text-[#8C6F66] truncate">{toPersianDigits(g.count)} کالا · {g.samples.join('، ')}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {data && shownGroups.length === 0 && <div className="py-6 text-center text-xs font-bold text-gray-400">گروهی پیدا نشد.</div>}
          </div>
        ) : tab === 'wh' ? (
          <div className="p-3 overflow-y-auto flex-1 space-y-1">
            <input value={wq} onChange={(e) => setWq(e.target.value)} placeholder="جستجوی انبار…" className="w-full mb-1 px-3 py-2.5 min-h-[42px] bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs outline-hidden focus:border-[#D97706]" />
            <div className="flex gap-2 pb-1">
              <button type="button" onClick={() => setWhs((data?.warehouses || []).filter((w) => !wq.trim() || matchesAll(w, wq)).map((w) => w.id))} className="px-3 py-1.5 rounded-lg text-[11px] font-black border border-amber-300 text-amber-800 cursor-pointer" data-wh-select-all>انتخاب همه</button>
              <button type="button" onClick={() => setWhs([])} className="px-3 py-1.5 rounded-lg text-[11px] font-black border border-[#EBDBCE] text-[#8C6F66] cursor-pointer">برداشتن همه</button>
            </div>
            <button type="button" role="checkbox" aria-checked={allWhsOn} onClick={() => setWhs(allWhsOn ? [] : (data?.warehouses || []).map((w) => w.id))} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-xs font-black cursor-pointer ${allWhsOn ? 'bg-amber-50 border-amber-300' : 'bg-white border-[#EBDBCE]'}`} data-wh-master>
              <span className={box(allWhsOn)}>{allWhsOn && <Check className="w-3.5 h-3.5" />}</span>
              همهٔ انبارها (تیک بخورد همه انتخاب می‌شود، برداشته شود همه برداشته می‌شود)
            </button>
            {whs.length === 0 && (data?.warehouses || []).length > 0 && <p className="text-[10.5px] font-bold text-amber-800 leading-5">هیچ انباری تیک نخورده؛ اگر همین‌طور تأیید کنید، محدودیتی نیست و همهٔ انبارها دیده می‌شود.</p>}
            {(data?.warehouses || []).filter((w) => !wq.trim() || matchesAll(w, wq)).map((w) => {
              const on = whs.includes(w.id);
              return (
                <button key={w.id} type="button" onClick={() => setWhs((p) => (p.includes(w.id) ? p.filter((x) => x !== w.id) : [...p, w.id]))} className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-right cursor-pointer ${on ? 'bg-amber-50' : 'hover:bg-[#FAF5F1]'}`}>
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-black text-[#3A241F] truncate">{w.title}</span>
                    {w.location && <span className="block text-[10px] text-[#8C6F66] truncate">{w.location}</span>}
                  </span>
                  <span className={box(on)}>{on && <Check className="w-3.5 h-3.5" />}</span>
                </button>
              );
            })}
            {data && data.warehouses.length === 0 && <div className="py-6 text-center text-xs font-bold text-gray-400">انباری تعریف نشده است.</div>}
          </div>
        ) : (
          <>
            <div className="px-4 pt-3 space-y-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجوی کالا (نام یا کد)…" className="w-full px-3 py-2.5 min-h-[42px] bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs outline-hidden focus:border-[#D97706]" />
              <div className="flex gap-2">
                <button type="button" onClick={() => setProds((c) => [...c, ...list.filter((p) => !c.some((x) => x.id === p.id)).map((p) => ({ id: p.id, qty: true, price: false }))])} className="px-3 py-1.5 rounded-lg text-[11px] font-black border border-amber-300 text-amber-800 cursor-pointer" data-wh-prod-all>انتخاب همه{q.trim() ? ' (نتیجهٔ جست‌وجو)' : ''}</button>
                <button type="button" onClick={() => setProds((c) => (q.trim() ? c.filter((x) => !list.some((p) => p.id === x.id)) : []))} className="px-3 py-1.5 rounded-lg text-[11px] font-black border border-[#EBDBCE] text-[#8C6F66] cursor-pointer">برداشتن همه</button>
              </div>
              {prods.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-black text-[#3A241F]" data-wh-all>
                  <span className="text-[#8C6F66]">برای همهٔ کالاهای انتخاب‌شده:</span>
                  <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={allQty} onChange={(e) => setProds((c) => c.map((x) => ({ ...x, qty: e.target.checked })))} />موجودی</label>
                  <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={allPrice} onChange={(e) => setProds((c) => c.map((x) => ({ ...x, price: e.target.checked })))} />قیمت (همراه موجودی)</label>
                </div>
              )}
            </div>
            <div className="p-3 overflow-y-auto flex-1 space-y-1" data-wh-products>
              {list.map((p) => {
                const r = rule(p.id);
                return (
                  <div key={p.id} className={`flex items-center gap-2 px-3 py-2 rounded-xl ${r ? 'bg-amber-50' : 'hover:bg-[#FAF5F1]'}`}>
                    <button type="button" onClick={() => setRule(p.id, r ? null : {})} className="flex items-center gap-3 flex-1 min-w-0 text-right cursor-pointer">
                      <span className={box(!!r)}>{r && <Check className="w-3.5 h-3.5" />}</span>
                      <span className="min-w-0">
                        <span className="block text-xs font-black text-[#3A241F] truncate">{p.title}</span>
                        <span className="block text-[10px] text-[#8C6F66] truncate">{[p.code, p.group].filter(Boolean).join(' · ')}</span>
                      </span>
                    </button>
                    {r && (
                      <span className="flex items-center gap-2 text-[10px] font-black shrink-0">
                        <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={r.qty} onChange={(e) => setRule(p.id, { qty: e.target.checked })} />موجودی</label>
                        <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={r.price} onChange={(e) => setRule(p.id, { price: e.target.checked })} />قیمت</label>
                      </span>
                    )}
                  </div>
                );
              })}
              {data && list.length === 0 && <div className="py-6 text-center text-xs font-bold text-gray-400">کالایی پیدا نشد.</div>}
            </div>
          </>
        )}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-[#EBDBCE]">
          <span className="text-[11px] font-bold text-[#8C6F66]">
            {tab === 'groups' ? (grps.length === 0 || allGroupsOn ? 'همهٔ گروه‌ها' : `${toPersianDigits(grps.length)} گروه`) : tab === 'wh' ? (whs.length === 0 || allWhsOn ? 'همهٔ انبارها' : `${toPersianDigits(whs.length)} انبار`) : prods.length ? `${toPersianDigits(prods.length)} کالای مشخص` : 'همهٔ کالاها'}
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-black border border-[#EBDBCE] cursor-pointer">انصراف</button>
            <button type="button" onClick={() => { onSave(tab === 'wh' ? (allWhsOn ? [] : whs) : (u.whWarehouseIds || []), tab === 'prod' ? prods : (u.whProducts || []), tab === 'groups' ? (allGroupsOn ? [] : grps) : (u.whGroups || [])); onClose(); }} className="px-5 py-2 rounded-xl text-xs font-black text-white bg-[#D97706] cursor-pointer" data-wh-save>تأیید</button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export const PermissionMatrix: React.FC<{ users: User[]; departments: Department[]; onUpdateUser: (id: string, updates: Partial<User>) => void }> = ({ users: savedUsers, departments, onUpdateUser: commitUser }) => {
  const { showToast } = useAppContext();
  // every tick goes to a DRAFT: nothing is saved or changes for anybody until «ذخیره» is pressed
  const [pending, setPending] = useState<Record<string, Partial<User>>>({});
  const users = useMemo(() => savedUsers.map((u) => (pending[u.id] ? { ...u, ...pending[u.id] } : u)), [savedUsers, pending]);
  const onUpdateUser = (id: string, updates: Partial<User>) => setPending((p) => ({ ...p, [id]: { ...(p[id] || {}), ...updates } }));
  const pendingIds = Object.keys(pending);
  const saveAll = () => { pendingIds.forEach((id) => commitUser(id, pending[id])); setPending({}); showToast('مجوزها ذخیره و اعمال شد.'); };
  const sepidarOn = useSepidarConnected();
  const [whDlg, setWhDlg] = useState<{ u: User; tab: 'wh' | 'prod' | 'groups' } | null>(null);
  const [teamDlg, setTeamDlg] = useState<User | null>(null);
  const [invDlg, setInvDlg] = useState<User | null>(null);
  /** the page with every right of one menu for one person (id of the person: always read live from `users`) */
  const [menuDlg, setMenuDlg] = useState<{ uid: string; menuId: string } | null>(null);
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [onlyStaff, setOnlyStaff] = useState(false);
  // the section (a menu with its sub-menus) opened in its own page; the overview shows the sections only, so nothing is boxed inside another box
  const [sec, setSec] = useState<string | null>(null);
  const [secQ, setSecQ] = useState('');

  const rows = useMemo(() => {
    return users
      .filter((u) => u.isActive !== false)
      .filter((u) => !dept || u.departmentId === dept)
      .filter((u) => !onlyStaff || !isAdminUser(u))
      .filter((u) => matchesAll(u, q))
      .sort((a, b) => Number(isAdminUser(a)) - Number(isAdminUser(b)) || a.fullName.localeCompare(b.fullName, 'fa'));
  }, [users, q, dept, onlyStaff]);

  const people = rows.filter((u) => !isAdminUser(u));
  const toneOf = (menuId: string) => MENUS.find((m) => m.id === menuId)!.tone;
  const menuOpen = (u: User, menuId: string) => {
    const m = MENUS.find((x) => x.id === menuId)!;
    if (m.main) return colOn(u, COLUMNS.find((c) => c.id === m.main!.id)!);
    if (m.id === 'sepidar') return m.subs.some((s) => colOn(u, COLUMNS.find((c) => c.id === s.id)!));
    return true;
  };

  // An administrator can be kept from seeing a menu or a sub-menu too (the ticks of the role itself, the flagged ones, stay)
  const adminEditable = (c: Column) => c.isMain || !c.def;
  const adminOn = (u: User, c: Column) => !(u.hiddenSub || []).includes(adminHideId(c));
  const toggle = (u: User, c: Column) => {
    if (c.id === 'warehouse.groups' && !isAdminUser(u)) {
      setWhDlg({ u, tab: 'groups' }); // a click always opens the window where the groups are chosen
      return;
    }
    if (isAdminUser(u)) {
      const id = adminHideId(c);
      const on = !adminOn(u, c);
      const cur = (u.hiddenSub || []).filter((x) => x !== id);
      onUpdateUser(u.id, { hiddenSub: on ? cur : [...cur, id] });
      showToast(`«${c.label}» برای ${u.fullName} ${on ? 'نمایش داده می‌شود' : 'نمایش داده نمی‌شود'}.`);
      return;
    }
    const on = !colOn(u, c);
    onUpdateUser(u.id, colPatch(u, c, on));
    if (on && c.id === 'warehouse.warehouses') setWhDlg({ u, tab: 'wh' });
    if (on && c.id === 'warehouse.products') setWhDlg({ u, tab: 'prod' });
    if (on && c.id === 'warehouse.groups') setWhDlg({ u, tab: 'groups' });
    if (on && c.id === 'crm.invoice') setInvDlg({ ...u, ...colPatch(u, c, true) }); // choose for whom and what right away
    if (on && c.id === 'crm.team') setTeamDlg({ ...u, canSeeTeamCrm: true }); // choose whose customers (or «all») right away
    showToast(`«${c.label}» برای ${u.fullName} ${on ? 'داده شد' : 'گرفته شد'}.`);
    if (on && sepidarOn && (c.id === 'crm.customers' || c.id === 'crm.import')) void offerSepidarCustomerRight(u);
  };
  // Whoever may create / edit customers in Hoormand but may not in Sepidar: his edits would stay only in Hoormand, with no sign in the Sepidar requests. So the moment the right is given, ask.
  const offerSepidarCustomerRight = async (u: User) => {
    const have = u.sepidarPerms || [];
    if (['customer', 'customerNew', 'customerUpdate'].some((k) => have.includes(k))) return;
    const ok = await askConfirm(`«${u.fullName}» حالا می‌تواند مشتری بسازد و ویرایش کند، ولی در سپیدار اجازهٔ ثبت و بروزرسانی مشتری ندارد؛ پس ویرایش‌هایش فقط در هورمند می‌ماند و به سپیدار نمی‌رود. همین دسترسی در سپیدار هم داده شود؟`, { tone: 'warning', title: 'هشدار: دسترسی سپیدار', confirmText: 'بله، در سپیدار هم داده شود', cancelText: 'نه، فقط هورمند' });
    if (!ok) return;
    onUpdateUser(u.id, { sepidarPerms: [...have, 'customer'] });
    showToast(`«مشتری (ثبت و بروزرسانی)» در سپیدار هم برای ${u.fullName} داده شد.`);
  };
  const rowAll = (u: User, on: boolean) => {
    onUpdateUser(u.id, colPatchMany(u, COLUMNS, on));
    showToast(`همهٔ مجوزهای ${u.fullName} ${on ? 'داده شد' : 'گرفته شد'}.`);
  };
  // «مشابه فلانی»: every right of the chosen employee is copied to this one (not his role, not the signature right, not the agent settings)
  const COPY_KEYS = ['canSendOfficialLetters', 'canRegisterIncoming', 'canUseTasks', 'canUseCrm', 'canUseWarranty', 'canSendSms', 'canSeeSalesMoney', 'canUseWarehouse', 'canSeeTeamCrm', 'canSeeAllCalls', 'canRegisterContracts', 'canSeeAllContracts', 'canViewStats', 'canPostAnnouncements', 'sepidarPerms', 'hiddenSub', 'whGroups', 'whWarehouseIds', 'whProducts', 'crmTeamIds', 'crmCustomerIds', 'invoiceScope', 'invoiceTeamIds'] as const;
  const copyFrom = async (u: User, refId: string) => {
    const ref = users.find((x) => x.id === refId);
    if (!ref || ref.id === u.id) return;
    if (!(await askConfirm(`همهٔ مجوزهای «${u.fullName}» مثل «${ref.fullName}» بشود؟ مجوزهای فعلی او با مجوزهای ${ref.fullName} جایگزین می‌شود.`, { tone: 'warning', title: 'کپی مجوزها از یک کارمند', confirmText: 'بله، مثل او بشود' }))) return;
    const patch: Record<string, unknown> = {};
    for (const k of COPY_KEYS) patch[k] = (ref as unknown as Record<string, unknown>)[k] ?? (k.startsWith('can') ? false : []);
    onUpdateUser(u.id, patch as Partial<User>);
    showToast(`مجوزهای ${u.fullName} مثل ${ref.fullName} شد.`);
  };
  const colAll = async (c: Column) => {
    if (people.length === 0) return;
    const every = people.every((u) => colOn(u, c));
    if (!(await askConfirm(`«${c.label}» برای ${toPersianDigits(people.length)} نفر ${every ? 'گرفته' : 'داده'} شود؟`, { tone: 'warning', title: 'تغییر مجوز برای همه؟', confirmText: 'بله، اعمال شود' }))) return;
    people.forEach((u) => onUpdateUser(u.id, colPatch(u, c, !every)));
    showToast(`«${c.label}» برای ${toPersianDigits(people.length)} نفر ${every ? 'گرفته' : 'داده'} شد.`);
  };

  const menuCols = MENUS.map((m) => ({ m, cols: COLUMNS.filter((c) => c.menuId === m.id) })).filter((x) => x.cols.length > 0);

  return (
    <div className="space-y-4" data-permission-matrix>
      {pendingIds.length > 0 && (
        <div className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[36rem] z-[300] flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 shadow-md" data-permission-draft-bar>
          <span className="text-[12px] font-black text-amber-900">تغییر مجوز {toPersianDigits(pendingIds.length)} نفر هنوز ذخیره نشده و اعمال نمی‌شود.</span>
          <span className="flex gap-2"><button type="button" onClick={() => setPending({})} className="px-4 py-2 rounded-xl border border-amber-300 bg-white text-xs font-black text-amber-900 cursor-pointer">انصراف</button><button type="button" onClick={saveAll} className="px-5 py-2 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer" data-permission-save>ذخیره</button></span>
        </div>
      )}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#B8A39C] absolute right-3.5 top-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجوی کارمند…" className="w-full pr-10 pl-4 py-2.5 bg-white border border-[#EBDBCE] rounded-xl text-xs focus:ring-2 focus:ring-[#D34A32]/20 focus:outline-none" />
        </div>
        <select value={dept} onChange={(e) => setDept(e.target.value)} className="px-3 py-2.5 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] focus:outline-none">
          <option value="">همهٔ واحدها</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
        <label className="flex items-center gap-2 px-3 py-2.5 bg-white border border-[#EBDBCE] rounded-xl text-xs font-black text-[#3A241F] cursor-pointer">
          <input type="checkbox" checked={onlyStaff} onChange={(e) => setOnlyStaff(e.target.checked)} className="accent-[#6E1B1B]" />
          فقط کارمندان عادی
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-bold text-[#8C6F66]">
        <span className="flex items-center gap-1"><span className="w-4 h-4 rounded-md bg-[#6E1B1B] inline-flex items-center justify-center"><Check className="w-3 h-3 text-white" /></span>باز است</span>
        <span className="flex items-center gap-1"><span className="w-4 h-4 rounded-md border-2 border-[#D9C7BC] inline-block" />بسته است</span>
        <span className="flex items-center gap-1"><span className="w-4 h-4 rounded-md bg-[#6E1B1B]/30 inline-flex items-center justify-center"><Check className="w-3 h-3 text-white" /></span>خود منو بسته است؛ زیرمنو دیده نمی‌شود</span>
        <span className="flex items-center gap-1"><Lock className="w-3.5 h-3.5" />مدیران همه‌چیز را دارند</span>
        <span>هر بخش (منو با زیرمنوهایش) یک کارت است؛ روی آن بزنید تا در صفحهٔ خودش باز شود.</span>
      </div>

      {/* wide screens: the sections as cards; pressing one opens it in a page of its own (its table has only its own columns, written flat), and below them the employees */}
      <div className="hidden md:block space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 auto-rows-fr" data-perm-sections>
          {menuCols.map(({ m, cols }) => {
            const mainCol = cols.find((c) => c.isMain) || cols[0];
            const withMain = people.filter((u) => colOn(u, mainCol)).length;
            const cells = people.length * cols.length;
            const filled = people.reduce((n, u) => n + cols.filter((c) => colOn(u, c)).length, 0);
            const pctFilled = cells ? Math.round((filled / cells) * 100) : 0;
            return (
              <button key={m.id} type="button" onClick={() => { setSec(m.id); setSecQ(''); }} className="text-right h-full flex flex-col bg-white rounded-2xl border border-[#EBDBCE] shadow-xs overflow-hidden hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer" data-perm-section={m.id}>
                <div className="px-4 py-3 text-white flex items-center justify-between gap-2" style={{ background: `linear-gradient(135deg, ${m.tone}, color-mix(in srgb, ${m.tone} 70%, #000))` }}>
                  <span className="font-black text-[13px] leading-5">{m.title}</span>
                  <span className="text-[10px] font-black bg-white/20 rounded-full px-2 py-0.5 shrink-0">{toPersianDigits(cols.length)} مجوز</span>
                </div>
                <div className="px-4 py-3 space-y-2 flex-1 flex flex-col">
                  <div className="flex items-center justify-between text-[11px] font-bold text-[#3A241F]">
                    <span>{cols.length > 1 ? 'ورود به منو' : 'دارند'}</span>
                    <span className="font-black" style={{ color: m.tone }}>{toPersianDigits(withMain)} از {toPersianDigits(people.length)} نفر</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F1EAE3] overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(3, cols.length > 1 ? pctFilled : people.length ? Math.round((withMain / people.length) * 100) : 0)}%`, background: m.tone }} /></div>
                  <div className="text-[10px] font-bold text-[#8C6F66]">{cols.length > 1 ? `${toPersianDigits(pctFilled)}٪ از مجوزهای این بخش داده شده` : 'یک مجوز؛ بدون زیرمنو'}</div>
                  <div className="text-[11px] font-black text-[#6E1B1B] mt-auto pt-1">باز کردن و تنظیم ←</div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="bg-white rounded-2xl border border-[#EBDBCE] shadow-xs overflow-hidden" data-perm-people>
          <div className="px-4 py-3 border-b border-[#F0E6DC] flex items-center justify-between">
            <h3 className="font-black text-[13px] text-[#3A241F]">هر کارمند</h3>
            <span className="text-[11px] font-bold text-[#8C6F66]">همهٔ مجوزهای یک نفر را یکجا بدهید، بگیرید یا از روی کارمند دیگر کپی کنید.</span>
          </div>
          <div className="divide-y divide-[#F3E8DF]">
            {rows.map((u) => {
              const admin = isAdminUser(u);
              const given = COLUMNS.filter((c) => colOn(u, c)).length;
              return (
                <div key={u.id} className="px-4 py-2.5 flex items-center gap-3 flex-wrap">
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black text-white shrink-0 ${admin ? 'bg-[#6E1B1B]' : 'bg-[#8C6F66]'}`}>{(u.fullName || '؟').trim().slice(0, 1)}</span>
                  <div className="min-w-0 w-52">
                    <div className="text-xs font-black text-[#3A241F] truncate">{u.fullName}</div>
                    <div className="text-[10.5px] font-bold text-[#8C6F66] truncate">{ROLE_LABEL[u.role] || u.role} · {u.departmentName}</div>
                  </div>
                  <div className="flex-1 min-w-[140px]">
                    {admin ? (
                      <span className="flex items-center gap-1 text-[11px] font-black text-[#6E1B1B]"><ShieldCheck className="w-4 h-4" />مدیر؛ همه‌چیز را دارد</span>
                    ) : (
                      <>
                        <div className="h-2 rounded-full bg-[#F1EAE3] overflow-hidden"><div className="h-full rounded-full bg-[#6E1B1B]" style={{ width: `${Math.max(2, (given / Math.max(1, COLUMNS.length)) * 100)}%` }} /></div>
                        <div className="text-[10px] font-bold text-[#8C6F66] mt-0.5">{toPersianDigits(given)} از {toPersianDigits(COLUMNS.length)} مجوز</div>
                      </>
                    )}
                  </div>
                  {!admin && (u.canSeeTeamCrm || u.canUseCrm || (u.crmCustomerIds || []).length > 0) && <TeamCrmChip u={u} users={users} onOpen={() => setTeamDlg(u)} />}
                  {!admin && u.canUseWarehouse && <WhChip u={u} onOpen={(t) => setWhDlg({ u, tab: t })} />}
                  {!admin && u.canUseCrm && colOn(u, COLUMNS.find((x) => x.id === 'crm.invoice')!) && <InvoiceChip u={u} users={users} onOpen={() => setInvDlg(u)} />}
                  {!admin && (
                    <span className="flex items-center gap-1.5 shrink-0">
                      <button type="button" onClick={() => rowAll(u, true)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-pointer">همه</button>
                      <button type="button" onClick={() => rowAll(u, false)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-black bg-white text-[#8C6F66] border border-[#EBDBCE] cursor-pointer">هیچ</button>
                      <span className="w-[110px]"><PersonPicker title={`مجوزهای ${u.fullName} مثل چه کسی باشد؟`} items={staffItems(users.filter((x) => x.isActive !== false && x.id !== u.id && !isAdminUser(x)))} value="" onChange={(id) => id && copyFrom(u, id)} emptyLabel="مشابه…" /></span>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {rows.length === 0 && <div className="text-center text-xs font-bold text-gray-400 py-12">کارمندی پیدا نشد.</div>}
        </div>
      </div>

      {sec && (() => {
        const sm = menuCols.find((x) => x.m.id === sec);
        if (!sm) return null;
        const { m, cols } = sm;
        const compact = cols.length > 1; // a menu with sub-rights: one button per person opens the page with all its ticks
        const needle = secQ.trim();
        const list = rows.filter((u) => !needle || u.fullName.includes(needle));
        return (
          <div className="fixed inset-0 z-[70] bg-[#F4F1EC] flex flex-col report-detail-in" dir="rtl" data-perm-section-page>
            <div className="text-white shrink-0" style={{ background: `linear-gradient(135deg, ${m.tone}, color-mix(in srgb, ${m.tone} 68%, #000))` }}>
              <div className="w-full max-w-[1760px] mx-auto px-[clamp(14px,3.2vw,64px)] py-4 flex items-center gap-3 flex-wrap">
                <button type="button" onClick={() => setSec(null)} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-white/15 hover:bg-white/25 cursor-pointer">بازگشت ←</button>
                <h2 className="font-black text-lg flex-1">{m.title}</h2>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-white/70 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input value={secQ} onChange={(e) => setSecQ(e.target.value)} placeholder="جستجوی کارمند…" className="pr-8 pl-3 py-2 rounded-xl bg-white/15 placeholder:text-white/60 text-white text-xs font-bold w-52 focus:outline-none focus:bg-white/25" />
                </div>
              </div>
            </div>
            <div className="w-full max-w-[1760px] mx-auto px-[clamp(14px,3.2vw,64px)] pt-4 pb-4 flex-1 min-h-0 flex flex-col gap-3">
              <p className="text-[11px] font-bold text-[#8C6F66] shrink-0">{compact ? 'روی «تنظیم مجوزها» در ردیف هر کارمند بزنید تا صفحهٔ همهٔ مجوزهای این بخش با توضیحشان باز شود و تیک بزنید.' : 'روی نام ستون بزنید تا برای همهٔ کارمندان عادی تیک زده یا برداشته شود؛ عدد زیر آن یعنی چند نفر دارند.'}</p>
              <div className="bg-white rounded-2xl border border-[#EBDBCE] shadow-xs overflow-y-auto overflow-x-hidden flex-1 min-h-0" data-perm-scroll>
                <table className="w-full table-fixed text-right text-xs border-separate border-spacing-0">
                  {/* the column titles stay at the top while the employees scroll under them */}
                  <thead className="sticky top-0 z-20">
                    <tr className="bg-[#FAF5F1]">
                      <th className="px-4 py-3 text-[11px] font-black text-[#8C6F66] w-[clamp(110px,10vw,170px)] sticky right-0 top-0 bg-[#FAF5F1] z-30 border-b border-[#EBDBCE]">کارمند</th>
                      {compact && <th className="px-3 py-3 text-[11px] font-black text-right bg-[#FAF5F1] border-b border-[#EBDBCE]" style={{ color: m.tone }}>مجوزهای این بخش</th>}
                      {!compact && cols.map((c) => (
                        <th key={c.id} className="px-px py-2 text-center align-bottom bg-[#FAF5F1] border-b border-[#EBDBCE]" style={c.isMain ? { backgroundImage: `linear-gradient(${m.tone}14, ${m.tone}14)` } : undefined}>
                          <button type="button" title={c.hint} onClick={() => colAll(c)} className="block mx-auto text-[clamp(8.5px,0.6vw,10.5px)] font-black leading-[1.35] hover:underline cursor-pointer [overflow-wrap:normal] [word-break:keep-all] max-w-full" style={{ color: m.tone }}>
                            {c.isMain ? 'ورود به منو' : c.label}
                          </button>
                          <div className="mt-1 mx-auto w-fit rounded-md bg-[#F3E8DF] px-1.5 text-[10px] font-black text-[#8C6F66] leading-[18px]" title="چند نفر دارند">{toPersianDigits(people.filter((u) => colOn(u, c)).length)}</div>
                        </th>
                      ))}
                      <th className="w-[clamp(72px,5.5vw,96px)] px-1 py-3 text-[11px] font-black text-[#8C6F66] bg-[#FAF5F1] border-b border-[#EBDBCE]">این بخش</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((u) => {
                      const admin = isAdminUser(u);
                      return (
                        <tr key={u.id} className="hover:bg-[#FDFAF7] [&>td]:border-b [&>td]:border-[#F3E8DF]">
                          <td className="px-4 py-2.5 sticky right-0 bg-white z-10">
                            <span className="block text-xs font-black text-[#3A241F] truncate">{u.fullName}</span>
                            <span className="block text-[10px] font-bold text-[#8C6F66] truncate">{ROLE_LABEL[u.role] || u.role} · {u.departmentName}</span>
                            {!admin && m.id === 'crm' && (u.canSeeTeamCrm || u.canUseCrm || (u.crmCustomerIds || []).length > 0) && <TeamCrmChip u={u} users={users} onOpen={() => setTeamDlg(u)} />}
                            {!admin && m.id === 'crm' && u.canUseCrm && colOn(u, COLUMNS.find((x) => x.id === 'crm.invoice')!) && <InvoiceChip u={u} users={users} onOpen={() => setInvDlg(u)} />}
                            {!admin && m.id === 'warehouse' && u.canUseWarehouse && <WhChip u={u} onOpen={(t) => setWhDlg({ u, tab: t })} />}
                          </td>
                          {compact && (
                            <td className="px-3 py-2" data-perm-compact>
                              <button type="button" onClick={() => setMenuDlg({ uid: u.id, menuId: m.id })} className="w-full max-w-md flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-[#EBDBCE] bg-[#FAF5F1] hover:bg-[#F3E9E2] text-right cursor-pointer" data-open-menu-rights={u.id}>
                                <span className="text-[11px] font-black text-[#3A241F]">{toPersianDigits(cols.filter((c) => (admin ? (adminEditable(c) ? adminOn(u, c) : true) : colOn(u, c))).length)} از {toPersianDigits(cols.length)} مجوز</span>
                                <span className="text-[11px] font-black" style={{ color: m.tone }}>تنظیم مجوزها ←</span>
                              </button>
                            </td>
                          )}
                          {!compact && cols.map((c) => {
                            const editableAdmin = admin && adminEditable(c);
                            const on = admin ? (editableAdmin ? adminOn(u, c) : true) : colOn(u, c);
                            const dim = !admin && !c.isMain && !menuOpen(u, c.menuId);
                            return (
                              <td key={c.id} className="text-center py-2 px-1" style={{ background: c.isMain ? `${m.tone}0A` : undefined }}>
                                {admin && !editableAdmin ? (
                                  <span title="این مجوز جزو نقش مدیر است" className="inline-flex w-6 h-6 rounded-md items-center justify-center opacity-40" style={{ background: m.tone }}><Check className="w-4 h-4 text-white" /></span>
                                ) : (
                                  <button
                                    type="button"
                                    role="checkbox"
                                    aria-checked={on}
                                    aria-label={`${c.label} برای ${u.fullName}`}
                                    title={dim ? 'خود منو برای این کارمند بسته است' : `${c.label}: ${u.fullName}`}
                                    onClick={() => toggle(u, c)}
                                    className={`inline-flex w-6 h-6 rounded-md items-center justify-center cursor-pointer border-2 ${dim ? 'opacity-45' : ''}`}
                                    style={on ? { background: m.tone, borderColor: m.tone } : { background: '#fff', borderColor: '#D9C7BC' }}
                                    data-perm={c.id}
                                    data-user={u.id}
                                  >
                                    {on && <Check className="w-4 h-4 text-white" />}
                                  </button>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-1 py-2 text-center">
                            {compact && admin ? <ShieldCheck className="w-4 h-4 text-[#6E1B1B] inline" /> : admin ? <ShieldCheck className="w-4 h-4 text-[#6E1B1B] inline" /> : (
                              <span className="inline-flex gap-0.5 flex-wrap justify-center">
                                <button type="button" onClick={() => { onUpdateUser(u.id, colPatchMany(u, cols, true)); showToast(`همهٔ مجوزهای «${m.title}» برای ${u.fullName} داده شد.`); }} className="px-1.5 py-1 rounded-md text-[10px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-pointer">همه</button>
                                <button type="button" onClick={() => { onUpdateUser(u.id, colPatchMany(u, cols, false)); showToast(`مجوزهای «${m.title}» از ${u.fullName} گرفته شد.`); }} className="px-1.5 py-1 rounded-md text-[10px] font-black bg-white text-[#8C6F66] border border-[#EBDBCE] cursor-pointer">هیچ</button>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {list.length === 0 && <div className="text-center text-xs font-bold text-gray-400 py-12">کارمندی پیدا نشد.</div>}
              </div>
            </div>
          </div>
        );
      })()}

      {/* phones: a card per employee, the menus one under the other, no sideways scrolling either */}
      <div className="md:hidden space-y-3">
        {rows.length === 0 && <div className="text-center text-xs font-bold text-gray-400 py-12 bg-white border border-[#EBDBCE] rounded-2xl">کارمندی پیدا نشد.</div>}
        {rows.map((u) => {
          const admin = isAdminUser(u);
          return (
            <div key={u.id} className="bg-white border border-[#EBDBCE] rounded-2xl p-3.5 space-y-3">
              <div className="flex items-center gap-2.5">
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black text-white shrink-0 ${admin ? 'bg-[#6E1B1B]' : 'bg-[#8C6F66]'}`}>{(u.fullName || '؟').trim().slice(0, 1)}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-black text-[#3A241F] truncate">{u.fullName}</div>
                  <div className="text-[11px] font-bold text-[#8C6F66] truncate">{ROLE_LABEL[u.role] || u.role} · {u.departmentName}</div>
                </div>
                {admin ? (
                  <span className="flex items-center gap-1 text-[11px] font-black text-[#6E1B1B]"><ShieldCheck className="w-4 h-4" />همه‌چیز</span>
                ) : (
                  <span className="flex gap-1.5">
                    <button type="button" onClick={() => rowAll(u, true)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-black bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-pointer">همه</button>
                    <button type="button" onClick={() => rowAll(u, false)} className="px-2.5 py-1.5 rounded-lg text-[11px] font-black bg-white text-[#8C6F66] border border-[#EBDBCE] cursor-pointer">هیچ</button>
                    <span className="w-[96px]"><PersonPicker title={`مجوزهای ${u.fullName} مثل چه کسی باشد؟`} items={staffItems(users.filter((x) => x.isActive !== false && x.id !== u.id && !isAdminUser(x)))} value="" onChange={(id) => id && copyFrom(u, id)} emptyLabel="مشابه…" className="!text-[11px]" /></span>
                  </span>
                )}
              </div>
              {!admin && (u.canSeeTeamCrm || u.canUseCrm || (u.crmCustomerIds || []).length > 0) && <TeamCrmChip u={u} users={users} onOpen={() => setTeamDlg(u)} />}
                    {!admin && u.canUseWarehouse && <WhChip u={u} onOpen={(t) => setWhDlg({ u, tab: t })} />}
              {!admin &&
                menuCols.map(({ m, cols }) => (
                  <div key={m.id} className="space-y-1.5">
                    <div className="text-[11px] font-black" style={{ color: m.tone }}>{m.title}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {cols.map((c) => {
                        const on = colOn(u, c);
                        const dim = !c.isMain && !menuOpen(u, c.menuId);
                        return (
                          <button
                            key={c.id}
                            type="button"
                            role="checkbox"
                            aria-checked={on}
                            onClick={() => toggle(u, c)}
                            className={`flex items-center gap-1.5 px-2.5 py-2 min-h-[40px] rounded-xl border text-[11px] font-black cursor-pointer ${dim ? 'opacity-50' : ''}`}
                            style={on ? { background: m.tone, borderColor: m.tone, color: '#fff' } : { background: '#fff', borderColor: '#D9C7BC', color: '#6B5650' }}
                          >
                            {on && <Check className="w-3.5 h-3.5" />}
                            {c.isMain ? 'ورود به منو' : c.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
            </div>
          );
        })}
      </div>
      <p className="text-[11px] leading-6 text-[#8C6F66]">
        برای مدیران هم می‌توانید منو و زیرمنو را تیک بزنید یا بردارید (فقط نمایش آن برایشان). «مدیرعامل / صاحب امضای مجاز» فقط یک نفر است و از «ویرایش کاربر» تعیین می‌شود. هر تیک همان لحظه ذخیره می‌شود و کارمند از تغییر مجوزهایش با یک اعلان باخبر می‌شود. هر منو یا زیرمنوی تازه‌ای که به سامانه اضافه شود، یک ستون در همین جدول می‌گیرد.
      </p>
      {whDlg && <WhDialog u={whDlg.u} tab0={whDlg.tab} onSave={(w, pr, gr) => onUpdateUser(whDlg.u.id, { whWarehouseIds: w, whProducts: pr, whGroups: gr })} onClose={() => setWhDlg(null)} />}
      {menuDlg && (() => {
        const mm = menuCols.find((x) => x.m.id === menuDlg.menuId);
        const uu = users.find((x) => x.id === menuDlg.uid);
        if (!mm || !uu) return null;
        const adm = isAdminUser(uu);
        return (
          <MenuRightsDialog
            user={uu}
            menu={mm.m}
            cols={mm.cols}
            isOn={(x, c) => (isAdminUser(x) ? (adminEditable(c) ? adminOn(x, c) : true) : colOn(x, c))}
            locked={(x, c) => isAdminUser(x) && !adminEditable(c)}
            dimmed={(x, c) => !isAdminUser(x) && !c.isMain && !menuOpen(x, c.menuId)}
            onToggle={toggle}
            extra={(x, c) => {
              if (isAdminUser(x)) return null;
              const btn = 'text-[10.5px] font-black text-[#6E1B1B] bg-white border border-[#E4CFC2] rounded-full px-2.5 py-1 cursor-pointer';
              if (c.id === 'crm.team') return <button type="button" className={btn} onClick={() => setTeamDlg(x)}>کدام همکاران؟ ←</button>;
              if (c.id === 'crm.invoice') return <button type="button" className={btn} onClick={() => setInvDlg(x)}>جزئیات صدور فاکتور (برای چه کسانی، چه نوعی) ←</button>;
              if (c.id === 'warehouse.warehouses') return <button type="button" className={btn} onClick={() => setWhDlg({ u: x, tab: 'wh' })}>کدام انبارها؟ ←</button>;
              if (c.id === 'warehouse.products') return <button type="button" className={btn} onClick={() => setWhDlg({ u: x, tab: 'prod' })}>کدام کالاها؟ ←</button>;
              if (c.id === 'warehouse.groups') return <button type="button" className={btn} onClick={() => setWhDlg({ u: x, tab: 'groups' })}>کدام گروه‌ها؟ ←</button>;
              return null;
            }}
            onAll={(x, on) => {
              if (adm) return;
              onUpdateUser(x.id, colPatchMany(x, mm.cols, on));
              showToast(on ? `همهٔ مجوزهای «${mm.m.title}» برای ${x.fullName} داده شد.` : `مجوزهای «${mm.m.title}» از ${x.fullName} گرفته شد.`);
            }}
            onClose={() => setMenuDlg(null)}
          />
        );
      })()}
      {invDlg && <InvoiceRightsDialog u={invDlg} users={users} onSave={(patch) => onUpdateUser(invDlg.id, patch)} onClose={() => setInvDlg(null)} />}
      {teamDlg && <TeamCrmDialog u={teamDlg} users={users} onSave={(ids, customerIds, seesTeam) => onUpdateUser(teamDlg.id, { crmTeamIds: ids, crmCustomerIds: customerIds, canSeeTeamCrm: seesTeam })} onClose={() => setTeamDlg(null)} />}
    </div>
  );
};
