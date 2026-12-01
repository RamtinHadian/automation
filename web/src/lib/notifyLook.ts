import { useEffect, useState } from 'react';
import { getNotifyConfig } from './notifications';

/**
 * How the pop-up of a notification looks: its style («کلاسیک» the card as it was, «شیشه‌ای» a frosted light card, «نواری» a slim one-line bar) and its size
 * («خودکار» = by how important the notification is, or a fixed small / medium / large one). The admin sets the default for everybody (settings.notifySettings.look);
 * each person may choose their own (kept in this browser), which wins.
 */
export type NotifyStyle = 'classic' | 'glass' | 'bar';
export type NotifySize = 'auto' | 'sm' | 'md' | 'lg';
export interface NotifyLook { style: NotifyStyle; size: NotifySize }

export const NOTIFY_STYLES: { id: NotifyStyle; label: string; hint: string }[] = [
  { id: 'classic', label: 'کلاسیک', hint: 'کارت کامل، همان که تا حالا بود' },
  { id: 'glass', label: 'شیشه‌ای', hint: 'کارت روشن و شفاف با نوار رنگی' },
  { id: 'bar', label: 'نواری', hint: 'یک نوار باریک و یک‌خطی' },
];
export const NOTIFY_SIZES: { id: NotifySize; label: string }[] = [
  { id: 'auto', label: 'خودکار (بر اساس اهمیت)' },
  { id: 'sm', label: 'کوچک' },
  { id: 'md', label: 'متوسط' },
  { id: 'lg', label: 'بزرگ' },
];

export const DEFAULT_LOOK: NotifyLook = { style: 'classic', size: 'auto' };
const KEY = 'hoormand_notify_look';
const EVENT = 'hoormand-notify-look';

const valid = (v: Partial<NotifyLook> | undefined | null): Partial<NotifyLook> => ({
  ...(v?.style === 'classic' || v?.style === 'glass' || v?.style === 'bar' ? { style: v.style } : {}),
  ...(v?.size === 'auto' || v?.size === 'sm' || v?.size === 'md' || v?.size === 'lg' ? { size: v.size } : {}),
});

export const readOwnLook = (): Partial<NotifyLook> => {
  try { return valid(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return {}; }
};
export const saveOwnLook = (v: Partial<NotifyLook> | null) => {
  try { if (v) localStorage.setItem(KEY, JSON.stringify(valid(v))); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(EVENT));
};

/** The look that applies now: the person's own choice, else the admin's default, else the built-in one. */
export const resolveLook = (): NotifyLook => ({ ...DEFAULT_LOOK, ...valid(getNotifyConfig()?.look), ...readOwnLook() });

export const useNotifyLook = (): NotifyLook => {
  const [look, setLook] = useState<NotifyLook>(resolveLook);
  useEffect(() => {
    const on = () => setLook(resolveLook());
    on();
    window.addEventListener(EVENT, on);
    window.addEventListener('storage', on);
    return () => { window.removeEventListener(EVENT, on); window.removeEventListener('storage', on); };
  }, []);
  return look;
};

/** How important a notification is, from its kind: calls from a customer who only asks for prices (or any coloured caller), warnings and letters waiting for a signature are high; chat and files are low. */
export type Importance = 'high' | 'normal' | 'low';
export const importanceOf = (n: { kind: string; label?: string; title?: string }, coloredCall: boolean): Importance => {
  if (n.kind === 'alert') return 'high';
  if (n.kind === 'call') return coloredCall || n.label !== 'تماس بی‌پاسخ' ? 'high' : 'normal';
  if (n.kind === 'letter' && /امضا/.test(`${n.label || ''} ${n.title || ''}`)) return 'high';
  if (n.kind === 'chat' || n.kind === 'file') return 'low';
  return 'normal';
};

export const SIZE_PX: Record<'sm' | 'md' | 'lg', number> = { sm: 300, md: 380, lg: 460 };
export const sizeFor = (look: NotifyLook, imp: Importance): 'sm' | 'md' | 'lg' =>
  look.size === 'auto' ? (imp === 'high' ? 'lg' : imp === 'low' ? 'sm' : 'md') : look.size;
