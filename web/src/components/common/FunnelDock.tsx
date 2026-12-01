import React, { useEffect, useRef, useState } from 'react';
import { Check, Filter, MoreVertical } from 'lucide-react';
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

/** What the person chose for the funnel (kept in this browser): where it sits at the top, and whether the big funnel comes up after signing in. */
export type FunnelPref = { place: 'logo' | 'actions'; intro: boolean };
const PREF_KEY = 'hoormand_funnel_pref';
const readPref = (): FunnelPref => {
  try {
    const v = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return { place: v.place === 'actions' ? 'actions' : 'logo', intro: v.intro !== false };
  } catch { return { place: 'logo', intro: true }; }
};
export const useFunnelPref = (): [FunnelPref, (n: Partial<FunnelPref>) => void] => {
  const [p, setP] = useState<FunnelPref>(readPref);
  useEffect(() => {
    const on = () => setP(readPref());
    window.addEventListener('funnel-pref', on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener('funnel-pref', on); window.removeEventListener('storage', on); };
  }, []);
  const set = (n: Partial<FunnelPref>) => {
    try { localStorage.setItem(PREF_KEY, JSON.stringify({ ...readPref(), ...n })); } catch { /* storage unavailable */ }
    window.dispatchEvent(new Event('funnel-pref'));
  };
  return [p, set];
};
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
export const FunnelDock: React.FC<{ enabled: boolean; place?: 'logo' | 'actions' }> = ({ enabled, place = 'logo' }) => {
  const { customers, deals, activities, currentUser } = useAppContext();
  const money = canSeeSalesTotals(currentUser);
  const dockRef = useRef<HTMLDivElement>(null);
  const [pref, setPref] = useFunnelPref();
  const [menu, setMenu] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dockOn, setDockOn] = useState(false);
  // intro: the first time after a sign-in on a wide screen; otherwise the funnel is simply in its place
  const [phase, setPhase] = useState<'intro' | 'fly' | 'done'>(() => {
    try {
      const tail = (getToken() || '').slice(-10);
      if (!enabled || !tail || window.innerWidth < 900 || window.innerHeight < 500 || reducedMotion() || !readPref().intro || sessionStorage.getItem(INTRO_KEY) === tail) return 'done';
    } catch { return 'done'; }
    return 'intro';
  });
  const innerRef = useRef<HTMLDivElement>(null);
  const fit = () => Math.max(0.3, Math.min(1, (window.innerWidth - 40) / BIG_W, (window.innerHeight - 90) / BIG_H));
  const [scale, setScale] = useState(fit);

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
    const on = () => setScale(fit());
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
    const c = (innerRef.current || card).getBoundingClientRect();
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

  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => { if (!dockRef.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); window.removeEventListener('keydown', esc); };
  }, [menu]);

  if (!enabled) return null;

  const openCustomer = (id: string) => {
    try { sessionStorage.setItem('crm_open', JSON.stringify({ type: 'customer', id })); } catch { /* storage unavailable */ }
    window.dispatchEvent(new Event('goto-crm'));
    window.dispatchEvent(new Event('open-crm-item'));
  };

  return (
    <>
      <div
        ref={dockRef}
        className="max-sm:hidden shrink-0 relative"
        style={{ opacity: dockOn ? 1 : 0, transition: 'opacity 320ms' }}
        data-funnel-dock
      >
        {place === 'logo' ? (
          <button
            type="button"
            onClick={() => setOpen(true)}
            title={`قیف فروش: ${toPersianDigits(openCount)} فرصت در جریان؛ برای دیدن نمای بزرگ و نمودارها بزنید`}
            aria-label="قیف فروش"
            className="block w-[104px] rounded-2xl border border-[#EBDBCE] bg-white px-2 pt-1.5 pb-1 text-center cursor-pointer hover:border-violet-300 hover:shadow-md active:scale-[0.98] transition-shadow"
          >
            <MiniFunnel rows={rows} />
            <span className="block text-[10px] font-black text-[#3A241F] leading-4">قیف فروش</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            title={`قیف فروش: ${toPersianDigits(openCount)} فرصت در جریان؛ برای دیدن نمای بزرگ و نمودارها بزنید`}
            aria-label="قیف فروش"
            className="flex items-center gap-1.5 p-2 sm:p-2.5 bg-[#FAF5F1] hover:bg-[#F6D9CD] text-[#6E1B1B] border border-[#EBDBCE] rounded-2xl shadow-2xs cursor-pointer text-xs font-bold"
          >
            <Filter className="w-4 h-4" />
            <span className="hidden sm:inline">قیف فروش</span>
            <span className="text-[10px] font-black bg-white rounded-full px-1.5 py-0.5 border border-[#EBDBCE]">{toPersianDigits(openCount)}</span>
          </button>
        )}
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setMenu((v) => !v); }}
          title="جای قیف و تنظیمات آن"
          aria-label="تنظیمات قیف"
          aria-expanded={menu}
          data-funnel-pref
          className={`absolute ${place === 'logo' ? 'top-0.5 left-0.5' : '-top-1 -left-1'} w-5 h-5 rounded-full bg-white/90 border border-[#EBDBCE] text-[#8C6F66] hover:text-[#6E1B1B] flex items-center justify-center cursor-pointer`}
        >
          <MoreVertical className="w-3 h-3" />
        </button>
        {menu && (
          <div role="menu" dir="rtl" className={`absolute z-[60] top-full mt-2 w-60 rounded-2xl border border-[#EBDBCE] bg-white shadow-xl p-2 text-right ${place === 'logo' ? 'right-0' : 'left-0'}`} data-funnel-menu>
            <div className="px-2 pt-1 pb-1.5 text-[10px] font-black text-[#8C6F66]">جای قیف در بالای صفحه</div>
            {([['logo', 'کنار لوگو (قیف کوچک)'], ['actions', 'کنار دکمه‌های بالا (فشرده)']] as const).map(([id, label]) => (
              <button key={id} type="button" role="menuitemradio" aria-checked={pref.place === id} onClick={() => { setPref({ place: id }); setMenu(false); }} className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[12px] font-black text-[#3A241F] hover:bg-[#FAF5F1] cursor-pointer">
                <span>{label}</span>
                {pref.place === id && <Check className="w-4 h-4 text-violet-600" />}
              </button>
            ))}
            <div className="my-1 border-t border-[#F3E8DF]" />
            <button type="button" role="menuitemcheckbox" aria-checked={pref.intro} onClick={() => setPref({ intro: !pref.intro })} className="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[12px] font-black text-[#3A241F] hover:bg-[#FAF5F1] cursor-pointer">
              <span>نمایش قیف بزرگ بعد از ورود</span>
              <span className={`w-9 h-5 rounded-full p-0.5 transition-colors ${pref.intro ? 'bg-violet-600' : 'bg-[#D8C9BF]'}`}><span className={`block w-4 h-4 rounded-full bg-white transition-transform ${pref.intro ? '-translate-x-4' : ''}`} /></span>
            </button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); setOpen(true); }} className="w-full flex items-center rounded-xl px-2.5 py-2 text-[12px] font-black text-violet-700 hover:bg-violet-50 cursor-pointer">دیدن نمای بزرگ و نمودارها</button>
          </div>
        )}
      </div>

      {phase !== 'done' && createPortal(
        <div className="fixed inset-0 z-[2147483000] flex items-center justify-center overflow-hidden" onClick={() => setPhase('fly')} data-funnel-intro>
          <div ref={backdropRef} className="absolute inset-0 bg-[#1b0f0c]/50 backdrop-blur-[3px]" style={{ opacity: 0 }} />
          {/* the funnel is drawn at its own size and only made smaller (around its centre) when the window is small: it is never cut at the sides */}
          <div ref={cardRef} dir="ltr" className="relative shrink-0" style={{ width: BIG_W, opacity: 0 }}>
            <div ref={innerRef} className="rounded-3xl overflow-hidden shadow-2xl" style={{ transform: `scale(${scale})`, transformOrigin: 'center center' }}>
              <FunnelDark rows={rows} unit={unitName()} showMoney={money} />
            </div>
          </div>
          <div ref={hintRef} className="absolute bottom-4 inset-x-0 text-center text-[11px] font-black text-white/90" style={{ opacity: 0 }}>برای بستن هر جا بزنید؛ این قیف کنار لوگو می‌ماند.</div>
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
