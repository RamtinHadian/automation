import React, { useEffect, useState } from 'react';
import { Check, Database, LayoutDashboard, ShieldCheck } from 'lucide-react';
import { useLoginPhase } from '../../lib/loginProgress';
import { toPersianDigits } from '../../lib/jalali';

const STEPS = [
  { id: 'auth', icon: ShieldCheck, text: 'بررسی هویت و رمز عبور' },
  { id: 'data', icon: Database, text: 'دریافت اطلاعات سازمان' },
  { id: 'open', icon: LayoutDashboard, text: 'آماده‌سازی پنل شما' },
] as const;

/** A full-screen, calm animation while signing in: a glowing ring around the three steps, each one ticked off when it is done. */
export const LoginProgress: React.FC = () => {
  const phase = useLoginPhase();
  const [pct, setPct] = useState(0);
  const [sec, setSec] = useState(0);
  useEffect(() => {
    if (!phase) { setPct(0); setSec(0); return; }
    const t0 = Date.now();
    // the bar creeps (fast at first, slower and slower) and never claims to be finished before the data arrives
    const id = window.setInterval(() => {
      const s = (Date.now() - t0) / 1000;
      setSec(Math.floor(s));
      setPct(Math.min(94, 100 * (1 - Math.exp(-s / (phase === 'auth' ? 2.2 : 5)))) * (phase === 'data' ? 0.6 : 0.35) + (phase === 'data' ? 36 : 0));
    }, 120);
    return () => window.clearInterval(id);
  }, [phase]);
  if (!phase) return null;
  const idx = phase === 'auth' ? 0 : 1;
  return (
    <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-[#2a1511]/55 backdrop-blur-md" dir="rtl" role="status" aria-live="polite" data-login-progress>
      <div className="hm-lp-card w-[min(92vw,360px)] rounded-[28px] bg-white/95 border border-white shadow-2xl px-6 py-7 text-center">
        <div className="relative w-24 h-24 mx-auto mb-5">
          <span className="hm-lp-ring absolute inset-0 rounded-full" />
          <span className="hm-lp-ring2 absolute inset-2 rounded-full" />
          <span className="absolute inset-5 rounded-full bg-gradient-to-br from-[#6E1B1B] to-[#c2563a] flex items-center justify-center text-white">
            {React.createElement(STEPS[idx].icon, { className: 'w-7 h-7 hm-lp-pulse' })}
          </span>
        </div>
        <div className="font-black text-[15px] text-[#3A241F] mb-1">{STEPS[idx].text}…</div>
        <div className="text-[11.5px] font-bold text-[#8C6F66] mb-4">{sec >= 6 ? 'اتصال کمی کند است؛ چند لحظهٔ دیگر.' : 'لطفاً چند لحظه صبر کنید'}</div>
        <div className="h-2 rounded-full bg-[#F1E4DA] overflow-hidden mb-4"><div className="h-full rounded-full bg-gradient-to-l from-[#c2563a] to-[#6E1B1B] transition-[width] duration-150" style={{ width: `${pct}%` }} /></div>
        <ol className="space-y-1.5 text-right">
          {STEPS.map((s, i) => {
            const done = i < idx; const now = i === idx;
            return (
              <li key={s.id} className={`flex items-center gap-2 text-[12px] font-bold transition-colors ${done ? 'text-emerald-700' : now ? 'text-[#3A241F]' : 'text-[#B9A69E]'}`}>
                <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black ${done ? 'bg-emerald-500 text-white hm-lp-pop' : now ? 'bg-[#6E1B1B] text-white' : 'bg-[#F1E4DA] text-[#B9A69E]'}`}>{done ? <Check className="w-3 h-3" /> : toPersianDigits(i + 1)}</span>
                {s.text}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
};
