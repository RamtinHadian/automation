import React from 'react';
import { NOTIFY_SIZES, NOTIFY_STYLES, NotifyLook, NotifySize, NotifyStyle } from '../../lib/notifyLook';

/** Chips to choose the style and the size of the notification pop-ups (used for a person's own choice and for the admin's default). */
export const NotifyLookPicker: React.FC<{ value: Partial<NotifyLook>; onChange: (v: Partial<NotifyLook>) => void; compact?: boolean }> = ({ value, onChange, compact }) => {
  const chip = (on: boolean) => `px-3 ${compact ? 'py-1' : 'py-1.5'} rounded-xl text-[11px] font-black border cursor-pointer transition-colors ${on ? 'bg-[#6E1B1B] text-white border-[#6E1B1B]' : 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-[#FAF5F1]'}`;
  return (
    <div className="space-y-2.5 text-right" data-notify-look>
      <div>
        <div className="text-[10px] font-black text-[#8C6F66] mb-1">شکل اعلان</div>
        <div className="flex flex-wrap gap-1.5">
          {NOTIFY_STYLES.map((s) => (
            <button key={s.id} type="button" title={s.hint} onClick={() => onChange({ ...value, style: s.id as NotifyStyle })} className={chip((value.style || 'classic') === s.id)} data-look-style={s.id}>{s.label}</button>
          ))}
        </div>
      </div>
      <div>
        <div className="text-[10px] font-black text-[#8C6F66] mb-1">اندازهٔ اعلان</div>
        <div className="flex flex-wrap gap-1.5">
          {NOTIFY_SIZES.map((s) => (
            <button key={s.id} type="button" onClick={() => onChange({ ...value, size: s.id as NotifySize })} className={chip((value.size || 'auto') === s.id)} data-look-size={s.id}>{s.label}</button>
          ))}
        </div>
        {(value.size || 'auto') === 'auto' && <div className="mt-1 text-[10px] font-bold text-[#8C6F66] leading-4">مهم‌ها (تماس مشتری، هشدار، نامهٔ منتظر امضا) بزرگ‌تر، معمولی‌ها متوسط، و پیام و فایل کوچک نمایش داده می‌شوند.</div>}
      </div>
    </div>
  );
};
