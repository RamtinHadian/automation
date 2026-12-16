import React, { useState } from 'react';
import { KeyRound, Smartphone } from 'lucide-react';
import { api } from '../../lib/api';

/**
 * «Forgot the password» for administrators, shown only on the administration login page. Step 1: the user name → a 6-digit code goes by SMS to the
 * administrator's own mobile; step 2: the code and a new password. The server answers the same whether or not the name is an administrator.
 */
export const AdminForgotPassword: React.FC<{ initialName?: string }> = ({ initialName = '' }) => {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [token, setToken] = useState('');
  const [name, setName] = useState(initialName);
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const box = 'w-full px-3.5 py-2.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl text-xs font-bold text-[#3A241F] focus:outline-none focus:border-[#6E1B1B]';

  const send = async () => {
    setErr('');
    if (!name.trim()) return setErr('نام کاربری یا ایمیل مدیر را بنویسید.');
    setBusy(true);
    try {
      const r = await api.adminForgot(name.trim());
      setMsg(r.message);
      setStep(2);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'ارسال نشد.');
    } finally {
      setBusy(false);
    }
  };
  const verify = async () => {
    setErr('');
    if (!code.trim()) return setErr('کد پیامکی را بنویسید.');
    setBusy(true);
    try {
      const r = await api.adminVerify(name.trim(), code.trim());
      setToken(r.token);
      setStep(3);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'کد تأیید نشد.');
    } finally {
      setBusy(false);
    }
  };
  const rules = [
    ['دست‌کم ۸ نویسه', pw.length >= 8],
    ['یک عدد', /[0-9]/.test(pw)],
    ['یک حرف انگلیسی کوچک', /[a-z]/.test(pw)],
    ['یک حرف انگلیسی بزرگ', /[A-Z]/.test(pw)],
    ['دو رمز یکسان است', pw !== '' && pw === pw2],
  ] as const;
  const reset = async () => {
    setErr('');
    if (rules.some((r) => !r[1])) return setErr('رمز تازه همهٔ شرط‌های بالا را ندارد.');
    setBusy(true);
    try {
      await api.adminReset(name.trim(), token, pw, pw2);
      setDone(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'رمز عوض نشد.');
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="w-full mt-2 py-2 text-xs font-black text-[#6E1B1B] hover:underline cursor-pointer flex items-center justify-center gap-1.5" data-admin-forgot-open>
        <KeyRound className="w-3.5 h-3.5" />
        رمز عبور مدیر را فراموش کرده‌اید؟
      </button>
    );
  }
  return (
    <div className="mt-3 rounded-2xl border border-[#EBDBCE] bg-white p-4 space-y-3 text-xs" data-admin-forgot>
      <div className="flex items-center gap-2 font-black text-[#3A241F]">
        <Smartphone className="w-4 h-4 text-[#6E1B1B]" />
        فراموشی رمز مدیر با پیامک
      </div>
      {done ? (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-black px-3 py-2.5 leading-6" data-admin-forgot-done>
          رمز تازه ثبت شد و ورودهای قبلی بسته شد. همین حالا با رمز تازه وارد شوید.
        </div>
      ) : step === 1 ? (
        <>
          <p className="text-[#8C6F66] leading-6">نام کاربری یا ایمیل مدیر را بنویسید. یک کد ۶ رقمی به شمارهٔ موبایلی که در کارت کاربری مدیر ثبت شده فرستاده می‌شود.</p>
          <input className={box} dir="ltr" value={name} onChange={(e) => setName(e.target.value)} placeholder="نام کاربری یا ایمیل مدیر" data-admin-forgot-name />
          <button type="button" disabled={busy} onClick={send} className="w-full py-2.5 rounded-2xl bg-[#6E1B1B] text-white font-black cursor-pointer disabled:opacity-60" data-admin-forgot-send>
            {busy ? 'در حال ارسال…' : 'ارسال کد پیامکی'}
          </button>
        </>
      ) : step === 2 ? (
        <>
          <p className="text-[#8C6F66] leading-6" data-admin-forgot-msg>{msg}</p>
          <input className={`${box} text-center tracking-widest font-mono`} dir="ltr" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && verify()} placeholder="کد پیامکی ۶ رقمی" data-admin-forgot-code />
          <button type="button" disabled={busy} onClick={verify} className="w-full py-2.5 rounded-2xl bg-[#6E1B1B] text-white font-black cursor-pointer disabled:opacity-60" data-admin-forgot-verify>
            {busy ? 'در حال بررسی…' : 'تأیید کد'}
          </button>
          <button type="button" onClick={() => { setStep(1); setCode(''); setErr(''); }} className="w-full text-[#8C6F66] font-bold cursor-pointer">کد نرسید؟ دوباره بفرست</button>
        </>
      ) : (
        <>
          <div className="font-black text-[#3A241F]" data-admin-forgot-newpw-title>تغییر رمز عبور</div>
          <p className="text-[#8C6F66] leading-6">کد درست بود. رمز تازه را دو بار بنویسید.</p>
          <input className={box} dir="ltr" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="رمز تازه" data-admin-forgot-pw />
          <input className={box} dir="ltr" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="تکرار رمز تازه" data-admin-forgot-pw2 />
          <ul className="space-y-1 font-bold" data-admin-forgot-rules>
            {rules.map(([t, okk]) => (
              <li key={t} className={okk ? 'text-emerald-700' : 'text-[#8C6F66]'}>{okk ? '✓' : '○'} {t}</li>
            ))}
          </ul>
          <button type="button" disabled={busy} onClick={reset} className="w-full py-2.5 rounded-2xl bg-[#6E1B1B] text-white font-black cursor-pointer disabled:opacity-60" data-admin-forgot-save>
            {busy ? 'در حال ثبت…' : 'ثبت رمز تازه'}
          </button>
        </>
      )}
      {err && <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-black px-3 py-2 leading-6" role="alert" data-admin-forgot-error>{err}</div>}
    </div>
  );
};
