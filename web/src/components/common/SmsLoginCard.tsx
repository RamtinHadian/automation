import React, { useEffect, useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import { api } from '../../lib/api';

/** In the person's own panel: «ورود با کد پیامکی» tick. Switching it on needs the code sent to the number in the user card (so a wrong number never locks anybody out). */
type State = Awaited<ReturnType<typeof api.smsLoginState>>;
// kept and asked for early (when the panel opens), so the security window shows at once
let cache: State | null = null;
export const prefetchSmsLogin = () => api.smsLoginState().then((s) => { cache = s; }).catch(() => {});

export const SmsLoginCard: React.FC<{ showToast?: (m: string) => void }> = ({ showToast }) => {
  const [st, setSt] = useState<State | null>(cache);
  const [asking, setAsking] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const load = () => api.smsLoginState().then((s) => { cache = s; setSt(s); }).catch(() => setSt(null));
  useEffect(() => { void load(); }, []);
  if (!st) return null;

  const fail = (e: unknown) => setErr(e instanceof Error ? e.message : 'انجام نشد.');
  const tick = async (on: boolean) => {
    setErr('');
    setBusy(true);
    try {
      if (!on) {
        await api.smsLoginSet(false);
        showToast?.('ورود با کد پیامکی خاموش شد.');
        await load();
      } else {
        await api.smsLoginSend();
        setAsking(true);
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    setErr('');
    setBusy(true);
    try {
      await api.smsLoginSet(true, code.trim());
      setAsking(false);
      setCode('');
      showToast?.('ورود با کد پیامکی روشن شد.');
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 pt-4 border-t border-[#EBDBCE] space-y-3" data-sms-login-user>
      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" className="mt-1 w-4 h-4 accent-[#6E1B1B]" checked={st.enabled || st.byConsole} disabled={busy || asking || st.byConsole} onChange={(e) => void tick(e.target.checked)} data-sms-login-tick />
        <span className="leading-6">
          <span className="flex items-center gap-1.5 font-black text-sm text-[#3A241F]"><MessageSquareText className="w-4 h-4 text-[#6E1B1B]" />ورود با کد پیامکی {st.enabled || st.byConsole ? '(روشن)' : '(خاموش)'}</span>
          <span className="block text-[11px] text-[#8C6F66]">
            {st.byConsole
              ? 'مدیر سیستم آن را برای شما روشن کرده است.'
              : st.enabled
                ? `هنگام ورود، بعد از رمز، یک کد پیامکی به ${st.mobile} فرستاده می‌شود.`
                : st.hasMobile
                  ? `با تیک‌زدن، یک کد به ${st.mobile} می‌رود و بعد از تأیید آن، از این به بعد هنگام ورود کد پیامکی هم پرسیده می‌شود.`
                  : 'شمارهٔ موبایل شما در کارت کاربری ثبت نشده است؛ از مدیر بخواهید در «کاربران» شمارهٔ شما را بنویسد.'}
            {!st.ready && ' (پنل پیامک هنوز آماده نیست.)'}
          </span>
        </span>
      </label>
      {asking && (
        <div className="rounded-2xl border border-[#EBDBCE] bg-[#FAF5F1] p-3 space-y-2 text-xs" data-sms-login-confirm>
          <p className="font-bold text-[#3A241F]">کد ۶ رقمی را که پیامک شد بنویسید تا روشن شود.</p>
          <input className="w-full px-3 py-2 rounded-xl border border-[#EBDBCE] bg-white text-center tracking-widest font-mono font-bold" dir="ltr" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void confirm()} />
          <div className="flex gap-2">
            <button type="button" disabled={busy || !code.trim()} onClick={() => void confirm()} className="px-4 py-2 rounded-xl bg-[#6E1B1B] text-white font-black cursor-pointer disabled:opacity-60" data-sms-login-confirm-btn>تأیید و روشن‌کردن</button>
            <button type="button" onClick={() => { setAsking(false); setCode(''); setErr(''); }} className="px-4 py-2 rounded-xl bg-white border border-[#EBDBCE] font-black text-[#3A241F] cursor-pointer">انصراف</button>
          </div>
        </div>
      )}
      {err && <div className="p-2.5 bg-rose-50 text-rose-700 text-xs font-bold rounded-xl border border-rose-200" role="alert">{err}</div>}
    </div>
  );
};
