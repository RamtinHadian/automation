import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BadgeCheck, BarChart3, MessageCircle, MoreVertical, Phone, AlertTriangle, ClipboardList, FileText, Send, Stamp, UserPlus, VolumeX, X } from 'lucide-react';
import { formatMoney, unitName } from '../../lib/money';
import { toPersianDigits } from '../../lib/jalali';
import { formatDateTime } from '../../lib/taskDates';
import { normPhone } from '../../lib/customerImport';
import { fullPhone, useVoipArea } from '../../lib/voipArea';
import { useAppContext } from '../../context/AppContext';
import { canSeeSalesTotals, canSub } from '../../lib/permissions';
import { contactTypeOf } from '../../lib/contactTypes';
import { callTitle, isExtensionNumber, SavedContactLine, UnknownNumberActions, useSavedContact, useStaffByPhone } from './UnknownNumber';
import { CustomerFinance } from '../sepidar/CustomerFinance';
import { AppNotification, getNotifyConfig, isAudioReady, isSoundEnabled, playChime } from '../../lib/notifications';
import { importanceOf, sizeFor, SIZE_PX, useNotifyLook } from '../../lib/notifyLook';

const showMs = () => Math.min(60, Math.max(3, getNotifyConfig()?.popupSeconds ?? 9)) * 1000;

const KIND = {
  file: { icon: Send, bar: 'bg-[#6E1B1B]', badge: 'bg-[#F6D9CD] text-[#6E1B1B]', ring: 'border-[#C98B6A]/50', fallback: 'فایل' },
  letter: { icon: Stamp, bar: 'bg-amber-500', badge: 'bg-amber-100 text-amber-800', ring: 'border-amber-300', fallback: 'نامه' },
  task: { icon: ClipboardList, bar: 'bg-sky-500', badge: 'bg-sky-100 text-sky-800', ring: 'border-sky-300', fallback: 'وظیفه' },
  call: { icon: Phone, bar: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800', ring: 'border-emerald-300', fallback: 'تماس' },
  chat: { icon: MessageCircle, bar: 'bg-emerald-600', badge: 'bg-emerald-100 text-emerald-800', ring: 'border-emerald-300', fallback: 'پیام' },
  alert: { icon: AlertTriangle, bar: 'bg-rose-500', badge: 'bg-rose-100 text-rose-700', ring: 'border-rose-300', fallback: 'هشدار' },
} as const;

/** The colour of each kind: the icon tile, the glossy mark on the corner and the paper layers that peek out under the card (they stand for the waiting ones). */
/** True on a phone-sized screen (the new card is for phones; computers keep the classic card). */
const useIsMobile = () => {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches);
  useEffect(() => {
    const q = window.matchMedia('(max-width: 639px)');
    const f = () => setM(q.matches);
    q.addEventListener('change', f);
    return () => q.removeEventListener('change', f);
  }, []);
  return m;
};

const HEX: Record<string, string> = { file: '#6E1B1B', letter: '#D97706', task: '#2563EB', call: '#059669', chat: '#059669', alert: '#E11D48' };

