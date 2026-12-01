import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Filter } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { canSeeSalesTotals, canSub } from '../../lib/permissions';
import { toPersianDigits } from '../../lib/jalali';
import { formatMoney, unitName } from '../../lib/money';
import { getToken } from '../../lib/api';
import { FunnelModal } from '../crm/FunnelModal';

/** The open stages of a sale, in order (the same ones the funnel card of «مشتریان» shows). */
const STAGES: { id: 'NEW' | 'CONTACTED' | 'PROPOSAL' | 'NEGOTIATION'; label: string; color: string }[] = [
  { id: 'NEW', label: 'جدید', color: '#94A3B8' },
  { id: 'CONTACTED', label: 'تماس گرفته شد', color: '#0EA5E9' },
  { id: 'PROPOSAL', label: 'پیشنهاد ارسال شد', color: '#8B5CF6' },
  { id: 'NEGOTIATION', label: 'مذاکره', color: '#F59E0B' },
];

const INTRO_KEY = 'hoormand_funnel_intro';
const reducedMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/**
 * The sales funnel next to the clock at the top of the page. Right after a person signs in (once per sign-in) the funnel comes up big in the middle of the
 * page with a short animation, then shrinks and flies to its place beside the clock, where it stays: a click opens the big funnel with the charts.
 * It is shown only to those who may see the funnel; nothing else on the page is touched.
 */
