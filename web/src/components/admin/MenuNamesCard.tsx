import React from 'react';
import { RotateCcw } from 'lucide-react';
import { SystemSettings } from '../../types';

const input = 'w-full p-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] focus:border-[#6E1B1B] focus:outline-none';
const box = 'bg-white border border-[#EBDBCE] rounded-3xl p-5 sm:p-6 space-y-4';

const MAIN: [string, string][] = [['files', 'امور اداری'], ['letters', 'نامه'], ['tasks', 'وظایف'], ['crm', 'مشتریان'], ['sepidar', 'سپیدار'], ['warehouse', 'انبار'], ['warranty', 'گارانتی'], ['support', 'پشتیبانی'], ['calls', 'تماس‌ها'], ['stats', 'گزارشات']];
const FILES: [string, string][] = [['files.files', 'ارسال و دریافت فایل‌ها'], ['files.chat', 'گفتگو'], ['files.leave', 'مرخصی و مساعده'], ['files.board', 'تابلو اعلانات'], ['files.reminders', 'یادآور'], ['files.minutes', 'صورتجلسه'], ['files.contracts', 'قراردادها'], ['files.orders', 'دستورهای اداری'], ['files.workflow', 'گردشکارها']];

/** «نام منوها»: the administrator renames the main menus and the sub-menus of «امور اداری» to fit the company's own work. An empty box keeps the built-in name. */
export const MenuNamesCard: React.FC<{ settings: SystemSettings; setSettings: React.Dispatch<React.SetStateAction<SystemSettings>> }> = ({ settings, setSettings }) => {
  const labels = settings.menuLabels || {};
  const set = (id: string, v: string) => setSettings((p) => {
    const next = { ...(p.menuLabels || {}) };
    if (v.trim()) next[id] = v.slice(0, 40); else delete next[id];
    return { ...p, menuLabels: next };
  });
  const row = ([id, def]: [string, string]) => (
    <label key={id} className="block">
      <span className="block text-[11px] font-black text-[#3A241F] mb-1">{def}</span>
      <input className={input} value={labels[id] || ''} onChange={(e) => set(id, e.target.value)} placeholder={def} maxLength={40} data-menu-name={id} />
    </label>
  );
  return (
    <div className="space-y-5" data-menu-names>
      <div className={box}>
        <h3 className="font-black text-sm text-[#3A241F]">نام منوهای اصلی</h3>
        <p className="text-[11px] text-[#8C6F66] leading-6">هر منو را به نامی که با کار شرکت شما جور است تغییر دهید (مثلاً «امور اداری» ← «دفتر مرکزی»). خالی بگذارید یعنی نام پیش‌فرض. روی همهٔ کاربران (رایانه و گوشی) اعمال می‌شود. «ذخیرهٔ کلیهٔ تنظیمات» را بزنید.</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">{MAIN.map(row)}</div>
      </div>
      <div className={box}>
        <h3 className="font-black text-sm text-[#3A241F]">نام زیرمنوهای «امور اداری»</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">{FILES.map(row)}</div>
        <button type="button" onClick={() => setSettings((p) => ({ ...p, menuLabels: {} }))} className="flex items-center gap-1 text-[11px] font-black text-[#8C6F66] cursor-pointer"><RotateCcw className="w-3.5 h-3.5" />بازگرداندن همهٔ نام‌ها به پیش‌فرض</button>
      </div>
    </div>
  );
};