const Card: React.FC<{ n: AppNotification; onOpen: () => void; onClose: () => void; waiting?: number }> = ({ n, onOpen, onClose, waiting }) => {
  const k = KIND[n.kind] || KIND.file;
  const hex = HEX[n.kind] || HEX.file;
  const look = useNotifyLook();
  const isClassic = look.style === 'classic';
  const mobile = useIsMobile() && isClassic; // the dark phone card belongs to the classic style only
  const layers = mobile ? Math.min(2, waiting || 0) : 0;
  const Icon = k.icon || FileText;
  const [paused, setPaused] = useState(false);
  const [menu, setMenu] = useState(false);
  // a phone: the card can be swept away sideways (a swipe of a thumb closes it, like the notifications of the phone itself)
  const [dx, setDx] = useState(0);
  const swipe = useRef<{ x: number; y: number; on: boolean } | null>(null);
  const [muted, setMuted] = useState(() => !isAudioReady() && isSoundEnabled());
  const { deals, customers, activities, currentUser, settings } = useAppContext();
  const isCall = n.kind === 'call';
  const cust = isCall && n.ref?.type === 'customer' ? customers.find((c) => c.id === n.ref!.id) : undefined;
  const summary = React.useMemo(() => {
    if (!cust) return null;
    const mine = deals.filter((d) => d.customerId === cust.id && d.proformaNumber);
    const won = deals.filter((d) => d.customerId === cust.id && d.stage === 'WON');
    return { bought: won.reduce((s, d) => s + (d.amount || 0), 0), wonCount: won.length, quotes: mine.length, status: cust.status };
  }, [cust, deals]);
  // what we know about the caller: the last prices given, the last talks and the open opportunities
  const history = React.useMemo(() => {
    if (!cust) return null;
    const mine = activities.filter((a) => a.customerId === cust.id);
    const byNew = (a: { createdAt: string }, b: { createdAt: string }) => b.createdAt.localeCompare(a.createdAt);
    return {
      quotes: mine.filter((a) => a.type === 'QUOTE').sort(byNew).slice(0, 3),
      talks: mine.filter((a) => a.type !== 'QUOTE' && a.type !== 'MISSING' && (a.text || '').trim()).sort(byNew).slice(0, 5),
      openDeals: deals.filter((d) => d.customerId === cust.id && d.stage !== 'WON' && d.stage !== 'LOST'),
      interest: (cust.interest || '').trim(),
    };
  }, [cust, activities, deals]);
  const area = useVoipArea();
  const callNumber = isCall && n.ref?.type === 'phone' ? fullPhone(n.ref.id, area) : '';
  const savedContact = useSavedContact(callNumber);
  const staffMatch = useStaffByPhone(callNumber);
  const unknownNumber = savedContact || staffMatch || (n.ref?.type === 'phone' && isExtensionNumber(n.ref.id)) ? '' : callNumber;
  // an incoming-call card stays until the call ends (or at most the number of seconds the admin set); the other cards use the admin's time, or stay until closed
  // the colour the console gave to this customer's status (a customer who only asks for prices counts as «پرسشگر», red unless changed)
  // who is calling, for the colour: a customer (by his status), a supplier / colleague / agent / other of the phone book, a member of staff, or a number nobody knows
  const colors = settings?.notifySettings?.callColors;
  const colorOn = (k: string) => (colors?.[k] ? !!colors[k]!.on : k === 'INQUIRER');
  const known = cust || savedContact;
  const statusKey = (() => {
    if (known) {
      const t = contactTypeOf(known);
      if (t !== 'CUSTOMER') return t;
      if (known.isSupplier && colorOn('SUPPLIER')) return 'SUPPLIER';
      return known.status;
    }
    if (staffMatch) return (staffMatch as { isAgent?: boolean }).isAgent ? 'AGENT' : 'STAFF';
    return unknownNumber ? 'UNKNOWN' : '';
  })();
  const colorCfg = statusKey ? colors?.[statusKey] : undefined;
  const tint = isCall && statusKey && colorOn(statusKey) ? colorCfg?.color || '#e11d48' : '';
  const priceCall = !!tint;
  const imp = importanceOf(n, priceCall);
  const sz = sizeFor(look, imp);
  const T = { sm: { t: 'text-[12px]', b: 'text-[10.5px]', i: 'w-8 h-8', ip: 'w-4 h-4', p: 'p-2.5' }, md: { t: 'text-[13.5px]', b: 'text-[11.5px]', i: 'w-10 h-10', ip: 'w-5 h-5', p: 'p-3.5' }, lg: { t: 'text-[16px]', b: 'text-[13px]', i: 'w-12 h-12', ip: 'w-6 h-6', p: 'p-4' } }[sz];
  const incoming = isCall && n.label !== 'تماس بی‌پاسخ';
  const conf = getNotifyConfig();
  const callSecs = conf?.callPopupSeconds ?? 120;
  const noLimit = incoming ? callSecs === 0 : !!conf?.popupFixed;
  const total = useRef(incoming && callSecs > 0 ? callSecs * 1000 : showMs());
  useEffect(() => {
    if (!incoming) return;
    const end = () => onClose();
    window.addEventListener('hoormand-call-ended', end);
    return () => window.removeEventListener('hoormand-call-ended', end);
  }, [incoming, onClose]);
  const left = useRef(total.current);
  const startedAt = useRef(Date.now());

  // the seconds that are left (shown when other cards wait behind this one)
  const [secs, setSecs] = useState(Math.ceil(total.current / 1000));
  useEffect(() => {
    const t = setInterval(() => setSecs(Math.max(0, Math.ceil((left.current - (paused ? 0 : Date.now() - startedAt.current)) / 1000))), 250);
    return () => clearInterval(t);
  }, [paused]);

  // Auto-close, paused while the pointer is over the card.
  useEffect(() => {
    if (paused || noLimit) return;
    startedAt.current = Date.now();
    const t = setTimeout(onClose, left.current);
    return () => {
      clearTimeout(t);
      left.current = Math.max(1500, left.current - (Date.now() - startedAt.current));
    };
  }, [paused, onClose]);

  return (
    <div dir="rtl" className="relative" style={{ paddingBottom: layers ? 10 + layers * 9 : 0, animation: 'np-in 380ms cubic-bezier(.2,.9,.3,1.15) both' }} data-notice={mobile ? 'mobile' : 'classic'}>
      {/* the paper layers under the card: one for each waiting notification (two at most) */}
      {layers >= 2 && <span aria-hidden="true" className="absolute inset-x-[34px] bottom-0 h-12 rounded-[26px]" style={{ background: '#3a4fa6', boxShadow: '0 8px 18px rgba(8,14,48,.35)' }} />}
      {layers >= 1 && <span aria-hidden="true" className="absolute inset-x-[18px] h-12 rounded-[26px]" style={{ bottom: layers >= 2 ? 9 : 0, background: '#243783', boxShadow: '0 8px 18px rgba(8,14,48,.32)' }} />}
    <div
      role="alert"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => { setPaused(false); setMenu(false); }}
      onTouchStart={mobile ? (e) => { swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false }; } : undefined}
      onTouchMove={mobile ? (e) => {
        const st = swipe.current;
        if (!st) return;
        const ddx = e.touches[0].clientX - st.x;
        const ddy = e.touches[0].clientY - st.y;
        if (!st.on && Math.abs(ddx) > 12 && Math.abs(ddx) > Math.abs(ddy) * 1.4) st.on = true;
        if (st.on) setDx(ddx);
      } : undefined}
      onTouchEnd={mobile ? () => {
        const st = swipe.current;
        swipe.current = null;
        if (st?.on && Math.abs(dx) > 90) onClose();
        else setDx(0);
      } : undefined}
      style={mobile ? { ...(tint ? { background: `linear-gradient(150deg, ${tint}, color-mix(in srgb, ${tint} 45%, #000))` } : {}), transform: dx ? `translateX(${dx}px) rotate(${dx / 60}deg)` : undefined, opacity: dx ? Math.max(0.35, 1 - Math.abs(dx) / 260) : 1, transition: swipe.current ? 'none' : 'transform .22s, opacity .22s', touchAction: 'pan-y' } : tint ? { borderColor: tint, backgroundColor: `color-mix(in srgb, ${tint} 10%, white)`, boxShadow: `0 0 0 4px color-mix(in srgb, ${tint} 28%, transparent), 0 14px 40px rgba(58,36,31,0.28)` } : undefined}
      className={!isClassic ? (look.style === 'glass' ? 'relative overflow-hidden w-full rounded-3xl text-right bg-white/95 backdrop-blur-xl border border-white shadow-[0_16px_44px_rgba(40,25,20,0.28)] ring-1 ring-black/5' : 'relative overflow-hidden w-full rounded-2xl text-right bg-white border border-[#EBDBCE] shadow-[0_10px_28px_rgba(40,25,20,0.22)]') : mobile ? 'relative overflow-hidden w-full rounded-[28px] text-right text-white border border-white/10 shadow-[0_18px_48px_rgba(8,14,48,0.55)] ' + (priceCall ? '' : 'bg-[linear-gradient(150deg,#1b2e70_0%,#112052_55%,#0b1642_100%)]') : `relative overflow-hidden w-full rounded-2xl text-right shadow-[0_14px_40px_rgba(58,36,31,0.28)] ${priceCall ? 'border-2' : `bg-white border ${k.ring}`}`}
    >
      {look.style === 'glass' && (
        <>
        <span aria-hidden="true" className="absolute inset-y-0 right-0 w-1.5" style={{ background: tint || hex }} />
        <button type="button" onClick={onOpen} className={`w-full flex items-start gap-3 ${T.p} pr-4 text-right cursor-pointer hover:bg-white/60 transition-colors`} data-notice-style="glass">
          <span className={`${T.i} rounded-2xl flex items-center justify-center shrink-0 text-white shadow-md`} style={{ background: `linear-gradient(145deg, color-mix(in srgb, ${tint || hex} 70%, white), ${tint || hex})` }}>
            <Icon className={T.ip} />
          </span>
          <span className="flex-1 min-w-0 pl-5">
            <span className="block text-[10px] font-black mb-0.5" style={{ color: tint || hex }}>{n.label || k.fallback}{statusKey === 'INQUIRER' && priceCall ? ' · پرسشگر' : ''}</span>
            <span className={`block ${T.t} font-black text-[#2A1A16] leading-6`}>{callTitle(n, savedContact, staffMatch)}</span>
            {n.body && <span className={`block ${T.b} font-bold text-[#6B5048] leading-5 mt-0.5 ${sz === 'sm' ? 'line-clamp-1' : 'line-clamp-2'}`}>{n.body}</span>}
          </span>
        </button>
        </>
      )}
      {look.style === 'bar' && (
        <button type="button" onClick={onOpen} className={`w-full flex items-center gap-2.5 ${sz === 'lg' ? 'px-4 py-3.5' : sz === 'sm' ? 'px-2.5 py-1.5' : 'px-3 py-2.5'} pr-3 text-right cursor-pointer hover:bg-[#FAF5F1] transition-colors`} data-notice-style="bar">
          <span className="w-2 self-stretch rounded-full shrink-0" style={{ background: tint || hex }} />
          <Icon className={`${sz === 'lg' ? 'w-6 h-6' : 'w-4 h-4'} shrink-0`} style={{ color: tint || hex }} />
          <span className="flex-1 min-w-0 pl-5">
            <span className={`block ${sz === 'lg' ? 'text-[15px]' : sz === 'sm' ? 'text-[11.5px]' : 'text-[13px]'} font-black text-[#2A1A16] leading-5 truncate`}>{callTitle(n, savedContact, staffMatch)}</span>
            {n.body && sz !== 'sm' && <span className={`block ${sz === 'lg' ? 'text-[12.5px]' : 'text-[11px]'} font-bold text-[#8C6F66] leading-5 truncate`}>{n.body}</span>}
          </span>
        </button>
      )}
      {isClassic && !mobile ? (
      <button type="button" onClick={onOpen} className={`w-full flex items-start gap-3 ${T.p} pr-3.5 text-right cursor-pointer hover:bg-[#FAF5F1]/70 transition-colors`}>
        <span className={`${T.i} rounded-xl flex items-center justify-center shrink-0 ${priceCall ? 'text-white' : k.badge}`} style={tint ? { background: tint } : undefined}>
          <Icon className={T.ip} />
        </span>
        <span className="flex-1 min-w-0">
          <span className={`inline-block text-[10px] font-black px-2 py-0.5 rounded-full mb-1 ${priceCall ? 'text-white' : k.badge}`} style={tint ? { background: tint } : undefined}>{n.label || k.fallback}{statusKey === 'INQUIRER' && priceCall ? ' · پرسشگر' : ''}</span>
          <span className={`block ${T.t} font-black text-[#3A241F] leading-5`}>{callTitle(n, savedContact, staffMatch)}</span>
          {n.body && <span className={`block ${T.b} text-[#8C6F66] leading-5 mt-0.5 line-clamp-2`}>{n.body}</span>}
        </span>
      </button>

      ) : isClassic ? (
      <button type="button" onClick={onOpen} className="w-full flex items-start gap-3.5 px-4 pt-4 pb-3.5 text-right cursor-pointer hover:bg-white/[0.04] transition-colors">
        <span className="relative w-[52px] h-[52px] rounded-[17px] flex items-center justify-center shrink-0 text-white shadow-[0_6px_14px_rgba(20,30,70,.22)]" style={{ background: `linear-gradient(145deg, color-mix(in srgb, ${hex} 78%, white), ${hex})` }}>
          <Icon className="w-6 h-6" />
          <span aria-hidden="true" className="absolute -top-1 -left-1 w-3 h-3 rounded-full bg-white/70 blur-[1px]" />
        </span>
        <span className="flex-1 min-w-0 pl-6">
          <span className="flex items-center gap-1.5 text-[15px] font-black text-white leading-6">
            <span className="truncate">{n.label || k.fallback}</span>
            <BadgeCheck className="w-[17px] h-[17px] shrink-0" style={{ color: hex }} fill="currentColor" stroke="white" />
          </span>
          <span className="block text-[13.5px] font-black text-white leading-6 mt-0.5">{callTitle(n, savedContact, staffMatch)}</span>
          {n.body && <span className="block text-[12.5px] font-bold text-white/75 leading-5 mt-0.5 line-clamp-2">{n.body}</span>}
        </span>
      </button>

      ) : null}

      {isCall && cust && history && history.openDeals.length > 0 && (
        <button type="button" onClick={onOpen} className="w-full text-right px-3.5 py-2.5 bg-violet-100 border-t-2 border-violet-400 space-y-1.5 cursor-pointer hover:bg-violet-200/70" data-call-open-deals>
          <div className="text-[11px] font-black text-violet-900">فرصت فروش باز</div>
          {history.openDeals.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2 text-[12px] font-black text-violet-950">
              <span className="truncate">{d.title}</span>
              <span className="shrink-0">{formatMoney(d.amount || 0)} {unitName()}</span>
            </div>
          ))}
        </button>
      )}
      {isCall && cust && cust.status === 'INQUIRER' && (
        <div className="px-3.5 py-2.5 bg-rose-100 border-t-2 border-rose-500 text-[12px] font-black text-rose-950 flex items-center gap-2" data-call-price-only>
          <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[11px] shrink-0">پرسشگر</span>
          وضعیت این مشتری «پرسشگر» است.
        </div>
      )}
      {isCall && cust && summary && (
        <div className="px-3.5 py-2 bg-emerald-50 border-t border-emerald-100 flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-900">
          <span className="min-w-0">
            {canSeeSalesTotals(currentUser) ? (summary.wonCount > 0 ? `تا حالا ${formatMoney(summary.bought)} ${unitName()} خرید (${toPersianDigits(summary.wonCount)} فروش)` : 'هنوز خریدی ثبت نشده') : 'مشتری شناخته‌شده'}
            {summary.quotes > 0 ? ` · ${toPersianDigits(summary.quotes)} پیش‌فاکتور` : ''}
          </span>
          {canSub(currentUser, 'crm.callReport') && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('open-customer-report', { detail: { id: cust.id } }))}
              className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-black cursor-pointer"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              گزارش
            </button>
          )}
        </div>
      )}
      {/* a known customer who is not in this person's own list (a colleague's customer): the report button is still there */}
      {isCall && !cust && n.ref?.type === 'customer' && canSub(currentUser, 'crm.callReport') && (
        <div className="px-3.5 py-2 bg-emerald-50 border-t border-emerald-100 flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-900" data-call-report-remote>
          <span className="min-w-0">مشتری شناخته‌شده</span>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('open-customer-report', { detail: { id: n.ref!.id } }))}
            className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-black cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            گزارش
          </button>
        </div>
      )}
      {isCall && (cust || n.ref?.type === 'customer') && <CustomerFinance customerId={cust ? cust.id : n.ref!.id} compact />}
      {isCall && cust && history && (history.quotes.length > 0 || history.talks.length > 0 || history.interest) && (
        <button type="button" onClick={onOpen} className="w-full text-right px-3.5 py-2.5 bg-violet-50 border-t border-violet-100 space-y-1.5 cursor-pointer hover:bg-violet-100/70" data-call-history>
          <div className="text-[10px] font-black text-violet-800">سابقهٔ این مشتری (برای جزئیات بزنید)</div>
          {history.interest && <div className="text-[11px] font-bold text-[#3A241F]">دنبال: {history.interest}</div>}
          {history.quotes.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2 text-[11px] font-bold text-[#3A241F]">
              <span className="truncate"><span className="text-[10px] font-black text-violet-700">{formatDateTime(a.createdAt)}</span> · قیمت «{a.itemName}»{a.spec ? ` (${a.spec})` : ''}</span>
              <span className="shrink-0 text-amber-800 font-black">{formatMoney(a.price || 0)} {unitName()}</span>
            </div>
          ))}
          {history.talks.map((a) => (
            <div key={a.id} className="text-[11px] text-[#5A4640] leading-5 line-clamp-3">• <span className="text-[10px] font-black text-violet-700">{formatDateTime(a.createdAt)}</span> — {a.text}</div>
          ))}
          
        </button>
      )}
      {savedContact && (
        <div className="px-3.5 py-2 bg-emerald-50 border-t border-emerald-100"><SavedContactLine number={callNumber} compact /></div>
      )}
      {!savedContact && staffMatch && callNumber && (
        <div className="px-3.5 py-2 bg-emerald-50 border-t border-emerald-100 text-[11px] font-black text-emerald-800" data-staff-number>همکار شرکت: {staffMatch.fullName}</div>
      )}
      {unknownNumber && (
        <div className="px-3.5 py-2 bg-amber-50 border-t border-amber-100 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-amber-900">
          <span>شمارهٔ ناشناس؛ در دفتر تلفن ذخیره کنید</span>
          <UnknownNumberActions number={unknownNumber} compact />
        </div>
      )}

      {muted && (
        <button
          type="button"
          onClick={() => {
            playChime(n.kind);
            setMuted(!isAudioReady());
          }}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 bg-amber-50 border-t border-amber-100 text-[10px] font-black text-amber-900 cursor-pointer"
        >
          <VolumeX className="w-3.5 h-3.5" />
          صدا هنوز فعال نشده؛ برای فعال شدن اینجا را لمس کنید
        </button>
      )}

      {!mobile ? (
      <button
        type="button"
        onClick={onClose}
        title="بستن"
        className="absolute top-2 left-2 p-1 rounded-lg text-[#8C6F66] hover:bg-[#EBDBCE]/60 cursor-pointer z-10"
      >
        <X className="w-3.5 h-3.5" />
      </button>

      ) : (
      <div className="absolute top-3.5 left-3.5">
        <button type="button" onClick={() => setMenu((m) => !m)} title="گزینه‌ها" aria-label="گزینه‌ها" aria-haspopup="menu" aria-expanded={menu} className="w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:bg-white/10 cursor-pointer"><MoreVertical className="w-[18px] h-[18px]" /></button>
        {menu && (
          <div role="menu" className="absolute top-9 left-0 min-w-[130px] rounded-2xl bg-white border border-black/10 shadow-[0_14px_34px_rgba(20,30,70,.22)] py-1.5 z-10">
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onOpen(); }} className="w-full text-right px-4 py-2 text-[12.5px] font-black text-[#14172b] hover:bg-black/[0.04] cursor-pointer">باز کردن</button>
            <button type="button" role="menuitem" onClick={onClose} className="w-full text-right px-4 py-2 text-[12.5px] font-black text-[#14172b] hover:bg-black/[0.04] cursor-pointer">بستن</button>
          </div>
        )}
      </div>

      )}

      {(waiting !== undefined || noLimit || incoming) && (
        <div className={mobile ? 'flex items-center justify-between px-4 pb-3 pt-0.5 text-[10.5px] font-bold text-white/60' : 'flex items-center justify-between px-3.5 pb-2.5 pt-0.5 text-[10px] font-black text-[#8C6F66]'} data-popup-queue>
          <span>{waiting === undefined ? '' : waiting > 0 ? `${toPersianDigits(waiting)} مورد دیگر در صف` : 'آخرین مورد'}</span>
          <span>{incoming ? (noLimit ? 'تا پایان تماس می‌ماند' : `تا پایان تماس (حداکثر ${toPersianDigits(secs)} ثانیهٔ دیگر)`) : noLimit ? 'ثابت؛ تا بسته نکنید می‌ماند' : `بسته می‌شود تا ${toPersianDigits(secs)} ثانیهٔ دیگر`}</span>
        </div>
      )}

      {!noLimit && <span
        className={`absolute bottom-0 right-0 w-full origin-right ${mobile ? 'h-[3px]' : look.style === 'bar' ? 'h-[3px]' : `h-1 ${k.bar}`}`}
        style={{ animation: `np-bar ${total.current}ms linear both`, animationPlayState: paused ? 'paused' : 'running', ...(mobile ? { background: hex } : {}) }}
      />}
    </div>
    </div>
  );
};

