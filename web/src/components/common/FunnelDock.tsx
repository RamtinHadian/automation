import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppContext } from '../../context/AppContext';
import { canSeeSalesTotals, canSub } from '../../lib/permissions';
import { toPersianDigits } from '../../lib/jalali';
import { toDisplay, unitName } from '../../lib/money';
import { getToken } from '../../lib/api';
import { compact } from '../admin/charts';
import { FunnelModal } from '../crm/FunnelModal';
import { FunnelDark, FunnelRow } from '../crm/FunnelDark';

/** The five tiers of the sales funnel (the same ones, with the same colours, as the big funnel of the sales window). */
const STAGES = [
  { id: 'NEW', label: 'جدید', color: '#94a3b8' },
  { id: 'CONTACTED', label: 'تماس گرفته شد', color: '#0ea5e9' },
  { id: 'PROPOSAL', label: 'پیشنهاد ارسال شد', color: '#8b5cf6' },
  { id: 'NEGOTIATION', label: 'مذاکره', color: '#f59e0b' },
  { id: 'WON', label: 'فروش موفق', color: '#10b981' },
];

const INTRO_KEY = 'hoormand_funnel_intro';
const BIG_W = 1030; // the width the big funnel is drawn at (FunnelDark); it is scaled to the window
const BIG_H = 802; // its height at that width (5 tiers of 150 and the padding)
const reducedMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/** The small cone of the dock: the five tiers, narrowing downwards like the big funnel, each with its number. */
const MiniFunnel: React.FC<{ rows: FunnelRow[] }> = ({ rows }) => {
  const W = 100, H = 64, n = rows.length, row = H / n, neck = 0.3;
  const widthAt = (y: number) => W * (1 - (1 - neck) * (y / H));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" role="img" aria-label="قیف فروش">
      {rows.map((r, i) => {
        const y0 = i * row + 0.6, y1 = (i + 1) * row - 0.6;
        const wt = widthAt(y0), wb = widthAt(y1), cx = W / 2;
        return (
          <g key={r.id}>
            <path d={`M ${cx - wt / 2} ${y0} L ${cx + wt / 2} ${y0} L ${cx + wb / 2} ${y1} L ${cx - wb / 2} ${y1} Z`} fill={r.color} />
            <text x={cx} y={(y0 + y1) / 2 + 3.2} textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#fff">{toPersianDigits(r.count)}</text>
          </g>
        );
      })}
    </svg>
  );
};

/**
 * The sales funnel beside the logo at the top of the page. Right after a person signs in (once per sign-in) the big funnel comes up in the middle of the page
 * with a short animation, then it shrinks and flies to its place at the top, where it stays as a small funnel: a click opens the big funnel with the charts.
 * It is shown only to those who may see the funnel; nothing else on the page is touched.
 */
