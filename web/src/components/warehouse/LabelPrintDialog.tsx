import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { Modal, field, label } from '../crm/crmUi';
import { latinDigits } from '../../lib/code128';
import { toPersianDigits } from '../../lib/jalali';
import { LABEL_PRESETS, LabelOptions, LabelProduct, barcodeValueOf, buildProductLabelsHtml, loadLabelOptions, printProductLabels, saveLabelOptions, sheetGrid } from '../../lib/productLabels';

/** A number box that shows Persian digits and keeps the last good value while typing. */
const Num: React.FC<{ value: number; onChange: (n: number) => void; min?: number; max?: number; label: string; hint?: string; disabled?: boolean }> = ({ value, onChange, min = 0, max = 9999, label: lb, hint, disabled }) => {
  const [txt, setTxt] = useState<string | null>(null);
  return (
    <div className={disabled ? 'opacity-50' : ''}>
      <label className={label}>{lb}</label>
      <input
        inputMode="numeric" disabled={disabled} className={field}
        value={txt ?? toPersianDigits(String(value))}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => { const t = latinDigits(e.target.value).replace(/[^0-9]/g, ''); setTxt(toPersianDigits(t)); if (t !== '') onChange(Math.max(min, Math.min(max, parseInt(t, 10)))); }}
        onBlur={() => setTxt(null)}
      />
      {hint && <p className="text-[10px] text-[#8C6F66] mt-1">{hint}</p>}
    </div>
  );
};

