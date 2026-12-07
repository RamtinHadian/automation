import { ProductImageEditor, ProductPhotoStrip, ProductThumb } from './ProductImage';
import { SepidarPricesDialog } from './SepidarPricesDialog';
import { CustomerSelect } from '../common/CustomerSelect';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeftRight, Ban, Boxes, ChevronDown, ChevronLeft, Download, FileText, Folder, Package, Plus, Printer, ScanBarcode, Search, Warehouse as WarehouseIcon, X } from 'lucide-react';
import { code128Svg } from '../../lib/code128';
import { barcodeValueOf, matchesScan, LabelProduct } from '../../lib/productLabels';
import { LabelPrintDialog } from './LabelPrintDialog';
import { askConfirm } from '../../lib/confirmDialog';
import { canSub } from '../../lib/permissions';
import { api, WhCard, WhDoc, WhKind, WhProduct, WhState, WhWarehouse } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { toPersianDigits } from '../../lib/jalali';
import { useSepidarConnected } from '../../lib/sepidarCustomerFields';
import { formatMoney, fromDisplay, toDisplay, unitName } from '../../lib/money';
import { MoneyInput, digitsOf } from '../common/MoneyInput';
import { formatTaskDate, todayIso } from '../../lib/taskDates';
import { JalaliDateField } from '../tasks/TasksView';
import type { Deal } from '../../types';
import { PersonPicker, customerItems } from '../common/PersonPicker';
import { Modal, field, label } from '../crm/crmUi';
import { matchesAll } from '../../lib/searchAll';
import { BoxCard, BoxGrid, BoxStats } from '../common/BoxCard';
import { MoreSentinel } from '../common/MoreSentinel';
import { SubTabs } from '../common/SubTabs';
import { SepidarDocsImport } from './SepidarDocsImport';
import { WeeklyReportTab } from './WeeklyReportTab';

const KIND_LABEL: Record<WhKind, string> = { receipt: 'رسید ورود', issue: 'حواله خروج', transfer: 'انتقال بین انبارها', adjust: 'تعدیل انبارگردانی' };
const KIND_COLOR: Record<WhKind, string> = {
  receipt: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  issue: 'bg-rose-50 text-rose-800 border-rose-200',
  transfer: 'bg-sky-50 text-sky-800 border-sky-200',
  adjust: 'bg-amber-50 text-amber-800 border-amber-200',
};

const fmt = (n: number) => toPersianDigits(Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 3 }));
const parseNum = (s: string) => Number(String(s).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٫,،]/g, '.').trim());

type Tab = 'stock' | 'docs' | 'products' | 'warehouses' | 'weekly';