export const FunnelDock: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const { customers, deals, activities, currentUser } = useAppContext();
  const money = canSeeSalesTotals(currentUser);
  const dockRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [grown, setGrown] = useState(false);
  // intro: the first time after a sign-in on a wide screen; otherwise the funnel is simply in its place
  const [phase, setPhase] = useState<'intro' | 'fly' | 'done'>(() => {
    try {
      const tail = (getToken() || '').slice(-10);
      if (!enabled || !tail || window.innerWidth < 640 || reducedMotion() || sessionStorage.getItem(INTRO_KEY) === tail) return 'done';
    } catch { return 'done'; }
    return 'intro';
  });

  const rows = STAGES.map((s) => {
    const list = deals.filter((d) => d.stage === s.id);
    return { ...s, count: list.length, total: list.reduce((a, d) => a + (d.amount || 0), 0) };
  });
  const openCount = rows.reduce((a, r) => a + r.count, 0);
  const openTotal = rows.reduce((a, r) => a + r.total, 0);
  const max = Math.max(1, ...rows.map((r) => r.count));

  // the intro: the card comes up, the bars grow, and after a moment the card flies to the dock
  useEffect(() => {
    if (phase !== 'intro') return;
    try { sessionStorage.setItem(INTRO_KEY, (getToken() || '').slice(-10)); } catch { /* storage unavailable */ }
    const card = cardRef.current;
    const back = backdropRef.current;
    card?.animate([{ transform: 'translateY(26px) scale(0.86)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 650, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.15)', fill: 'both' });
    back?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, fill: 'both' });
    const g = window.setTimeout(() => setGrown(true), 350);
    const t = window.setTimeout(() => setPhase('fly'), 3000);
    const skip = (e: KeyboardEvent) => { if (e.key === 'Escape') setPhase('fly'); };
    window.addEventListener('keydown', skip);
    return () => { window.clearTimeout(g); window.clearTimeout(t); window.removeEventListener('keydown', skip); };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'fly') return;
    const card = cardRef.current;
    const dock = dockRef.current;
    if (!card || !dock) { setPhase('done'); return; }
    const c = card.getBoundingClientRect();
    const d = dock.getBoundingClientRect();
    const scale = Math.min(d.width / c.width, d.height / c.height);
    const dx = d.left + d.width / 2 - (c.left + c.width / 2);
    const dy = d.top + d.height / 2 - (c.top + c.height / 2);
    backdropRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 850, fill: 'forwards' });
    const a = card.animate(
      [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.15 }],
      { duration: 900, easing: 'cubic-bezier(0.65, 0, 0.3, 1)', fill: 'forwards' }
    );
    a.onfinish = () => {
      setPhase('done');
      dockRef.current?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 480, easing: 'ease-out' });
    };
    return () => a.cancel();
  }, [phase]);

  if (!enabled) return null;

  const openCustomer = (id: string) => {
    try { sessionStorage.setItem('crm_open', JSON.stringify({ type: 'customer', id })); } catch { /* storage unavailable */ }
    window.dispatchEvent(new Event('goto-crm'));
    window.dispatchEvent(new Event('open-crm-item'));
  };

  return (
    <>
      <button
        ref={dockRef}
        type="button"
        onClick={() => setOpen(true)}
        title="قیف فروش؛ برای دیدن نمای بزرگ و نمودارها بزنید"
        aria-label="قیف فروش"
        data-funnel-dock
        style={{ opacity: phase === 'done' ? 1 : 0, transition: 'opacity 250ms' }}
        className="max-sm:hidden shrink-0 w-[132px] rounded-2xl border border-[#EBDBCE] bg-white px-3 py-2 text-right cursor-pointer hover:border-violet-300 hover:shadow-md active:scale-[0.98] transition-shadow"
      >
        <span className="flex items-center justify-between gap-1">
          <span className="flex items-center gap-1 text-[11px] font-black text-[#3A241F]"><Filter className="w-3 h-3 text-violet-600" />قیف فروش</span>
          <span className="text-[11px] font-black text-violet-700">{toPersianDigits(openCount)}</span>
        </span>
        <span className="mt-1.5 flex flex-col items-center gap-[3px]">
          {rows.map((r) => (
            <span key={r.id} className="block h-[5px] rounded-full" style={{ width: `${Math.max(14, (r.count / max) * 100)}%`, background: r.color }} />
          ))}
        </span>
      </button>

      {phase !== 'done' && createPortal(
        <div className="fixed inset-0 z-[2147483000] flex items-center justify-center p-4" onClick={() => setPhase('fly')} data-funnel-intro>
          <div ref={backdropRef} className="absolute inset-0 bg-[#1b0f0c]/45 backdrop-blur-[3px]" style={{ opacity: 0 }} />
          <div ref={cardRef} dir="rtl" className="relative w-full max-w-sm rounded-[28px] bg-white border border-[#EBDBCE] shadow-2xl p-5 text-right" style={{ opacity: 0 }}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-black text-[#3A241F]"><Filter className="w-4 h-4 text-violet-600" />قیف فروش شما</div>
              <span className="text-[11px] font-black text-violet-700 bg-violet-50 rounded-lg px-2 py-1">{toPersianDigits(openCount)} فرصت در جریان</span>
            </div>
            {money && openTotal > 0 && <div className="mt-1 text-[11px] font-bold text-[#8C6F66]">جمع مبلغ فرصت‌ها: {formatMoney(openTotal)} {unitName()}</div>}
            <div className="mt-4 flex flex-col items-center gap-2.5">
              {rows.map((r, i) => (
                <div key={r.id} className="w-full">
                  <div className="flex items-center justify-between text-[11px] font-black text-[#3A241F] mb-1">
                    <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full" style={{ background: r.color }} />{r.label}</span>
                    <span>{toPersianDigits(r.count)}</span>
                  </div>
                  <div className="mx-auto h-3 rounded-full bg-[#FAF5F1] overflow-hidden" style={{ width: `${100 - i * 9}%` }}>
                    <div
                      className="h-full rounded-full"
                      style={{ width: grown ? `${Math.max(6, (r.count / max) * 100)}%` : '0%', background: r.color, transition: `width 700ms cubic-bezier(0.2, 0.8, 0.2, 1) ${i * 140}ms` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 text-center text-[10px] font-bold text-[#8C6F66]">برای بستن هر جا بزنید؛ این قیف کنار ساعت می‌ماند.</div>
          </div>
        </div>,
        document.body
      )}

      {open && (
        <FunnelModal
          customers={customers}
          deals={deals}
          activities={activities}
          canMoney={money}
          canAi={canSub(currentUser, 'ai.funnel')}
          onOpenCustomer={(id) => { setOpen(false); openCustomer(id); }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
};
