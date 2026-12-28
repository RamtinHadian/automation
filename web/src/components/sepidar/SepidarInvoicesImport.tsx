import React, { useState } from 'react';
import { api } from '../../lib/api';
import { readTable } from '../../lib/customerImport';
import { formatTaskDate, jalaliToGregorian } from '../../lib/taskDates';
import { toPersianDigits } from '../../lib/jalali';
import { useAppContext } from '../../context/AppContext';
import { Modal } from '../crm/crmUi';

const digits = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const fold = (s: string) => digits(s).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[‌\s]+/g, '').toLowerCase();
const amount = (s: string) => Number(digits(s).replace(/[,٬\s]/g, '').replace(/[^\d.\-]/g, '')) || 0;

// the columns of Sepidar's invoice list (folded) and the field each one fills
const COLS: Record<string, string[]> = {
  number: ['شماره', 'شمارهفاکتور'],
  date: ['تاریخ'],
  customer: ['مشتری', 'نادمشتری', 'نامطرفحساب', 'طرفحساب', 'نامخریدار'],
  price: ['مبلغ', 'جمعمبلغ', 'مبلغکل'],
  discount: ['تخفیف', 'مبلغتخفیف'],
  tax: ['مالیات', 'مالیاتبرارزشافزوده', 'مبلغمالیات'],
  net: ['مبلغخالص', 'خالص', 'مبلغنهایی', 'قابلپرداخت'],
  description: ['توضیحات', 'شرح'],
};

/** Imports the sales-invoice list that Sepidar exports to Excel (older years, descriptions): the rows are kept next to the ones the program reads. */
export const SepidarInvoicesImport: React.FC<{ onClose: () => void; onDone: () => void }> = ({ onClose, onDone }) => {
  const { showToast } = useAppContext();
  const [rows, setRows] = useState<Record<string, string | number>[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const pick = async (f?: File | null) => {
    if (!f) return;
    setName(f.name);
    const table = await readTable(f);
    const hi = table.findIndex((r) => r.some((x) => fold(x) === 'تاریخ') && r.some((x) => COLS.number.includes(fold(x))));
    if (hi < 0) {
      setRows([]);
      showToast('ستون‌های «شماره» و «تاریخ» در فایل پیدا نشد. فهرست فاکتورهای فروش را از خود سپیدار به اکسل بفرستید.');
      return;
    }
    const head = table[hi].map(fold);
    const col: Record<string, number> = {};
    for (const [k, names] of Object.entries(COLS)) {
      const i = head.findIndex((h) => names.includes(h));
      if (i >= 0) col[k] = i;
    }
    const out: Record<string, string | number>[] = [];
    for (const r of table.slice(hi + 1)) {
      const m = /^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/.exec(digits(r[col.date] || '').trim());
      const number = digits(col.number !== undefined ? r[col.number] || '' : '').trim();
      if (!m || !number) continue;
      const [gy, gm, gd] = +m[1] > 1700 ? [+m[1], +m[2], +m[3]] : jalaliToGregorian(+m[1], +m[2], +m[3]);
      out.push({
        number,
        date: `${gy}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`,
        customer: col.customer !== undefined ? (r[col.customer] || '').trim() : '',
        price: col.price !== undefined ? amount(r[col.price] || '') : 0,
        discount: col.discount !== undefined ? amount(r[col.discount] || '') : 0,
        tax: col.tax !== undefined ? amount(r[col.tax] || '') : 0,
        net: col.net !== undefined ? amount(r[col.net] || '') : 0,
        description: col.description !== undefined ? (r[col.description] || '').trim() : '',
      });
    }
    setRows(out);
    if (out.length === 0) showToast('ردیفی با شماره و تاریخ درست در فایل نبود.');
  };

  const send = async () => {
    setBusy(true);
    try {
      let added = 0;
      let updated = 0;
      for (let i = 0; i < rows.length; i += 1000) {
        const r = await api.sepidarInvoicesImport(rows.slice(i, i + 1000));
        added += r.added;
        updated += r.updated;
      }
      showToast(`${toPersianDigits(added)} فاکتور تازه آمد و ${toPersianDigits(updated)} فاکتور بروز شد.`);
      onDone();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'ورود انجام نشد.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="ورود فاکتورهای فروش از اکسل"
      onClose={onClose}
      onTop
      footer={
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
          <button type="button" disabled={busy || rows.length === 0} onClick={send} className="px-5 py-2.5 rounded-xl bg-emerald-700 text-white text-xs font-black cursor-pointer disabled:opacity-50" data-sepidar-invoices-send>
            {busy ? 'در حال ورود…' : `ورود ${toPersianDigits(rows.length)} فاکتور`}
          </button>
        </div>
      }
    >
      <div className="space-y-3 text-xs leading-6 text-[#503730]">
        <p>در سپیدار «فهرست فاکتورهای فروش» را باز کنید، با دکمهٔ اکسل فهرست را ذخیره کنید و همان فایل را این‌جا بدهید. ستون‌های «شماره»، «تاریخ»، «مشتری»، «مبلغ»، «تخفیف»، «مالیات»، «مبلغ خالص» و «توضیحات» خوانده می‌شود. فاکتوری که شماره‌اش از قبل هست بروز می‌شود، نه دوباره.</p>
        <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => pick(e.target.files?.[0])} className="block w-full text-xs" data-sepidar-invoices-file />
        {name && (
          <div className="font-bold">
            {name}: {toPersianDigits(rows.length)} فاکتور خوانده شد{rows[0] ? ` (نمونه: شمارهٔ ${toPersianDigits(String(rows[0].number))}، ${formatTaskDate(String(rows[0].date))}، ${rows[0].customer || '—'})` : ''}.
          </div>
        )}
      </div>
    </Modal>
  );
};
