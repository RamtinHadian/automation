import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackupCloudBlock } from './BackupCloudBlock';
import { AlertTriangle, CalendarClock, CheckCircle2, DatabaseBackup, Download, FolderOpen, HardDriveDownload, Loader2, Network, RotateCcw, Save, ShieldCheck, Upload, Wifi } from 'lucide-react';
import { api, BackupInfo, BackupSettings } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { formatJalaliFullTimestamp, toPersianDigits } from '../../lib/jalali';
import { smbHelp } from '../../lib/smbHelp';
import { BackupFolderPicker } from './BackupFolderPicker';
import { BackupCalendar } from './BackupCalendar';

const size = (n: number) => (n >= 1048576 ? `${toPersianDigits((n / 1048576).toFixed(1))} مگابایت` : `${toPersianDigits(Math.max(1, Math.round(n / 1024)))} کیلوبایت`);
const when = (iso: string) => toPersianDigits(formatJalaliFullTimestamp(new Date(iso)));
const KIND: Record<string, { label: string; cls: string }> = {
  auto: { label: 'خودکار', cls: 'bg-sky-100 text-sky-800' },
  manual: { label: 'دستی', cls: 'bg-amber-100 text-amber-800' },
  prerestore: { label: 'ایمنی قبل از بازگردانی', cls: 'bg-violet-100 text-violet-800' },
  uploaded: { label: 'بارگذاری‌شده از کامپیوتر', cls: 'bg-emerald-100 text-emerald-800' },
};
// stored like JS getDay(): 0 = Sunday ... 6 = Saturday; shown starting from Saturday
const DAYS: { n: number; label: string }[] = [
  { n: 6, label: 'شنبه' },
  { n: 0, label: 'یکشنبه' },
  { n: 1, label: 'دوشنبه' },
  { n: 2, label: 'سه‌شنبه' },
  { n: 3, label: 'چهارشنبه' },
  { n: 4, label: 'پنجشنبه' },
  { n: 5, label: 'جمعه' },
];
const input = 'w-full p-2.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] focus:border-[#6E1B1B] focus:outline-none';
const lab = 'block text-[11px] font-black text-[#3A241F] mb-1.5';
const card = 'bg-white rounded-3xl border border-[#EBDBCE] shadow-sm p-5 sm:p-6 space-y-4';

const Switch: React.FC<{ on: boolean; onChange: (v: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} className="relative w-11 h-6 rounded-full shrink-0 cursor-pointer transition-colors" style={{ background: on ? '#0E8F5B' : '#D6CBC4' }}>
    <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all" style={{ right: on ? 'calc(100% - 22px)' : 2 }} />
  </button>
);