/** Label printing: the size of the label, a sheet of stickers or a label-printer roll, how many copies, fill a whole page. */
export const LabelPrintDialog: React.FC<{ items: LabelProduct[]; onClose: () => void }> = ({ items, onClose }) => {
  const [o, setO] = useState<LabelOptions>(() => loadLabelOptions());
  const set = (patch: Partial<LabelOptions>) => setO((x) => ({ ...x, ...patch }));
  const usable = items.filter((p) => barcodeValueOf(p));
  const g = sheetGrid(o);
  const perPage = g.cols * g.rows;
  const presetIdx = LABEL_PRESETS.findIndex((p) => p.mode === o.mode && p.w === o.w && p.h === o.h);

  const total = o.mode === 'roll' ? usable.length * o.copies : o.fill ? usable.length * perPage : usable.length * o.copies;
  const pages = o.mode === 'roll' ? total : Math.max(1, Math.ceil((total + Math.min(o.skip, perPage - 1)) / perPage));

  const preview = useMemo(() => buildProductLabelsHtml(usable.slice(0, 6), o.mode === 'roll' ? { ...o, copies: 1 } : o), [o, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const pw = o.mode === 'roll' ? o.w : 210;
  const ph = o.mode === 'roll' ? o.h : 297;
  const scale = Math.min(300 / (pw * 3.78), 220 / (ph * 3.78));

  const go = () => { saveLabelOptions(o); printProductLabels(usable, o); onClose(); };

  return (
    <Modal wide onTop="max" title="چاپ برچسب بارکد" onClose={onClose}
      footer={<>
        <button type="button" onClick={go} disabled={usable.length === 0} data-do-print-labels className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-600 text-white text-xs font-black cursor-pointer disabled:opacity-50"><Printer className="w-4 h-4" />چاپ ({toPersianDigits(String(total))} برچسب)</button>
        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
      </>}>
      <div className="grid sm:grid-cols-[1fr_auto] gap-4">
        <div className="space-y-3 min-w-0">
          <div>
            <label className={label}>نوع و اندازهٔ برچسب</label>
            <select className={field} value={presetIdx < 0 ? 'custom' : String(presetIdx)} onChange={(e) => { const p = LABEL_PRESETS[Number(e.target.value)]; if (p) set({ mode: p.mode, w: p.w, h: p.h, fill: p.mode === 'roll' ? false : o.fill }); }}>
              {LABEL_PRESETS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
              {presetIdx < 0 && <option value="custom">اندازهٔ دلخواه</option>}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Num label="عرض برچسب (میلی‌متر)" value={o.w} min={10} max={200} onChange={(n) => set({ w: n })} />
            <Num label="ارتفاع برچسب (میلی‌متر)" value={o.h} min={10} max={200} onChange={(n) => set({ h: n })} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => set({ mode: 'sheet' })} className={`px-3 py-2 rounded-xl border text-[11px] font-black cursor-pointer ${o.mode === 'sheet' ? 'bg-amber-50 border-amber-400 text-amber-800' : 'border-[#EBDBCE]'}`}>برگهٔ A4 (چند برچسب)</button>
            <button type="button" onClick={() => set({ mode: 'roll', fill: false })} className={`px-3 py-2 rounded-xl border text-[11px] font-black cursor-pointer ${o.mode === 'roll' ? 'bg-amber-50 border-amber-400 text-amber-800' : 'border-[#EBDBCE]'}`}>دستگاه لیبل‌زن (هر برچسب یک صفحه)</button>
          </div>

          {o.mode === 'sheet' && (
            <>
              <label className="flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" checked={o.fill} onChange={(e) => set({ fill: e.target.checked })} />کل صفحه را پر کن (هر کالا به‌اندازهٔ یک صفحه)</label>
              <div className="grid grid-cols-2 gap-2">
                <Num label="حاشیهٔ صفحه (میلی‌متر)" value={o.margin} max={40} onChange={(n) => set({ margin: n })} />
                <Num label="شروع از برچسب شمارهٔ" value={o.skip + 1} min={1} max={perPage} onChange={(n) => set({ skip: n - 1 })} hint="اگر چند برچسب از برگه قبلاً مصرف شده، از جای خالی ادامه بدهید." />
              </div>
            </>
          )}
          <Num label={o.mode === 'roll' ? 'تعداد برچسب برای هر کالا' : 'تعداد برچسب برای هر کالا'} value={o.copies} min={1} max={1000} disabled={o.mode === 'sheet' && o.fill} onChange={(n) => set({ copies: n })} />
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer"><input type="checkbox" checked={o.showTitle} onChange={(e) => set({ showTitle: e.target.checked })} />نام کالا هم روی برچسب باشد</label>

          <p className="text-[11px] text-[#8C6F66] leading-6">
            {o.mode === 'sheet'
              ? <>روی هر برگه {toPersianDigits(String(g.cols))} ستون × {toPersianDigits(String(g.rows))} ردیف، یعنی {toPersianDigits(String(perPage))} برچسب جا می‌شود. جمع: {toPersianDigits(String(total))} برچسب در {toPersianDigits(String(pages))} برگه.</>
              : <>هر برچسب یک صفحهٔ {toPersianDigits(String(o.w))}×{toPersianDigits(String(o.h))} میلی‌متر است. جمع: {toPersianDigits(String(total))} برچسب.</>}
            {' '}در پنجرهٔ چاپ، <b>چاپگر لیبل‌زن</b> را انتخاب کنید؛ اندازهٔ کاغذ خودکار تنظیم می‌شود. اگر چاپگر اندازه را نپذیرفت، در تنظیمات چاپگر همین اندازه را تعریف کنید.
          </p>
          {usable.length === 0 && <p className="text-xs text-rose-600 font-bold">کالایی با کد یا بارکد برای چاپ نیست.</p>}
        </div>
        <div className="mx-auto sm:mx-0">
          <div className="text-[10px] font-bold text-[#8C6F66] mb-1 text-center">پیش‌نمایش</div>
          <div className="border border-[#EBDBCE] rounded-lg overflow-hidden bg-[#f3f3f3]" style={{ width: pw * 3.78 * scale, height: ph * 3.78 * scale }}>
            <iframe title="پیش‌نمایش برچسب" srcDoc={preview} style={{ width: pw * 3.78, height: ph * 3.78, border: 0, background: '#fff', transform: `scale(${scale})`, transformOrigin: 'top left' }} />
          </div>
        </div>
      </div>
    </Modal>
  );
};