/** Pop-up cards that slide up from the corner of the screen when a notification arrives. */
export const NotificationPopups: React.FC = () => {
  const { popups: all, dismissPopup, openNotification } = useAppContext();
  // on a computer the stack starts just under the sticky top part of the page (logo, menus), so it covers none of the buttons; on a phone it is at the very top
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const measure = () => {
      const pin = document.querySelector('[data-shell-pin]');
      setTop(window.innerWidth >= 640 && pin ? Math.round(pin.getBoundingClientRect().bottom) + 10 : null);
    };
    measure();
    const t = window.setInterval(measure, 1500);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.clearInterval(t); window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, []);
  const look = useNotifyLook();
  const sizeOf = (n: AppNotification) => sizeFor(look, importanceOf(n, false));
  // one at a time (the top-most of the pile first, its countdown runs, then the next one comes) unless an admin switched it off
  const queue = getNotifyConfig()?.popupQueue !== false;
  // After one is opened the next waits (its countdown does not start) until the page that was opened is closed: the window that came up is gone
  // (or, for a page without a window, a minute has passed, or the person presses «نمایش بعدی»).
  const [hold, setHold] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hold) return;
    const started = Date.now();
    let saw = false;
    const t = setInterval(() => {
      const open = [...document.querySelectorAll('.fixed.inset-0')].filter((el) => !host.current?.contains(el) && el.getClientRects().length > 0).length;
      if (open > 0) saw = true;
      if (saw && open === 0) setTimeout(() => setHold(false), 500);
      if (!saw && Date.now() - started > 60000) setHold(false);
      if (Date.now() - started > 600000) setHold(false);
    }, 400);
    return () => clearInterval(t);
  }, [hold]);
  if (all.length === 0) return null;
  const popups = hold ? [] : queue ? [all[all.length - 1]] : all.slice(0, 4);

  return createPortal(
    <>
      <style>{`
        @keyframes np-in { from { transform: translateX(115%); opacity: 0 } to { transform: none; opacity: 1 } }
        @media (max-width: 639px) { @keyframes np-in { from { transform: translateY(-120%) scale(.96); opacity: 0 } to { transform: none; opacity: 1 } } }
        @keyframes np-bar { from { transform: scaleX(1) } to { transform: scaleX(0) } }
      `}</style>
      <div ref={host} data-keep-anim className="fixed z-[2147483000] top-[calc(0.75rem+env(safe-area-inset-top,0px))] inset-x-3 sm:inset-x-auto sm:top-[160px] sm:right-4 sm:w-[460px] flex flex-col items-end gap-2.5 pointer-events-none" style={top !== null ? { top } : undefined}>
        {hold && queue && (
          <button type="button" onClick={() => setHold(false)} className="pointer-events-auto self-end px-3.5 py-2 rounded-full bg-[#3A241F] text-white text-[11px] font-black shadow-lg cursor-pointer" data-popup-hold>
            {toPersianDigits(all.length)} اعلان در انتظار است — نمایش بعدی
          </button>
        )}
        {popups.map((n) => (
          <div key={n.id} className="pointer-events-auto w-full" style={{ maxWidth: SIZE_PX[sizeOf(n)] }}>
            <Card
              n={n}
              onOpen={() => {
                if (queue) setHold(true);
                openNotification(n);
              }}
              onClose={() => dismissPopup(n.id)}
              waiting={queue ? all.length - 1 : undefined}
            />
          </div>
        ))}
      </div>
    </>,
    document.body
  );
};