export const FunnelDock: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const { customers, deals, activities, currentUser } = useAppContext();
  const money = canSeeSalesTotals(currentUser);
  const dockRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dockOn, setDockOn] = useState(false);
  // intro: the first time after a sign-in on a wide screen; otherwise the funnel is simply in its place
  const [phase, setPhase] = useState<'intro' | 'fly' | 'done'>(() => {
    try {
      const tail = (getToken() || '').slice(-10);
      if (!enabled || !tail || window.innerWidth < 900 || window.innerHeight < 500 || reducedMotion() || sessionStorage.getItem(INTRO_KEY) === tail) return 'done';
    } catch { return 'done'; }
    return 'intro';
  });
  const [scale, setScale] = useState(() => Math.min(1, (window.innerWidth - 40) / BIG_W, (window.innerHeight - 90) / BIG_H));

  // the numbers are the ones of the big funnel in the sales window
  const stageRows = STAGES.map((s) => {
    const list = deals.filter((d) => d.stage === s.id && !d.mergedInto);
    return { ...s, count: list.length, amount: list.reduce((x, d) => x + (d.amount || 0), 0) };
  });
  const first = Math.max(1, stageRows.reduce((sum, r) => sum + r.count, 0));
  const rows: FunnelRow[] = stageRows.map((st, i) => {
    const reached = stageRows.slice(i).reduce((sum, r) => sum + r.count, 0);
    return { id: st.id, label: st.label, count: st.count, amount: money ? compact(toDisplay(st.amount)) : '', reached, share: Math.round((reached / first) * 100), color: st.color };
  });
  const openCount = stageRows.slice(0, 4).reduce((a, r) => a + r.count, 0);

  useEffect(() => {
    if (phase === 'done') { setDockOn(true); return; }
    const on = () => setScale(Math.min(1, (window.innerWidth - 40) / BIG_W, (window.innerHeight - 90) / BIG_H));
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [phase]);

  // the intro: the funnel comes up, and after a moment it flies to the dock
  useEffect(() => {
    if (phase !== 'intro') return;
    try { sessionStorage.setItem(INTRO_KEY, (getToken() || '').slice(-10)); } catch { /* storage unavailable */ }
    cardRef.current?.animate([{ transform: 'translateY(30px) scale(0.84)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 700, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.12)', fill: 'both' });
    backdropRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, fill: 'both' });
    hintRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 500, fill: 'both' });
    const t = window.setTimeout(() => setPhase('fly'), 3800);
    const skip = (e: KeyboardEvent) => { if (e.key === 'Escape') setPhase('fly'); };
    window.addEventListener('keydown', skip);
    return () => { window.clearTimeout(t); window.removeEventListener('keydown', skip); };
  }, [phase]);

  useEffect(() => {
    if (phase !== 'fly') return;
    const card = cardRef.current;
    const dock = dockRef.current;
    if (!card || !dock) { setPhase('done'); return; }
    const c = card.getBoundingClientRect();
    const d = dock.getBoundingClientRect();
    const s = Math.min(d.width / c.width, d.height / c.height);
    const dx = d.left + d.width / 2 - (c.left + c.width / 2);
    const dy = d.top + d.height / 2 - (c.top + c.height / 2);
    backdropRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 850, fill: 'forwards' });
    hintRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
    const showDock = window.setTimeout(() => setDockOn(true), 640);
    const a = card.animate(
      [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0 }],
      { duration: 950, easing: 'cubic-bezier(0.65, 0, 0.3, 1)', fill: 'forwards' }
    );
    a.onfinish = () => {
      setPhase('done');
      dockRef.current?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 480, easing: 'ease-out' });
    };
    return () => { window.clearTimeout(showDock); a.cancel(); };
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
        title={`قیف فروش: ${toPersianDigits(openCount)} فرصت در جریان؛ برای دیدن نمای بزرگ و نمودارها بزنید`}
        aria-label="قیف فروش"
        data-funnel-dock
        style={{ opacity: dockOn ? 1 : 0, transition: 'opacity 320ms' }}
        className="max-sm:hidden shrink-0 w-[104px] rounded-2xl border border-[#EBDBCE] bg-white px-2 pt-1.5 pb-1 text-center cursor-pointer hover:border-violet-300 hover:shadow-md active:scale-[0.98] transition-shadow"
      >
        <MiniFunnel rows={rows} />
        <span className="block text-[10px] font-black text-[#3A241F] leading-4">قیف فروش</span>
      </button>

      {phase !== 'done' && createPortal(
        <div className="fixed inset-0 z-[2147483000] flex flex-col items-center justify-center gap-3 p-3" onClick={() => setPhase('fly')} data-funnel-intro>
          <div ref={backdropRef} className="absolute inset-0 bg-[#1b0f0c]/50 backdrop-blur-[3px]" style={{ opacity: 0 }} />
          <div ref={cardRef} className="relative rounded-3xl overflow-hidden shadow-2xl" style={{ width: BIG_W * scale, height: BIG_H * scale, opacity: 0 }}>
            <div style={{ width: BIG_W, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
              <FunnelDark rows={rows} unit={unitName()} showMoney={money} />
            </div>
          </div>
          <div ref={hintRef} className="relative text-[11px] font-black text-white/90" style={{ opacity: 0 }}>برای بستن هر جا بزنید؛ این قیف کنار لوگو می‌ماند.</div>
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
