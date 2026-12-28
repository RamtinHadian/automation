import { ProductThumb } from '../warehouse/ProductImage';
import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { fold, matchesQuery } from '../../lib/customerSearch';
import { toPersianDigits } from '../../lib/jalali';
import { formatMoney, unitName } from '../../lib/money';
import { Modal } from './crmUi';

export interface WarehouseProduct {
  /** the person has no right to the warehouse: names are shown, the stock is not */
  noStock?: boolean;
  imageAt?: number;
  imageCount?: number;
  id: string;
  code: string;
  title: string;
  unit: string;
  group?: string;
  /** 'service' for a service (it has no stock); empty or 'goods' for a product */
  kind?: string;
  total: number;
  prices?: { title: string; amount: number }[];
  /** the quantity in every warehouse (only for goods, and only for someone who may see the stock) */
  stocks?: { id: string; title: string; qty: number }[];
}

export interface PickedWarehouse { id: string; title: string }

/** A note for the person only (never printed, never sent to the customer): from which warehouse(s) the quantity of a line will leave.
 *  The chosen warehouse comes first; when it holds less than the quantity asked, the rest is taken from the warehouses with the most stock. */
export const LineStockNote: React.FC<{ product?: WarehouseProduct; qty: number; warehouseId?: string; warehouseTitle?: string }> = ({ product, qty, warehouseId, warehouseTitle }) => {
  const stocks = product?.stocks;
  if (!product || product.kind === 'service' || !stocks || stocks.length === 0 || !(qty > 0)) {
    return warehouseTitle ? <span className="block text-[10px] font-black text-violet-700 mt-1" data-line-warehouse>از انبار: {warehouseTitle}</span> : null;
  }
  const order = [...stocks].sort((a, b) => (a.id === warehouseId ? -1 : b.id === warehouseId ? 1 : b.qty - a.qty));
  let left = qty;
  const parts: { title: string; n: number }[] = [];
  for (const w of order) {
    if (left <= 0) break;
    const n = Math.min(left, Math.max(0, w.qty));
    if (n > 0) { parts.push({ title: w.title || 'انبار', n }); left -= n; }
  }
  if (parts.length === 0 && !warehouseTitle) return null;
  const text = parts.length ? parts.map((x) => `${toPersianDigits(x.n)} ${product.unit || 'عدد'} از ${x.title}`).join(' + ') : `از انبار: ${warehouseTitle}`;
  return (
    <span className="block mt-1" data-line-warehouse>
      <span className="block text-[10px] font-black text-violet-700">{parts.length > 1 ? 'خروج کالا: ' : 'از انبار: '}{text}</span>
      {left > 0 && <span className="block text-[10px] font-black text-rose-600">موجودی همهٔ انبارها {toPersianDigits(left)} {product.unit || 'عدد'} کمتر از تعداد درخواستی است.</span>}
      <span className="block text-[9px] font-bold text-[#8C6F66]">این یادداشت فقط برای شماست و در پیش‌فاکتور و فاکتور نوشته نمی‌شود.</span>
    </span>
  );
};

/** The warehouse list for the proforma: type a few letters of the name or code, tap a product, and it comes onto the invoice with its unit and price. */
export const WarehousePicker: React.FC<{
  products: WarehouseProduct[];
  /** The price shown for a product (the customer's last price when there is one, else the first price of the product). */
  priceFor: (p: WarehouseProduct) => number;
  onPick: (p: WarehouseProduct, wh?: PickedWarehouse) => void;
  onClose: () => void;
  /** after a product is tapped, a second page lists every warehouse and the line gets the one chosen */
  askWarehouse?: boolean;
}> = ({ products, priceFor, onPick, onClose, askWarehouse }) => {
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<WarehouseProduct | null>(null);
  const tap = (p: WarehouseProduct) => {
    if (askWarehouse && p.kind !== 'service' && p.stocks && p.stocks.length > 0) setChosen(p);
    else onPick(p);
  };
  const lines = useMemo(() => new Map(products.map((p) => [p.id, fold([p.code, p.title, p.group || ''].join(' '))])), [products]);
  const shown = useMemo(() => products.filter((p) => matchesQuery(lines.get(p.id), q)).slice(0, 80), [products, lines, q]);
  if (chosen) {
    return (
      <Modal
        title="کالا از کدام انبار ارسال شود؟"
        onClose={onClose}
        onTop="max"
        footer={
          <button type="button" onClick={() => setChosen(null)} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black text-[#3A241F] cursor-pointer" data-warehouse-back>
            بازگشت به فهرست کالا
          </button>
        }
      >
        <div className="text-xs font-black text-[#3A241F]">{chosen.title}</div>
        <div className="space-y-1.5" data-warehouse-choose>
          {chosen.stocks!.map((w) => (
            <button key={w.id} type="button" onClick={() => onPick(chosen, { id: w.id, title: w.title })} className="w-full text-right flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-[#EBDBCE] bg-white hover:bg-violet-50 hover:border-violet-300 cursor-pointer">
              <span className="text-xs font-black text-[#3A241F]">{w.title || 'انبار'}</span>
              <span className={`text-[11px] font-black ${w.qty > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>موجودی: {toPersianDigits(w.qty)} {chosen.unit}</span>
            </button>
          ))}
        </div>
      </Modal>
    );
  }
  return (
    <Modal
      title="انتخاب کالا از انبار"
      onClose={onClose}
      onTop="max"
      footer={
        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black text-[#3A241F] cursor-pointer">
          بستن (ورود دستی)
        </button>
      }
    >
      <div className="relative">
        <Search className="w-4 h-4 text-[#8C6F66] absolute right-3 top-1/2 -translate-y-1/2" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="نام یا کد کالا را بنویسید…"
          className="w-full pr-9 pl-3 py-2.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-medium text-[#3A241F] outline-hidden focus:ring-2 focus:ring-violet-500/20"
          data-warehouse-search
        />
      </div>
      {products.length === 0 ? (
        <p className="text-xs text-[#8C6F66] leading-6">هنوز کالایی در انبار ثبت نشده است. «ردیف دستی» را بزنید و کالا را خودتان بنویسید.</p>
      ) : shown.length === 0 ? (
        <p className="text-xs text-[#8C6F66] leading-6">کالایی با این نام پیدا نشد. می‌توانید «بستن» را بزنید و آن را دستی وارد کنید.</p>
      ) : (
        <div className="space-y-1.5" data-warehouse-list>
          {shown.map((p) => {
            const price = priceFor(p);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => tap(p)}
                className="w-full text-right flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-[#EBDBCE] bg-white hover:bg-violet-50 hover:border-violet-300 cursor-pointer"
              >
                <span className="min-w-0 flex items-center gap-2.5">
                  <ProductThumb id={p.id} at={p.imageAt} count={p.imageCount} title={p.title} size={38} className="shrink-0" zoom />
                  <span className="min-w-0">
                  <span className="block text-xs font-black text-[#3A241F] truncate">{p.title}</span>
                  <span className="block text-[10px] font-bold text-[#8C6F66]" dir="ltr">{p.code}{p.group ? ` · ${p.group}` : ''}</span>
                  </span>
                </span>
                <span className="shrink-0 text-left">
                  <span className="block text-[11px] font-black text-violet-700">{price ? `${formatMoney(price)} ${unitName()}` : 'بدون قیمت'}</span>
                  {p.kind === 'service' ? (
                    <span className="block text-[10px] font-black text-sky-700">خدمات</span>
                  ) : p.noStock ? null : (
                    <span className={`block text-[10px] font-bold ${p.total > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>موجودی: {toPersianDigits(p.total)} {p.unit}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
};
