import React from 'react';
import { toPersianDigits } from '../../lib/jalali';

/** The end of a partly drawn list: when it comes into view (or is pressed) the next piece is drawn. */
export const MoreSentinel: React.FC<{ shown: number; total: number; onMore: () => void }> = ({ shown, total, onMore }) => {
  const ref = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) onMore(); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, onMore]);
  return (
    <button ref={ref} type="button" onClick={onMore} className="mt-3 w-full py-3 rounded-2xl border border-dashed border-[#EBDBCE] bg-white text-xs font-black text-[#8C6F66] cursor-pointer" data-more-customers>
      {toPersianDigits(shown)} از {toPersianDigits(total)} نمایش داده شد؛ ادامه…
    </button>
  );
};
