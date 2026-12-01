import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, CalendarDays, Megaphone, X } from 'lucide-react';
import { Announcement, api, getToken } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { formatTaskDate, todayIso } from '../../lib/taskDates';

// «Dismissed» is remembered only for this login: a new login makes a new token, so the banner comes back.
const dismissKey = () => 'bn_dismissed_' + (getToken() || '').slice(-12);
const readDismissed = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(dismissKey()) || '[]');
  } catch {
    return [];
  }
};

/** How important a banner is: «پراهمیت» (marked important, or its event is today / tomorrow), «معمولی» (pinned or has an event date) and «کم‌اهمیت» (the rest). It sets the order and the size. */
type Pri = 'high' | 'normal' | 'low';
const priorityOf = (a: Announcement): Pri => {
  const left = a.eventDate ? dayDiff(a.eventDate) : null;
  if (a.important || (left !== null && left >= 0 && left <= 1)) return 'high';
  if (a.pinned || a.eventDate) return 'normal';
  return 'low';
};
const RANK: Record<Pri, number> = { high: 0, normal: 1, low: 2 };

const dayDiff = (iso: string) => Math.round((new Date(iso + 'T12:00:00').getTime() - new Date(todayIso() + 'T12:00:00').getTime()) / 86400000);

/**
 * The text of a bar on a phone: two lines are seen at a time; when the text is longer it moves up one line every two seconds, like a waterfall,
 * and when the last line has been shown it waits three seconds and then calls `onFinished` (the strip goes on to the next news).
 */
const ScrollText: React.FC<{ text: string; className: string; onOverflow: (v: boolean) => void; onFinished: () => void }> = ({ text, className, onOverflow, onFinished }) => {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [steps, setSteps] = useState(0);
  const [lh, setLh] = useState(20);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const line = parseFloat(getComputedStyle(el).lineHeight) || 20;
    const total = Math.round(el.scrollHeight / line);
    setLh(line);
    setSteps(Math.max(0, total - 2));
    onOverflow(total > 2);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (steps <= 0) return;
    const t = window.setTimeout(() => (step < steps ? setStep(step + 1) : onFinished()), step < steps ? 2000 : 3000);
    return () => window.clearTimeout(t);
  }, [step, steps]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} className="overflow-hidden" style={{ height: lh * 2 }} data-banner-text>
      <div ref={inner} className={className} style={{ transform: `translateY(${-step * lh}px)`, transition: 'transform 600ms ease' }}>{text}</div>
    </div>
  );
};

