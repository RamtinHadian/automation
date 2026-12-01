import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { isoToJalaliParts, JALALI_MONTHS } from '../../lib/taskDates';
import { ChangelogModal } from './ChangelogModal';

/** «۱۰ مهر ۱۴۰۵» from the 2026-10-02 stamp */
const jalaliDate = (iso?: string) => {
  const p = iso ? isoToJalaliParts(iso) : null;
  return p ? toPersianDigits(`${p[2]} ${JALALI_MONTHS[p[1] - 1]} ${p[0]}`) : '';
};

/** Forgets everything the browser kept of the program (the service worker and its copies) and loads the page again, so the newest files are fetched. */
async function hardReload() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) || [];
    await Promise.all(regs.map((r) => r.unregister()));
    if (window.caches) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  } catch {
    /* the page is reloaded anyway */
  }
  window.location.reload();
}

/** The running release («نسخه ۱.۰.۴۲»). When the server has been updated since this page was opened, a button offers a refresh. */
export const VersionBadge: React.FC<{ className?: string; withDate?: boolean }> = ({ className = '', withDate }) => {
  const [v, setV] = useState<{ version: string; date?: string } | null>(null);
  const [fresh, setFresh] = useState(false);
  const [open, setOpen] = useState(false);
  const [upd, setUpd] = useState<'idle' | 'checking' | 'same'>('idle');
  const first = useRef('');
  useEffect(() => {
    let stop = false;
    const load = () =>
      api.version().then((x) => {
        if (stop) return;
        if (!first.current) first.current = x.version;
        else if (x.version !== first.current) setFresh(true);
        setV(x);
      }).catch(() => {});
    load();
    // the server is updated within half a minute of a release, so the page asks every 30 seconds (and when the person comes back to it)
    const t = window.setInterval(() => { if (!document.hidden) load(); }, 30 * 1000);
    const wake = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => { stop = true; window.clearInterval(t); document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake); };
  }, []);
  // «بروزرسانی»: asks the server which release it holds now; when it is newer than this page the program is loaded again from scratch.
  // The server fetches a new release by itself within half a minute, so right after a release the button waits (up to 40 seconds) for it.
  const checkNow = async () => {
    if (upd === 'checking') return;
    setUpd('checking');
    const mine = first.current || v?.version || '';
    for (let i = 0; i < 9; i += 1) {
      try {
        const x = await api.version();
        if (x.version && mine && x.version !== mine) {
          await hardReload();
          return;
        }
      } catch {
        /* the server may be restarting for the update: try again */
      }
      if (i < 8) await new Promise((r) => setTimeout(r, 5000));
    }
    setUpd('same');
    window.setTimeout(() => setUpd('idle'), 5000);
  };
  if (!v) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} dir="rtl" title={v.date ? `تاریخ این نسخه: ${jalaliDate(v.date)}` : undefined}>
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer hover:underline underline-offset-2" title="دیدن تازه‌های سامانه">
        نسخه {v.version === 'dev' ? 'آزمایشی' : toPersianDigits(v.version)}{withDate && v.date ? ` (${jalaliDate(v.date)})` : ''}
      </button>
      {!fresh && (
        <button type="button" onClick={() => void checkNow()} disabled={upd === 'checking'} title="رفتن و گرفتن تازه‌ترین نسخهٔ برنامه" data-update-now className="max-sm:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[#EBDBCE] bg-white text-[#6E1B1B] text-[10px] font-black cursor-pointer hover:bg-[#FAF5F1] disabled:opacity-70">
          <RefreshCw className={`w-3 h-3 ${upd === 'checking' ? 'animate-spin' : ''}`} />
          {upd === 'checking' ? 'در حال بررسی…' : upd === 'same' ? 'آخرین نسخه است ✓' : 'بروزرسانی'}
        </button>
      )}
      {fresh && (
        <button type="button" onClick={() => void hardReload()} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black cursor-pointer animate-pulse">
          <RefreshCw className="w-3 h-3" />
          <span className="max-sm:sr-only">نسخهٔ جدید آماده است؛ تازه‌سازی</span>
        </button>
      )}
      {open && <ChangelogModal currentVersion={v.version === 'dev' ? undefined : v.version} onClose={() => setOpen(false)} />}
    </span>
  );
};
