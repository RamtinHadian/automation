import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

/**
 * A text field with a nice drop-down list of suggestions (instead of the browser's plain list): the person can pick one or type his own. The list opens right under the field,
 * is filtered while typing, never gets cut by a scrolling window (it is drawn over the page) and follows the arrow keys.
 */
export const ComboField: React.FC<{
  value: string;
  onChange: (v: string) => void;
  options: string[];
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  /** extra look when the field is wrong (a red border) */
  invalid?: boolean;
}> = ({ value, onChange, options, className = '', placeholder, disabled, invalid }) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const exact = options.includes(value);
  const shown = useMemo(() => (!value || exact ? options : options.filter((o) => o.includes(value))), [options, value, exact]);

  const place = () => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const room = window.innerHeight - r.bottom;
    const up = room < 220 && r.top > room;
    setPos({ top: up ? r.top : r.bottom, left: r.left, width: r.width, up });
  };
  useLayoutEffect(() => { if (open) place(); }, [open, shown.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if ((e.target as HTMLElement | null)?.closest?.('[data-combo-list]')) return; setOpen(false); };
    const onDoc = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('[data-combo-list]')) setOpen(false); };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', close, true);
    document.addEventListener('mousedown', onDoc);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', close, true); document.removeEventListener('mousedown', onDoc); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (o: string) => { onChange(o); setOpen(false); setActive(-1); input.current?.focus(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) setOpen(true); setActive((a) => Math.min(shown.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && open && active >= 0 && shown[active]) { e.preventDefault(); e.stopPropagation(); pick(shown[active]); }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
  };

  return (
    <div ref={box} className="relative">
      <input ref={input} className={`${className} pl-9`} value={value} disabled={disabled} placeholder={placeholder} autoComplete="off" role="combobox" aria-expanded={open} aria-invalid={invalid || undefined}
        onChange={(e) => { onChange(e.target.value); setActive(-1); if (!open) setOpen(true); }} onFocus={() => options.length && setOpen(true)} onClick={() => options.length && setOpen(true)} onKeyDown={onKey} />
      <button type="button" tabIndex={-1} aria-label="باز کردن فهرست" disabled={disabled} onMouseDown={(e) => { e.preventDefault(); setOpen((o) => !o); input.current?.focus(); }} className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-[#8C6F66] cursor-pointer">
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && pos && shown.length > 0 && createPortal(
        <div data-combo-list dir="rtl" role="listbox" style={{ position: 'fixed', top: pos.up ? undefined : pos.top + 4, bottom: pos.up ? window.innerHeight - pos.top + 4 : undefined, left: pos.left, width: pos.width, zIndex: 400 }}
          className="max-h-60 overflow-y-auto rounded-2xl border border-[#EBDBCE] bg-white shadow-[0_18px_40px_-12px_rgba(60,30,20,.35)] p-1.5 text-right">
          {shown.map((o, i) => (
            <button key={o} type="button" role="option" aria-selected={o === value} onMouseDown={(e) => { e.preventDefault(); pick(o); }} onMouseEnter={() => setActive(i)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${i === active ? 'bg-violet-50 text-violet-800' : 'text-[#3A241F] hover:bg-[#FAF5F1]'}`}>
              <span className="truncate">{o}</span>
              {o === value && <Check className="w-3.5 h-3.5 text-violet-700 shrink-0" />}
            </button>
          ))}
        </div>, document.body)}
    </div>
  );
};
