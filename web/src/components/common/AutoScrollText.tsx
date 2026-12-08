import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A one-line text that does not fit its place: it glides by itself to show the end and comes back (nothing moves when it fits), and when the mouse is over
 * it a small, minimal popup with the whole text opens right at the pointer and follows it.
 */
export const AutoScrollText: React.FC<{ text: string; className?: string; children?: React.ReactNode }> = ({ text, className = '', children }) => {
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);

  const measure = useCallback(() => {
    const b = box.current, i = inner.current;
    if (!b || !i) return;
    const over = i.scrollWidth - b.clientWidth;
    const rtl = getComputedStyle(b).direction === 'rtl';
    setShift(over > 2 ? (rtl ? over + 4 : -(over + 4)) : 0);
  }, []);
  useLayoutEffect(measure, [measure, text, children]);
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, [measure]);

  const over = shift !== 0;
  const move = (e: React.MouseEvent) => { if (over) setTip({ x: e.clientX, y: e.clientY }); };
  const W = 280;
  const left = tip ? Math.max(8, Math.min(tip.x + 14, window.innerWidth - W - 8)) : 0;
  const top = tip ? (tip.y + 46 > window.innerHeight ? tip.y - 44 : tip.y + 18) : 0;
  return (
    <span ref={box} className={`block overflow-hidden whitespace-nowrap ${className}`} onMouseEnter={move} onMouseMove={move} onMouseLeave={() => setTip(null)}>
      <span ref={inner} className={`inline-block ${over ? 'hm-glide' : ''}`} style={over ? ({ '--hm-shift': `${shift}px`, '--hm-dur': `${Math.min(14, 4 + Math.abs(shift) / 22)}s` } as React.CSSProperties) : undefined}>{children ?? text}</span>
      {tip && over && createPortal(
        <div className="hm-tip fixed z-[9999] pointer-events-none rounded-xl bg-[#3A241F]/95 text-white text-[11.5px] font-bold leading-6 px-3 py-1.5 shadow-lg backdrop-blur-sm" style={{ left, top, maxWidth: W }} dir="rtl">{text}</div>,
        document.body,
      )}
    </span>
  );
};