export const WarehouseView: React.FC = () => {
  const { currentUser, customers, showToast } = useAppContext();
  const isAdmin = currentUser.role === 'SUPER_ADMIN';
  const [st, setSt] = useState<WhState | null>(null);
  const [tab, setTab] = useState<Tab>('stock');
  const [err, setErr] = useState('');
  const [docForm, setDocForm] = useState<WhKind | null>(null);
  const [cardOf, setCardOf] = useState<WhProduct | null>(null);
  const [docOpen, setDocOpen] = useState<WhDoc | null>(null);
  const [prodEdit, setProdEdit] = useState<Partial<WhProduct> | null>(null);
  const [group, setGroup] = useState('');
  const [sepPrices, setSepPrices] = useState(false);
  const sepidarOn = useSepidarConnected(); // a hook: it stays above every early return of this component
  const [whEdit, setWhEdit] = useState<Partial<WhWarehouse> | null>(null);

  const load = useCallback(async () => {
    try {
      setSt(await api.warehouse());
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'خطا در دریافت اطلاعات انبار');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (err) return <div className="bg-white rounded-3xl border border-[#EBDBCE] p-6 text-xs font-bold text-rose-700">{err}</div>;
  if (!st) return <div className="p-8 text-center text-xs font-bold text-[#8C6F66]">در حال دریافت…</div>;

  const sepidar = st.mode === 'sepidar';
  // the groups of the products (as Sepidar has them) with how many products each holds
  const groupCount = new Map<string, number>();
  st.products.forEach((p) => groupCount.set(p.group || 'بدون گروه', (groupCount.get(p.group || 'بدون گروه') || 0) + 1));
  const groups: [string, string, number][] = [...groupCount.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fa')).map(([g, n]) => [g, g, n]);
const qtyOk = st.limits ? st.limits.qty : true;
	const kindsOk = (st.limits?.kinds ?? (Object.keys(KIND_LABEL) as WhKind[])) as WhKind[];
	const low = qtyOk ? st.products.filter((p) => p.kind !== 'service' && (p.minQty || 0) > 0 && p.total < (p.minQty || 0)) : [];
	const tabs = ([
		['stock', 'موجودی'],
		['docs', 'اسناد'],
		['products', 'کالاها'],
		['warehouses', 'انبارها'],
			['weekly', 'گزارش هفتگی'],
	] as [Tab, string][]).filter(([k]) => canSub(currentUser, 'warehouse.' + k) && (k === 'stock' ? qtyOk : k === 'docs' ? qtyOk && kindsOk.length > 0 && !sepidar : true));
  const shownTab: Tab | null = tabs.some(([k]) => k === tab) ? tab : tabs[0]?.[0] ?? null;
  const mayWrite = canSub(currentUser, 'warehouse.write');

  const setMode = async (mode: 'standalone' | 'sepidar') => {
    if (!(await askConfirm(mode === 'standalone' ? 'موجودی از این پس در خود هورمند نگهداری شود و سندها را همین‌جا ثبت کنید؟' : 'حالت «متصل به سپیدار» فعال شود؟ ثبت دستی سند بسته می‌شود.', { tone: 'warning', title: 'حالت انبار عوض شود؟', confirmText: 'بله، عوض شود' }))) return;
    try {
      await api.whSetMode(mode);
      showToast('حالت انبار تغییر کرد.');
      load();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
    }
  };

  return (
    <div className="space-y-4" dir="rtl">
      <div className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center gap-2 text-[11px] font-bold ${sepidar ? 'bg-sky-50 border-sky-200 text-sky-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
        <WarehouseIcon className="w-4 h-4 shrink-0" />
        {sepidar ? (
          <span>
            موجودی از {st.source || 'سپیدار'} می‌آید{st.lastSyncAt ? ` (آخرین همگام‌سازی: ${formatTaskDate(st.lastSyncAt)} ${toPersianDigits(st.lastSyncAt.slice(11, 16))})` : ''}. رسید و حواله را در سپیدار ثبت کنید.
          </span>
        ) : (
          <span>موجودی در خود هورمند نگهداری می‌شود.</span>
        )}
        {isAdmin && sepidarOn && (
          <button type="button" onClick={() => setSepPrices(true)} className="mr-auto text-[11px] font-black underline cursor-pointer" data-open-sepidar-prices>گرفتن قیمت‌ها از سپیدار</button>
        )}
        {isAdmin && sepidarOn && (
          <button type="button" onClick={() => setMode(sepidar ? 'standalone' : 'sepidar')} className="mr-auto text-[11px] font-black underline cursor-pointer">
            {sepidar ? 'برگشت به حالت مستقل' : 'حالت متصل به سپیدار'}
          </button>
        )}
      </div>

      {low.length > 0 && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11px] font-bold text-rose-900 flex flex-wrap items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          <span>زیر حداقل موجودی:</span>
          {low.slice(0, 12).map((p) => (
            <button key={p.id} type="button" onClick={() => setCardOf(p)} className="bg-white border border-rose-200 rounded-full px-2.5 py-0.5 cursor-pointer">
              {p.title} ({fmt(p.total)} از {fmt(p.minQty || 0)})
            </button>
          ))}
        </div>
      )}

      <SubTabs
        menu="warehouse"
        tone="amber"
        value={tab}
        onChange={(k) => setTab(k as typeof tab)}
        tabs={tabs.map(([k, t]) => ({ id: k, label: t, Icon: ({ stock: Package, docs: FileText, products: Boxes, warehouses: WarehouseIcon, weekly: FileText } as Record<string, React.ElementType>)[k] }))}
      />
      {!sepidar && mayWrite && (
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
{(Object.keys(KIND_LABEL) as WhKind[]).filter((k) => kindsOk.includes(k)).map((k) => (
			<button key={k} type="button" onClick={() => setDocForm(k)} className={`px-3 py-2 min-h-[40px] rounded-xl text-[11px] font-black border cursor-pointer max-sm:truncate ${KIND_COLOR[k]}`}>
              + {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      )}

      {(shownTab === 'stock' || shownTab === 'products') && groups.length > 1 && <GroupPicker products={st.products} value={group} onChange={setGroup} />}
      {shownTab === 'stock' && <StockTab st={st} group={group} onCard={setCardOf} />}
      {shownTab === 'docs' && <DocsTab st={st} onOpen={setDocOpen} isAdmin={isAdmin} sepidar={sepidar} />}
      {shownTab === 'products' && <ProductsTab st={st} group={group} sepidar={sepidar} onEdit={setProdEdit} onCard={setCardOf} />}
      {shownTab === 'weekly' && <WeeklyReportTab onCard={(code) => { const p = st.products.find((x) => x.code === code); if (p) setCardOf(p); }} />}
      {shownTab === 'warehouses' && <WarehousesTab st={st} sepidar={sepidar} onEdit={setWhEdit} />}

      {docForm && (
        <DocForm
          st={st}
          kind={docForm}
          customers={customers}
          onClose={() => setDocForm(null)}
          onSaved={(d) => {
            setDocForm(null);
            showToast(`${KIND_LABEL[d.kind]} شماره ${toPersianDigits(d.number)} ثبت شد.`);
            load();
          }}
        />
      )}
      {cardOf && <CardModal st={st} product={cardOf} onClose={() => setCardOf(null)} onOpenDoc={async (id) => {
        const r = await api.warehouseDocs({ limit: '500' }).catch(() => null);
        const d = r?.docs.find((x) => x.id === id);
        if (d) setDocOpen(d);
      }} />}
      {sepPrices && <SepidarPricesDialog onClose={() => setSepPrices(false)} onDone={() => load()} />}
      {docOpen && <DocModal doc={docOpen} isAdmin={isAdmin && !sepidar} onClose={() => setDocOpen(null)} onChanged={() => { setDocOpen(null); load(); }} />}
      {prodEdit && <ProductModal p={prodEdit} sepidar={sepidar} isAdmin={isAdmin} onClose={() => setProdEdit(null)} onSaved={() => { setProdEdit(null); load(); }} onImage={() => load()} />}
      {whEdit && <WarehouseModal w={whEdit} sepidar={sepidar} isAdmin={isAdmin} onClose={() => setWhEdit(null)} onSaved={() => { setWhEdit(null); load(); }} />}
    </div>
  );
};

// ---------- stock ----------

export const csvDownload = (name: string, rows: (string | number)[][]) => {
  const body = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};

/** A product is in a group when its group is that one or one of its sub-groups («پدر / فرزند»). */
const inGroup = (p: WhProduct, group: string): boolean => {
  if (!group) return true;
  const g = p.group || 'بدون گروه';
  return g === group || g.startsWith(group + ' / ');
};

/**
 * The group of the products as one nice box (a combo): it shows the chosen group and how many products it holds; a tap opens a panel with a search field and
 * the groups as cards, the way Sepidar has them (a group, its sub-groups «پدر / فرزند», how many products each holds). A parent holds its children's products.
 */
const GroupPicker: React.FC<{ products: WhProduct[]; value: string; onChange: (g: string) => void }> = ({ products, value, onChange }) => {
  type GNode = { name: string; path: string; count: number; kids: Map<string, GNode> };
  const { root, flat } = useMemo(() => {
    const r: GNode = { name: '', path: '', count: 0, kids: new Map() };
    for (const p of products) {
      let node = r;
      let path = '';
      for (const part of (p.group || 'بدون گروه').split(' / ')) {
        path = path ? path + ' / ' + part : part;
        let k = node.kids.get(part);
        if (!k) {
          k = { name: part, path, count: 0, kids: new Map() };
          node.kids.set(part, k);
        }
        k.count++;
        node = k;
      }
    }
    const all: GNode[] = [];
    const walk = (n: GNode) => [...n.kids.values()].sort((a, b) => a.name.localeCompare(b.name, 'fa')).forEach((k) => { all.push(k); walk(k); });
    walk(r);
    return { root: r, flat: all };
  }, [products]);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  React.useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  const pick = (g: string) => {
    onChange(g);
    setOpen(false);
    setQ('');
  };
  const current = flat.find((n) => n.path === value);
  const toggle = (path: string) => setExpanded((o) => { const n = new Set(o); if (n.has(path)) n.delete(path); else n.add(path); return n; });
  const card = (n: GNode, depth: number): React.ReactNode => {
    const kids = [...n.kids.values()].sort((a, b) => a.name.localeCompare(b.name, 'fa'));
    const isOpen = expanded.has(n.path) || value === n.path || value.startsWith(n.path + ' / ');
    const sel = value === n.path;
    return (
      <div key={n.path}>
        <div className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 mb-1 transition-colors ${sel ? 'bg-amber-100 border-amber-400' : 'bg-white border-[#EBDBCE] hover:bg-amber-50'}`} style={{ marginRight: depth * 16 }}>
          {kids.length > 0 ? (
            <button type="button" onClick={() => toggle(n.path)} aria-label="باز و بسته" className="w-6 h-6 rounded-lg flex items-center justify-center text-[#8C6F66] hover:bg-amber-100 cursor-pointer shrink-0">
              {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          ) : (
            <span className="w-6 shrink-0" />
          )}
          <button type="button" onClick={() => pick(n.path)} className="flex-1 min-w-0 flex items-center gap-2 text-right cursor-pointer" data-group-node={n.path}>
            <Folder className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="flex-1 min-w-0 truncate text-[12px] font-black text-[#3A241F]">{n.name}</span>
          </button>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-black shrink-0 ${sel ? 'bg-amber-600 text-white' : 'bg-[#FAF5F1] text-[#8C6F66] border border-[#EBDBCE]'}`}>{toPersianDigits(n.count)}</span>
        </div>
        {isOpen && kids.map((k) => card(k, depth + 1))}
      </div>
    );
  };
  const hits = q.trim() ? flat.filter((n) => matchesAll({ path: n.path } as unknown as Record<string, unknown>, q, [])) : [];
  const top = [...root.kids.values()].sort((a, b) => a.name.localeCompare(b.name, 'fa'));
  return (
    <div className="relative" data-group-picker>
      <div className="flex items-stretch gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={`flex-1 min-w-0 sm:flex-none sm:min-w-[300px] flex items-center gap-2.5 rounded-2xl border-2 px-3 py-2 text-right cursor-pointer shadow-sm transition-colors ${value ? 'bg-amber-50 border-amber-400' : 'bg-white border-[#EBDBCE] hover:border-amber-300'}`}
        >
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shadow shrink-0"><Folder className="w-5 h-5" /></span>
          <span className="flex-1 min-w-0">
            <span className="block text-[10px] font-bold text-[#8C6F66] leading-4">گروه کالا</span>
            <span className="block truncate text-[13px] font-black text-[#3A241F] leading-5" data-group-current>{value ? (current?.path || value) : 'همهٔ گروه‌ها'}</span>
          </span>
          <span className="rounded-full bg-white border border-amber-300 text-amber-800 px-2 py-0.5 text-[11px] font-black shrink-0">{toPersianDigits(value ? current?.count ?? 0 : products.length)}</span>
          <ChevronDown className={`w-4 h-4 text-[#8C6F66] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {value && (
          <button type="button" onClick={() => pick('')} aria-label="نمایش همهٔ گروه‌ها" title="نمایش همهٔ گروه‌ها" className="px-3 rounded-2xl border-2 border-[#EBDBCE] bg-white text-[#8C6F66] hover:text-rose-600 hover:border-rose-300 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {open && (
        <Modal
          wide
          onTop
          title={<span className="flex items-center gap-2"><Folder className="w-4 h-4 text-amber-600" />انتخاب گروه کالا</span>}
          onClose={() => setOpen(false)}
          footer={
            <>
              <span className="text-[11px] font-bold text-[#8C6F66]">{toPersianDigits(flat.length)} گروه · {toPersianDigits(products.length)} کالا</span>
              <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer">بستن</button>
            </>
          }
        >
          <div data-group-panel>
            <div className="relative mb-3">
              <Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="جست‌وجوی گروه (مثلاً شماره یا نام)…" className="w-full rounded-2xl border border-[#EBDBCE] bg-white pr-10 pl-3 py-2.5 text-[13px] font-bold focus:outline-none focus:border-amber-500" />
            </div>
            <button
              type="button"
              onClick={() => pick('')}
              className={`w-full flex items-center gap-3 rounded-2xl border-2 px-3.5 py-3 mb-3 text-right cursor-pointer ${value === '' ? 'bg-amber-100 border-amber-400' : 'bg-white border-[#EBDBCE] hover:bg-amber-50'}`}
            >
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shadow shrink-0"><Boxes className="w-5 h-5" /></span>
              <span className="flex-1 text-[13px] font-black text-[#3A241F]">همهٔ گروه‌ها</span>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${value === '' ? 'bg-amber-600 text-white' : 'bg-[#FAF5F1] text-[#8C6F66] border border-[#EBDBCE]'}`}>{toPersianDigits(products.length)}</span>
            </button>
            {q.trim() || top.every((n) => n.kids.size === 0) ? (
              (q.trim() ? hits : top).length ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" data-group-grid>
                  {(q.trim() ? hits : top).map((n) => (
                    <button key={n.path} type="button" onClick={() => pick(n.path)} className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-right cursor-pointer transition-colors ${value === n.path ? 'bg-amber-100 border-amber-400' : 'bg-white border-[#EBDBCE] hover:bg-amber-50 hover:border-amber-300'}`} data-group-node={n.path}>
                      <span className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0"><Folder className="w-4 h-4" /></span>
                      <span className="flex-1 min-w-0 truncate text-[12.5px] font-black text-[#3A241F]">{q.trim() ? n.path : n.name}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-black shrink-0 ${value === n.path ? 'bg-amber-600 text-white' : 'bg-[#FAF5F1] text-[#8C6F66] border border-[#EBDBCE]'}`}>{toPersianDigits(n.count)}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-[12px] font-bold text-[#8C6F66]">گروهی با این نام نیست.</div>
              )
            ) : (
              <div>{top.map((n) => card(n, 0))}</div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};

const StockTab: React.FC<{ st: WhState; group: string; onCard: (p: WhProduct) => void }> = ({ st, group, onCard }) => {
  const [q, setQ] = useState('');
  const [wh, setWh] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [limit, setLimit] = useState(60); // the products are drawn in pieces: thousands of cards at once made this page slow
  const rows = useMemo(() => {
    const names = (p: WhProduct) => Object.entries(p.byWarehouse || {}).filter(([, n]) => n).map(([id]) => st.warehouses.find((w) => w.id === id)?.title || '');
    return st.products.filter((p) => p.active !== false && p.kind !== 'service' && inGroup(p, group) && matchesAll(p, q, names(p)) && (!onlyLow || ((p.minQty || 0) > 0 && p.total < (p.minQty || 0))) && (!wh || (p.byWarehouse[wh] || 0) !== 0));
  }, [st, q, wh, onlyLow, group]);
  const qtyOf = (p: WhProduct) => (wh ? p.byWarehouse[wh] || 0 : p.total);
  const whName = (id: string) => st.warehouses.find((w) => w.id === id)?.title || '';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-[#8C6F66]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در همهٔ اطلاعات کالا: کد، نام، گروه، واحد، بارکد، قیمت، انبار…" className={field + ' pr-9'} />
        </div>
        <select value={wh} onChange={(e) => setWh(e.target.value)} className={field + ' !w-auto'}>
          <option value="">همهٔ انبارها</option>
          {st.warehouses.map((w) => (
            <option key={w.id} value={w.id}>{w.title}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-[11px] font-bold text-[#3A241F] cursor-pointer">
          <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} className="w-4 h-4" /> فقط کمبودها
        </label>
        <button
          type="button"
          onClick={() => csvDownload('موجودی-انبار.csv', [['کد', 'نام کالا', 'واحد', 'گروه', 'حداقل', 'موجودی', ...st.warehouses.map((w) => w.title)], ...rows.map((p) => [p.code, p.title, p.unit, p.group || '', p.minQty || 0, p.total, ...st.warehouses.map((w) => p.byWarehouse[w.id] || 0)])])}
          className="flex items-center gap-1 px-3 py-2 min-h-[40px] rounded-xl border border-[#EBDBCE] bg-white text-[11px] font-black cursor-pointer"
        >
          <Download className="w-4 h-4" /> خروجی اکسل
        </button>
      </div>
      <BoxStats
        items={[
          ['کالاها', fmt(st.products.filter((p) => p.active !== false && p.kind !== 'service').length)],
          ['انبارها', fmt(st.warehouses.length)],
          ['زیر حداقل', fmt(st.products.filter((p) => p.active !== false && p.kind !== 'service' && (p.minQty || 0) > 0 && p.total < (p.minQty || 0)).length), 'border-rose-200 bg-rose-50 text-rose-800'],
          ['ناموجود', fmt(st.products.filter((p) => p.active !== false && p.kind !== 'service' && p.total <= 0).length), 'border-slate-200 bg-slate-50 text-slate-700'],
        ]}
      />
            {(st.limits ? st.limits.qty : true) && (
        <div className="text-[11px] font-black text-[#503730]" data-stock-totals>
          {fmt(rows.length)} ردیف کالا · جمع تعداد موجودی: {fmt(rows.reduce((s, p) => s + qtyOf(p), 0))}
        </div>
      )}
      <BoxGrid empty={st.products.length ? 'کالایی با این شرط پیدا نشد.' : 'هنوز کالایی تعریف نشده است. از «کالاها» شروع کنید.'}>
        {rows.slice(0, limit).map((p) => {
          const lowRow = (p.minQty || 0) > 0 && p.total < (p.minQty || 0);
          const qty = qtyOf(p);
          const where = st.warehouses.filter((w) => p.byWarehouse[w.id]);
          return (
            <BoxCard
              key={p.id}
              onClick={() => onCard(p)}
              icon={p.imageAt ? <ProductThumb id={p.id} at={p.imageAt} count={p.imageCount} title={p.title} size={44} zoom /> : <Package className="w-5 h-5" />}
              tone={lowRow ? 'rose' : qty === 0 ? 'slate' : 'amber'}
              title={p.title}
              sub={[toPersianDigits(p.code), p.group].filter(Boolean).join(' · ')}
              badge={lowRow ? ['کمبود', 'bg-rose-50 text-rose-700 border-rose-200'] : qty === 0 ? ['ناموجود', 'bg-slate-50 text-slate-600 border-slate-200'] : ['موجود', 'bg-emerald-50 text-emerald-800 border-emerald-200']}
              facts={[
                ['موجودی', <span key="q" className={lowRow ? 'text-rose-700' : ''}>{fmt(qty)} <span className="text-[10px] font-bold text-[#8C6F66]">{p.unit}</span></span>],
                ['حداقل موجودی', p.minQty ? fmt(p.minQty) : '—'],
                ...(!wh && st.warehouses.length > 1 ? where.slice(0, 4).map((w) => [w.title, fmt(p.byWarehouse[w.id])] as [string, React.ReactNode]) : []),
              ]}
            />
          );
        })}
      </BoxGrid>
      {rows.length > limit && <MoreSentinel shown={limit} total={rows.length} onMore={() => setLimit((n) => n + 60)} />}
      {wh && <div className="text-[10px] font-bold text-[#8C6F66]">موجودی نشان‌داده‌شده فقط برای «{whName(wh)}» است.</div>}
    </div>
  );
};

const Empty: React.FC<{ text: string }> = ({ text }) => <div className="bg-white rounded-2xl border border-dashed border-[#EBDBCE] p-8 text-center text-xs font-bold text-[#8C6F66]">{text}</div>;

// ---------- documents ----------

const DocsTab: React.FC<{ st: WhState; onOpen: (d: WhDoc) => void; isAdmin: boolean; sepidar: boolean }> = ({ st, onOpen, isAdmin, sepidar }) => {
  const [kind, setKind] = useState('');
  const [wh, setWh] = useState('');
  const [from, setFrom] = useState<string | undefined>();
  const [to, setTo] = useState<string | undefined>();
  const [auto, setAuto] = useState(false);
  const [q, setQ] = useState('');
  const [importing, setImporting] = useState(false);
  const [reload, setReload] = useState(0);
  const [docs, setDocs] = useState<WhDoc[] | null>(null);
  useEffect(() => {
    const query: Record<string, string> = { limit: '500' };
    if (kind) query.kind = kind;
    if (wh) query.warehouse = wh;
    if (from) query.from = from;
    if (to) query.to = to;
    if (auto) query.auto = '1';
    let live = true;
    api.warehouseDocs(query).then((r) => live && setDocs(r.docs)).catch(() => live && setDocs([]));
    return () => {
      live = false;
    };
  }, [kind, wh, from, to, auto, st, reload]);
  const shown = useMemo(() => (docs || []).filter((d) => matchesAll(d, q, [KIND_LABEL[d.kind], d.subtype === 'issueReturn' ? 'برگشت از خروج انبار' : ''])), [docs, q]);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <select value={kind} onChange={(e) => setKind(e.target.value)} className={field}>
<option value="">همهٔ انواع</option>
          {(Object.keys(KIND_LABEL) as WhKind[]).filter((k) => !st.limits || st.limits.kinds.includes(k)).map((k) => (
            <option key={k} value={k}>{KIND_LABEL[k]}</option>
          ))}
          {(!st.limits || st.limits.kinds.includes('issue')) && <option value="issueReturn">برگشت از خروج انبار (سپیدار)</option>}
        </select>
        <select value={wh} onChange={(e) => setWh(e.target.value)} className={field}>
          <option value="">همهٔ انبارها</option>
          {st.warehouses.map((w) => (
            <option key={w.id} value={w.id}>{w.title}</option>
          ))}
        </select>
        <div>
          <JalaliDateField value={from} onChange={setFrom} />
        </div>
        <div>
          <JalaliDateField value={to} onChange={setTo} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#8C6F66] absolute right-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در اسناد: شماره، تاریخ، انبار، طرف حساب، تحویل‌گیرنده، توضیحات، کد یا نام کالا…" className={field + ' pr-9'} data-docs-search />
        </div>
        {isAdmin && (
          <button type="button" onClick={() => setImporting(true)} className="px-3 py-2.5 rounded-xl border border-sky-200 bg-sky-50 text-sky-800 text-[11px] font-black cursor-pointer" data-import-sepidar-docs>
            ورود خروج و برگشت خروج انبار از اکسل سپیدار
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-[#8C6F66]">
        <span>تاریخ‌های بالا: از تاریخ و تا تاریخ (اختیاری)؛ فقط سندهای همان بازه می‌آید.</span>
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} data-show-auto-docs />
          نمایش تعدیل‌های خودکار همگام‌سازی با سپیدار
        </label>
      </div>
      {!docs ? (
        <Empty text="در حال دریافت…" />
      ) : shown.length === 0 ? (
        <Empty text={q.trim() ? 'سندی با این جستجو پیدا نشد.' : sepidar ? 'سندی پیدا نشد. در حالت متصل به سپیدار، رسید و حواله در سپیدار ثبت می‌شود؛ خروج‌ها را با دکمهٔ «ورود خروج و برگشت خروج انبار از اکسل سپیدار» بیاورید.' : 'سندی پیدا نشد.'} />
      ) : (
        <BoxGrid empty="سندی پیدا نشد.">
          {shown.map((d) => (
            <BoxCard
              key={d.id}
              onClick={() => onOpen(d)}
              dim={!!d.voided}
              icon={<FileText className="w-5 h-5" />}
              tone={d.kind === 'receipt' ? 'emerald' : d.kind === 'issue' ? 'rose' : d.kind === 'transfer' ? 'sky' : 'amber'}
              title={`${d.subtype === 'issueReturn' ? 'برگشت از خروج انبار' : d.source === 'sepidar' ? 'خروج انبار' : KIND_LABEL[d.kind]} شمارهٔ ${toPersianDigits(d.number)}`}
              sub={`${formatTaskDate(d.date)} · ${d.warehouseName}${d.toWarehouseName ? ` ← ${d.toWarehouseName}` : ''}`}
              badge={d.voided ? ['باطل', 'bg-rose-50 text-rose-700 border-rose-200'] : d.subtype === 'issueReturn' ? ['برگشت از خروج', 'bg-emerald-50 text-emerald-800 border-emerald-200'] : [KIND_LABEL[d.kind], KIND_COLOR[d.kind]]}
              facts={[
                ['ردیف‌ها', fmt(d.lines.length)],
                ['طرف حساب', d.party || '—'],
              ]}
            />
          ))}
        </BoxGrid>
      )}
      {importing && <SepidarDocsImport onClose={() => setImporting(false)} onDone={() => { setImporting(false); setReload((n) => n + 1); }} />}
    </div>
  );
};

const DocModal: React.FC<{ doc: WhDoc; isAdmin: boolean; onClose: () => void; onChanged: () => void }> = ({ doc, isAdmin, onClose, onChanged }) => {
  const { showToast } = useAppContext();
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const doVoid = async () => {
    if (!reason.trim()) return showToast('دلیل ابطال را بنویسید.');
    setBusy(true);
    try {
      await api.whDocVoid(doc.id, reason.trim());
      showToast('سند باطل شد.');
      onChanged();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`${KIND_LABEL[doc.kind]} شمارهٔ ${toPersianDigits(doc.number)}`}
      onClose={onClose}
      onTop
      footer={
        <>
          {isAdmin && !doc.voided && doc.source !== 'sepidar' ? (
            asking ? (
              <button type="button" disabled={busy} onClick={doVoid} className="px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-black cursor-pointer">ابطال قطعی سند</button>
            ) : (
              <button type="button" onClick={() => setAsking(true)} className="flex items-center gap-1 px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-black cursor-pointer">
                <Ban className="w-4 h-4" /> ابطال سند
              </button>
            )
          ) : <span />}
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بستن</button>
        </>
      }
    >
      {doc.voided && <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-[11px] font-bold text-rose-800">این سند باطل شده است{doc.voidReason ? `: ${doc.voidReason}` : ''}{doc.voidedByName ? ` (${doc.voidedByName})` : ''}</div>}
      <div className="grid grid-cols-2 gap-3 text-[11px] font-bold text-[#3A241F]">
        <div>تاریخ: {formatTaskDate(doc.date)}</div>
        <div>انبار: {doc.warehouseName}{doc.toWarehouseName ? ` ← ${doc.toWarehouseName}` : ''}</div>
        {doc.party && <div>طرف حساب: {doc.party}</div>}
        {doc.createdByName && <div>ثبت‌کننده: {doc.createdByName}</div>}
        {doc.reason && <div className="col-span-2">دلیل: {doc.reason}</div>}
        {doc.note && <div className="col-span-2">توضیح: {doc.note}</div>}
      </div>
      <div className="border border-[#EBDBCE] rounded-xl divide-y divide-[#F3E8DF] overflow-hidden">
        {doc.lines.map((l, i) => (
          <div key={i} className="px-3 py-2 flex items-center gap-2 text-xs">
            <div className="min-w-0 flex-1 font-black truncate">{l.title} <span className="text-[10px] text-[#8C6F66]">{toPersianDigits(l.code)}</span></div>
            <div className="font-black whitespace-nowrap">
              {doc.kind === 'adjust' && l.before !== undefined ? `${fmt(l.before)} ← ${fmt(l.qty)}` : fmt(l.qty)} <span className="text-[10px] text-[#8C6F66]">{l.unit}</span>
            </div>
          </div>
        ))}
      </div>
      {asking && !doc.voided && <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="دلیل ابطال (لازم است)" className={field} autoFocus />}
    </Modal>
  );
};

// ---------- new document ----------

interface Row {
  productId: string;
  qty: string;
}

const DocForm: React.FC<{ st: WhState; kind: WhKind; customers: { id: string; name: string; company?: string; phones?: string[] }[]; onClose: () => void; onSaved: (d: WhDoc) => void }> = ({ st, kind: k0, customers, onClose, onSaved }) => {
  const { showToast } = useAppContext();
  const [kind, setKind] = useState<WhKind>(k0);
  const warehouses = st.warehouses.filter((w) => w.active !== false);
  const [date, setDate] = useState<string | undefined>(todayIso());
  const [wid, setWid] = useState(warehouses[0]?.id || '');
  const [to, setTo] = useState('');
  const [party, setParty] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<Row[]>([{ productId: '', qty: '' }]);
  const [busy, setBusy] = useState(false);
  const prods = st.products.filter((p) => p.active !== false && p.kind !== 'service'); // a service has no stock: it is not in warehouse documents
  const items = prods.map((p) => ({ id: p.id, name: p.title, sub: `${toPersianDigits(p.code)} · موجودی ${fmt(p.byWarehouse[wid] || 0)} ${p.unit}` }));
  const setRow = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const unitOf = (id: string) => prods.find((p) => p.id === id)?.unit || '';
  // a bar code scanner types the code like a keyboard and presses Enter: the product is added (or its count goes up by one)
  const [scan, setScan] = useState('');
  const onScan = () => {
    const text = scan.trim();
    if (!text) return;
    const p = prods.find((x) => matchesScan(x, text));
    setScan('');
    if (!p) { showToast(`کالایی با کد یا بارکد «${text}» پیدا نشد.`); return; }
    setRows((r) => {
      const at = r.findIndex((x) => x.productId === p.id);
      if (at >= 0) return r.map((x, i) => (i === at ? { ...x, qty: String((parseNum(x.qty) || 0) + 1) } : x));
      const empty = r.findIndex((x) => !x.productId && !x.qty.trim());
      if (empty >= 0) return r.map((x, i) => (i === empty ? { productId: p.id, qty: '1' } : x));
      return [...r, { productId: p.id, qty: '1' }];
    });
    showToast(`${p.title} اضافه شد.`);
  };

  const save = async () => {
    if (!date) return showToast('تاریخ سند را بنویسید.');
    if (!wid) return showToast('انبار را انتخاب کنید.');
    const lines = rows.filter((r) => r.productId || r.qty.trim()).map((r) => ({ productId: r.productId, qty: parseNum(r.qty) }));
    if (!lines.length || lines.some((l) => !l.productId)) return showToast('کالای همهٔ ردیف‌ها را انتخاب کنید.');
    if (lines.some((l) => !Number.isFinite(l.qty) || l.qty < 0 || (kind !== 'adjust' && l.qty <= 0))) return showToast('مقدار همهٔ ردیف‌ها را درست بنویسید.');
    setBusy(true);
    try {
      const d = await api.whDocCreate({ kind, date, warehouseId: wid, toWarehouseId: kind === 'transfer' ? to : '', party: party.trim(), customerId: kind === 'issue' || kind === 'receipt' ? customerId : '', reason: reason.trim(), note: note.trim(), lines });
      onSaved(d);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
      setBusy(false);
    }
  };
  if (!warehouses.length || !prods.length) {
    return (
      <Modal title="سند جدید" onClose={onClose} footer={<button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بستن</button>}>
        <div className="text-xs font-bold text-[#3A241F] leading-7">برای ثبت سند، اول باید دست‌کم یک انبار (در بخش «انبارها») و یک کالا (در بخش «کالاها») تعریف کنید.</div>
      </Modal>
    );
  }
  return (
    <Modal
      title={KIND_LABEL[kind]}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
          <button type="button" disabled={busy} onClick={save} className="px-5 py-2.5 rounded-xl bg-amber-600 text-white text-xs font-black cursor-pointer disabled:opacity-60">{busy ? 'در حال ثبت…' : 'ثبت سند'}</button>
        </>
      }
    >
      <div className="relative" data-doc-scan>
        <ScanBarcode className="w-4 h-4 text-amber-700 absolute right-3.5 top-1/2 -translate-y-1/2" />
        <input value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onScan(); } }} className={`${field} pr-10`} dir="ltr" placeholder="اسکن بارکد: اینجا کلیک کنید و با اسکنر بخوانید (Enter)" autoComplete="off" inputMode="text" data-scan-input />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(KIND_LABEL) as WhKind[]).map((k) => (
          <button key={k} type="button" onClick={() => setKind(k)} className={`px-3 py-1.5 rounded-lg text-[11px] font-black border cursor-pointer ${kind === k ? KIND_COLOR[k] + ' ring-2 ring-amber-300' : 'bg-white border-[#EBDBCE]'}`}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <span className={label}>تاریخ</span>
          <JalaliDateField value={date} onChange={setDate} />
        </div>
        <div>
          <span className={label}>{kind === 'transfer' ? 'از انبار' : 'انبار'}</span>
          <select value={wid} onChange={(e) => setWid(e.target.value)} className={field}>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>{w.title}</option>
            ))}
          </select>
        </div>
        {kind === 'transfer' && (
          <div>
            <span className={label}>به انبار</span>
            <select value={to} onChange={(e) => setTo(e.target.value)} className={field}>
              <option value="">انتخاب کنید</option>
              {warehouses.filter((w) => w.id !== wid).map((w) => (
                <option key={w.id} value={w.id}>{w.title}</option>
              ))}
            </select>
          </div>
        )}
        {(kind === 'receipt' || kind === 'issue') && (
          <>
            <div>
              <span className={label}>{kind === 'receipt' ? 'تأمین‌کننده / تحویل‌دهنده' : 'تحویل‌گیرنده'} (اختیاری)</span>
              <input value={party} onChange={(e) => setParty(e.target.value)} className={field} />
            </div>
            <div>
              <span className={label}>مشتری (اختیاری)</span>
              <CustomerSelect value={customerId} onChange={setCustomerId} placeholder="بدون مشتری" emptyLabel="بدون مشتری" />
            </div>
          </>
        )}
        {kind === 'adjust' && (
          <div className="sm:col-span-2">
            <span className={label}>دلیل تعدیل (لازم است)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثلاً انبارگردانی پایان سال" className={field} />
          </div>
        )}
      </div>
      <div className="space-y-2">
        <span className={label}>{kind === 'adjust' ? 'کالاها و مقدار شمارش‌شده' : 'کالاها'}</span>
        {rows.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <PersonPicker value={r.productId} onChange={(id) => setRow(i, { productId: id })} items={items} title="انتخاب کالا" placeholder="انتخاب کالا" />
            </div>
            <input value={r.qty} onChange={(e) => setRow(i, { qty: e.target.value })} inputMode="decimal" placeholder="مقدار" className={field + ' !w-24'} />
            <span className="text-[10px] font-bold text-[#8C6F66] w-10 truncate">{unitOf(r.productId)}</span>
            <button type="button" onClick={() => setRows((x) => (x.length > 1 ? x.filter((_, j) => j !== i) : x))} className="p-1.5 text-[#8C6F66] cursor-pointer" aria-label="حذف ردیف">
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setRows((x) => [...x, { productId: '', qty: '' }])} className="flex items-center gap-1 text-[11px] font-black text-amber-700 cursor-pointer">
          <Plus className="w-4 h-4" /> ردیف دیگر
        </button>
      </div>
      <div>
        <span className={label}>توضیح (اختیاری)</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} className={field} />
      </div>
    </Modal>
  );
};

// ---------- card (kardex) ----------

/** Who this product was priced to (proformas) and who bought it (issued invoices): every document with the customer's details, and an AI reading of it all. */
type PcRow = Record<string, unknown>;
const pcStr = (v: unknown) => (typeof v === 'string' ? v : '');
const pcNum = (v: unknown) => (typeof v === 'number' ? v : 0);
const pcList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const PcAiList: React.FC<{ title: string; items: unknown[]; render: (x: Record<string, unknown>) => React.ReactNode }> = ({ title, items, render }) =>
  items.length === 0 ? null : (
    <div>
      <div className="text-[11px] font-black text-violet-900">{title}</div>
      <ul className="list-disc pr-5 text-[11px] font-bold text-[#3A241F] space-y-0.5">
        {items.map((x, i) => <li key={i}>{render((x && typeof x === 'object' ? x : { text: String(x) }) as Record<string, unknown>)}</li>)}
      </ul>
    </div>
  );

const ProductCustomers: React.FC<{ product: WhProduct; showMoney: boolean }> = ({ product, showMoney }) => {
  const { currentUser, showToast } = useAppContext();
  const code = (product.code || '').trim();
  const [data, setData] = useState<{ priced: PcRow[]; sold: PcRow[] } | null>(null);
  const [ai, setAi] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setData(null);
    setAi(null);
    if (code) api.productCustomers(code).then((r) => live && setData(r)).catch(() => live && setData({ priced: [], sold: [] }));
    return () => { live = false; };
  }, [code]);
  const runAi = async () => {
    setBusy(true);
    try {
      setAi((await api.productAiRun(code, product.total)).analysis);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'تحلیل انجام نشد.');
    } finally {
      setBusy(false);
    }
  };
  const soldIds = new Set((data?.sold || []).map((r) => pcStr(r.customerId)));
  const row = (x: PcRow, i: number, tone: string, notSoldTag?: boolean) => {
    const phones = pcList(x.phones).map(String).filter(Boolean);
    const place = [pcStr(x.company), pcStr(x.city)].filter(Boolean).join(' · ');
    return (
      <div key={i} className={`rounded-xl border bg-white p-2.5 text-[11px] font-bold text-[#3A241F] space-y-1 ${tone}`} data-pc-row>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-black text-xs">{pcStr(x.customerName)}{notSoldTag && !soldIds.has(pcStr(x.customerId)) ? <span className="mr-1.5 text-[9.5px] font-black rounded-full px-1.5 py-px border bg-sky-50 text-sky-800 border-sky-300" data-priced-not-sold>قیمت داده شده، هنوز نخریده</span> : null}{place ? <span className="font-bold text-[#8C6F66]"> · {place}</span> : null}</span>
          <span className="text-[#6B5048]">{x.kind === 'OFFICIAL' ? 'رسمی · ' : x.kind === 'UNOFFICIAL' ? 'غیررسمی · ' : ''}{toPersianDigits(pcStr(x.number))}{pcStr(x.at) ? ` · ${formatTaskDate(pcStr(x.at).slice(0, 10))}` : ''}</span>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[#503730]">
          <span>تعداد: {toPersianDigits(pcNum(x.qty))} {product.unit}</span>
          {showMoney && pcNum(x.unitPrice) > 0 && <span>قیمت واحد: {formatMoney(pcNum(x.unitPrice))} {unitName()}</span>}
          {showMoney && pcNum(x.discountPercent) > 0 && <span>تخفیف کل: {toPersianDigits(pcNum(x.discountPercent))}٪</span>}
          {showMoney && pcNum(x.discount) > 0 && <span>تخفیف ردیف: {formatMoney(pcNum(x.discount))}</span>}
          {pcStr(x.owner) && <span>فروشنده: {pcStr(x.owner)}</span>}
          {pcStr(x.dealTitle) && <span>فرصت: {pcStr(x.dealTitle)}</span>}
        </div>
        {phones.length > 0 && <div className="text-[#6B5048]">{phones.slice(0, 3).map((t) => toPersianDigits(t)).join(' ، ')}</div>}
        {pcStr(x.lostReason) && <div className="text-rose-700">دلیل از دست رفتن: {pcStr(x.lostReason)}</div>}
      </div>
    );
  };
  const block = (title: string, tone: string, rows: PcRow[], none: string, rowTone: string) => (
    <div className={`rounded-xl border p-3 space-y-1.5 ${tone}`}>
      <div className="text-xs font-black">{title} ({toPersianDigits(rows.length)} سند، {toPersianDigits(new Set(rows.map((r) => pcStr(r.customerId))).size)} نفر)</div>
      {rows.length === 0 ? <div className="text-[11px] font-bold opacity-70">{none}</div> : rows.map((x, i) => row(x, i, rowTone, rowTone === 'border-amber-100'))}
    </div>
  );
  if (!code) return null;
  return (
    <div className="space-y-2" data-product-customers-box>
      {!data ? <Empty text="در حال دریافت مشتریان این کالا…" /> : (
        <>
          {block('فروخته‌شده به (فاکتور صادرشده)', 'border-emerald-200 bg-emerald-50/60 text-emerald-900', data.sold, 'هنوز فاکتوری با این کالا صادر نشده است.', 'border-emerald-100')}
          {block('قیمت داده‌شده به (پیش‌فاکتور)', 'border-amber-200 bg-amber-50/60 text-amber-900', data.priced, 'هنوز پیش‌فاکتوری با این کالا نیست.', 'border-amber-100')}
          <div className="text-[10px] font-bold text-[#8C6F66]">فقط فرصت‌هایی که شما اجازهٔ دیدنشان را دارید شمرده می‌شود (فروشنده فقط مشتریان خودش را می‌بیند). جستجو بر پایهٔ «کد کالا» است.</div>
          {canSub(currentUser, 'ai.product') && data.sold.length + data.priced.length > 0 && (
            <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 space-y-2" data-product-ai>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-violet-900">تحلیل هوش مصنوعی این کالا</span>
                <button type="button" disabled={busy} onClick={() => void runAi()} className="px-3 py-1.5 rounded-xl bg-violet-700 text-white text-[11px] font-black cursor-pointer disabled:opacity-60" data-product-ai-run>{busy ? 'در حال تحلیل…' : ai ? 'تحلیل دوباره' : 'تحلیل کن'}</button>
              </div>
              {ai && (
                <div className="space-y-2 text-[11.5px] font-bold text-[#3A241F] leading-6">
                  <div className="font-black text-sm text-violet-900">{pcStr(ai.headline)}</div>
                  {pcStr(ai.summary) && <p>{pcStr(ai.summary)}</p>}
                  {pcStr(ai.demand) && <p><b>تقاضا:</b> {pcStr(ai.demand)}</p>}
                  {pcStr(ai.pricing) && <p><b>قیمت‌ها:</b> {pcStr(ai.pricing)}</p>}
                  {pcStr(ai.stock) && <p><b>موجودی:</b> {pcStr(ai.stock)}</p>}
                  <PcAiList title="خریداران مهم" items={pcList(ai.topBuyers)} render={(x) => <><b>{pcStr(x.name)}</b>{pcStr(x.why) ? ': ' + pcStr(x.why) : ''}</>} />
                  <PcAiList title="قیمت گرفته‌اند ولی نخریده‌اند" items={pcList(ai.hotLeads)} render={(x) => <><b>{pcStr(x.name)}</b>{pcStr(x.why) ? ': ' + pcStr(x.why) : ''}</>} />
                  <PcAiList title="خطرها" items={pcList(ai.risks)} render={(x) => <>{pcStr(x.text)}</>} />
                  <PcAiList title="کارهای بعدی" items={pcList(ai.nextActions)} render={(x) => <><b>{pcStr(x.title)}</b>{pcStr(x.why) ? ': ' + pcStr(x.why) : ''}</>} />
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

const CardModal: React.FC<{ st: WhState; product: WhProduct; onClose: () => void; onOpenDoc: (id: string) => void }> = ({ st, product, onClose, onOpenDoc }) => {
  const [wh, setWh] = useState('');
  const [card, setCard] = useState<WhCard | null>(null);
  useEffect(() => {
    let live = true;
    setCard(null);
    api.warehouseCard(product.id, wh).then((c) => live && setCard(c)).catch(() => live && setCard({ product, rows: [], balance: 0 }));
    return () => {
      live = false;
    };
  }, [product, wh]);
  const whName = (id: string) => st.warehouses.find((w) => w.id === id)?.title || '';
  return (
    <Modal title={`کاردکس: ${product.title}`} onClose={onClose} wide onTop footer={
      <>
        <button type="button" onClick={() => card && csvDownload(`کاردکس-${product.code}.csv`, [['تاریخ', 'نوع', 'شماره', 'انبار', 'طرف حساب', 'ورود', 'خروج', 'مانده'], ...card.rows.map((r) => [r.date, KIND_LABEL[r.kind], r.number, whName(r.warehouseId), r.party, r.in, r.out, r.balance])])} className="flex items-center gap-1 px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">
          <Download className="w-4 h-4" /> خروجی اکسل
        </button>
        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بستن</button>
      </>
    }>
      <div className="flex flex-wrap items-center gap-2">
        <select value={wh} onChange={(e) => setWh(e.target.value)} className={field + ' !w-auto'}>
          <option value="">همهٔ انبارها</option>
          {st.warehouses.map((w) => (
            <option key={w.id} value={w.id}>{w.title}</option>
          ))}
        </select>
        <span className="text-xs font-black text-[#3A241F]">موجودی: {fmt(card ? card.balance : wh ? product.byWarehouse[wh] || 0 : product.total)} {product.unit}</span>
      </div>
      {product.imageAt ? <ProductPhotoStrip id={product.id} at={product.imageAt} count={product.imageCount || 1} title={product.title} /> : null}
      <ProductCustomers product={product} showMoney={st.limits ? st.limits.money : true} />
      {!card ? (
        <Empty text="در حال دریافت…" />
      ) : card.rows.length === 0 ? (
        <Empty text="هنوز گردشی برای این کالا ثبت نشده است." />
      ) : (
        <div className="border border-[#EBDBCE] rounded-xl overflow-x-auto">
          <table className="w-full text-[11px] font-bold text-[#3A241F] min-w-[520px]">
            <thead className="bg-[#FAF5F1] text-[#8C6F66]">
              <tr>
                <th className="p-2 text-right">تاریخ</th>
                <th className="p-2 text-right">سند</th>
                <th className="p-2 text-right">انبار</th>
                <th className="p-2 text-right">ورود</th>
                <th className="p-2 text-right">خروج</th>
                <th className="p-2 text-right">مانده</th>
              </tr>
            </thead>
            <tbody>
              {[...card.rows].reverse().map((r, i) => (
                <tr key={i} className="border-t border-[#F3E8DF]">
                  <td className="p-2 whitespace-nowrap">{formatTaskDate(r.date)}</td>
                  <td className="p-2"><button type="button" onClick={() => onOpenDoc(r.docId)} className="underline cursor-pointer">{KIND_LABEL[r.kind]} {toPersianDigits(r.number)}</button></td>
                  <td className="p-2">{whName(r.warehouseId)}</td>
                  <td className="p-2 text-emerald-700">{r.in ? fmt(r.in) : ''}</td>
                  <td className="p-2 text-rose-700">{r.out ? fmt(r.out) : ''}</td>
                  <td className="p-2">{fmt(r.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
};

// ---------- products and warehouses ----------

const ProductsTab: React.FC<{ st: WhState; group: string; sepidar: boolean; onEdit: (p: Partial<WhProduct>) => void; onCard: (p: WhProduct) => void }> = ({ st, group, sepidar, onEdit }) => {
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(60);
  const [labelItems, setLabelItems] = useState<LabelProduct[] | null>(null);
  const rows = st.products.filter((p) => inGroup(p, group) && matchesAll(p, q, Object.keys(p.byWarehouse || {}).map((id) => st.warehouses.find((w) => w.id === id)?.title || '')));
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در همهٔ اطلاعات کالا: کد، نام، گروه، واحد، بارکد، قیمت، انبار…" className={field + ' flex-1'} />
        <button type="button" onClick={() => setLabelItems(rows.map((p) => ({ title: p.title, code: p.code, barcode: p.barcode, unit: p.unit })))} disabled={rows.length === 0} className="flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl border border-amber-300 text-amber-800 text-xs font-black cursor-pointer disabled:opacity-50" title="چاپ برچسب بارکد همهٔ کالاهای نمایش‌داده‌شده" aria-label="چاپ برچسب بارکد" data-print-labels><Printer className="w-4 h-4" /><span className="max-sm:sr-only">چاپ برچسب‌ها</span></button>
        {!sepidar && (
          <button type="button" onClick={() => onEdit({ unit: 'عدد', active: true })} className="flex items-center gap-1 px-4 py-2 min-h-[40px] rounded-xl bg-amber-600 text-white text-xs font-black cursor-pointer">
            <Plus className="w-4 h-4" /> کالای جدید
          </button>
        )}
      </div>
      {labelItems && <LabelPrintDialog items={labelItems} onClose={() => setLabelItems(null)} />}
      <BoxGrid empty="کالایی ثبت نشده است.">
        {rows.slice(0, limit).map((p) => (
          <BoxCard
            key={p.id}
            onClick={() => onEdit(p)}
            dim={p.active === false}
            icon={<Package className="w-5 h-5" />}
            tone="amber"
            title={p.title}
            sub={[toPersianDigits(p.code), p.unit, p.group].filter(Boolean).join(' · ')}
            badge={p.active === false ? ['غیرفعال', 'bg-slate-50 text-slate-600 border-slate-200'] : p.kind === 'service' ? ['خدمت', 'bg-sky-50 text-sky-800 border-sky-200'] : null}
            facts={[
...(p.kind === 'service' ? [] : [['موجودی', st.limits && !st.limits.qty ? '—' : fmt(p.total)] as [string, React.ReactNode], ['حداقل موجودی', p.minQty ? fmt(p.minQty) : '—'] as [string, React.ReactNode]]),
              ...(p.barcode ? [['بارکد', toPersianDigits(p.barcode)] as [string, React.ReactNode]] : []),
...(st.limits && !st.limits.money ? [] : p.prices || []).slice(0, 3).map((x) => [x.title, `${formatMoney(x.amount)} ${unitName()}`] as [string, React.ReactNode]),
            ]}
          />
        ))}
      </BoxGrid>
      {rows.length > limit && <MoreSentinel shown={limit} total={rows.length} onMore={() => setLimit((n) => n + 60)} />}
    </div>
  );
};

const newId = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;

/** The units a product or service is counted in (pick one, or write another). The ones that fit the kind come first. */
const GOODS_UNITS = ['عدد', 'دستگاه', 'بسته', 'جعبه', 'کارتن', 'شاخه', 'متر', 'رول', 'جفت', 'ست', 'کیلوگرم', 'گرم', 'لیتر', 'لایسنس'];
const SERVICE_UNITS = ['مورد', 'ساعت', 'روز', 'ماه', 'سال', 'جلسه', 'نفر', 'لایسنس'];
const UnitField: React.FC<{ value: string; kind: string; disabled: boolean; onChange: (unit: string) => void }> = ({ value, kind, disabled, onChange }) => {
  const first = kind === 'service' ? SERVICE_UNITS : GOODS_UNITS;
  const rest = (kind === 'service' ? GOODS_UNITS : SERVICE_UNITS).filter((u) => !first.includes(u));
  const known = [...first, ...rest];
  const [other, setOther] = useState(!!value && !known.includes(value));
  return (
    <div data-unit-field>
      <span className={label}>واحد شمارش</span>
      <select
        value={other ? '__other' : value}
        disabled={disabled}
        onChange={(e) => {
          if (e.target.value === '__other') {
            setOther(true);
            onChange('');
          } else {
            setOther(false);
            onChange(e.target.value);
          }
        }}
        className={field}
        data-unit-select
      >
        <optgroup label={kind === 'service' ? 'واحدهای خدمت' : 'واحدهای کالا'}>
          {first.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </optgroup>
        <optgroup label={kind === 'service' ? 'واحدهای کالا' : 'واحدهای خدمت'}>
          {rest.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </optgroup>
        <option value="__other">واحد دیگر (می‌نویسم)…</option>
      </select>
      {other && <input value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder="مثلاً: طاقه، پالت" className={`${field} mt-1.5`} autoFocus={!value} data-unit-custom />}
    </div>
  );
};

const ProductModal: React.FC<{ p: Partial<WhProduct>; sepidar: boolean; isAdmin: boolean; onClose: () => void; onSaved: () => void; onImage?: () => void }> = ({ p, sepidar, isAdmin, onClose, onSaved, onImage }) => {
const { showToast, currentUser } = useAppContext();
  const isNew = !p.id;
  const [labelItems, setLabelItems] = useState<LabelProduct[] | null>(null);
  const [f, setF] = useState({ code: p.code || '', title: p.title || '', unit: p.unit || 'عدد', group: p.group || '', barcode: p.barcode || '', minQty: p.minQty ? String(p.minQty) : '', warrantyMonths: p.warrantyMonths ? String(p.warrantyMonths) : '', note: p.note || '', active: p.active !== false, kind: (p.kind === 'service' ? 'service' : 'good') as 'good' | 'service' });
  const [prices, setPrices] = useState<{ title: string; amount: string }[]>((p.prices || []).map((x) => ({ title: x.title, amount: String(toDisplay(x.amount)) })));
  const [busy, setBusy] = useState(false);
  const lockBase = sepidar; // code, name and unit belong to the accounting program
  const save = async () => {
    if (!f.code.trim() || !f.title.trim()) return showToast('کد و نام کالا را بنویسید.');
    if (!f.unit.trim()) return showToast('واحد شمارش را انتخاب کنید یا بنویسید.');
    const minQty = f.minQty.trim() ? parseNum(f.minQty) : 0;
    if (!Number.isFinite(minQty) || minQty < 0) return showToast('حداقل موجودی درست نیست.');
    const pr = prices.filter((x) => x.title.trim() || x.amount.trim()).map((x) => ({ title: x.title.trim(), amount: fromDisplay(Number(digitsOf(x.amount)) || 0) }));
    if (pr.some((x) => !x.title || !Number.isFinite(x.amount) || x.amount <= 0)) return showToast('برای هر قیمت، عنوان و مبلغ (بیشتر از صفر) را درست بنویسید.');
    setBusy(true);
    try {
      await api.whProductSave(p.id || newId('p'), { ...f, minQty, prices: pr, warrantyMonths: Math.min(120, Math.max(0, Number(digitsOf(f.warrantyMonths)) || 0)) });
      showToast('کالا ذخیره شد.');
      onSaved();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
      setBusy(false);
    }
  };
  const del = async () => {
    if (!p.id || !(await askConfirm(`کالای «${p.title || ''}» حذف شود؟`))) return;
    try {
      await api.whProductDelete(p.id);
      showToast('کالا حذف شد.');
      onSaved();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
    }
  };
  return (
    <Modal title={isNew ? 'کالای جدید' : 'ویرایش کالا'} onClose={onClose} footer={
      <>
        {isAdmin && !isNew && !sepidar ? <button type="button" onClick={del} className="px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-black cursor-pointer">حذف</button> : <span />}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
          <button type="button" disabled={busy} onClick={save} className="px-5 py-2.5 rounded-xl bg-amber-600 text-white text-xs font-black cursor-pointer disabled:opacity-60">ذخیره</button>
        </div>
      </>
    }>
      {labelItems && <LabelPrintDialog items={labelItems} onClose={() => setLabelItems(null)} />}
      {sepidar && <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-[11px] font-bold text-sky-900">کد، نام و واحد از سپیدار می‌آید؛ فقط حداقل موجودی و یادداشت را می‌توانید تغییر دهید.</div>}
      <SepidarInfo info={p.sepidar} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><span className={label}>کد کالا</span><input value={f.code} disabled={lockBase} onChange={(e) => setF({ ...f, code: e.target.value })} className={field} />{lockBase && <span className="block mt-1 text-[10px] font-bold text-[#8C6F66]" data-code-locked>کد کالا از سپیدار می‌آید و در هورمند قابل تغییر نیست.</span>}</div>
        <UnitField value={f.unit} kind={f.kind} disabled={lockBase} onChange={(unit) => setF({ ...f, unit })} />
        <div className="sm:col-span-2"><span className={label}>نام کالا</span><input value={f.title} disabled={lockBase} onChange={(e) => setF({ ...f, title: e.target.value })} className={field} /></div>
        <div><span className={label}>نوع</span><select value={f.kind} disabled={lockBase && !!p.id} onChange={(e) => setF({ ...f, kind: e.target.value as 'good' | 'service' })} className={field} data-product-kind><option value="good">کالا (موجودی دارد)</option><option value="service">خدمت (موجودی ندارد)</option></select></div>
        <div><span className={label}>گروه</span><input value={f.group} disabled={lockBase} onChange={(e) => setF({ ...f, group: e.target.value })} className={field} /></div>
        <div><span className={label}>بارکد (خالی = از روی کد کالا ساخته می‌شود)</span><input value={f.barcode} disabled={lockBase} onChange={(e) => setF({ ...f, barcode: e.target.value })} className={field} dir="ltr" /></div>
        {barcodeValueOf({ code: f.code, barcode: f.barcode }) && (
          <div className="sm:col-span-2 rounded-2xl border border-[#EBDBCE] bg-white p-3 flex flex-wrap items-center gap-3" data-product-barcode>
            <div className="w-56 max-w-full" dangerouslySetInnerHTML={{ __html: code128Svg(barcodeValueOf({ code: f.code, barcode: f.barcode }), 48) }} />
            <span className="text-[11px] font-black text-[#3A241F]" dir="ltr">{barcodeValueOf({ code: f.code, barcode: f.barcode })}</span>
            <button type="button" onClick={() => setLabelItems([{ title: f.title, code: f.code, barcode: f.barcode, unit: f.unit }])} className="mr-auto flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer hover:bg-[#FAF5F1]" title="چاپ برچسب بارکد" aria-label="چاپ برچسب بارکد" data-print-label><Printer className="w-4 h-4" /><span className="max-sm:sr-only">چاپ برچسب</span></button>
          </div>
        )}
        <div><span className={label}>حداقل موجودی (برای هشدار)</span><input value={f.minQty} onChange={(e) => setF({ ...f, minQty: e.target.value })} inputMode="decimal" className={field} /></div>
        {f.kind !== 'service' && (
          <div><span className={label}>گارانتی (ماه؛ خالی = گارانتی ندارد)</span><input value={f.warrantyMonths} onChange={(e) => setF({ ...f, warrantyMonths: e.target.value })} inputMode="numeric" placeholder="مثلاً ۱۸" className={field} data-product-warranty /></div>
        )}
        <div className="flex items-end"><label className="flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" disabled={lockBase} checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} className="w-4 h-4" /> فعال</label></div>
        <div className="sm:col-span-2"><ProductImageEditor id={p.id} at={p.imageAt} count={p.imageCount} title={p.title} onChanged={() => onImage?.()} /></div>
        <div className="sm:col-span-2"><span className={label}>یادداشت</span><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className={field} /></div>
{canSub(currentUser, 'warehouse.money') && <div className="sm:col-span-2 space-y-2">
          <span className={label}>قیمت‌ها (مثلاً خرده‌فروشی، عمده، نمایندگی)</span>
          {prices.map((x, i) => (
            <div key={i} className="flex items-center gap-2">
              <input value={x.title} onChange={(e) => setPrices((r) => r.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)))} placeholder="عنوان قیمت" className={field} />
              <div className="w-52 shrink-0"><MoneyInput value={x.amount} onChange={(v) => setPrices((r) => r.map((y, j) => (j === i ? { ...y, amount: v } : y)))} placeholder="مبلغ" className={field} /></div>
              <button type="button" onClick={() => setPrices((r) => r.filter((_, j) => j !== i))} className="p-1.5 text-[#8C6F66] cursor-pointer" aria-label="حذف قیمت"><X className="w-4 h-4" /></button>
            </div>
          ))}
          {prices.length < 12 && (
            <button type="button" onClick={() => setPrices((r) => [...r, { title: '', amount: '' }])} className="flex items-center gap-1 text-[11px] font-black text-amber-700 cursor-pointer"><Plus className="w-4 h-4" /> قیمت دیگر</button>
          )}
</div>}
      </div>
    </Modal>
  );
};

/** Everything Sepidar keeps about the warehouse or product, as it sent it (name → value). */
const SEPIDAR_LABELS: Record<string, string> = { Address: 'آدرس', Description: 'توضیحات', Phone: 'تلفن', PhoneNumber: 'تلفن', Keeper: 'انباردار', Type: 'نوع', Barcode: 'بارکد', ItemType: 'نوع کالا', SaleGroupRef: 'گروه فروش', TracingRef: 'ردیابی', HasTracing: 'ردیابی دارد', IsActive: 'فعال', Weight: 'وزن', Length: 'طول', Width: 'عرض', Height: 'ارتفاع', Volume: 'حجم', Tax: 'مالیات', Duty: 'عوارض', MinimumQuantity: 'حداقل موجودی در سپیدار', MaximumQuantity: 'حداکثر موجودی در سپیدار', Rate: 'نرخ', Fee: 'فی' };
const SepidarInfo: React.FC<{ info?: Record<string, string> }> = ({ info }) => {
  const rows = Object.entries(info || {});
  if (rows.length === 0) return null;
  return (
    <details className="rounded-xl border border-sky-200 bg-sky-50/50 px-3 py-2" data-sepidar-info>
      <summary className="text-[11px] font-black text-sky-900 cursor-pointer">اطلاعات سپیدار ({toPersianDigits(rows.length)} مورد)</summary>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 mt-2 text-[11px] font-bold text-[#3A241F]">
        {rows.map(([k, v]) => (
          <div key={k} className="min-w-0 flex gap-1.5"><span className="text-[#8C6F66] shrink-0">{SEPIDAR_LABELS[k] || k}:</span><span className="truncate">{toPersianDigits(v)}</span></div>
        ))}
      </div>
    </details>
  );
};

const WarehousesTab: React.FC<{ st: WhState; sepidar: boolean; onEdit: (w: Partial<WhWarehouse>) => void }> = ({ st, sepidar, onEdit }) => {
  const { staffList } = useAppContext();
  const [q, setQ] = useState('');
  const qtyOk = st.limits ? st.limits.qty : true;
  const keeper = (id?: string) => staffList.find((u) => u.id === id)?.fullName || '';
  // a warehouse is found by its own data (name, code, place, keeper, note) and by the goods that are in it (name, code, barcode, group)
  const rows = useMemo(
    () =>
      st.warehouses
        .map((w) => ({ w, items: st.products.filter((p) => p.kind !== 'service' && (p.byWarehouse[w.id] || 0) !== 0) }))
        .filter(({ w, items }) => matchesAll(w, q, [keeper(w.keeperId), ...items.flatMap((p) => [p.title, p.code, p.barcode || '', p.group || ''])])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [st, q, staffList],
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {!sepidar && (
          <button type="button" onClick={() => onEdit({ active: true })} className="flex items-center gap-1 px-4 py-2 min-h-[40px] rounded-xl bg-amber-600 text-white text-xs font-black cursor-pointer">
            <Plus className="w-4 h-4" /> انبار جدید
          </button>
        )}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#8C6F66] absolute right-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در انبارها: نام، کد، محل، انباردار، یادداشت یا نام و کد کالای داخل انبار…" className={field + ' pr-9'} data-warehouse-search />
        </div>
      </div>
      {q.trim() && <div className="text-[10px] font-bold text-[#8C6F66]">{fmt(rows.length)} انبار از {fmt(st.warehouses.length)} با این جستجو می‌خواند (همهٔ کلمه‌ها باید در اطلاعات انبار یا کالاهای آن باشد).</div>}
      <BoxGrid empty={q.trim() ? 'انباری با این جستجو پیدا نشد.' : 'هنوز انباری تعریف نشده است.'}>
        {rows.map(({ w, items }) => {
          const total = items.reduce((s, p) => s + (p.byWarehouse[w.id] || 0), 0);
          return (
            <BoxCard
              key={w.id}
              onClick={() => onEdit(w)}
              dim={w.active === false}
              icon={<WarehouseIcon className="w-5 h-5" />}
              tone="amber"
              title={w.title}
              sub={[w.code && toPersianDigits(w.code), w.location].filter(Boolean).join(' · ')}
              badge={w.active === false ? ['غیرفعال', 'bg-slate-50 text-slate-600 border-slate-200'] : null}
              facts={[
                ['انباردار', keeper(w.keeperId) || '—'],
                ['تعداد کل موجودی', qtyOk ? fmt(total) : '—'],
                ['تعداد ردیف کالا', fmt(items.length)],
              ]}
            />
          );
        })}
      </BoxGrid>
    </div>
  );
};

const WarehouseModal: React.FC<{ w: Partial<WhWarehouse>; sepidar: boolean; isAdmin: boolean; onClose: () => void; onSaved: () => void }> = ({ w, sepidar, isAdmin, onClose, onSaved }) => {
  const { showToast, staffList } = useAppContext();
  const isNew = !w.id;
  const [f, setF] = useState({ title: w.title || '', code: w.code || '', location: w.location || '', keeperId: w.keeperId || '', note: w.note || '', active: w.active !== false });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!f.title.trim()) return showToast('نام انبار را بنویسید.');
    setBusy(true);
    try {
      await api.whWarehouseSave(w.id || newId('wh'), f);
      showToast('انبار ذخیره شد.');
      onSaved();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
      setBusy(false);
    }
  };
  const del = async () => {
    if (!w.id || !(await askConfirm(`انبار «${w.title || ''}» حذف شود؟`))) return;
    try {
      await api.whWarehouseDelete(w.id);
      showToast('انبار حذف شد.');
      onSaved();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'خطا');
    }
  };
  return (
    <Modal title={isNew ? 'انبار جدید' : 'ویرایش انبار'} onClose={onClose} footer={
      <>
        {isAdmin && !isNew && !sepidar ? <button type="button" onClick={del} className="px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-black cursor-pointer">حذف</button> : <span />}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
          <button type="button" disabled={busy} onClick={save} className="px-5 py-2.5 rounded-xl bg-amber-600 text-white text-xs font-black cursor-pointer disabled:opacity-60">ذخیره</button>
        </div>
      </>
    }>
      {sepidar && <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-[11px] font-bold text-sky-900">نام و کد انبار از سپیدار می‌آید؛ فقط انباردار، محل و یادداشت را می‌توانید تغییر دهید.</div>}
      <SepidarInfo info={w.sepidar} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><span className={label}>نام انبار</span><input value={f.title} disabled={sepidar} onChange={(e) => setF({ ...f, title: e.target.value })} className={field} /></div>
        <div><span className={label}>کد</span><input value={f.code} disabled={sepidar} onChange={(e) => setF({ ...f, code: e.target.value })} className={field} /></div>
        <div><span className={label}>محل</span><input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} className={field} /></div>
        <div>
          <span className={label}>انباردار</span>
          <PersonPicker value={f.keeperId} onChange={(id) => setF({ ...f, keeperId: id })} items={staffList.filter((u) => u.isActive !== false || u.id === f.keeperId).map((u) => ({ id: u.id, name: u.fullName, sub: u.departmentName }))} title="انتخاب انباردار" placeholder="بدون انباردار" emptyLabel="بدون انباردار" />
        </div>
        <div className="sm:col-span-2"><span className={label}>یادداشت</span><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className={field} /></div>
        <label className="flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" disabled={sepidar} checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} className="w-4 h-4" /> فعال</label>
      </div>
    </Modal>
  );
};