/** The news that an admin put «on top of every page»: shown under the page title for the chosen number of days, with an X to close it until the next login. */
export const BannerStrip: React.FC = () => {
  const [items, setItems] = useState<Announcement[]>([]);
  const [dismissed, setDismissed] = useState<string[]>(readDismissed);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .announcements()
        .then((r) => alive && setItems(r.announcements))
        .catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const now = Date.now();
  const shown = items
    .filter((a) => a.banner && a.bannerUntil && new Date(a.bannerUntil).getTime() >= now && !dismissed.includes(a.id))
    .sort((a, b) => RANK[priorityOf(a)] - RANK[priorityOf(b)])
    .slice(0, 6);
  // one bar at a time: with several news they take turns (the more important, the longer it stays), each coming in with a slide; the dots are the menu to jump to one; a pause while the pointer is on it
  const [cur, setCur] = useState(0);
  const [hover, setHover] = useState(false);
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  const [moving, setMoving] = useState(false); // a long text is moving on a phone: the next news waits until it has been read
  useEffect(() => {
    const f = () => setPhone(window.innerWidth < 640);
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  const idx = shown.length ? Math.min(cur, shown.length - 1) : 0;
  const stay = shown.length ? { high: 9000, normal: 6500, low: 4500 }[priorityOf(shown[idx])] : 0;
  useEffect(() => {
    if (shown.length < 2 || hover || (phone && moving)) return;
    const t = window.setTimeout(() => setCur((idx + 1) % shown.length), stay);
    return () => window.clearTimeout(t);
  }, [idx, shown.length, hover, stay, phone, moving]);
  useEffect(() => { setMoving(false); }, [idx]);

  if (shown.length === 0) return null;

  const close = (id: string) => {
    const next = [...dismissed, id];
    setDismissed(next);
    try {
      sessionStorage.setItem(dismissKey(), JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  return (
    <div className="shrink-0 overflow-hidden px-3 sm:px-6 pt-2.5 bg-[#FAF5F1]" data-banner-strip onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <style>{`@keyframes bn-in { from { transform: translateX(60%); opacity: 0 } to { transform: none; opacity: 1 } } @keyframes bn-glow { 0%,100% { box-shadow: inset 0 0 0 0 rgba(255,255,255,0) } 50% { box-shadow: inset 0 0 38px 0 rgba(255,255,255,.28) } }`}</style>
      {[shown[idx]].map((a) => {
        const left = a.eventDate ? dayDiff(a.eventDate) : null;
        const weekday = a.eventDate ? new Date(a.eventDate + 'T12:00:00').toLocaleDateString('fa-IR', { weekday: 'long' }) : '';
        const pri = priorityOf(a);
        const hot = pri === 'high';
        // the bigger the importance, the bigger the bar: a large one (title and the text), a medium one (title and one line), a slim one (the title only)
        const pad = pri === 'high' ? 'py-3 sm:py-4' : pri === 'normal' ? 'py-2 sm:py-2.5' : 'py-1 sm:py-1.5';
        return (
          <div
            key={a.id}
            role="status"
            data-banner-priority={pri}
            style={{ animation: `bn-in 520ms cubic-bezier(.2,.9,.25,1.05) both${hot ? ', bn-glow 2.4s ease-in-out 600ms 2' : ''}` }}
            className={`relative flex items-center gap-2.5 sm:gap-3 px-3 sm:px-5 rounded-[18px] ${pad} text-white ${hot ? 'bg-gradient-to-l from-rose-700 via-rose-600 to-orange-500' : pri === 'normal' ? 'bg-gradient-to-l from-amber-700 via-amber-600 to-yellow-500' : 'bg-gradient-to-l from-slate-600 via-slate-500 to-slate-400'}`}
          >
            <span className={`${pri === 'low' ? 'w-6 h-6 rounded-lg' : pri === 'high' ? 'w-10 h-10 sm:w-11 sm:h-11 rounded-2xl' : 'w-8 h-8 sm:w-9 sm:h-9 rounded-xl'} bg-white/20 flex items-center justify-center shrink-0`}>
              {hot ? <AlertCircle className={pri === 'high' ? 'w-6 h-6' : 'w-5 h-5'} /> : <Megaphone className={pri === 'low' ? 'w-3.5 h-3.5' : 'w-5 h-5'} />}
            </span>
            <div className="min-w-0 flex-1">
              <div className={`font-black leading-5 sm:leading-6 truncate ${pri === 'high' ? 'text-[15px] sm:text-base' : pri === 'normal' ? 'text-[13px] sm:text-sm' : 'text-[11.5px] sm:text-xs'}`}>{a.title}</div>
              {pri !== 'low' && (phone
                ? <ScrollText key={a.id} text={a.text} className="text-[11px] leading-5 text-white/90 break-words" onOverflow={setMoving} onFinished={() => setCur((idx + 1) % shown.length)} />
                : <div className={`text-white/90 break-words ${pri === 'high' ? 'text-[12px] sm:text-[13px] leading-5 sm:leading-6 line-clamp-2 sm:line-clamp-3' : 'text-[11px] sm:text-[12px] leading-5 line-clamp-1'}`}>{a.text}</div>)}
            </div>
            {pri !== 'low' && a.eventDate && (
              <span className="hidden sm:flex shrink-0 items-center gap-1.5 rounded-xl bg-white/20 border border-white/30 px-3 py-1.5 text-[11px] font-black">
                <CalendarDays className="w-4 h-4" />
                <span>
                  {weekday} {formatTaskDate(a.eventDate)}
                  {left !== null && left >= 0 ? ` · ${left === 0 ? 'امروز' : `${toPersianDigits(left)} روز مانده`}` : ''}
                </span>
              </span>
            )}
            {shown.length > 1 && (
              <span className="flex items-center gap-1.5 shrink-0" role="tablist" aria-label="خبرها" data-banner-dots>
                {shown.map((x, k) => (
                  <button key={x.id} type="button" role="tab" aria-selected={k === idx} onClick={() => setCur(k)} title={x.title} className={`h-2 rounded-full transition-all cursor-pointer ${k === idx ? 'w-5 bg-white' : 'w-2 bg-white/45 hover:bg-white/70'}`} />
                ))}
              </span>
            )}
            <button type="button" onClick={() => close(a.id)} title="بستن (تا ورود بعدی دیده نمی‌شود)" className={`shrink-0 ${pri === 'low' ? 'w-6 h-6' : 'w-8 h-8'} rounded-lg bg-white/15 hover:bg-white/30 flex items-center justify-center cursor-pointer`}>
              <X className={pri === 'low' ? 'w-3 h-3' : 'w-4 h-4'} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