/** Backup of the whole database: schedule, network folder, extra copy, download and (after a clear question) restore. */
export const BackupSettingsCard: React.FC = () => {
  const { showToast } = useAppContext();
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const before = useRef<string>('');
  const [cfg, setCfg] = useState<BackupSettings | null>(null);
  const [pass, setPass] = useState('');
  const [cloudToken, setCloudToken] = useState('');
  const [cloudTesting, setCloudTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [askRestore, setAskRestore] = useState<{ name: string; at: string; fromComputer?: boolean } | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    api.backups().then((r) => { setInfo({ ...r, items: Array.isArray(r?.items) ? r.items : [] }); setFailed(false); }).catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    load();
    api.backupSettings().then(setCfg).catch(() => {});
    const t = window.setInterval(load, 4000);
    return () => window.clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (waiting && info && !info.pending && info.items[0]?.name !== before.current) {
      setWaiting(false);
      showToast(info.status?.result === 'error' ? 'تهیهٔ پشتیبان ناموفق بود: ' + info.status.text : 'نسخهٔ پشتیبان آماده شد.');
    }
  }, [info, waiting, showToast]);
  useEffect(() => {
    if (testing && info && !info.nettestPending && info.nettest) setTesting(false);
  }, [info, testing]);
  useEffect(() => {
    if (cloudTesting && info && !info.cloudPending && info.cloud) setCloudTesting(false);
  }, [info, cloudTesting]);

  const make = async () => {
    before.current = info?.items[0]?.name || '';
    setWaiting(true);
    try {
      await api.backupNow();
      load();
    } catch (e) {
      setWaiting(false);
      showToast(e instanceof Error ? e.message : 'درخواست ارسال نشد.');
    }
  };
  const download = async (name: string) => {
    try {
      await api.backupDownload(name);
    } catch {
      showToast('دانلود فایل پشتیبان ممکن نشد.');
    }
  };
  const save = async (): Promise<boolean> => {
    if (!cfg) return false;
    setSaving(true);
    try {
      const saved = await api.backupSaveSettings({ ...cfg, netPassword: pass, cloudToken });
      setCfg(saved);
      setPass('');
      setCloudToken('');
      showToast('تنظیمات پشتیبان‌گیری ذخیره شد.');
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'ذخیره نشد.');
      return false;
    } finally {
      setSaving(false);
    }
  };
  const testCloud = async () => {
    if (!(await save())) return;
    setCloudTesting(true);
    try {
      await api.backupCloudTest();
      load();
    } catch {
      setCloudTesting(false);
      showToast('درخواست آزمایش ارسال نشد.');
    }
  };
  const testNet = async () => {
    if (!(await save())) return;
    setTesting(true);
    try {
      await api.backupNetTest();
      load();
    } catch {
      setTesting(false);
      showToast('درخواست آزمایش ارسال نشد.');
    }
  };
  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setUploading(true);
    try {
      const r = await api.backupUpload(f);
      load();
      setUnderstood(false);
      setAskRestore({ name: r.name, at: r.at, fromComputer: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'بارگذاری فایل ممکن نشد.');
    } finally {
      setUploading(false);
    }
  };
  const startRestore = async () => {
    if (!askRestore) return;
    const target = askRestore;
    setAskRestore(null);
    setUnderstood(false);
    try {
      await api.backupRestore(target.name);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'بازگردانی شروع نشد.');
      return;
    }
    setRestoring(target.name);
  };
  // while restoring: wait for the backup service to finish, then reload the page (the server restarts by itself)
  useEffect(() => {
    if (!restoring) return;
    let stop = false;
    const tick = async () => {
      try {
        const s = await api.restoreStatus();
        if (stop || s.restoring) return;
        if (s.result === 'ok') {
          stop = true;
          window.setTimeout(() => window.location.reload(), 7000);
        } else if (s.result === 'error') {
          stop = true;
          setRestoring(null);
          showToast('بازگردانی انجام نشد و اطلاعات فعلی دست‌نخورده ماند: ' + (s.text || ''));
        }
      } catch {
        /* the server is restarting: keep waiting */
      }
    };
    const t = window.setInterval(tick, 2000);
    return () => { stop = true; window.clearInterval(t); };
  }, [restoring, showToast]);

  if (failed && !info) return <div className="bg-white rounded-3xl border border-[#EBDBCE] p-8 text-center text-xs font-bold text-[#8C6F66]">فقط «مدیر ارشد سامانه» به بخش پشتیبان‌گیری دسترسی دارد.</div>;
  if (!info || !cfg) return <div className="py-16 text-center text-xs font-bold text-[#8C6F66]">در حال خواندن…</div>;
  const last = info.items.find((i) => i.kind !== 'prerestore');
  const err = info.status?.result === 'error';
  const set = (p: Partial<BackupSettings>) => setCfg({ ...cfg, ...p });

  return (
    <div className="space-y-4 text-right">
      {restoring && (
        <div className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" dir="rtl">
          <div className="bg-white rounded-3xl p-8 max-w-sm w-full text-center space-y-3 shadow-2xl">
            <Loader2 className="w-10 h-10 mx-auto text-[#6E1B1B] animate-spin" />
            <div className="font-black text-sm text-[#3A241F]">در حال بازگردانی اطلاعات…</div>
            <p className="text-[12px] leading-6 text-[#8C6F66]">لطفاً این صفحه را نبندید. سامانه چند لحظه در دسترس نیست و پس از پایان خودکار دوباره باز می‌شود.</p>
          </div>
        </div>
      )}

      {askRestore && (
        <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl border border-rose-200 shadow-2xl w-full max-w-md p-6 space-y-4 text-right">
            <div className="flex items-center gap-2 font-black text-sm text-rose-800">
              <AlertTriangle className="w-5 h-5" />
              آیا برای بازگردانی (ریستور) مطمئن هستید؟
            </div>
            <p className="text-[13px] leading-7 text-[#3A241F]">
              اطلاعات کل سامانه به نسخهٔ پشتیبان <b>{when(askRestore.at)}</b> برمی‌گردد. <b>هرچه بعد از آن زمان ثبت شده</b> (نامه، فایل، وظیفه، مشتری، کاربر و…) از بین می‌رود.
            </p>
            {askRestore.fromComputer && <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-[11px] leading-6 text-amber-900 font-bold">این فایل را شما از روی کامپیوتر بارگذاری کردید. فقط فایلی را بازگردانی کنید که خودتان از همین سامانه گرفته‌اید؛ اگر فایل خراب باشد، بازگردانی انجام نمی‌شود و اطلاعات فعلی دست‌نخورده می‌ماند.</div>}
            <div className="rounded-2xl bg-violet-50 border border-violet-200 p-3 text-[11px] leading-6 text-violet-900 font-bold">قبل از شروع، از وضعیت فعلی یک نسخهٔ ایمنی گرفته می‌شود تا در صورت پشیمانی بتوانید به همین الان برگردید. این کار در گزارش رویدادها ثبت می‌شود.</div>
            <label className="flex items-start gap-2 text-[12px] font-bold text-[#3A241F] cursor-pointer">
              <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="mt-1 w-4 h-4 accent-rose-700" />
              می‌دانم که اطلاعات بعد از این نسخه از بین می‌رود و می‌خواهم ادامه دهم.
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={() => { setAskRestore(null); setUnderstood(false); }} className="px-4 py-2 text-xs font-bold text-[#3A241F] bg-[#FAF5F1] hover:bg-[#EBDBCE] rounded-xl cursor-pointer">انصراف</button>
              <button type="button" disabled={!understood} onClick={startRestore} className="px-4 py-2 text-xs font-black text-white bg-rose-700 hover:bg-rose-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl cursor-pointer">بله، مطمئنم؛ بازگردانی کن</button>
            </div>
          </div>
        </div>
      )}

      {/* status + backup now */}
      <div className={card}>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-3">
            <span className="w-11 h-11 rounded-2xl bg-[#6E1B1B] text-white flex items-center justify-center shrink-0">
              <DatabaseBackup className="w-5 h-5" />
            </span>
            <div>
              <h3 className="font-black text-sm text-[#3A241F]">پشتیبان‌گیری از کل اطلاعات</h3>
              <p className="text-[11px] text-[#8C6F66] leading-6 mt-0.5">از تمام اطلاعات سامانه (کاربران، نامه‌ها، فایل‌ها، وظایف، مشتریان و تنظیمات) یک نسخهٔ کامل گرفته می‌شود؛ ۳۰ روز اخیر روی سرور می‌ماند.</p>
            </div>
          </div>
          <button type="button" onClick={make} disabled={waiting || info.pending || info.enabled === false} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#6E1B1B] hover:bg-[#D34A32] disabled:opacity-60 text-white text-xs font-black cursor-pointer">
            {waiting || info.pending ? <Loader2 className="w-4 h-4 animate-spin" /> : <HardDriveDownload className="w-4 h-4" />}
            {waiting || info.pending ? 'در حال تهیهٔ نسخه…' : 'تهیهٔ پشتیبان همین حالا'}
          </button>
        </div>
        {info.enabled === false ? (
          <div className="flex items-start gap-2 rounded-2xl bg-rose-50 border border-rose-200 p-3 text-[12px] text-rose-800 font-bold"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />سرویس پشتیبان‌گیری روی این سرور فعال نیست (پوشهٔ backups پیدا نشد). پس از به‌روزرسانی سرور فعال می‌شود.</div>
        ) : err ? (
          <div className="flex items-start gap-2 rounded-2xl bg-rose-50 border border-rose-200 p-3 text-[12px] text-rose-800 font-bold"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />آخرین تلاش ناموفق بود ({when(info.status!.at)}): {info.status!.text}</div>
        ) : last ? (
          <div className="space-y-1.5">
            <div className="flex items-start gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-[12px] text-emerald-900 font-bold"><CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />آخرین نسخه: {when(last.at)} ({size(last.size)}) — پس از ساخت، خوانا بودنش بررسی شده است.</div>
            {info.status?.net === 'ok' && <div className="text-[11px] font-bold text-emerald-800 px-1">✓ همین نسخه در پوشهٔ شبکه هم کپی شد.</div>}
            {info.status?.net === 'error' && <div className="text-[11px] font-bold text-rose-700 px-1">✗ کپی در پوشهٔ شبکه انجام نشد. {smbHelp(info.status.netText) || info.status.netText}</div>}
          </div>
        ) : (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-[12px] text-amber-900 font-bold">هنوز نسخه‌ای گرفته نشده؛ «تهیهٔ پشتیبان همین حالا» را بزنید.</div>
        )}
      </div>

      {/* schedule */}
      <div className={card}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-black text-sm text-[#3A241F]"><CalendarClock className="w-4 h-4 text-[#6E1B1B]" />زمان‌بندی پشتیبان‌گیری خودکار</div>
          <Switch on={cfg.scheduleEnabled !== false} onChange={(v) => set({ scheduleEnabled: v })} label="پشتیبان‌گیری خودکار" />
        </div>
        {cfg.scheduleEnabled !== false && <BackupCalendar cfg={cfg} set={set} lastSize={last?.size} />}
      </div>

      {/* network folder */}
      <div className={card}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-black text-sm text-[#3A241F]"><Network className="w-4 h-4 text-[#6E1B1B]" />ارسال نسخه‌ها به پوشهٔ شبکه</div>
          <Switch on={!!cfg.netEnabled} onChange={(v) => set({ netEnabled: v })} label="ارسال به پوشهٔ شبکه" />
        </div>
        <p className="text-[11px] text-[#8C6F66] leading-6">هر نسخهٔ جدید، خودکار در یک پوشهٔ اشتراکی ویندوز یا NAS هم ذخیره می‌شود (مثل <b dir="ltr">\\192.168.1.20\Backup</b>). نسخه‌های روی پوشهٔ شبکه خودکار پاک نمی‌شوند.</p>
        {cfg.netEnabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={lab}>آدرس سرور (IP یا نام)</label>
              <input dir="ltr" value={cfg.netHost || ''} onChange={(e) => set({ netHost: e.target.value })} placeholder="192.168.1.20" className={`${input} text-right font-mono`} />
            </div>
            <div>
              <label className={lab}>نام پوشهٔ اشتراکی (Share)</label>
              <input dir="ltr" value={cfg.netShare || ''} onChange={(e) => set({ netShare: e.target.value })} placeholder="Backup" className={`${input} text-right font-mono`} />
            </div>
            <div>
              <label className={lab}>زیرپوشه (اختیاری)</label>
              <input dir="ltr" value={cfg.netFolder || ''} onChange={(e) => set({ netFolder: e.target.value })} placeholder="hoormand" className={`${input} text-right font-mono`} />
            </div>
            <div>
              <label className={lab}>دامنه (اختیاری)</label>
              <input dir="ltr" value={cfg.netDomain || ''} onChange={(e) => set({ netDomain: e.target.value })} placeholder="WORKGROUP" className={`${input} text-right font-mono`} />
            </div>
            <div>
              <label className={lab}>نام کاربری</label>
              <input dir="ltr" value={cfg.netUser || ''} onChange={(e) => set({ netUser: e.target.value })} className={`${input} text-right font-mono`} />
            </div>
            <div>
              <label className={lab}>رمز عبور</label>
              <input type="password" dir="ltr" value={pass} onChange={(e) => setPass(e.target.value)} placeholder={cfg.hasPassword ? 'ذخیره شده — برای تغییر، رمز جدید را بنویسید' : ''} autoComplete="new-password" className={`${input} text-right font-mono`} />
            </div>
          </div>
        )}
        {cfg.netEnabled && (
          <div className="flex items-center gap-3 flex-wrap rounded-2xl bg-[#FAF5F1] border border-[#EBDBCE] p-3">
            <button type="button" onClick={() => (cfg.netHost && cfg.netUser ? setPicking(true) : showToast('اول آدرس سرور و نام کاربری و رمز را بنویسید، بعد پوشه را انتخاب کنید.'))} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#6E1B1B] hover:bg-[#D34A32] text-white text-xs font-black cursor-pointer">
              <FolderOpen className="w-4 h-4" />
              باز کردن و انتخاب درایو / پوشه از شبکه
            </button>
            <span className="text-[11px] font-bold text-[#503730]" dir="ltr">{cfg.netShare ? `\\\\${cfg.netHost}\\${cfg.netShare}${cfg.netFolder ? '\\' + cfg.netFolder.split('/').join('\\') : ''}` : 'هنوز پوشه‌ای انتخاب نشده'}</span>
          </div>
        )}
        {cfg.netEnabled && (
          <div className="flex items-center gap-3 flex-wrap">
            <button type="button" onClick={testNet} disabled={testing || saving} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#FAF5F1] hover:bg-[#EBDBCE] border border-[#EBDBCE] text-[#6E1B1B] text-xs font-black cursor-pointer disabled:opacity-60">
              {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wifi className="w-4 h-4" />}
              ذخیره و آزمایش اتصال
            </button>
            {info.nettest && !testing && (
              <span className={`text-[11px] font-bold ${info.nettest.result === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>
                {info.nettest.result === 'ok' ? '✓ اتصال برقرار است و پوشه در دسترس است.' : '✗ اتصال برقرار نشد. ' + (smbHelp(info.nettest.text) || info.nettest.text)}
              </span>
            )}
          </div>
        )}
        <div className="border-t border-[#EBDBCE] pt-4">
          <BackupCloudBlock cfg={cfg} set={set} token={cloudToken} setToken={setCloudToken} testing={cloudTesting} saving={saving} onTest={testCloud} result={info.cloud} />
        </div>
      </div>

      <div className="bg-white p-6 rounded-3xl border border-[#EBDBCE] shadow-xs space-y-4 text-xs" data-folders-backup>
        <h3 className="font-black text-sm text-[#3A241F]">پشتیبان فایل‌های همکاران و ضبط تماس‌ها (جدا از پایگاه‌داده)</h3>
        <p className="text-[#8C6F66] leading-6">نسخهٔ پایگاه‌داده، خودِ فایل‌های ارسالی بین همکاران و صدای ضبط‌شدهٔ تماس‌ها را در خود ندارد. هر کدام را جداگانه روشن کنید و زمانش را بگذارید. فقط فایل‌های تازه و تغییرکرده کپی می‌شوند؛ فایلی که بعداً پاک شود در کپی می‌ماند. کپی روی سرور و، اگر «کپی ابری» روشن باشد، در فضای ابری است.</p>
        {([
          ['files', 'فایل‌های همکاران (پوشهٔ files)', 'filesBackupEnabled', 'filesBackupFreq'],
          ['recordings', 'صدای ضبط‌شدهٔ تماس‌ها (پوشهٔ recordings؛ ممکن است بسیار بزرگ باشد)', 'recBackupEnabled', 'recBackupFreq'],
        ] as const).map(([t, title, en, fq]) => {
          const on = !!cfg[en];
          const st = info.folders?.[t];
          return (
            <div key={t} className="rounded-2xl border border-[#EBDBCE] p-3.5 space-y-2" data-folder-target={t}>
              <label className="flex items-center gap-2 font-black text-[#3A241F] cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-[#6E1B1B]" checked={on} onChange={(e) => set({ [en]: e.target.checked })} data-folder-enabled={t} />{title}</label>
              {on && (
                <div className="flex flex-wrap items-center gap-3">
                  <select className="p-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl font-bold" value={cfg[fq] || 'weekly'} onChange={(e) => set({ [fq]: e.target.value as 'daily' | 'weekly' })} data-folder-freq={t}>
                    <option value="daily">هر روز (بعد از ساعت ۳ بامداد)</option>
                    <option value="weekly">هر هفته (بعد از ساعت ۳ بامداد)</option>
                  </select>
                  <button type="button" disabled={!!info.foldersPending?.[t]} onClick={async () => { if (!(await save())) return; try { await api.backupFolders(t); showToast('کپی شروع شد؛ برای پوشهٔ بزرگ چند دقیقه طول می‌کشد.'); load(); } catch (e) { showToast(e instanceof Error ? e.message : 'ارسال نشد.'); } }} className="px-4 py-2 rounded-xl border border-[#EBDBCE] font-black cursor-pointer disabled:opacity-50" data-folder-now={t}>{info.foldersPending?.[t] ? 'در حال کپی…' : 'کپی همین حالا'}</button>
                </div>
              )}
              {st && <div className={`font-bold ${st.result === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>{st.result === 'ok' ? '✓ آخرین کپی' : '✗ خطا در آخرین کپی'}: {new Date(st.at).toLocaleString('fa-IR')}{st.size ? ` · حجم کپی: ${st.size}` : ''}{st.result === 'error' ? ` · ${st.text}` : ''}</div>}
            </div>
          );
        })}
        <p className="text-[#8C6F66] leading-6">کپی فعلاً روی سرور و فضای ابری انجام می‌شود (نه پوشهٔ شبکه). فضای دیسک سرور را برای ضبط تماس‌ها در نظر بگیرید.</p>
      </div>

      <div className="flex justify-end">
        <button type="button" onClick={save} disabled={saving} className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#6E1B1B] hover:bg-[#D34A32] disabled:opacity-60 text-white text-xs font-black cursor-pointer">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          ذخیرهٔ تنظیمات پشتیبان‌گیری
        </button>
      </div>

      {picking && (
        <BackupFolderPicker
          host={cfg.netHost || ''}
          user={cfg.netUser || ''}
          domain={cfg.netDomain || ''}
          password={pass}
          onClose={() => setPicking(false)}
          onPick={(share, folder) => {
            set({ netShare: share, netFolder: folder });
            setPicking(false);
          }}
        />
      )}

      <input ref={fileInput} type="file" accept=".dump" className="hidden" onChange={pickFile} />
      {/* list */}
      {info.enabled !== false && (
        <div className={card}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="font-black text-sm text-[#3A241F]">نسخه‌های ذخیره‌شده روی سرور</div>
            <button type="button" onClick={() => fileInput.current?.click()} disabled={uploading} className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-black cursor-pointer disabled:opacity-60">
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              بازگردانی از فایل روی کامپیوتر…
            </button>
          </div>
          {info.items.length === 0 && <div className="rounded-2xl bg-[#FAF5F1] border border-[#EBDBCE] p-4 text-center text-[12px] font-bold text-[#8C6F66]">هنوز نسخه‌ای روی این سرور نیست. اگر فایل پشتیبانی دارید (مثلاً بعد از نصب دوبارهٔ سرور)، با دکمهٔ بالا از روی کامپیوتر بازگردانی کنید.</div>}
          {info.items.length > 0 && <div className="overflow-x-auto rounded-2xl border border-[#EBDBCE]">
            <table className="w-full text-[11px] min-w-[420px]">
              <thead className="bg-[#FAF5F1] text-[#8C6F66]">
                <tr>
                  <th className="text-right py-2 px-3 font-black">زمان تهیه</th>
                  <th className="text-right py-2 px-3 font-black">نوع</th>
                  <th className="text-right py-2 px-3 font-black">حجم</th>
                  <th className="py-2 px-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBDBCE]/70">
                {info.items.slice(0, 20).map((b) => (
                  <tr key={b.name} className="hover:bg-[#FAF5F1]/60">
                    <td className="py-2 px-3 font-bold text-[#3A241F]">{when(b.at)}</td>
                    <td className="py-2 px-3"><span className={`px-2 py-0.5 rounded-full font-black whitespace-nowrap ${KIND[b.kind]?.cls}`}>{KIND[b.kind]?.label}</span></td>
                    <td className="py-2 px-3 text-[#503730] whitespace-nowrap">{size(b.size)}</td>
                    <td className="py-2 px-3 text-left whitespace-nowrap">
                      <button type="button" onClick={() => download(b.name)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF5F1] hover:bg-[#EBDBCE] text-[#6E1B1B] font-black cursor-pointer"><Download className="w-3.5 h-3.5" />دانلود</button>
                      <button type="button" onClick={() => { setUnderstood(false); setAskRestore({ name: b.name, at: b.at }); }} className="inline-flex items-center gap-1 px-2.5 py-1 mr-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-black cursor-pointer"><RotateCcw className="w-3.5 h-3.5" />بازگردانی</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {info.items.length > 20 && <div className="p-2 text-center text-[10px] text-[#8C6F66] bg-[#FAF5F1]">{toPersianDigits(info.items.length - 20)} نسخهٔ قدیمی‌تر در پوشهٔ backups روی سرور هست.</div>}
          </div>}
        </div>
      )}

      <div className={`${card} text-[12px] leading-7 text-[#3A241F]`}>
        <div className="flex items-center gap-2 font-black text-sm"><ShieldCheck className="w-4 h-4 text-emerald-700" />نکته‌های امنیتی</div>
        <ul className="list-disc pr-5 space-y-1.5">
          <li>اگر هارد سرور خراب شود نسخه‌های روی همان سرور هم از بین می‌روند؛ پوشهٔ شبکه را فعال کنید یا هر هفته یک نسخه را دانلود و جای دیگر نگه دارید.</li>
          <li>فایل پشتیبان همهٔ اطلاعات شرکت (و رمزهای سرویس‌ها) را دارد؛ مثل رمز نگهداری‌اش کنید. دانلود، تغییر تنظیمات و بازگردانی در گزارش رویدادها ثبت می‌شود.</li>
          <li>اگر سامانه کلاً بالا نمی‌آید، روی سرور بنویسید: <code dir="ltr" className="bg-[#FAF5F1] border border-[#EBDBCE] rounded px-1.5 py-0.5 font-mono text-[11px]">./restore.sh backups/نام-فایل.dump</code></li>
        </ul>
      </div>
    </div>
  );
};
