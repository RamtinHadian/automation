import { CODE_LOCK_CLASS } from '../../lib/warehouseCodes';
const DEAL_CODE_HINT = 'کد کالا فقط از انبار می‌آید؛ نام کالا را بنویسید و از فهرست انبار انتخاب کنید (یا دکمهٔ «از انبار» را بزنید).';
import { ProductTitleInput } from './ProductTitleInput';
import { CommissionView } from './CommissionView';
import { CustomerCalls } from './CustomerCalls';
import { CustomerTasks } from './CustomerTasks';
import { DealWorkflows } from './DealWorkflows';
import { matchesAll } from '../../lib/searchAll';
import { isCustomerRecord } from '../../lib/contactTypes';
import { placeCall } from '../../lib/callFrom';
import { AutoScrollText } from '../common/AutoScrollText';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  FileSpreadsheet,
  FileText, Receipt,
  Clock,
  LayoutGrid,
  Archive,
  ListChecks,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  PhoneCall,
  Smartphone,
  Plus,
  ShieldCheck,
  Headset,
  Search,
  Trash2,
  TrendingUp,
  Trophy,
  Users,
  X,
  BarChart3,
  Gift,
  Sparkles,
  BookUser,
  SlidersHorizontal, Link2, Landmark, Tags, Maximize2, Megaphone, Boxes, BellPlus, Store, BadgeDollarSign } from 'lucide-react';
import { askConfirm } from '../../lib/confirmDialog';
import { useAppContext } from '../../context/AppContext';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { FunnelModal } from './FunnelModal';
import { MarketingView } from './MarketingView';
import { InventoryView } from './InventoryView';
import { ProformaInvoiceTabs } from './ProformaInvoiceTabs';
import { openInvoicePdf } from '../../lib/invoice';
import { ProformaViewer } from './ProformaViewer';
import { SocialButton, SocialDialog, CustomerSocialIcons } from './SocialNetworks';
import { SendMessageDialog } from './MessageTemplates';
import { bySeq, dealGroup, LinkedChip, MoneyTag } from './DealLinks';
import { ParagraphNotes, noteEntries, canEditNote } from '../common/ParagraphNotes';
import { formatTaskDate, isOverdue, todayIso, formatDateTime } from '../../lib/taskDates';
import { ActivityType, CrmActivity, Customer, CustomerFile, CustomerStatus, Deal, DealStage, NoteEntry, SocialEntry, SupportSub, SupportTicket, User, Warranty } from '../../types';
import { Avatar, JalaliDateField } from '../tasks/TasksView';
import { WarehousePicker, WarehouseProduct } from './WarehousePicker';
import { FOLLOW_UP_RULES, followUpDates } from '../../lib/followUpRules';
import { ProformaModal } from './ProformaModal';
import { DealMoveDialog } from './DealMoveDialog';
import { KindFixModal } from './KindFixModal';
import { CallList, RecordingButton } from '../common/CallLog';
import { SmsModal } from './SmsModal';
import { BulkSms } from './BulkSms';
import { CustomerForm } from './CustomerForm';
import { ProformaSection } from './ProformaSection';
import { QuickProformaDialog } from './QuickProformaDialog';
import { StandaloneInvoiceDialog } from './StandaloneInvoiceDialog';
import { formatMoney, formatNumber, fromDisplay, unitName, unitShort } from '../../lib/money';
import { callerNameOnly, isMobileNumber, normPhone, normText } from '../../lib/customerImport';
import { remainingText, STATE_LABEL, warrantyState, codeText } from '../../lib/warranty';
import { subRemaining, subState, SUB_STATE, isOpenTicket } from '../../lib/support';
import { approvalProgress, approvalRequired, canApproveProforma, isAnyApprover } from '../../lib/proformaApproval';
import { CustomerReportModal } from './CustomerReportModal';
import { Modal, field, label, SOURCES } from './crmUi';
import { CustomerImportModal } from './CustomerImportModal';
import type { VoipCall, WhProduct } from '../../lib/api';
import { PersonPicker, staffItems, customerItems } from '../common/PersonPicker';
import { PhraseChips } from '../common/PhraseChips';
import { PhoneBook } from './PhoneBook';
import { CustomerPhoneStrip } from './CustomerPhoneStrip';
import { MoreSentinel } from '../common/MoreSentinel';
import { CrmReports } from './CrmReports';
import { ClubView } from './ClubView';
import { TodayView } from './TodayView';
import { TeamView } from './TeamView';
import { Rules, Targets, ruleViolation } from '../../lib/team';
import { MergeButton, MergeModal, TransferButton, TransferModal, ShareButton, ShareWithAgentModal } from './CrmAdminTools';
import { managedStaffIds } from '../../lib/unit';
import { CustomerFiles } from './CustomerFiles';
import { CalendarView } from './CalendarView';
import { LOST_REASONS } from '../../lib/lostReasons';
import { dealCloseTime } from '../../lib/dealTime';
import { dragStartCard, droppedCard, moveAllowed } from '../../lib/dragGuard';
import { QuoteForm } from './QuoteForm';
import { FinanceChip } from '../sepidar/CustomerFinance';
import { CustomerSummaryStrip } from './CustomerSummary';
import { buildCustomerIndex, matchesQuery, relevance } from '../../lib/customerSearch';
import { canSub, canSeeSalesTotals } from '../../lib/permissions';
import { SEPIDAR_FIELDS, sepidarValueText } from '../../lib/sepidarCustomerFields';

/** The category of a customer as shown on the cards: real person, legal person (company) or shop. */
const KIND_NAME: Record<string, { label: string; cls: string }> = {
  PERSON: { label: 'حقیقی', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
  COMPANY: { label: 'حقوقی', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  SHOP: { label: 'فروشگاه', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
};
const supplierChip = (c: { isSupplier?: boolean }) => (c.isSupplier ? <span className="inline-block text-[9.5px] font-black rounded-full px-1.5 py-px border bg-amber-50 text-amber-900 border-amber-300 mr-1" data-customer-supplier>تأمین‌کننده</span> : null);
const kindOf = (c: { kind?: string }) => KIND_NAME[c.kind || 'PERSON'] || KIND_NAME.PERSON;

const STATUS: Record<CustomerStatus, { label: string; cls: string }> = {
  LEAD: { label: 'مشتری بالقوه', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  ACTIVE: { label: 'مشتری فعال', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  INQUIRER: { label: 'پرسشگر', cls: 'bg-violet-50 text-violet-800 border-violet-300' },
  INACTIVE: { label: 'غیرفعال', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const STAGES: { id: DealStage; label: string; dot: string; head: string }[] = [
  { id: 'NEW', label: 'جدید', dot: 'bg-slate-400', head: 'text-slate-700' },
  { id: 'CONTACTED', label: 'تماس گرفته شد', dot: 'bg-sky-500', head: 'text-sky-700' },
  { id: 'PROPOSAL', label: 'پیشنهاد ارسال شد', dot: 'bg-violet-500', head: 'text-violet-700' },
  { id: 'NEGOTIATION', label: 'مذاکره', dot: 'bg-amber-500', head: 'text-amber-700' },
  { id: 'WON', label: 'فروش موفق', dot: 'bg-emerald-500', head: 'text-emerald-700' },
  { id: 'LOST', label: 'از دست رفت', dot: 'bg-rose-500', head: 'text-rose-700' },
];
/** What each column means, written in the column while it is empty. */
const STAGE_HINT: Record<DealStage, string> = {
  NEW: 'فرصت‌های تازه که هنوز با مشتری تماس نگرفته‌اید.',
  CONTACTED: 'با مشتری صحبت کرده‌اید و نیازش را شناخته‌اید.',
  PROPOSAL: 'قیمت یا پیش‌فاکتور برای مشتری فرستاده شده و منتظر پاسخش هستید.',
  NEGOTIATION: 'مشتری علاقه دارد و روی قیمت، شرایط یا زمان مذاکره می‌کنید.',
  WON: 'فروش بسته شد؛ مشتری خرید کرد.',
  LOST: 'مشتری خرید نکرد؛ دلیلش در فرصت ثبت شده است.',
};
const stageOf = (s: DealStage) => STAGES.find((x) => x.id === s) || STAGES[0];
const OPEN_STAGES: DealStage[] = ['NEW', 'CONTACTED', 'PROPOSAL', 'NEGOTIATION'];

const ACTIVITY: Record<ActivityType, { label: string; cls: string }> = {
  NOTE: { label: 'یادداشت', cls: 'bg-slate-100 text-slate-700' },
  CALL: { label: 'تماس', cls: 'bg-emerald-100 text-emerald-700' },
  MEETING: { label: 'جلسه', cls: 'bg-sky-100 text-sky-700' },
  FOLLOWUP: { label: 'پیگیری', cls: 'bg-violet-100 text-violet-700' },
  MISSING: { label: 'کالای ناموجود', cls: 'bg-rose-100 text-rose-700' },
  QUOTE: { label: 'قیمت داده شد', cls: 'bg-amber-100 text-amber-800' },
};


const uid = (p: string) => p + '-' + Math.random().toString(36).substring(2, 10);
const nowIso = () => new Date().toISOString();
const toman = formatMoney;
const parseNumber = (s: string) => {
  const latin = s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[^0-9]/g, '');
  return latin ? parseInt(latin, 10) : 0;
};
const timeText = (iso: string) => `${formatTaskDate(iso.slice(0, 10))} · ${toPersianDigits(new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }))}`;


export const CrmView: React.FC = () => {
  const { customers: allContacts, setCustomers, deals, setDeals, activities, setActivities, staffList, currentUser, showToast, settings, departments } = useAppContext();
  const customers = useMemo(() => allContacts.filter(isCustomerRecord), [allContacts]); // phone-book entries that are not customers stay out of the CRM lists
  const me = currentUser.id;
  const isAdmin = currentUser.role === 'SUPER_ADMIN';

  const [funnelOpen, setFunnelOpen] = useState(false);
  const [tab, setTab] = useState<'overview' | 'customers' | 'pipeline' | 'followups' | 'sms' | 'proformas' | 'reports' | 'club' | 'today' | 'board' | 'calendar' | 'marketing' | 'inventory' | 'proformalist' | 'invoices' | 'commission'>('customers');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | CustomerStatus>('ALL');
  const [mineOnly, setMineOnly] = useState(false);
  // how the customer list is ordered and drawn (remembered in this browser)
  type CustSort = 'activity' | 'newest' | 'oldest' | 'az' | 'za' | 'debt';
  type CustView = 'cards' | 'compact' | 'list';
  const readPref = <T extends string>(k: string, ok: T[], d: T): T => { try { const v = localStorage.getItem(k) as T | null; return v && ok.includes(v) ? v : d; } catch { return d; } };
  const [custSort, setCustSortState] = useState<CustSort>(() => readPref('crm_cust_sort', ['activity', 'newest', 'oldest', 'az', 'za', 'debt'], 'activity'));
  const [custView, setCustViewState] = useState<CustView>(() => readPref('crm_cust_view', ['cards', 'compact', 'list'], 'cards'));
  const setCustSort = (v: CustSort) => { setCustSortState(v); try { localStorage.setItem('crm_cust_sort', v); } catch { /* not kept */ } };
  const setCustView = (v: CustView) => { setCustViewState(v); try { localStorage.setItem('crm_cust_view', v); } catch { /* not kept */ } };
  // who owes money in Sepidar (only when Sepidar is connected and this person may see balances): the sort «بیشترین بدهی», the filter «فقط بدهکاران» and their total
  const [debtors, setDebtors] = useState<{ items: Record<string, number>; unit?: string } | null>(null);
  const [debtOnly, setDebtOnly] = useState(false);
  useEffect(() => {
    let alive = true;
    api.sepidarDebtors().then((r) => alive && setDebtors({ items: r.items || {}, unit: r.currencyTitle })).catch(() => alive && setDebtors(null));
    return () => { alive = false; };
  }, []);
  const [openCustomer, setOpenCustomer] = useState<string | null>(null);
  // a message was sent from Hoormand on a network of a customer: one more interaction on that network's counter
  useEffect(() => {
    const h = (e: Event) => {
      const { customerId, network } = (e as CustomEvent<{ customerId: string; network: string }>).detail || ({} as { customerId: string; network: string });
      if (!customerId || !network) return;
      setCustomers((prev) => prev.map((c) => (c.id !== customerId || c.hiddenContact ? c : {
        ...c,
        social: { ...(c.social || {}), [network]: { on: true, accounts: c.social?.[network]?.accounts || [], count: (c.social?.[network]?.count || 0) + 1 } },
        updatedAt: nowIso(),
      })));
    };
    window.addEventListener('hoormand-social-count', h);
    return () => window.removeEventListener('hoormand-social-count', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // a logo on a customer's card: the window for sending to that network
  const [socialSend, setSocialSend] = useState<{ customer: Customer; network: string } | null>(null);
  // a customer with several web addresses: which one to open
  const [websitePick, setWebsitePick] = useState<{ name: string; list: string[] } | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [importing, setImporting] = useState(false);
  const [kindFix, setKindFix] = useState(false);
  const [editingDeal, setEditingDeal] = useState<{ deal: Deal; isNew: boolean } | null>(null);
  const [voip, setVoip] = useState<{ enabled: boolean; connected: boolean; extension: string } | null>(null);
  // the proforma can be switched off in the console: then nothing opens its window (and the buttons are not drawn)
  const proformaOn = settings.proformaEnabled !== false;
  const [proformaFor, setProformaForRaw] = useState<Deal | null>(null);
  const setProformaFor = (d: Deal | null) => {
    if (d && !proformaOn) { showToast('پیش‌فاکتور در این سازمان غیرفعال است.'); return; }
    setProformaForRaw(d);
  };
  // an issued proforma opened from the list is seen as the invoice itself; the editing form opens from its «ویرایش» button
  const [viewProforma, setViewProforma] = useState<Deal | null>(null);
  const [quickProforma, setQuickProforma] = useState(false);
  const [standaloneInvoice, setStandaloneInvoice] = useState(false);
  // a customer made from inside another window (new opportunity / proforma) is handed back to it when saved
  const [customerCb, setCustomerCb] = useState<((c: Customer) => void) | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  // the stage bar at the bottom of the screen: shown once the column heads have scrolled out of sight, so a card can be dropped on a stage from anywhere
  const pipeGrid = useRef<HTMLDivElement>(null);
  // the column «از دست رفت» shows only the last three; the older ones sit in an archive window
  const LOST_SHOWN = 3;
  const [lostArchive, setLostArchive] = useState(false);
  const lostOrder = (list: Deal[]) => [...list].sort((a, b) => (b.closedAt || b.createdAt || '').localeCompare(a.closedAt || a.createdAt || ''));
  const lostShown = (list: Deal[]) => lostOrder(list).slice(0, LOST_SHOWN);
  const [stageBar, setStageBar] = useState(false);
  const [overStage, setOverStage] = useState<string | null>(null);
  // holding a card over a stage in the bar for a moment takes the page to that column, so the card can be put exactly where it belongs
  const hoverTimer = useRef<{ id: string; t: ReturnType<typeof setTimeout> } | null>(null);
  const stopHover = () => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current.t);
    hoverTimer.current = null;
  };
  const hoverStage = (id: string) => {
    setOverStage(id);
    if (hoverTimer.current?.id === id) return;
    stopHover();
    hoverTimer.current = { id, t: setTimeout(() => document.querySelector(`[data-stage-col="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 450) };
  };
  useEffect(() => {
    const check = () => {
      const g = pipeGrid.current;
      setStageBar(!!g && g.getBoundingClientRect().top < -20 && g.getBoundingClientRect().bottom > 120);
    };
    check();
    window.addEventListener('scroll', check, true);
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check, true);
      window.removeEventListener('resize', check);
    };
  }, [tab]);
  const [mobileStage, setMobileStage] = useState<DealStage>('NEW');
  const [followScope, setFollowScope] = useState<'mine' | 'all'>('mine');
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [phoneBook, setPhoneBook] = useState(false);
  // the lists of customers are drawn in pieces (60 at first, more as the end comes near): drawing all the customers at once made every visit to this menu slow
  const [custLimit, setCustLimit] = useState(60);
  // a unit manager looks after the customers of the people of the unit, so they get the team views for those people
  const unitIds = useMemo(() => managedStaffIds(departments, staffList, me), [departments, staffList, me]);
  const isUnitManager = departments.some((d) => d.managerId === me);
  const seesAllTeam = isAdmin || !!currentUser.canSignOfficialLetters || (!!currentUser.canSeeTeamCrm && !currentUser.isAgent && !(currentUser.crmTeamIds || []).length);
  const seesTeamUI = seesAllTeam || isUnitManager;
  const [targets, setTargets] = useState<Targets | null>(null);
  const [rules, setRules] = useState<Rules | null>(null);
  const loadTeamSettings = () => {
    api.crmTargets().then((r) => setTargets(r as Targets)).catch(() => {});
    api.crmRules().then((r) => setRules(r as Rules)).catch(() => {});
  };
  useEffect(loadTeamSettings, []);
  const [mergeFor, setMergeFor] = useState<Customer | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [phoneBookNew, setPhoneBookNew] = useState<string | null>(null);
  const [showAdv, setShowAdv] = useState(false);
  const [adv, setAdv] = useState({ province: '', city: '', source: '', tag: '', owner: '', kind: '', bought: '', quiet: '' });
  useEffect(() => {
    api.smsStatus().then((r) => setSmsEnabled(r.enabled && r.canSend)).catch(() => {});
  }, []);

  const userById = useMemo(() => new Map(staffList.map((u) => [u.id, u])), [staffList]);
  const customerById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const [dealQ, setDealQ] = useState('');
  // the order of the opportunities in every column: the oldest first (the newest at the bottom), or from today back to the older days
  const [dealSort, setDealSortState] = useState<'oldest' | 'newest'>(() => {
    try { return localStorage.getItem('crm_deal_sort') === 'newest' ? 'newest' : 'oldest'; } catch { return 'oldest'; }
  });
  const setDealSort = (v: 'oldest' | 'newest') => {
    setDealSortState(v);
    try { localStorage.setItem('crm_deal_sort', v); } catch { /* private window */ }
  };
  // a time range for the search of the opportunities: from / to day (included), by the day it was made or the day it last changed
  const [dealFrom, setDealFrom] = useState('');
  const [dealTo, setDealTo] = useState('');
  const [dealDateBy, setDealDateBy] = useState<'createdAt' | 'updatedAt'>('createdAt');
  const pipeDeals = useMemo(() => {
    const inRange = (d: Deal) => {
      if (!dealFrom && !dealTo) return true;
      const day = String(d[dealDateBy] || d.createdAt || '').slice(0, 10);
      return (!dealFrom || day >= dealFrom) && (!dealTo || day <= dealTo);
    };
    const ranged = dealFrom || dealTo ? deals.filter(inRange) : deals;
    return dealQ.trim() ? ranged.filter((d) => matchesAll(d, dealQ, customerById.get(d.customerId))) : ranged;
  }, [deals, dealQ, customerById, dealFrom, dealTo, dealDateBy]);

  useEffect(() => {
    api.voipStatus().then(setVoip).catch(() => {});
  }, []);

  // A notification about a customer / deal opens it.
  useEffect(() => {
    const openFromNotification = () => {
      try {
        const raw = sessionStorage.getItem('crm_open');
        if (!raw) return;
        sessionStorage.removeItem('crm_open');
        const { type, id, phone, name } = JSON.parse(raw) as { type: string; id: string; phone?: string; name?: string };
        if (type === 'phonebook') {
          setPhoneBookNew(null);
          setPhoneBook(true);
          return;
        }
        if (type === 'phonebookNew') {
          setPhoneBookNew(phone || '');
          setPhoneBook(true);
          return;
        }
        if (type === 'newCustomer') {
          setTab('customers');
          showAllCustomers();
          setEditingCustomer({ ...newCustomer(), phones: phone ? [normPhone(phone) || phone] : [], name: callerNameOnly(name, phone), source: 'تماس تلفنی' });
          return;
        }
        if (type === 'tab') setTab(id as typeof tab);
        if (type === 'customer') setOpenCustomer(id);
        if (type === 'deal') {
          const d = deals.find((x) => x.id === id);
          if (d) setEditingDeal({ deal: d, isNew: false });
        }
      } catch {
        /* ignore */
      }
    };
    openFromNotification();
    window.addEventListener('open-crm-item', openFromNotification);
    return () => window.removeEventListener('open-crm-item', openFromNotification);
  }, [deals]);

  // ---------- derived data ----------
  const lastActivity = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of activities) if (!m.has(a.customerId) || a.createdAt > m.get(a.customerId)!) m.set(a.customerId, a.createdAt);
    return m;
  }, [activities]);
  const openValueOf = (cid: string) => deals.filter((d) => d.customerId === cid && OPEN_STAGES.includes(d.stage)).reduce((s, d) => s + d.amount, 0);

  // one searchable line per customer: every field it is stored with, its opportunities, notes, quotes… (digits and letters unified)
  const searchIndex = useMemo(() => buildCustomerIndex(customers, deals, activities), [customers, deals, activities]);
  // how many purchases (won deals) every customer made: shown on active customers in a colour of its own
  const buyCount = useMemo(() => { const m = new Map<string, number>(); for (const d of deals) if (d.stage === 'WON') m.set(d.customerId, (m.get(d.customerId) || 0) + 1); return m; }, [deals]);
  const buysChip = (c: Customer) => (c.status === 'ACTIVE' && (buyCount.get(c.id) || 0) > 0 ? <span className="shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full bg-gradient-to-l from-fuchsia-600 to-violet-600 text-white shadow-sm" title="تعداد خریدهای این مشتری" data-buy-count>{toPersianDigits(buyCount.get(c.id) || 0)} خرید</span> : null);
  const boughtIds = useMemo(() => new Set(deals.filter((d) => d.stage === 'WON').map((d) => d.customerId)), [deals]);
  const filteredCustomers = useMemo(() => {
    const quietLimit = adv.quiet ? Date.now() - Number(adv.quiet) * 86400000 : 0;
    const rank = new Map<string, number>(); // with a search text, the best answers (the owner's name first) come before the chosen order
    if (search.trim()) for (const c of customers) rank.set(c.id, relevance(c, searchIndex.get(c.id), search));
    return customers
      .filter((c) => (statusFilter === 'ALL' ? true : c.status === statusFilter))
      .filter((c) => (mineOnly ? c.ownerId === me : true))
      .filter((c) => matchesQuery(searchIndex.get(c.id), search))
      .filter((c) => (!adv.province || c.province === adv.province) && (!adv.city || c.city === adv.city) && (!adv.source || c.source === adv.source) && (!adv.tag || c.tags.includes(adv.tag)) && (!adv.owner || c.ownerId === adv.owner) && (!adv.kind || (adv.kind === 'SUPPLIER' ? !!c.isSupplier : (c.kind || 'PERSON') === adv.kind)))
      .filter((c) => (adv.bought === 'yes' ? boughtIds.has(c.id) : adv.bought === 'no' ? !boughtIds.has(c.id) : true))
      .filter((c) => !quietLimit || new Date(lastActivity.get(c.id) || c.updatedAt).getTime() < quietLimit)
      .filter((c) => !debtOnly || (debtors?.items[c.id] || 0) > 0)
      .sort((a, b) =>
        (rank.get(b.id) || 0) - (rank.get(a.id) || 0) ||
        (custSort === 'debt' && debtors ? (debtors.items[b.id] || 0) - (debtors.items[a.id] || 0) || (lastActivity.get(b.id) || b.updatedAt).localeCompare(lastActivity.get(a.id) || a.updatedAt)
        : custSort === 'newest' ? (b.createdAt || '').localeCompare(a.createdAt || '')
        : custSort === 'oldest' ? (a.createdAt || '').localeCompare(b.createdAt || '')
        : custSort === 'az' ? (a.name || '').localeCompare(b.name || '', 'fa')
        : custSort === 'za' ? (b.name || '').localeCompare(a.name || '', 'fa')
        : (lastActivity.get(b.id) || b.updatedAt).localeCompare(lastActivity.get(a.id) || a.updatedAt)));
  }, [customers, statusFilter, mineOnly, search, me, lastActivity, searchIndex, adv, boughtIds, custSort, debtors, debtOnly]);
  // the sum of what the customers of the list owe (shown only to those who may see the money totals)
  const debtTotal = useMemo(() => (debtors ? filteredCustomers.reduce((a, c) => a + (debtors.items[c.id] || 0), 0) : 0), [filteredCustomers, debtors]);
  const debtCount = useMemo(() => (debtors ? filteredCustomers.filter((c) => (debtors.items[c.id] || 0) > 0).length : 0), [filteredCustomers, debtors]);
  // every filter of the list is lifted: a customer that was just made (here, or from the phone book / a call) must be seen in the list, not hidden behind the
  // search text, the status, «فقط مشتریان من» or the advanced filters that were left on
  const showAllCustomers = () => {
    setSearch('');
    setStatusFilter('ALL');
    setMineOnly(false);
    setAdv({ province: '', city: '', source: '', tag: '', owner: '', kind: '', bought: '', quiet: '' });
  };
  // the import window hands its work over here (the whole of it at the end, or the ticked ones of one box at a time)
  const importApply = (list: Customer[], addrUpdates: { id: string; address: string; city?: string }[] = [], nameUpdates: { id: string; name: string; firstName?: string; lastName?: string }[] = [], fieldUpdates: { id: string; patch: Partial<Customer> }[] = [], numberAdds: { id: string; phones: string[] }[] = []) => {
            const nums = new Map(numberAdds.map((u) => [u.id, u.phones]));
            const upd = new Map(addrUpdates.map((u) => [u.id, u]));
            const fields = new Map(fieldUpdates.map((u) => [u.id, u.patch]));
            const names = new Map(nameUpdates.map((u) => [u.id, u]));
            setCustomers((prev) => [...list, ...prev.map((c) => {
              let n = c;
              if (upd.has(c.id)) n = { ...n, address: upd.get(c.id)!.address, city: c.city || upd.get(c.id)!.city, updatedAt: new Date().toISOString() };
              if (fields.has(c.id)) n = { ...n, ...fields.get(c.id)!, updatedAt: new Date().toISOString() };
              if (nums.has(c.id)) n = { ...n, phones: [...new Set([...(n.phones || []), ...nums.get(c.id)!])], updatedAt: new Date().toISOString() };
              const nm = names.get(c.id);
              if (nm) n = { ...n, name: nm.name, firstName: nm.firstName || n.firstName, lastName: nm.lastName || n.lastName, updatedAt: new Date().toISOString() };
              return n;
            })]);
            showToast(`${toPersianDigits(list.length)} مشتری اضافه شد${addrUpdates.length ? ` و نشانی ${toPersianDigits(addrUpdates.length)} مشتری طبق فایل به‌روز شد` : ''}${nameUpdates.length ? ` و نام ${toPersianDigits(nameUpdates.length)} مشتری عوض شد` : ''}${fieldUpdates.length ? ` و اطلاعات ${toPersianDigits(fieldUpdates.length)} مشتری تکمیل شد` : ''}${numberAdds.length ? ` و شمارهٔ ${toPersianDigits(numberAdds.length)} نفر به همنام‌شان اضافه شد` : ''}.`);
  };
  const advCount = Object.values(adv).filter(Boolean).length;
  const facets = useMemo(() => {
    const uniq = (f: (c: Customer) => string | undefined) => [...new Set(customers.map(f).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'fa'));
    return { provinces: uniq((c) => c.province), cities: uniq((c) => (!adv.province || c.province === adv.province ? c.city : undefined)), sources: uniq((c) => c.source), tags: [...new Set(customers.flatMap((c) => c.tags))].sort((a, b) => a.localeCompare(b, 'fa')) };
  }, [customers, adv.province]);

  // Marketing: who brought how many customers and how much sale (won deals) came from them.
  const referrerStats = useMemo(() => {
    const wonByCustomer = new Map<string, number>();
    for (const d of deals) if (d.stage === 'WON') wonByCustomer.set(d.customerId, (wonByCustomer.get(d.customerId) || 0) + d.amount);
    const map = new Map<string, { key: string; name: string; kind: string; count: number; won: number }>();
    for (const c of customers) {
      const r = c.referrer;
      if (!r || !r.name.trim()) continue;
      const key = r.id ? `${r.kind}:${r.id}` : `${r.kind}:${r.name.trim()}`;
      const row = map.get(key) || { key, name: r.name.trim(), kind: r.kind, count: 0, won: 0 };
      row.count += 1;
      row.won += wonByCustomer.get(c.id) || 0;
      map.set(key, row);
    }
    return [...map.values()].sort((a, b) => b.won - a.won || b.count - a.count);
  }, [customers, deals]);

  const openFollowups = useMemo(() => activities.filter((a) => a.type === 'FOLLOWUP' && !a.done), [activities]);
  const overdueFollowups = openFollowups.filter((a) => a.dueDate && a.dueDate < todayIso());
  const todayFollowups = openFollowups.filter((a) => a.dueDate === todayIso());

  const month = new Date().toISOString().slice(0, 7);
  const stats = useMemo(
    () => ({
      customers: customers.length,
      openDeals: deals.filter((d) => OPEN_STAGES.includes(d.stage)),
      openValue: deals.filter((d) => OPEN_STAGES.includes(d.stage)).reduce((s, d) => s + d.amount, 0),
      wonMonth: deals.filter((d) => d.stage === 'WON' && (d.closedAt || '').startsWith(month)),
    }),
    [customers, deals, month]
  );

  // ---------- actions ----------
  const saveCustomer = (c: Customer) => {
    const next = { ...c, name: c.name.trim(), updatedAt: nowIso() };
    setCustomers((prev) => (prev.some((x) => x.id === next.id) ? prev.map((x) => (x.id === next.id ? next : x)) : [next, ...prev]));
    // keep the customer's name on its deals in sync
    setDeals((prev) => prev.map((d) => (d.customerId === next.id && d.customerName !== next.name ? { ...d, customerName: next.name } : d)));
  };
  const removeCustomer = async (c: Customer) => {
    if (!(await askConfirm(`«${c.name}» با همهٔ فرصت‌ها و سابقه‌اش حذف شود؟ این کار قابل بازگشت نیست.`, { title: 'حذف مشتری و تمام سابقه‌اش؟', confirmText: 'بله، مشتری حذف شود' }))) return;
    setCustomers((prev) => prev.filter((x) => x.id !== c.id));
    setDeals((prev) => prev.filter((x) => x.customerId !== c.id));
    setActivities((prev) => prev.filter((x) => x.customerId !== c.id));
    setOpenCustomer(null);
    setEditingCustomer(null);
    showToast('مشتری حذف شد.');
  };
  const saveDeal = (d: Deal) => {
    const customer = customerById.get(d.customerId);
    const next = { ...d, title: d.title.trim(), customerName: customer?.name || d.customerName, updatedAt: nowIso() };
    const before = deals.find((x) => x.id === next.id);
    const blocked = ruleViolation(rules, isAdmin, before?.stage, next.stage, next.amount, next.proformaNumber);
    if (blocked) {
      showToast(blocked);
      return;
    }
    setDeals((prev) => (prev.some((x) => x.id === next.id) ? prev.map((x) => (x.id === next.id ? next : x)) : [next, ...prev]));
    if (before && before.stage !== next.stage) {
      addActivity(next.customerId, 'NOTE', `مرحلهٔ فرصت «${next.title}» از «${stageOf(before.stage).label}» به «${stageOf(next.stage).label}» تغییر کرد.${next.stage === 'LOST' && next.lostReason ? ` دلیل: ${next.lostReason}.` : ''}`, { dealId: next.id });
    }
  };
  // the lines of an opportunity as the lines of a proforma: its own lines, or one line from its title, quantity and price of one
  const dealLinesOf = (x: Deal) =>
    [{ title: x.title, qty: x.quantity && x.quantity > 0 ? x.quantity : 1, unitPrice: x.unitPrice ?? (x.amount || 0) / (x.quantity && x.quantity > 0 ? x.quantity : 1), code: x.productCode }];
  const [moveAsk, setMoveAsk] = useState<{ id: string; stage: DealStage } | null>(null);
  const doGroupMove = async (ids: string[], stage: DealStage, merge: boolean) => {
    const picked = ids.map((i) => deals.find((x) => x.id === i)).filter((x): x is Deal => !!x);
    if (!picked.length) return;
    if (merge && stage === 'PROPOSAL' && picked.length >= 2) {
      const main = picked[0];
      const others = picked.slice(1);
      // exactly one line for each ticked opportunity, nothing else
      const lines = picked.flatMap(dealLinesOf);
      const total = main.amount; // the main opportunity keeps its own amount; the proforma carries the lines of all the ticked ones
      const blocked = ruleViolation(rules, isAdmin, main.stage, stage, total, main.proformaNumber);
      if (blocked) { showToast(blocked); return; }
      if (!(await askConfirm(`${toPersianDigits(picked.length)} فرصت «${picked.map((x) => x.title).join('»، «')}» همگی در یک پیش‌فاکتور (روی فرصت «${main.title}») می‌آیند و به «پیشنهاد ارسال شد» می‌روند. هیچ فرصتی پاک نمی‌شود: بقیه در همان ستون می‌مانند با نشان «در پیش‌فاکتور …» و مبلغشان فقط یک بار، در فرصت «${main.title}»، حساب می‌شود. ادامه می‌دهید؟`, { tone: 'info', title: 'یک پیش‌فاکتور برای چند فرصت', confirmText: 'بله، ادامه' }))) return;
      const stillLinked = deals.some((x) => x.groupId && x.groupId === main.groupId && !picked.some((q) => q.id === x.id));
      const merged: Deal = { ...main, stage, items: lines, amount: total, groupId: stillLinked ? main.groupId : undefined, groupSeq: stillLinked ? main.groupSeq : undefined, updatedAt: nowIso() };
      // the others stay (nothing is deleted): they go to the same column, point to the main one and their amount is counted only there
      others.forEach((o) => saveDeal({ ...o, stage, mergedInto: main.id, mergedAmount: o.mergedAmount ?? o.amount, amount: 0 }));
      saveDeal({ ...merged, mergedInto: undefined, mergedAmount: undefined });
      addActivity(main.customerId, 'NOTE', `فرصت‌های «${picked.map((x) => x.title).join('»، «')}» در یک پیش‌فاکتور (روی فرصت «${main.title}») آمدند.`);
      setProformaFor(merged);
      return;
    }
    picked.forEach((x) => saveDeal({ ...x, stage }));
    if (stage === 'PROPOSAL' && picked.length === 1 && !picked[0].proformaNumber) setProformaFor({ ...picked[0], stage });
    if (picked.length > 1) showToast(`${toPersianDigits(picked.length)} فرصت به «${stageOf(stage).label}» رفت.`);
  };
  const moveDeal = (id: string, stage: DealStage) => {
    const d = deals.find((x) => x.id === id);
    // a linked opportunity never moves alone without asking: the person is told they are all the customer's opportunities and ticks the ones that go (a lost one still asks its reason below)
    if (d && d.stage !== stage && stage !== 'LOST' && dealGroup(deals, d)) {
      setMoveAsk({ id, stage });
      return;
    }
    if (d && d.stage !== stage) {
      // a lost opportunity must say why: the edit window opens with the stage already set and asks for the reason
      if (stage === 'LOST') return setEditingDeal({ deal: { ...d, stage }, isNew: false });
      saveDeal({ ...d, stage });
      if (stage === 'PROPOSAL' && !d.proformaNumber) setProformaFor({ ...d, stage });
    }
  };
  const removeDeal = async (d: Deal) => {
    if (!(await askConfirm(`فرصت «${d.title}» حذف شود؟`))) return;
    setDeals((prev) => prev.filter((x) => x.id !== d.id));
    setEditingDeal(null);
  };
  const addActivity = (customerId: string, type: ActivityType, text: string, extra: Partial<CrmActivity> = {}) => {
    const a: CrmActivity = {
      id: uid('ac'),
      customerId,
      type,
      text,
      ownerId: me,
      ownerName: currentUser.fullName,
      authorId: me,
      authorName: currentUser.fullName,
      createdAt: nowIso(),
      ...extra,
    };
    setActivities((prev) => [a, ...prev]);
  };
  const toggleDone = (a: CrmActivity) =>
    setActivities((prev) => prev.map((x) => (x.id === a.id ? { ...x, done: !x.done, doneAt: !x.done ? nowIso() : undefined } : x)));

  const call = async (number: string, name: string) => {
    try {
      if (!(await placeCall(currentUser, number))) return;
      showToast(`تلفن داخلی شما زنگ می‌خورد؛ با برداشتن گوشی با ${name} وصل می‌شوید.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'تماس برقرار نشد.');
    }
  };
  // a customer shown to a representative without numbers: the company's phone calls his mobile and connects him to the customer
  const callHidden = async (c: Customer) => {
    try {
      await api.voipCallCustomer(c.id);
      showToast(`تلفن شرکت موبایل شما را زنگ می‌زند؛ با پاسخ دادن به ${c.name} وصل می‌شوید.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'تماس برقرار نشد.');
    }
  };
  const canCall = !!voip?.enabled && !!voip.extension;
  const canDelete = (ownerId: string) => isAdmin || ownerId === me;

  const startCustomerFor = (cb: (c: Customer) => void) => {
    setCustomerCb(() => cb);
    setEditingCustomer(newCustomer());
  };
  const newCustomer = (): Customer => ({
    id: uid('cu'), name: '', company: '', phones: [], email: '', address: '', status: 'LEAD', source: '', tags: [],
    ownerId: me, ownerName: currentUser.fullName, notes: '', createdAt: nowIso(), updatedAt: nowIso(),
  });
  // A deal made from a customer's card right after another one of his (by the same person, within half an hour) is linked to it
  const pendingLink = useRef<Record<string, string>>({});
  const newLinkedDeal = (customerId: string): Deal => {
    const nd = newDeal(customerId);
    const prev = deals.filter((x) => x.customerId === customerId && x.createdById === me && Date.now() - new Date(x.createdAt).getTime() < 30 * 60000).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0];
    if (!prev) return nd;
    const gid = prev.groupId || uid('gr');
    const seq = Math.max(prev.groupSeq ?? 1, ...deals.filter((x) => x.groupId === gid).map((x) => x.groupSeq ?? 1)) + 1;
    pendingLink.current[nd.id] = prev.id;
    return { ...nd, groupId: gid, groupSeq: seq };
  };
  const newDeal = (customerId = ''): Deal => ({
    id: uid('dl'), title: '', customerId, customerName: customerById.get(customerId)?.name || '', amount: 0, stage: 'NEW',
    ownerId: me, ownerName: currentUser.fullName, createdById: me, createdByName: currentUser.fullName, expectedClose: undefined, notes: '', createdAt: nowIso(), updatedAt: nowIso(),
  });

  const mine = (d: Deal) => canApproveProforma(currentUser, settings, d.proformaIssuerId, d);
  const pendingProformas = deals.filter((d) => d.proformaApproval?.status === 'PENDING' && mine(d));
  const baseTabs = [
    ['today', 'امروز من', Sparkles],
    ['overview', 'خلاصه', TrendingUp],
    ['customers', 'مشتریان', Users],
    ['pipeline', 'فرصت‌های فروش', LayoutGrid],
    ...(proformaOn ? ([['proformalist', 'پیش‌فاکتورها', FileText]] as const) : []),
    ['invoices', 'فاکتورها', Receipt],
    ['followups', 'پیگیری‌ها', ListChecks],
    ['reports', 'گزارش‌ها', BarChart3],
    ['commission', 'پورسانت', BadgeDollarSign],
    ['marketing', 'بازاریابی', Megaphone],
    ['inventory', 'موجودی', Boxes],
    ['club', 'باشگاه مشتریان', Gift],
    ['calendar', 'تقویم', CalendarDays],
    ['board', 'تیم', Trophy],
  ] as const;
  const smsTab = ['sms', 'پیامک گروهی', MessageSquare] as const;
  // the CEO also has «پیش‌فاکتورهای ارسالی»: what waits for the signature and what was signed
  const withSms = smsEnabled ? ([...baseTabs, smsTab] as const) : baseTabs;
  const allTabs = isAnyApprover(currentUser, settings) ? ([...withSms, ['proformas', 'پیش‌فاکتورهای ارسالی', FileText]] as const) : withSms;
  // the sub-menus the administrator switched off for this person are not drawn (sms and proformas have their own rights)
  const tabs = allTabs.filter(([id]) => (id === 'board' ? seesTeamUI && canSeeSalesTotals(currentUser) : true) && (id !== 'commission' || isAdmin || !!currentUser.canSignOfficialLetters) && (id === 'sms' || id === 'proformas' || canSub(currentUser, 'crm.' + id)));
  useEffect(() => {
    if (!tabs.some(([id]) => id === tab) && tabs[0]) setTab(tabs[0][0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.hiddenSub]);

  // the short line of the «لیست» view: name, number, owner, status and the day he was registered
  const customerRow = (c: Customer) => {
    const st = STATUS[c.status];
    return (
      <div key={c.id} onClick={() => setOpenCustomer(c.id)} className="flex items-center gap-3 bg-white border border-[#EBDBCE] rounded-xl px-3 py-2 hover:bg-[#FAF5F1] cursor-pointer text-right" data-customer-row>
        <div className="flex-1 min-w-0">
          <div className="font-black text-[12.5px] text-[#3A241F] leading-snug [overflow-wrap:anywhere] line-clamp-2" title={c.name}>{c.name}</div>
          {c.company && c.company !== c.name && <AutoScrollText className="text-[10.5px] text-[#8C6F66]" text={c.company} />}
          {c.kind === 'SHOP' && (c.firstName || c.lastName) && <div className="text-[11px] font-black text-[#3A241F] truncate" data-shop-owner>مالک: {`${c.firstName || ''} ${c.lastName || ''}`.trim()}</div>}
          {c.kind === 'SHOP' && c.shopType && <div className="text-[10.5px] text-[#8C6F66] truncate" data-shop-type>{c.shopType}</div>}
        </div>
        <div className="shrink-0 flex items-center gap-1 sm:w-56 sm:flex-nowrap" data-customer-row-chips><span className={`shrink-0 text-[10px] font-black rounded-full px-2 py-0.5 border ${kindOf(c).cls}`} data-customer-kind>{kindOf(c).label}</span>{supplierChip(c)}{buysChip(c)}<span className="hidden lg:inline-flex shrink-0"><FinanceChip customerId={c.id} small /></span></div>
        <div className="hidden sm:block w-32 text-[11px] font-bold text-[#3A241F]" dir="ltr">{toPersianDigits(c.phones?.[0] || '')}</div>
        <AutoScrollText className="hidden md:block w-28 text-[11px] text-[#8C6F66]" text={c.ownerName || ''} />
        <div className="hidden md:block w-40 text-[10.5px] text-[#8C6F66]" title="زمان ثبت مشتری">{c.createdAt ? formatDateTime(c.createdAt) : ''}</div>
        <span className="shrink-0 w-24 flex justify-end"><span className={`text-[10px] font-black rounded-full px-2 py-0.5 border whitespace-nowrap ${st.cls || 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>{st.label}</span></span>
      </div>
    );
  };

  const customerCard = (c: Customer) => {
    const st = STATUS[c.status];
    const open = openValueOf(c.id);
    const last = lastActivity.get(c.id);
    return (
      <div key={c.id} onClick={() => setOpenCustomer(c.id)} className="bg-white border border-[#EBDBCE] rounded-2xl p-3.5 grid row-span-9 [grid-template-rows:subgrid] gap-y-1.5 hover:shadow-md transition-all cursor-pointer text-right" data-customer-card>
        <div className="contents">
          <div className="contents">
            <div className="flex items-start justify-between gap-2 min-w-0">
              <div className="font-black text-[13px] text-[#3A241F] leading-snug [overflow-wrap:anywhere] min-w-0" title={c.name}>{c.name}</div>
              <span className="shrink-0 flex items-center gap-1"><span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${st.cls}`}>{st.label}</span>{buysChip(c)}</span>
            </div>
            <div className="flex flex-wrap content-start items-center gap-1 min-h-[22px]" data-customer-chips>
              <span className={`inline-block shrink-0 text-[9.5px] font-black rounded-full px-1.5 py-px border ${kindOf(c).cls}`} data-customer-kind>{kindOf(c).label}</span>{supplierChip(c)}
            </div>
            <div className="flex items-center" data-customer-finance><FinanceChip customerId={c.id} small /></div>
            {/* one line: the company, or for a shop its type and owner */}
            <div className="text-[11px] font-bold text-[#5A3D35] flex items-start gap-1 min-w-0 leading-[17px]" data-customer-company title={[c.company, c.shopType, c.kind === 'SHOP' ? `${c.firstName || ''} ${c.lastName || ''}`.trim() : ''].filter(Boolean).join(' · ')}>
              {(c.company && c.company !== c.name) || c.kind === 'SHOP' ? (
                <>
                  {c.kind === 'SHOP' ? <Store className="w-3 h-3 shrink-0 mt-[3px]" /> : <Building2 className="w-3 h-3 shrink-0 mt-[3px]" />}
                  <span className="[overflow-wrap:anywhere]">{[c.company && c.company !== c.name ? c.company : '', c.kind === 'SHOP' ? c.shopType : '', c.kind === 'SHOP' && (c.firstName || c.lastName) ? `مالک: ${`${c.firstName || ''} ${c.lastName || ''}`.trim()}` : ''].filter(Boolean).join(' · ')}</span>
                </>
              ) : null}
            </div>
            {(c.kind === 'COMPANY' || c.kind === 'SHOP' || !!c.company) && c.repName && !c.hiddenContact && (
              <div className="flex items-center gap-2 rounded-xl bg-gradient-to-l from-indigo-50 to-white border border-indigo-100 px-2 py-1.5 min-w-0" data-customer-rep>
                <span className="min-w-0 leading-tight">
                  <AutoScrollText className="text-[9px] font-bold text-indigo-500" text={`نماینده${c.repPosition ? ` · ${c.repPosition}` : ''}${(c.reps?.length || 0) > 0 ? ` · +${toPersianDigits(c.reps!.length)} نفر دیگر` : ''}`} />
                  <AutoScrollText className="text-[11.5px] font-black text-[#3A241F]" text={c.repName || ''} />
                </span>
              </div>
            )}
            {!((c.kind === 'COMPANY' || c.kind === 'SHOP' || !!c.company) && c.repName && !c.hiddenContact) && <div aria-hidden />}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-[#8C6F66] min-h-[28px]" data-customer-phone>
          <span className="truncate" dir="ltr">
            {c.hiddenContact ? 'شماره مخفی' : c.phones[0] ? toPersianDigits(c.phones[0]) : '—'}
          </span>
          {c.hiddenContact && canSub(currentUser, 'crm.agentCall') && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void callHidden(c);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 cursor-pointer"
              title="تماس: تلفن شرکت موبایل شما را زنگ می‌زند و به مشتری وصل می‌کند"
              data-hidden-call
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span className="max-sm:sr-only">تماس</span>
            </button>
          )}
          {c.phones[0] && canCall && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void call(c.phones[0], c.name);
              }}
              className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-50 cursor-pointer"
              title="تماس با یک کلیک"
            >
              <PhoneCall className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-start justify-between gap-2 text-[10px] font-bold text-[#8C6F66] leading-4" data-customer-owner>
          <span className="flex items-center gap-1.5 [overflow-wrap:anywhere]">
            {userById.get(c.ownerId)?.fullName || c.ownerName}
          </span>
          <span className="text-left shrink-0 max-w-[55%]">{open > 0 ? `${toman(open)} ${unitName()} در جریان` : last ? `آخرین تعامل: ${formatTaskDate(last.slice(0, 10))}` : ''}</span>
        </div>
        <div className="h-4 text-[10px] font-medium text-[#8C6F66]/80" data-customer-since>{c.createdAt ? `مشتری از ${formatDateTime(c.createdAt)}` : ''}</div>
        <div data-customer-icons>
        {!c.hiddenContact && <CustomerSocialIcons customer={c} onPick={(net) => {
          if (net === 'website') {
            const list = c.social?.website?.accounts || [];
            if (list.length > 1) setWebsitePick({ name: c.name, list }); // several addresses: ask which one
            else if (list[0]) window.open(/^https?:/i.test(list[0]) ? list[0] : `https://${list[0]}`, '_blank', 'noopener,noreferrer');
            return;
          }
          setSocialSend({ customer: c, network: net });
        }} />}
        </div>
      </div>
    );
  };

  const dealCard = (d: Deal) => {
    const overdue = !!d.expectedClose && OPEN_STAGES.includes(d.stage) && d.expectedClose < todayIso();
    const grp = dealGroup(deals, d);
    return (
      <div
        key={d.id}
        draggable
        onDragStart={(e) => {
          dragStartCard(e, d.id);
          setDragId(d.id);
        }}
        onDragEnd={() => setDragId(null)}
        onClick={() => setEditingDeal({ deal: d, isNew: false })}
        style={grp ? { borderRightWidth: 5, borderRightColor: grp.color.bar } : undefined}
        className={`bg-white rounded-2xl border p-3.5 space-y-2 text-right shadow-2xs hover:shadow-md transition-all cursor-pointer min-w-0 overflow-hidden ${dragId === d.id ? 'opacity-40' : ''} ${overdue ? 'border-rose-300' : 'border-[#EBDBCE]'}`}
      >
        {grp && <LinkedChip group={grp} />}
        {d.mergedInto && (
          <div className="text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1 max-w-full leading-5 break-words" title="کالاهای این فرصت در پیش‌فاکتور فرصت دیگری آمده و مبلغش فقط آن‌جا حساب می‌شود" data-deal-merged>
            در پیش‌فاکتور «{deals.find((x) => x.id === d.mergedInto)?.title || 'فرصت دیگر'}»{d.mergedAmount ? ` · ${toman(d.mergedAmount)} ${unitName()}` : ''}
          </div>
        )}
        {customers.find((x) => x.id === d.customerId)?.status === 'INQUIRER' && <div className="text-[10px] font-black rounded-full px-2 py-0.5 border bg-sky-50 text-sky-800 border-sky-300 w-fit" title="وضعیت این مشتری «پرسشگر» است" data-deal-price-only>پرسشگر</div>}
        <div className="deal-title" title={d.title}>{d.title}</div>
        {d.productCode && <div className="text-[10px] font-black text-violet-700 bg-violet-50 border border-violet-100 rounded-full px-2 py-0.5 w-fit" dir="ltr">{toPersianDigits(d.productCode)}</div>}
        {d.stage === 'WON' && (d.receipts?.length || 0) > 0 && <div className="text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-full px-2 py-0.5 w-fit" data-deal-receipt-chip>فیش واریزی · {toPersianDigits(d.receipts!.length)}</div>}
        {approvalRequired(settings, d.proformaIssuerId) && d.proformaApproval && (
          <div
            className={`text-[10px] font-black rounded-lg px-2 py-1 max-w-full leading-4 break-words border ${
              d.proformaApproval.status === 'APPROVED'
                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                : d.proformaApproval.status === 'REJECTED'
                  ? 'text-rose-700 bg-rose-50 border-rose-200'
                  : 'text-amber-800 bg-amber-50 border-amber-200'
            }`}
          >
            پیش‌فاکتور: {d.proformaApproval.status === 'APPROVED' ? 'تأیید شده توسط مدیرعامل' : d.proformaApproval.status === 'REJECTED' ? 'رد شده توسط مدیرعامل' : (approvalProgress(d, (id) => userById.get(id)?.fullName || 'تأییدکننده') || 'منتظر تایید مدیرعامل')}
          </div>
        )}
        <div className="text-[11px] text-[#8C6F66] flex items-start gap-1 min-w-0">
          <Building2 className="w-3 h-3 mt-1.5 shrink-0" />
          <span className="deal-sub">{d.customerName}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="font-black text-xs text-violet-700">{toman(d.amount)} {unitName()}</span>
        </div>
        {/* the full name(s) of who is on this opportunity, under the price */}
        {(() => {
          const names = [userById.get(d.ownerId)?.fullName || d.ownerName, ...(d.coOwnerIds || []).map((id, i) => userById.get(id)?.fullName || d.coOwnerNames?.[i] || '')].filter(Boolean);
          return names.length > 0 ? (
            <div className="text-[11px] font-bold text-[#503730] leading-5 break-words" title="مسئول پیگیری">
              <span className="text-[#8C6F66] font-medium">مسئول: </span>
              {names.join('، ')}
            </div>
          ) : null;
        })()}
        {/* who created this opportunity (the full name, written by the server when it was created) */}
        <div className="text-[11px] font-bold text-[#503730] leading-5 break-words" title={d.createdByGuess ? 'سازندهٔ این فرصت دقیق ثبت نشده بود؛ از روی مسئول فرصت پر شده است' : 'ایجادکنندهٔ این فرصت'}>
          <span className="text-[#8C6F66] font-medium">ایجاد شده توسط: </span>
          {userById.get(d.createdById || '')?.fullName || d.createdByName || d.ownerName || <span className="text-[#8C6F66] font-medium">نامشخص</span>}
        </div>
        {d.stage === 'LOST' && d.lostReason && (
          <div className="text-[10px] font-black text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-2 py-1 max-w-full leading-4 break-words" title={d.lostNote || ''}>دلیل: {d.lostReason}</div>
        )}
        {d.createdAt && (
          <div className="text-[10px] font-medium text-[#8C6F66] leading-5" title="تاریخ و ساعت ایجاد">
            ایجاد: {timeText(d.createdAt)}
          </div>
        )}
        {d.expectedClose && (
          <div className={`text-[10px] font-bold flex items-center gap-1 ${overdue ? 'text-rose-600' : 'text-[#8C6F66]'}`}>
            <CalendarDays className="w-3 h-3" />
            پیش‌بینی بستن: {formatTaskDate(d.expectedClose)} – {toPersianDigits(dealCloseTime(d))}
            {overdue && ' (گذشته)'}
          </div>
        )}
      </div>
    );
  };

  const followRow = (a: CrmActivity) => {
    const c = customerById.get(a.customerId);
    const late = !!a.dueDate && a.dueDate < todayIso();
    return (
      <div key={a.id} className="flex items-center gap-3 bg-white border border-[#EBDBCE] rounded-2xl px-3.5 py-2.5">
        <button type="button" onClick={() => toggleDone(a)} title="انجام شد" className="shrink-0 cursor-pointer text-[#8C6F66] hover:text-emerald-600">
          <CheckCircle2 className="w-5 h-5" />
        </button>
        <button type="button" onClick={() => c && setOpenCustomer(c.id)} className="flex-1 min-w-0 text-right cursor-pointer">
          <div className="text-xs font-black text-[#3A241F] truncate">{a.text}</div>
          <div className="text-[10px] text-[#8C6F66] truncate">
            {c?.name || 'مشتری حذف‌شده'} · {a.ownerName}
          </div>
        </button>
        {a.dueDate && (
          <span className={`text-[10px] font-black shrink-0 ${late ? 'text-rose-600' : 'text-[#8C6F66]'}`}>{formatTaskDate(a.dueDate)}</span>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 p-3.5 sm:p-8 space-y-4 sm:space-y-5 pb-32 sm:pb-8 select-none overflow-x-clip">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-black text-lg text-[#3A241F]">مشتریان و فروش</h2>
          <p className="text-xs text-[#8C6F66] mt-0.5">مشتری‌ها، فرصت‌های فروش و پیگیری‌ها؛ همه در یک‌جا.</p>
        </div>
        <div className="grid grid-cols-4 sm:flex gap-2" data-icon-actions>
          {isAdmin && <TransferButton onClick={() => setTransferOpen(true)} />}
          {(isAdmin || currentUser.canSignOfficialLetters) && staffList.some((u) => u.isAgent && u.isActive) && <ShareButton onClick={() => setShareOpen(true)} />}
          {canSub(currentUser, 'crm.phonebook') && <button
            onClick={() => setPhoneBook(true)}
            className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-2xl bg-white border border-sky-200 text-sky-700 hover:bg-sky-50 text-xs font-black cursor-pointer"
            data-phonebook-btn
          >
            <BookUser className="w-4 h-4" />
            <span className="max-sm:sr-only">دفتر تلفن</span>
          </button>}
          {isAdmin && <button
            onClick={() => setKindFix(true)}
            className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-2xl bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-black cursor-pointer"
            data-kind-fix-btn
          >
            <Tags className="w-4 h-4" />
            <span className="max-sm:sr-only">اصلاح نوع مشتریان</span>
          </button>}
          {canSub(currentUser, 'crm.import') && <button
            onClick={() => setImporting(true)}
            className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-2xl bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-50 text-xs font-black cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span className="max-sm:sr-only">ورود از اکسل</span>
          </button>}
          <button
            onClick={() => setEditingDeal({ deal: newDeal(), isNew: true })}
            className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] sm:min-h-0 rounded-2xl bg-white border border-violet-200 text-violet-700 hover:bg-violet-50 text-xs font-black cursor-pointer"
          >
            <Briefcase className="w-4 h-4" />
            <span className="max-sm:sr-only">فرصت جدید</span>
          </button>
          {proformaOn && canSub(currentUser, 'crm.proforma') && <button
            onClick={() => setQuickProforma(true)}
            className="sm:col-span-1 flex items-center justify-center gap-2 px-2 py-2.5 min-h-[44px] sm:min-h-0 rounded-2xl bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-50 text-xs font-black cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span className="max-sm:sr-only">صدور پیش‌فاکتور</span>
          </button>}
          {canSub(currentUser, 'crm.invoice') && <button
            onClick={() => setStandaloneInvoice(true)}
            className="sm:col-span-1 flex items-center justify-center gap-2 px-2 py-2.5 min-h-[44px] sm:min-h-0 rounded-2xl bg-white border border-teal-200 text-teal-700 hover:bg-teal-50 text-xs font-black cursor-pointer"
            data-standalone-invoice-open
          >
            <Receipt className="w-4 h-4" />
            <span className="max-sm:sr-only">صدور فاکتور</span>
          </button>}
          <button
            onClick={() => setEditingCustomer(newCustomer())}
            className="order-first sm:order-none sm:col-span-1 flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] sm:min-h-0 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black shadow-md shadow-violet-600/25 transition-all active:scale-95 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span className="max-sm:sr-only">مشتری جدید</span>
          </button>
        </div>
      </div>

      <div data-subtabs className="flex flex-nowrap max-sm:grid max-sm:grid-cols-7 max-sm:gap-1.5 max-sm:overflow-hidden overflow-x-auto gap-0.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl p-1.5 sm:p-1">
        {tabs.map(([id, text, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            title={settings.menuLabels?.['crm.' + id]?.trim() || text}
            className={`relative sm:shrink-0 ${tab === id ? 'max-sm:col-span-2' : ''} max-sm:min-w-0 max-sm:px-0 grow min-h-[44px] lg:min-h-0 whitespace-nowrap flex items-center justify-center gap-1 px-2 lg:px-1.5 xl:px-2.5 py-2 rounded-xl text-[11.5px] xl:text-xs font-black transition-all cursor-pointer ${
              tab === id ? 'bg-white text-violet-700 shadow-2xs' : 'text-[#8C6F66] hover:text-[#3A241F]'
            }`}
          >
            <Icon className="w-4 h-4 lg:w-3.5 lg:h-3.5 xl:w-4 xl:h-4 shrink-0" />
            <span className={tab === id ? 'max-sm:truncate' : 'max-sm:hidden'}>{settings.menuLabels?.['crm.' + id]?.trim() || ({ 'فرصت‌های فروش': 'فرصت‌ها', 'باشگاه مشتریان': 'باشگاه', 'پیامک گروهی': 'پیامک', 'پیش‌فاکتورهای ارسالی': 'برای امضا' } as Record<string, string>)[text] || text}</span>
            {id === 'customers' && <span className="max-sm:hidden text-[10px] font-bold opacity-60 tabular-nums" data-customer-count>{toPersianDigits(customers.length)}</span>}
            {id === 'proformas' && pendingProformas.length > 0 && <span className="bg-amber-500 text-white text-[10px] rounded-full px-1.5 max-sm:absolute max-sm:-top-1 max-sm:-left-1 max-sm:min-w-[16px] max-sm:h-4 max-sm:leading-4 max-sm:text-center max-sm:px-1 max-sm:ring-2 max-sm:ring-[#FAF5F1]">{toPersianDigits(pendingProformas.length)}</span>}
            {id === 'followups' && overdueFollowups.length > 0 && <span className="bg-rose-500 text-white text-[10px] rounded-full px-1.5 max-sm:absolute max-sm:-top-1 max-sm:-left-1 max-sm:min-w-[16px] max-sm:h-4 max-sm:leading-4 max-sm:text-center max-sm:px-1 max-sm:ring-2 max-sm:ring-[#FAF5F1]">{toPersianDigits(overdueFollowups.length)}</span>}
          </button>
        ))}
      </div>

      {/* ---------- overview ---------- */}
      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { l: 'مشتریان', v: toPersianDigits(stats.customers), i: Users, c: 'bg-violet-100 text-violet-700' },
              ...(canSeeSalesTotals(currentUser) ? [
                { l: `فرصت‌های در جریان (${toPersianDigits(stats.openDeals.length)})`, v: `${toman(stats.openValue)} ${unitName()}`, i: Briefcase, c: 'bg-sky-100 text-sky-700' },
                { l: `فروش موفق این ماه (${toPersianDigits(stats.wonMonth.length)})`, v: `${toman(stats.wonMonth.reduce((s, d) => s + d.amount, 0))} ${unitName()}`, i: Trophy, c: 'bg-emerald-100 text-emerald-700' },
              ] : []),
              { l: 'پیگیری عقب‌افتاده', v: toPersianDigits(overdueFollowups.length), i: AlertTriangle, c: 'bg-rose-100 text-rose-700' },
            ].map((s) => (
              <div key={s.l} className="bg-white border border-[#EBDBCE] rounded-2xl p-3.5 flex items-center gap-3 min-w-0">
                <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${s.c}`}>
                  <s.i className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-black text-[#3A241F] truncate">{s.v}</div>
                  <div className="text-[11px] font-bold text-[#8C6F66] truncate">{s.l}</div>
                </div>
              </div>
            ))}
          </div>

          {pendingProformas.length > 0 && (
            <section className="bg-amber-50/70 border border-amber-200 rounded-3xl p-4 space-y-2.5">
              <h3 className="font-black text-sm text-amber-900">پیش‌فاکتورهای منتظر تایید شما</h3>
              {pendingProformas
                .map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-3 bg-white border border-amber-200 rounded-2xl px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="font-black text-xs text-[#3A241F] truncate">{d.title}</div>
                      <div className="text-[11px] text-[#8C6F66] truncate">
                        {d.customerName} · {toman(d.amount)} {unitName()} · ارسال‌کننده: {d.proformaApproval?.requestedByName || d.ownerName}
                      </div>
                    </div>
                    <button type="button" onClick={() => setProformaFor(d)} className="shrink-0 px-3.5 py-1.5 rounded-xl text-[11px] font-black text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer">
                      بررسی و تایید
                    </button>
                  </div>
                ))}
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {canSub(currentUser, 'crm.funnel') && (
            <section
              role="button"
              tabIndex={0}
              aria-label="قیف فروش؛ برای دیدن نمای بزرگ و نمودارها بزنید"
              data-funnel-card
              onClick={() => setFunnelOpen(true)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFunnelOpen(true); } }}
              className="bg-white border border-[#EBDBCE] rounded-3xl p-4 space-y-3 cursor-pointer hover:border-violet-300 hover:shadow-md transition-shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-black text-sm text-[#3A241F]">قیف فروش</h3>
                <span className="flex items-center gap-1 text-[10px] font-black text-violet-700 bg-violet-50 rounded-lg px-2 py-1"><Maximize2 className="w-3 h-3" />نمای بزرگ و نمودارها</span>
              </div>
              {STAGES.filter((s) => OPEN_STAGES.includes(s.id)).map((s) => {
                const list = deals.filter((d) => d.stage === s.id);
                const total = list.reduce((x, d) => x + d.amount, 0);
                const money = canSeeSalesTotals(currentUser);
                const max = Math.max(1, ...STAGES.filter((x) => OPEN_STAGES.includes(x.id)).map((x) => (money ? deals.filter((d) => d.stage === x.id).reduce((a, d) => a + d.amount, 0) : deals.filter((d) => d.stage === x.id).length)));
                return (
                  <div key={s.id} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className={`flex items-center gap-1.5 ${s.head}`}>
                        <span className={`w-2 h-2 rounded-full ${s.dot}`} />
                        {s.label} ({toPersianDigits(list.length)})
                      </span>
                      <span className="text-[#8C6F66]">{canSeeSalesTotals(currentUser) ? `${toman(total)} ${unitName()}` : `${toPersianDigits(list.length)} فرصت`}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#FAF5F1] overflow-hidden">
                      <div className={`h-full ${s.dot}`} style={{ width: `${((money ? total : list.length) / max) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
            </section>
            )}

            <section className="bg-white border border-[#EBDBCE] rounded-3xl p-4 space-y-2.5">
              <h3 className="font-black text-sm text-[#3A241F]">پیگیری‌های امروز و عقب‌افتاده</h3>
              {[...overdueFollowups, ...todayFollowups].length === 0 ? (
                <div className="text-center text-[11px] font-bold text-gray-400 py-6 border border-dashed border-[#EBDBCE] rounded-2xl">پیگیری فوری وجود ندارد.</div>
              ) : (
                [...overdueFollowups, ...todayFollowups].slice(0, 6).map(followRow)
              )}
            </section>
          </div>

          <section className="bg-white border border-[#EBDBCE] rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-black text-sm text-[#3A241F]">معرف‌ها و بازاریابی</h3>
              <span className="text-[11px] font-bold text-[#8C6F66]">
                {toPersianDigits(customers.filter((c) => c.referrer?.name).length)} از {toPersianDigits(customers.length)} مشتری با معرف
              </span>
            </div>
            {referrerStats.length === 0 ? (
              <div className="text-center text-[11px] font-bold text-gray-400 py-6 border border-dashed border-[#EBDBCE] rounded-2xl">هنوز معرفی ثبت نشده است؛ در فرم مشتری، بخش «بازاریابی» معرف را مشخص کنید.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-[#8C6F66]">
                    <tr>
                      <th className="text-right font-black py-1.5">معرف</th>
                      <th className="text-right font-black py-1.5">نوع</th>
                      <th className="text-right font-black py-1.5">مشتریان معرفی‌شده</th>
                      <th className="text-right font-black py-1.5">فروش موفق از آن‌ها</th>
                    </tr>
                  </thead>
                  <tbody>
                    {referrerStats.slice(0, 8).map((r) => (
                      <tr key={r.key} className="border-t border-[#EBDBCE]/60">
                        <td className="py-2 font-black text-[#3A241F]">{r.name}</td>
                        <td className="py-2 text-[#8C6F66]">{r.kind === 'CUSTOMER' ? 'مشتری' : r.kind === 'STAFF' ? 'همکار' : 'دیگر'}</td>
                        <td className="py-2 font-bold">{toPersianDigits(r.count)}</td>
                        <td className="py-2 font-bold text-emerald-700">{toman(r.won)} {unitName()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {funnelOpen && <FunnelModal customers={customers} deals={deals} activities={activities} canMoney={canSeeSalesTotals(currentUser)} canAi={canSub(currentUser, 'ai.funnel')} onOpenCustomer={(id) => setOpenCustomer(id)} onClose={() => setFunnelOpen(false)} />}

      {tab === 'commission' && <CommissionView deals={deals} staff={staffList.filter((u) => u.isActive && (u.canUseCrm || u.role === 'SUPER_ADMIN'))} currentUser={currentUser} />}
      {tab === 'marketing' && <MarketingView customers={customers} allContacts={allContacts} deals={deals} staff={staffList} currentUserName={currentUser.fullName} showToast={showToast} onOpenCustomer={(id) => setOpenCustomer(id)} onOpenSms={() => setTab('sms')} canPhonebook={canSub(currentUser, 'crm.phonebook')} onOpenPhoneBook={() => setPhoneBook(true)} isAdmin={isAdmin} />}

      {tab === 'inventory' && <InventoryView deals={deals} customers={allContacts} activities={activities} canMoney={canSeeSalesTotals(currentUser)} onOpenCustomer={(id) => setOpenCustomer(id)} />}

      {tab === 'invoices' && <ProformaInvoiceTabs only="invoice" proformaOn={proformaOn} deals={deals} canMoney={canSeeSalesTotals(currentUser)} onOpen={() => undefined} onOpenInvoice={(d) => openInvoicePdf(d, customerById.get(d.customerId), settings, currentUser.fullName)} />}
      {tab === 'proformalist' && <ProformaInvoiceTabs only="proforma" proformaOn={proformaOn} deals={deals} canMoney={canSeeSalesTotals(currentUser)} onOpen={(d) => (d.proformaNumber || (d.items && d.items.length) ? setViewProforma(d) : setProformaFor(d))} onOpenInvoice={(d) => openInvoicePdf(d, customerById.get(d.customerId), settings, currentUser.fullName)} />}

      {/* ---------- customers ---------- */}
      {tab === 'customers' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-black" data-customer-toolbar>
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="جستجو در همهٔ اطلاعات مشتری: نام، شماره، شهر، کالا…" className="w-full pr-10 pl-4 py-2 bg-white border border-[#EBDBCE] rounded-xl text-xs outline-hidden focus:ring-2 focus:ring-violet-500/20" />
            </div>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'ALL' | CustomerStatus)} className="px-2.5 py-2 bg-white border border-[#EBDBCE] rounded-xl text-[11px] font-black text-[#3A241F] outline-hidden cursor-pointer">
              <option value="ALL">همهٔ وضعیت‌ها</option>
              {(Object.keys(STATUS) as CustomerStatus[]).map((k) => (
                <option key={k} value={k}>{STATUS[k].label}</option>
              ))}
            </select>
            <button type="button" onClick={() => setShowAdv((v) => !v)} className={`flex items-center gap-1.5 text-[11px] font-black rounded-xl px-2.5 py-2 border cursor-pointer ${showAdv || advCount ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`} data-adv-toggle>
              <SlidersHorizontal className="w-3.5 h-3.5" />
              جستجوی پیشرفته{advCount ? ` (${toPersianDigits(advCount)})` : ''}
            </button>
            <label className="flex items-center gap-1.5 cursor-pointer bg-white border border-[#EBDBCE] rounded-xl px-2.5 py-2 text-[#3A241F]">
              <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} className="accent-violet-600" />
              فقط مشتریان من
            </label>
            <label className="flex items-center gap-1.5 bg-white border border-[#EBDBCE] rounded-xl px-2.5 py-2 text-[#3A241F]" data-customer-order>
              مرتب‌سازی:
              <select value={custSort} onChange={(e) => setCustSort(e.target.value as CustSort)} className="bg-transparent focus:outline-none cursor-pointer" data-customer-sort>
                <option value="activity">آخرین تعامل</option>
                <option value="newest">جدیدترین ثبت</option>
                <option value="oldest">قدیمی‌ترین ثبت</option>
                <option value="az">الفبایی (الف تا ی)</option>
                <option value="za">الفبایی (ی تا الف)</option>
                {debtors && <option value="debt">بیشترین بدهی (سپیدار)</option>}
              </select>
            </label>
            {debtors && (
              <label className={`flex items-center gap-1.5 border rounded-xl px-2.5 py-2 cursor-pointer ${debtOnly ? 'bg-rose-50 border-rose-300 text-rose-800' : 'bg-white border-[#EBDBCE] text-[#3A241F]'}`} data-debtor-filter>
                <input type="checkbox" checked={debtOnly} onChange={(e) => setDebtOnly(e.target.checked)} />
                فقط بدهکاران
              </label>
            )}
            <label className="flex items-center gap-1.5 bg-white border border-[#EBDBCE] rounded-xl px-2.5 py-2 text-[#3A241F]">
              نوع مشتری:
              <select value={adv.kind} onChange={(e) => setAdv((v) => ({ ...v, kind: e.target.value }))} className="bg-transparent focus:outline-none cursor-pointer" data-customer-kind-filter>
                <option value="">همه</option>
                <option value="PERSON">حقیقی</option>
                <option value="COMPANY">حقوقی</option>
                <option value="SHOP">فروشگاه</option>
                <option value="SUPPLIER">تأمین‌کننده</option>
              </select>
            </label>
            <div className="flex items-center gap-1 bg-white border border-[#EBDBCE] rounded-xl p-1" data-customer-view>
              {([['cards', 'کارت'], ['compact', 'کارت کوچک'], ['list', 'لیست']] as const).map(([k, t]) => (
                <button key={k} type="button" onClick={() => setCustView(k)} className={`px-2.5 py-1 rounded-lg cursor-pointer ${custView === k ? 'bg-violet-600 text-white' : 'text-[#3A241F] hover:bg-[#FAF5F1]'}`}>{t}</button>
              ))}
            </div>
          </div>
          {showAdv && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 bg-white border border-[#EBDBCE] rounded-2xl p-3.5" data-adv-panel>
              {([
                ['استان', 'province', facets.provinces],
                ['شهر', 'city', facets.cities],
                ['منبع آشنایی', 'source', facets.sources],
                ['برچسب', 'tag', facets.tags],
              ] as const).map(([t, k, list]) => (
                <div key={k}>
                  <span className={label}>{t}</span>
                  <select className={field} value={adv[k]} onChange={(e) => setAdv((v) => ({ ...v, [k]: e.target.value, ...(k === 'province' ? { city: '' } : {}) }))}>
                    <option value="">همه</option>
                    {list.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </div>
              ))}
              <div>
                <span className={label}>مسئول پیگیری</span>
                <select className={field} value={adv.owner} onChange={(e) => setAdv((v) => ({ ...v, owner: e.target.value }))}>
                  <option value="">همه</option>
                  {staffList.filter((u) => u.isActive).map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
                </select>
              </div>
              <div>
                <span className={label}>نوع مشتری</span>
                <select className={field} value={adv.kind} onChange={(e) => setAdv((v) => ({ ...v, kind: e.target.value }))}>
                  <option value="">همه</option>
                  <option value="PERSON">شخص حقیقی</option>
                  <option value="COMPANY">شرکت</option>
                  <option value="SHOP">فروشگاه</option>
                  <option value="SUPPLIER">تأمین‌کننده</option>
                </select>
              </div>
              <div>
                <span className={label}>سابقهٔ خرید</span>
                <select className={field} value={adv.bought} onChange={(e) => setAdv((v) => ({ ...v, bought: e.target.value }))}>
                  <option value="">همه</option>
                  <option value="yes">خرید کرده</option>
                  <option value="no">هنوز خرید نکرده</option>
                </select>
              </div>
              <div>
                <span className={label}>بدون تعامل در</span>
                <select className={field} value={adv.quiet} onChange={(e) => setAdv((v) => ({ ...v, quiet: e.target.value }))}>
                  <option value="">—</option>
                  {[30, 60, 90, 180].map((d) => <option key={d} value={d}>{toPersianDigits(d)} روز اخیر</option>)}
                </select>
              </div>
              {advCount > 0 && <button type="button" onClick={() => setAdv({ province: '', city: '', source: '', tag: '', owner: '', kind: '', bought: '', quiet: '' })} className="col-span-2 lg:col-span-4 text-[11px] font-black text-rose-600 underline cursor-pointer text-right">پاک‌کردن فیلترهای پیشرفته</button>}
            </div>
          )}
          <div className="text-[11px] font-bold text-[#8C6F66] flex flex-wrap items-center gap-2">
            <span>{toPersianDigits(filteredCustomers.length)} مشتری از {toPersianDigits(customers.length)}</span>
            {debtors && canSeeSalesTotals(currentUser) && debtCount > 0 && (
              <span className="rounded-full bg-rose-50 border border-rose-200 text-rose-800 font-black px-2.5 py-0.5" data-debtor-total>
                مجموع بدهکاران: {formatNumber(debtTotal)}{debtors.unit ? ` ${debtors.unit}` : ''} · {toPersianDigits(debtCount)} مشتری
              </span>
            )}
            {debtors && !canSeeSalesTotals(currentUser) && debtCount > 0 && <span className="text-rose-800 font-black">{toPersianDigits(debtCount)} بدهکار در این فهرست</span>}
          </div>
          {filteredCustomers.length === 0 ? (
            <div className="text-center text-xs font-bold text-gray-400 py-14 bg-white border border-[#EBDBCE] rounded-3xl">
              {customers.length === 0 ? 'هنوز مشتری ثبت نشده است. با «مشتری جدید» شروع کنید.' : 'مشتری با این جستجو پیدا نشد.'}
            </div>
          ) : (
            custView === 'list' ? (
              <div className="space-y-1.5">{filteredCustomers.slice(0, custLimit).map(customerRow)}</div>
            ) : (
              <div className={`grid grid-cols-1 gap-x-3 gap-y-3 items-stretch ${custView === 'compact' ? 'md:grid-cols-3 xl:grid-cols-5' : 'md:grid-cols-2 xl:grid-cols-3'}`}>{filteredCustomers.slice(0, custLimit).map(customerCard)}</div>
            )
          )}
          {filteredCustomers.length > custLimit && <MoreSentinel shown={custLimit} total={filteredCustomers.length} onMore={() => setCustLimit((n) => n + 60)} />}
        </div>
      )}

      {/* ---------- pipeline ---------- */}
      {tab === 'today' && <TodayView me={me} myName={currentUser.fullName} customers={customers} deals={deals} isAdmin={isAdmin} seesTeam={seesTeamUI} targets={targets} followups={openFollowups} renderFollow={followRow} onOpenDeal={(d) => setEditingDeal({ deal: d, isNew: false })} onOpenCustomer={(id) => setOpenCustomer(id)} />}
      {tab === 'calendar' && <CalendarView customers={customers} deals={deals} followups={openFollowups} me={me} seesTeam={seesTeamUI} onOpenCustomer={(id) => setOpenCustomer(id)} onOpenDeal={(d) => setEditingDeal({ deal: d, isNew: false })} onAddAppointment={(cid, text, dueDate) => { addActivity(cid, 'FOLLOWUP', text, { dueDate }); showToast('در تقویم ثبت شد.'); }} />}
      {tab === 'board' && <TeamView staff={staffList.filter((u) => u.isActive && (u.canUseCrm || u.role === 'SUPER_ADMIN') && (seesAllTeam || u.id === me || unitIds.includes(u.id)))} deals={deals} activities={activities} targets={targets} rules={rules} isAdmin={isAdmin} onSaved={loadTeamSettings} />}
      {tab === 'club' && <ClubView customers={customers} deals={deals} isAdmin={isAdmin} smsEnabled={smsEnabled} onOpenCustomer={(id) => setOpenCustomer(id)} />}
      {tab === 'reports' && <CrmReports customers={customers} deals={deals} activities={activities} staff={staffList.filter((u) => u.isActive && (u.canUseCrm || u.role === 'SUPER_ADMIN'))} index={searchIndex} isAdmin={isAdmin} onOpenCustomer={(id) => setOpenCustomer(id)} />}

      {tab === 'pipeline' && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8C6F66] absolute right-3 top-1/2 -translate-y-1/2" />
            <input value={dealQ} onChange={(e) => setDealQ(e.target.value)} placeholder="جستجو در همهٔ مشخصات فرصت‌ها: عنوان، مشتری، توضیحات، کالا، مبلغ، تاریخ، مسئول…" className="w-full pr-9 pl-3 py-2.5 min-h-[42px] bg-white border border-[#EBDBCE] rounded-xl text-xs outline-hidden focus:border-[#6E1B1B]" data-deal-search />
            {(dealQ.trim() || dealFrom || dealTo) && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-black text-[#8C6F66]">{toPersianDigits(pipeDeals.length)} فرصت</span>}
          </div>
          <div className="flex flex-wrap items-end gap-2" data-deal-range>
            <div className="min-w-[150px]"><div className="text-[10px] font-black text-[#8C6F66] mb-1">از تاریخ</div><JalaliDateField value={dealFrom || undefined} onChange={(iso) => setDealFrom(iso || '')} /></div>
            <div className="min-w-[150px]"><div className="text-[10px] font-black text-[#8C6F66] mb-1">تا تاریخ</div><JalaliDateField value={dealTo || undefined} onChange={(iso) => setDealTo(iso || '')} /></div>
            <div>
              <div className="text-[10px] font-black text-[#8C6F66] mb-1">بر اساس</div>
              <select value={dealDateBy} onChange={(e) => setDealDateBy(e.target.value === 'updatedAt' ? 'updatedAt' : 'createdAt')} className="px-3 py-2 rounded-xl border border-[#EBDBCE] bg-white text-xs font-bold text-[#3A241F]">
                <option value="createdAt">تاریخ ثبت فرصت</option>
                <option value="updatedAt">آخرین تغییر</option>
              </select>
            </div>
            {(dealFrom || dealTo) && <button type="button" onClick={() => { setDealFrom(''); setDealTo(''); }} className="px-3 py-2 rounded-xl border border-[#EBDBCE] bg-white text-[11px] font-black text-[#6E1B1B] cursor-pointer">پاک‌کردن بازه</button>}
          </div>
          <div className="flex items-center gap-2 text-[11px] font-black" data-deal-sort>
            <span className="text-[#8C6F66]">ترتیب فرصت‌ها:</span>
            <button type="button" onClick={() => setDealSort('newest')} className={`px-3 py-1.5 rounded-xl border cursor-pointer ${dealSort === 'newest' ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`} data-deal-sort-newest>از امروز به روزهای قبل</button>
            <button type="button" onClick={() => setDealSort('oldest')} className={`px-3 py-1.5 rounded-xl border cursor-pointer ${dealSort === 'oldest' ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`}>قدیمی‌ترین اول</button>
          </div>
          <div className="md:hidden flex gap-1.5 overflow-x-auto pb-1">
            {STAGES.map((s) => (
              <button key={s.id} type="button" onClick={() => setMobileStage(s.id)} className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-2xl text-[11px] font-black border cursor-pointer ${mobileStage === s.id ? 'bg-white border-violet-300 text-violet-700' : 'bg-[#FAF5F1] border-[#EBDBCE] text-[#8C6F66]'}`}>
                <span className={`w-2 h-2 rounded-full ${s.dot}`} />
                {s.label}
                <span className="bg-[#EBDBCE]/70 rounded-full px-1.5 text-[10px]">{toPersianDigits(pipeDeals.filter((d) => d.stage === s.id).length)}</span>
              </button>
            ))}
          </div>
          <div ref={pipeGrid} className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {STAGES.map((s) => {
              const list = pipeDeals.filter((d) => d.stage === s.id).sort((a, b) => (dealSort === 'newest' ? (b.createdAt || '').localeCompare(a.createdAt || '') : (a.createdAt || '').localeCompare(b.createdAt || '')));
              return (
                <div
                  key={s.id}
                  data-stage-col={s.id}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const id = droppedCard(e, dragId);
                    if (id && moveAllowed(id)) moveDeal(id, s.id);
                    setDragId(null);
                  }}
                  className={`${s.id === mobileStage ? '' : 'hidden'} md:block min-w-0 rounded-3xl p-2.5 space-y-2.5 border bg-[#FAF5F1]/70 border-[#EBDBCE]/70 min-h-[110px]`}
                >
                  <div className="flex items-center justify-between px-1">
                    <div className={`flex items-center gap-1.5 font-black text-[11px] ${s.head}`}>
                      <span className={`w-2.5 h-2.5 rounded-full ${s.dot}`} />
                      {s.label}
                    </div>
                    <span className="text-[10px] font-black text-[#8C6F66]">{toPersianDigits(list.length)}</span>
                  </div>
                  {canSeeSalesTotals(currentUser) && <div className="text-[10px] font-bold text-[#8C6F66] px-1">{toman(list.reduce((x, d) => x + d.amount, 0))} {unitName()}</div>}
                  {(s.id === 'LOST' ? lostShown(list) : list).map(dealCard)}
                  {s.id === 'LOST' && list.length > LOST_SHOWN && (
                    <button type="button" onClick={() => setLostArchive(true)} className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl border border-rose-200 bg-white text-rose-700 text-[11px] font-black cursor-pointer hover:bg-rose-50" data-lost-archive>
                      <Archive className="w-4 h-4" />ادامه / بایگانی ({toPersianDigits(list.length - LOST_SHOWN)} مورد قدیمی‌تر)
                    </button>
                  )}
                  {list.length === 0 && (
                    <div className="text-center py-5 px-3 border border-dashed border-[#EBDBCE] rounded-2xl space-y-1" data-empty-column={s.id}>
                      <div className="text-[11px] text-gray-500 font-black">{s.label}: فرصتی نیست</div>
                      <div className="text-[10px] text-gray-400 font-bold leading-5">{STAGE_HINT[s.id]}</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div
            className={`hidden md:flex fixed bottom-4 left-1/2 -translate-x-1/2 z-40 items-center gap-1.5 p-1.5 rounded-[22px] border border-white/60 bg-white/70 backdrop-blur-xl backdrop-saturate-150 shadow-[0_10px_40px_rgba(58,36,31,0.22)] transition-all duration-300 ${stageBar || dragId ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6 pointer-events-none'}`}
            data-stage-bar
            dir="rtl"
          >
            {STAGES.map((s) => {
              const n = pipeDeals.filter((d) => d.stage === s.id).length;
              const hot = overStage === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  data-stage-chip={s.id}
                  onClick={() => document.querySelector(`[data-stage-col="${s.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  onDragOver={(e) => { e.preventDefault(); hoverStage(s.id); }}
                  onDragLeave={() => { stopHover(); setOverStage((c) => (c === s.id ? null : c)); }}
                  onDrop={(e) => {
                    e.preventDefault();
                    stopHover();
                    const id = droppedCard(e, dragId);
                    if (id && moveAllowed(id)) moveDeal(id, s.id);
                    setDragId(null);
                    setOverStage(null);
                  }}
                  className={`flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-2xl text-[12px] font-black cursor-pointer transition-all duration-200 ${hot ? 'bg-[#6E1B1B] text-white scale-110 shadow-lg' : dragId ? 'bg-white/90 text-[#3A241F] ring-1 ring-[#EBDBCE]' : 'text-[#3A241F] hover:bg-white/80'}`}
                >
                  <span className={`w-2 h-2 rounded-full ${s.dot}`} />
                  {s.label}
                  <span className={`rounded-full px-1.5 text-[10px] ${hot ? 'bg-white/25' : 'bg-[#EBDBCE]/70'}`}>{toPersianDigits(n)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {lostArchive && (
        <Modal wide title={`بایگانی «از دست رفت» (${toPersianDigits(lostOrder(pipeDeals.filter((d) => d.stage === 'LOST')).length - LOST_SHOWN)} مورد قدیمی‌تر)`} onClose={() => setLostArchive(false)} footer={<button type="button" onClick={() => setLostArchive(false)} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بستن</button>}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" data-lost-archive-list>{lostOrder(pipeDeals.filter((d) => d.stage === 'LOST')).slice(LOST_SHOWN).map(dealCard)}</div>
        </Modal>
      )}

      {/* ---------- follow-ups ---------- */}
      {tab === 'sms' && <BulkSms customers={customers} deals={deals} me={currentUser} isAdmin={isAdmin} enabled={smsEnabled} />}

      {tab === 'proformas' && isAnyApprover(currentUser, settings) && (
        <div className="space-y-4">
          {([
            ['PENDING', 'در انتظار امضای شما', 'bg-amber-50/70 border-amber-200 text-amber-900', 'بررسی و تایید'],
            ['APPROVED', 'امضا شده', 'bg-emerald-50/60 border-emerald-200 text-emerald-900', 'مشاهده'],
            ['REJECTED', 'رد شده', 'bg-rose-50/60 border-rose-200 text-rose-900', 'مشاهده'],
          ] as const).map(([status, heading, tone, action]) => {
            const list = deals
              .filter((d) => d.proformaApproval?.status === status && mine(d))
              .sort((a, b) => (b.proformaApproval?.decidedAt || b.proformaApproval?.requestedAt || '').localeCompare(a.proformaApproval?.decidedAt || a.proformaApproval?.requestedAt || ''));
            return (
              <section key={status} className={`border rounded-3xl p-4 space-y-2.5 ${tone}`} data-pf-list={status}>
                <h3 className="font-black text-sm">
                  {heading} <span className="text-[11px] font-bold opacity-70">({toPersianDigits(list.length)})</span>
                </h3>
                {list.length === 0 && <div className="text-[11px] font-bold opacity-60 py-2">موردی نیست.</div>}
                {list.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-3 bg-white border border-[#EBDBCE] rounded-2xl px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="font-black text-xs text-[#3A241F] truncate">
                        {d.title} {d.proformaNumber && <span className="text-[10px] text-violet-700 font-black" dir="ltr">· {toPersianDigits(d.proformaNumber)}</span>}
                      </div>
                      <div className="text-[11px] text-[#8C6F66] truncate">
                        {d.customerName} · {toman(d.amount)} {unitName()} · ارسال‌کننده: {d.proformaApproval?.requestedByName || d.ownerName}
                        {d.proformaApproval?.decidedAt ? ` · ${status === 'APPROVED' ? 'امضا' : 'رد'}: ${formatDateTime(d.proformaApproval.decidedAt)}` : ''}
                      </div>
                    </div>
                    <button type="button" onClick={() => setProformaFor(d)} className="shrink-0 px-3.5 py-1.5 rounded-xl text-[11px] font-black text-white bg-violet-600 hover:bg-violet-700 cursor-pointer">
                      {action}
                    </button>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}

      {tab === 'followups' && (
        <div className="space-y-3">
          <div className="flex bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl p-1 w-fit">
            {([['mine', 'پیگیری‌های من'], ['all', 'همه']] as const).map(([id, text]) => (
              <button key={id} type="button" onClick={() => setFollowScope(id)} className={`px-3.5 py-1.5 rounded-xl text-[11px] font-black cursor-pointer ${followScope === id ? 'bg-white text-violet-700 shadow-2xs' : 'text-[#8C6F66]'}`}>
                {text}
              </button>
            ))}
          </div>
          {(() => {
            const list = openFollowups.filter((a) => followScope === 'all' || a.ownerId === me).sort((a, b) => (a.dueDate || '9').localeCompare(b.dueDate || '9'));
            const groups: [string, CrmActivity[]][] = [
              ['عقب‌افتاده', list.filter((a) => a.dueDate && a.dueDate < todayIso())],
              ['امروز', list.filter((a) => a.dueDate === todayIso())],
              ['بعداً', list.filter((a) => !a.dueDate || a.dueDate > todayIso())],
            ];
            if (list.length === 0) return <div className="text-center text-xs font-bold text-gray-400 py-14 bg-white border border-[#EBDBCE] rounded-3xl">پیگیری بازی وجود ندارد.</div>;
            return groups.map(([title, items]) =>
              items.length === 0 ? null : (
                <section key={title} className="space-y-2">
                  <h3 className={`text-xs font-black ${title === 'عقب‌افتاده' ? 'text-rose-600' : 'text-[#3A241F]'}`}>
                    {title} ({toPersianDigits(items.length)})
                  </h3>
                  {items.map(followRow)}
                </section>
              )
            );
          })()}
        </div>
      )}

      {/* ---------- modals ---------- */}
      {editingCustomer && (
        <CustomerForm
          initial={editingCustomer}
          isNew={!customers.some((c) => c.id === editingCustomer.id)}
          customers={customers}
          staff={staffList.filter((u) => u.isActive && (u.canUseCrm || u.role === 'SUPER_ADMIN'))}
          canDelete={isAdmin && customers.some((c) => c.id === editingCustomer.id)}
          onClose={() => {
            setEditingCustomer(null);
            setCustomerCb(null);
          }}
          onSave={(c) => {
            const isNew = !customers.some((x) => x.id === c.id);
            saveCustomer(c);
            if (isNew) showAllCustomers();
            setEditingCustomer(null);
            showToast(isNew ? 'مشتری ثبت شد.' : 'اطلاعات مشتری ذخیره شد.');
            if (customerCb) {
              customerCb(c);
              setCustomerCb(null);
            } else if (isNew) setOpenCustomer(c.id);
          }}
          onDelete={() => removeCustomer(editingCustomer)}
        />
      )}

      {kindFix && <KindFixModal customers={customers} onClose={() => setKindFix(false)} onApply={(patches) => importApply([], [], [], patches, [])} />}

      {importing && (
        <CustomerImportModal
          existing={customers}
          ownerId={me}
          ownerName={currentUser.fullName}
          onClose={() => setImporting(false)}
          onAddNumber={(id, phones) => {
            setCustomers((prev) => prev.map((c) => (c.id === id ? { ...c, phones: [...new Set([...(c.phones || []), ...phones])], updatedAt: new Date().toISOString() } : c)));
            showToast('شماره به مشتری هم‌نام اضافه شد.');
          }}
          onAddOne={(c) => {
            setCustomers((prev) => [c, ...prev]);
            showToast(`«${c.name}» اضافه شد.`);
          }}
          onApplyName={(u) => {
            setCustomers((prev) => prev.map((c) => (c.id === u.id ? { ...c, name: u.name, firstName: u.firstName || c.firstName, lastName: u.lastName || c.lastName, updatedAt: new Date().toISOString() } : c)));
            showToast(`نام مشتری به «${u.name}» عوض شد.`);
          }}
          onApplyPart={importApply}
          onImport={importApply}
        />
      )}
      {editingDeal && (
        <DealForm
          initial={editingDeal.deal}
          isNew={editingDeal.isNew}
          customers={customers}
          staff={staffList.filter((u) => u.isActive && (u.canUseCrm || u.role === 'SUPER_ADMIN'))}
          canDelete={!editingDeal.isNew && canDelete(editingDeal.deal.ownerId)}
          onClose={() => setEditingDeal(null)}
          onCreateCustomer={startCustomerFor}
          canCall={canCall}
          onCall={call}
          onCallHidden={canSub(currentUser, 'crm.agentCall') ? callHidden : undefined}
          groupMates={editingDeal.deal.groupId ? deals.filter((x) => x.groupId === editingDeal.deal.groupId && x.id !== editingDeal.deal.id) : []}
          onCopyNotes={(ids, entries) => {
            ids.forEach((id) => {
              const dl = deals.find((x) => x.id === id);
              if (!dl) return;
              const log = [...noteEntries(dl.noteLog, dl.notes).filter((e) => !e.draft), ...entries];
              saveDeal({ ...dl, noteLog: log, notes: log.map((e) => e.text).join('\n') });
            });
            showToast(`یادداشت به ${toPersianDigits(ids.length)} فرصت دیگر هم اضافه شد.`);
          }}
          proformaOn={proformaOn}
          onProforma={(d) => {
            saveDeal(d);
            setEditingDeal(null);
            setProformaFor(d);
          }}
          onSave={(d) => {
            saveDeal(d);
            // the earlier deal it was linked to gets the same group
            const prevId = pendingLink.current[d.id];
            if (prevId && d.groupId) { const pv = deals.find((x) => x.id === prevId); if (pv && pv.groupId !== d.groupId) saveDeal({ ...pv, groupId: d.groupId, groupSeq: pv.groupSeq ?? 1 }); delete pendingLink.current[d.id]; }
            setEditingDeal(null);
            if (d.stage === 'PROPOSAL' && editingDeal.deal.stage !== 'PROPOSAL' && !d.proformaNumber) setProformaFor(d);
            showToast(editingDeal.isNew ? 'فرصت فروش ثبت شد.' : 'فرصت ذخیره شد.');
          }}
          onSaveMore={(list) => {
            list.forEach((x) => saveDeal(x));
            showToast(`${toPersianDigits(list.length + 1)} فرصت فروش برای این مشتری ثبت شد.`);
          }}
          onDelete={() => removeDeal(editingDeal.deal)}
        />
      )}

      {standaloneInvoice && (
        <StandaloneInvoiceDialog
          onClose={() => setStandaloneInvoice(false)}
          onIssued={() => {
            setStandaloneInvoice(false);
            setTab('invoices');
            window.dispatchEvent(new Event('hoormand-invoices-changed'));
          }}
        />
      )}

      {quickProforma && (
        <QuickProformaDialog
          deals={deals}
          customers={customers}
          onCreateCustomer={startCustomerFor}
          onClose={() => setQuickProforma(false)}
          onExisting={(deal, issuerId) => {
            setQuickProforma(false);
            // an opportunity that already has a proforma keeps its company; otherwise the chosen company is used
            setProformaFor(deal.proformaNumber ? deal : { ...deal, proformaIssuerId: issuerId });
          }}
          onNew={(input, issuerId) => {
            const d: Deal = { ...newDeal(input.customerId), title: input.title, stage: 'PROPOSAL', proformaIssuerId: issuerId };
            saveDeal(d);
            setQuickProforma(false);
            showToast('فرصت فروش ساخته شد و پیش‌فاکتور به آن وصل می‌شود.');
            setProformaFor(d);
          }}
        />
      )}
      {moveAsk && (() => {
        const dragged = deals.find((x) => x.id === moveAsk.id);
        const g = dragged ? dealGroup(deals, dragged) : null;
        if (!dragged || !g) return null;
        return (
          <DealMoveDialog
            customerName={customerById.get(dragged.customerId)?.name || dragged.customerName}
            dragged={dragged}
            members={g.members}
            target={{ id: moveAsk.stage, label: stageOf(moveAsk.stage).label }}
            stageLabel={(st) => stageOf(st as DealStage).label}
            onClose={() => setMoveAsk(null)}
            onConfirm={(ids, merge) => { const st = moveAsk.stage; setMoveAsk(null); void doGroupMove([dragged.id, ...ids.filter((i) => i !== dragged.id)].filter((i) => ids.includes(i)), st, merge); }}
          />
        );
      })()}
      {viewProforma && (() => {
        const live = deals.find((x) => x.id === viewProforma.id) || viewProforma;
        return (
          <ProformaViewer
            deal={live}
            customer={customerById.get(live.customerId)}
            settings={settings}
            issuerName={currentUser.fullName}
            editLabel={live.proformaApproval?.status === 'PENDING' && canApproveProforma(currentUser, settings, live.proformaIssuerId, live) ? 'بازکردن برای تأیید یا ویرایش' : undefined}
            onClose={() => setViewProforma(null)}
            onEdit={() => {
              setViewProforma(null);
              setProformaFor(live);
            }}
          />
        );
      })()}
      {proformaFor && (
        <ProformaModal
          deal={proformaFor}
          allDeals={deals}
          customer={customerById.get(proformaFor.customerId)}
          settings={settings}
          issuerName={currentUser.fullName}
          defaultDiscount={rules?.kindDiscount?.[customerById.get(proformaFor.customerId)?.kind || 'PERSON']}
          onClose={() => setProformaFor(null)}
          onSave={(d) => {
            setDeals((prev) => prev.map((x) => (x.id === d.id ? { ...x, ...d, updatedAt: nowIso() } : x)));
            showToast('پیش‌فاکتور ذخیره شد.');
          }}
        />
      )}

      {phoneBook && <PhoneBook customers={allContacts} newPhone={phoneBookNew} onNewDone={() => setPhoneBookNew(null)} canCall={canCall} onCall={call} onOpenCustomer={(id) => { setPhoneBook(false); setOpenCustomer(id); }} onClose={() => setPhoneBook(false)} />}

      {openCustomer && customerById.get(openCustomer) && (
        <CustomerDetail
          customer={customerById.get(openCustomer)!}
          deals={deals.filter((d) => d.customerId === openCustomer)}
          activities={activities.filter((a) => a.customerId === openCustomer).sort((a, b) => b.createdAt.localeCompare(a.createdAt))}
          staff={staffList.filter((u) => u.isActive && (u.canUseCrm || u.role === 'SUPER_ADMIN'))}
          me={currentUser}
          referred={customers.filter((x) => x.referrer?.kind === 'CUSTOMER' && x.referrer.id === openCustomer)}
          allDeals={deals}
          allTexts={[...activities.map((a) => (a.type === 'QUOTE' ? '' : a.text)), ...customers.map((x) => x.notes || '')]}
          canCall={canCall}
          onCall={call}
          onClose={() => setOpenCustomer(null)}
          onEdit={() => {
            const cu = customerById.get(openCustomer)!;
            if (cu.hiddenContact) return showToast('این مشتری فقط برای دیدن و تماس به شما نشان داده شده و قابل ویرایش نیست.');
            setEditingCustomer(cu);
          }}
          onMerge={isAdmin ? () => setMergeFor(customerById.get(openCustomer)!) : undefined}
          onNetwork={(net) => {
            const cu = customerById.get(openCustomer)!;
            if (net === 'website') {
              const list = cu.social?.website?.accounts || [];
              if (list.length > 1) setWebsitePick({ name: cu.name, list });
              else if (list[0]) window.open(/^https?:/i.test(list[0]) ? list[0] : `https://${list[0]}`, '_blank', 'noopener,noreferrer');
              return;
            }
            setSocialSend({ customer: cu, network: net });
          }}
          onSocial={(social) => saveCustomer({ ...customerById.get(openCustomer)!, social })}
          onNotes={(noteLog, notes) => saveCustomer({ ...customerById.get(openCustomer)!, noteLog, notes })}
          onAttachments={(files) => saveCustomer({ ...customerById.get(openCustomer)!, attachments: files })}
          onNewDeal={() => { const nd = newLinkedDeal(openCustomer); setOpenCustomer(null); setEditingDeal({ deal: nd, isNew: true }); }}
          onOpenDeal={(d) => { setOpenCustomer(null); setEditingDeal({ deal: d, isNew: false }); }}
          onAddActivity={(type, text, extra) => addActivity(openCustomer, type, text, extra)}
          onToggle={toggleDone}
          onDeleteActivity={(a) => setActivities((prev) => prev.filter((x) => x.id !== a.id))}
        />
      )}
      {websitePick && (
        <Modal title={`کدام وب‌سایت ${websitePick.name} باز شود؟`} onTop onClose={() => setWebsitePick(null)} footer={<><span className="text-[11px] font-bold text-[#8C6F66]">{toPersianDigits(websitePick.list.length)} آدرس</span><button type="button" onClick={() => setWebsitePick(null)} className="px-4 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer">بستن</button></>}>
          <div className="space-y-2" data-website-pick>
            {websitePick.list.map((w) => (
              <button key={w} type="button" onClick={() => { window.open(/^https?:/i.test(w) ? w : `https://${w}`, '_blank', 'noopener,noreferrer'); setWebsitePick(null); }} className="w-full flex items-center justify-between gap-3 rounded-2xl border border-[#EBDBCE] bg-white hover:bg-violet-50 px-4 py-3 cursor-pointer text-right" data-website-pick-row>
                <span dir="ltr" className="text-sm font-black text-[#3A241F] truncate">{w}</span>
                <span className="text-[11px] font-black text-violet-700 whitespace-nowrap">باز کردن ←</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {socialSend && <SendMessageDialog customer={socialSend.customer} only={socialSend.network} onClose={() => setSocialSend(null)} />}
      {mergeFor && <MergeModal customer={mergeFor} customers={customers} onClose={() => setMergeFor(null)} onDone={(id) => { setMergeFor(null); setOpenCustomer(id); }} />}
      {shareOpen && <ShareWithAgentModal customers={customers} staff={staffList} onClose={() => setShareOpen(false)} onSave={(list) => { setCustomers((prev) => prev.map((x) => list.find((y) => y.id === x.id) || x)); showToast('نمایش مشتریان به نماینده ذخیره شد.'); }} />}
      {transferOpen && <TransferModal staff={staffList.filter((u) => u.isActive && (u.canUseCrm || u.role === 'SUPER_ADMIN'))} customers={customers} deals={deals} activities={activities} onClose={() => setTransferOpen(false)} />}
    </div>
  );
};

// ======================= customer form =======================

// ======================= deal form =======================


/**
 * Puts reminders about this opportunity into the person's own list of reminders («یادآورها»): one reminder (a day, an hour and a note), or a whole follow-up rule
 * (1-3-7 and the like: several reminders spaced over days, each with what to do at that step). The hour is optional (9 in the morning when it is left empty).
 */
const DealReminder: React.FC<{ deal: Deal; customerName: string }> = ({ deal, customerName }) => {
  const { showToast } = useAppContext();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'rule' | 'one'>('rule');
  const [date, setDate] = useState<string | undefined>(deal.expectedClose || todayIso());
  const [time, setTime] = useState(() => { const t = new Date(Date.now() + 3600000); return `${String(t.getHours()).padStart(2, '0')}:00`; });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [ruleId, setRuleId] = useState(FOLLOW_UP_RULES[0].id);
  const [start, setStart] = useState<string | undefined>(todayIso());
  const [ruleTime, setRuleTime] = useState(''); // optional: empty = 09:00
  const [skipFriday, setSkipFriday] = useState(true);
  const rule = FOLLOW_UP_RULES.find((r) => r.id === ruleId) || FOLLOW_UP_RULES[0];
  const days = start ? followUpDates(rule, start, skipFriday) : [];
  const baseTitle = `فرصت فروش: ${deal.title || customerName}`.slice(0, 100);
  const add = async () => {
    if (!date) return showToast('تاریخ یادآور را انتخاب کنید.');
    setBusy(true);
    try {
      await api.reminderCreate({ title: baseTitle.slice(0, 120), note: [customerName && `مشتری: ${customerName}`, note.trim()].filter(Boolean).join('\n'), date, time, repeat: 'none' });
      showToast('یادآور در «یادآورها» گذاشته شد.');
      setOpen(false);
      setNote('');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'یادآور ثبت نشد.');
    }
    setBusy(false);
  };
  const addRule = async () => {
    if (!start) return showToast('روز شروع را انتخاب کنید.');
    setBusy(true);
    let made = 0;
    try {
      for (let k = 0; k < rule.steps.length; k += 1) {
        await api.reminderCreate({
          title: `${baseTitle} · پیگیری ${toPersianDigits(k + 1)} از ${toPersianDigits(rule.steps.length)}`.slice(0, 120),
          note: [customerName && `مشتری: ${customerName}`, `قانون: ${rule.name}`, rule.steps[k].what].filter(Boolean).join('\n'),
          date: days[k],
          time: ruleTime || '09:00',
          repeat: 'none',
        });
        made += 1;
      }
      showToast(`${toPersianDigits(made)} یادآور پیگیری در «یادآورها» گذاشته شد.`);
      setOpen(false);
    } catch (e) {
      showToast(`${made ? toPersianDigits(made) + ' یادآور ساخته شد، ولی ' : ''}${e instanceof Error ? e.message : 'یادآورها ثبت نشد.'}`);
    }
    setBusy(false);
  };
  return (
    <div data-deal-reminder>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex items-center gap-1.5 text-[11px] font-black text-violet-700 bg-violet-50 hover:bg-violet-100 border border-violet-200 rounded-xl px-3 py-2 cursor-pointer">
        <BellPlus className="w-3.5 h-3.5" />یادآور برای این فرصت
      </button>
      {open && (
        <div className="mt-2 border border-violet-200 bg-violet-50/40 rounded-2xl p-3 space-y-2.5">
          <div className="flex gap-1.5">
            {([['rule', 'قانون پیگیری (چند یادآور)'], ['one', 'یک یادآور']] as const).map(([id, l]) => (
              <button key={id} type="button" onClick={() => setMode(id)} className={`flex-1 px-3 py-2 rounded-xl text-[11px] font-black border cursor-pointer ${mode === id ? 'bg-violet-700 text-white border-violet-700' : 'bg-white text-[#3A241F] border-[#EBDBCE] hover:bg-violet-50'}`} data-reminder-mode={id}>{l}</button>
            ))}
          </div>
          {mode === 'rule' ? (
            <div className="space-y-2.5" data-reminder-rules>
              <div className="space-y-1.5">
                {FOLLOW_UP_RULES.map((r) => (
                  <button key={r.id} type="button" onClick={() => setRuleId(r.id)} className={`w-full text-right rounded-xl border px-3 py-2 cursor-pointer ${ruleId === r.id ? 'bg-white border-violet-400 ring-2 ring-violet-200' : 'bg-white/70 border-[#EBDBCE] hover:bg-white'}`} data-follow-rule={r.id}>
                    <span className="block text-[12px] font-black text-[#3A241F]">{r.name}</span>
                    <span className="block text-[10.5px] font-bold text-[#8C6F66] leading-5">{r.when}</span>
                  </button>
                ))}
              </div>
              <div className="flex gap-2 items-end flex-wrap">
                <div className="flex-1 min-w-[180px]"><div className="text-[11px] font-black text-[#8C6F66] mb-1">شروع از روز</div><JalaliDateField value={start} onChange={setStart} /></div>
                <label className="shrink-0 text-[11px] font-black text-[#8C6F66]">ساعت (اختیاری)<input type="time" value={ruleTime} onChange={(e) => setRuleTime(e.target.value)} className="block mt-1 px-3 py-2 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F]" data-rule-time /></label>
              </div>
              <label className="flex items-center gap-2 text-[11px] font-bold text-[#3A241F] cursor-pointer"><input type="checkbox" checked={skipFriday} onChange={(e) => setSkipFriday(e.target.checked)} className="accent-violet-600" />اگر روزی جمعه شد، به شنبه برود</label>
              <ol className="space-y-1" data-rule-steps>
                {rule.steps.map((st, k) => (
                  <li key={k} className="flex gap-2 rounded-lg bg-white border border-[#EBDBCE] px-2.5 py-1.5">
                    <span className="shrink-0 min-w-[92px] text-[11px] font-black text-violet-800">{days[k] ? formatTaskDate(days[k]) : '—'}<span className="block text-[9.5px] font-bold text-[#8C6F66]">{st.day === 0 ? 'همان روز' : `${toPersianDigits(st.day)} روز بعد`}</span></span>
                    <span className="text-[11px] font-bold text-[#503730] leading-5">{st.what}</span>
                  </li>
                ))}
              </ol>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-bold text-[#8C6F66]">{toPersianDigits(rule.steps.length)} یادآور در «یادآورها» ساخته می‌شود؛ ساعت خالی = ۹ صبح.</span>
                <button type="button" disabled={busy || !start} onClick={() => void addRule()} className="shrink-0 px-4 py-2 rounded-xl text-xs font-black text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 cursor-pointer" data-add-rule-reminders>گذاشتن همهٔ یادآورها</button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex gap-2 items-end">
                <div className="flex-1 min-w-0"><div className="text-[11px] font-black text-[#8C6F66] mb-1">روز یادآوری</div><JalaliDateField value={date} onChange={setDate} /></div>
                <label className="shrink-0 text-[11px] font-black text-[#8C6F66]">ساعت<input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="block mt-1 px-3 py-2 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F]" /></label>
              </div>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="توضیح (اختیاری)" className="w-full px-3 py-2 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F]" />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-bold text-[#8C6F66]">در همان روز و ساعت اعلان می‌گیرید و در «یادآورها» می‌ماند.</span>
                <button type="button" disabled={busy} onClick={() => void add()} className="shrink-0 px-4 py-2 rounded-xl text-xs font-black text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 cursor-pointer">افزودن به یادآورها</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

/** The common terms of a price for paying later; «سایر» lets the seller write his own. */
const PRICE_TERMS = ['۱۵ روزه', '۳۰ روزه (یک‌ماهه)', '۴۵ روزه', '۶۰ روزه (دوماهه)', '۹۰ روزه (سه‌ماهه)', '۱۲۰ روزه', '۶ ماهه', 'یک‌ساله'];

export const DealForm: React.FC<{
  initial: Deal;
  isNew: boolean;
  customers: Customer[];
  staff: User[];
  canDelete: boolean;
  onClose: () => void;
  onSave: (d: Deal) => void;
  /** more opportunities written under the first one (Enter in the title): all for the same customer */
  onSaveMore?: (list: Deal[]) => void;
  onProforma: (d: Deal) => void;
  /** false when the proforma is switched off in the console */
  proformaOn?: boolean;
  onDelete: () => void;
  onCreateCustomer: (cb: (c: Customer) => void) => void;
  /** quick call from the numbers shown under the customer */
  canCall?: boolean;
  onCall?: (number: string, name: string) => void;
  onCallHidden?: (c: Customer) => void;
  /** the other opportunities in the same chain (linked one after another) */
  groupMates?: Deal[];
  /** the notes written now are also added to these chain members (chosen by the user) */
  onCopyNotes?: (ids: string[], entries: NoteEntry[]) => void;
}> = ({ initial, isNew, customers, staff, canDelete, onClose, onSave, onSaveMore, onProforma, proformaOn = true, onDelete, onCreateCustomer, canCall = false, onCall, onCallHidden, groupMates = [], onCopyNotes }) => {
  const { currentUser } = useAppContext();
  const [d, setD] = useState<Deal>(initial);
  // a note written now, in a chain of opportunities: before saving we ask whether it is for this one only or for the others too
  const [ask, setAsk] = useState<{ fresh: NoteEntry[]; pick: string[] } | null>(null);
  // Enter in a title opens the line of the next opportunity (title, product code, amount); every line becomes an opportunity of the same customer
  const [more, setMore] = useState<{ id: string; title: string; code: string; amountText: string; amount: number; qtyText: string; qty: number }[]>([]);
  // the products of the warehouse: the title of an opportunity is matched against them (who has no right to the warehouse simply gets no suggestions)
  const [whProducts, setWhProducts] = useState<WhProduct[]>([]);
  const [pickFrom, setPickFrom] = useState<string | null>(null); // 'main' or the id of an extra line: the warehouse list is open for it
  const whTitleOf = (code?: string) => (code ? whProducts.find((x) => x.code === code)?.title.trim() : undefined);
  useEffect(() => {
    let live = true;
    api.crmProducts().then((r) => { if (live) setWhProducts((r.products as unknown as WhProduct[]).map((p) => ({ ...p, byWarehouse: {} }))); }).catch(() => {});
    return () => { live = false; };
  }, []);
  // after = the line the new one goes under (null = right under the first one)
  const addMore = (after: string | null) => {
    const row = { id: uid('mr'), title: '', code: '', amountText: '', amount: 0, qtyText: '1', qty: 1 };
    setMore((p) => {
      const i = after ? p.findIndex((r) => r.id === after) : -1;
      return [...p.slice(0, i + 1), row, ...p.slice(i + 1)];
    });
    goTo(`${row.id}-title`);
  };
  // Enter walks through the fields: title -> product code -> amount -> the title of the next line (a new line is made after the last one)
  const goTo = (fid: string) => {
    const at = () => document.querySelector(`[data-fid="${fid}"]`) as HTMLInputElement | null;
    const focus = () => { const el = at(); if (el) { el.focus(); el.select?.(); } };
    if (at()) focus(); // a field that is already there gets the cursor at once (its text selected)
    else setTimeout(focus, 30); // a new line has to be drawn first
  };
  const enterAt = (line: string | null, field: 'title' | 'code' | 'qty' | 'amount') => {
    const id = line === null ? 'main' : line;
    if (field === 'title') return goTo(`${id}-code`);
    if (field === 'code') return goTo(`${id}-qty`);
    if (field === 'qty') return goTo(`${id}-amount`);
    if (line === null ? !d.title.trim() : !more.find((r) => r.id === line)?.title.trim()) return; // an empty line does not start a new one
    const i = line === null ? -1 : more.findIndex((r) => r.id === line);
    const next = more[i + 1];
    if (next) return goTo(`${next.id}-title`);
    addMore(line);
  };
  const patchMore = (id: string, u: Partial<{ title: string; code: string; amountText: string; amount: number; qtyText: string; qty: number }>) => setMore((p) => p.map((r) => (r.id === id ? { ...r, ...u } : r)));
  const unitOfMore = (r: { amountText: string; qty: number; amount: number }) => (r.qty ? r.amount / r.qty : r.amount);
  const filledMore = more.filter((r) => r.title.trim());
  // a line is «how many» x «price of one» = the total of the line (a deal that only had a total keeps it: one piece at that price)
  const initQty = initial.quantity && initial.quantity > 0 ? initial.quantity : 1;
  const initUnit = initial.unitPrice ?? (initial.amount ? initial.amount / initQty : 0);
  const [qtyText, setQtyText] = useState(String(initQty));
  const [unitNow, setUnitNow] = useState(initUnit);
  const [amountText, setAmountText] = useState(initUnit ? toman(initUnit) : '');
  const patch = (u: Partial<Deal>) => setD((p) => ({ ...p, ...u }));
  // the cash price and the prices for paying later: each is a price of ONE; «استفاده» puts the chosen one in the unit price of the opportunity
  const options = d.priceOptions || [];
  const setOptions = (list: NonNullable<Deal['priceOptions']>) => patch({ priceOptions: list.length ? list : undefined });
  const cashOption = options.find((o) => !o.term);
  const useOption = (o: { id: string; unitPrice: number }) => {
    setUnitNow(o.unitPrice);
    setAmountText(o.unitPrice ? toman(o.unitPrice) : '');
    patch({ unitPrice: o.unitPrice, amount: o.unitPrice * (d.quantity || 1), priceChoice: o.id });
  };
  const editOption = (id: string, u: Partial<{ term: string; unitPrice: number }>) => {
    const list = options.map((o) => (o.id === id ? { ...o, ...u } : o));
    setOptions(list);
    const o = list.find((x) => x.id === id);
    if (o && d.priceChoice === id && u.unitPrice !== undefined) { setUnitNow(o.unitPrice); setAmountText(o.unitPrice ? toman(o.unitPrice) : ''); patch({ priceOptions: list, unitPrice: o.unitPrice, amount: o.unitPrice * (d.quantity || 1) }); }
  };
  // the title is required only when the administrator ticked «اجباری» for it in the console (the form blocks saving then); otherwise an empty title is named after the product code or the customer
  const named = (x: Deal): Deal => (x.title.trim() ? x : { ...x, title: x.productCode?.trim() || `فرصت ${customers.find((cu) => cu.id === x.customerId)?.name || x.customerName || ''}`.trim() });
  const valid = d.customerId && (d.stage !== 'LOST' || !!d.lostReason);
  const freshNotes = () => {
    const had = new Set(noteEntries(initial.noteLog, initial.notes).map((e) => `${e.at}|${e.text}`));
    return noteEntries(d.noteLog, d.notes).filter((e) => e.text.trim() && !had.has(`${e.at}|${e.text}`)).map(({ draft: _dr, ...e }) => e as NoteEntry);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    if (groupMates.length && onCopyNotes) {
      const fresh = freshNotes();
      if (fresh.length) { setAsk({ fresh, pick: groupMates.map((g) => g.id) }); return; }
    }
    commit([]);
  };
  const commit = (copyIds: string[], fresh: NoteEntry[] = []) => {
    const owner = staff.find((u) => u.id === d.ownerId);
    const co = (d.coOwnerIds || []).filter((id) => id !== d.ownerId);
    const gid = filledMore.length ? d.groupId || uid('gr') : d.groupId;
    const base = d.groupSeq ?? 1;
    const main = { ...named(d), groupId: gid, groupSeq: gid ? base : undefined, ownerName: owner?.fullName || d.ownerName, coOwnerIds: co, coOwnerNames: co.map((id) => staff.find((u) => u.id === id)?.fullName || '') };
    onSave(main);
    if (copyIds.length && fresh.length && onCopyNotes) onCopyNotes(copyIds.filter((id) => groupMates.some((g) => g.id === id)), fresh);
    if (filledMore.length && onSaveMore) {
      const at = nowIso();
      onSaveMore(filledMore.map((r, k) => ({
        ...main, id: uid('dl'), groupId: gid, groupSeq: base + k + 1, title: r.title.trim(), productCode: r.code.trim() || undefined, quantity: r.qty > 1 ? r.qty : undefined, unitPrice: r.qty ? r.amount / r.qty : r.amount, amount: r.amount, createdAt: at, updatedAt: at,
        createdById: undefined, createdByName: undefined, createdByGuess: undefined, closedAt: undefined, noteLog: undefined, notes: '',
        proformaNumber: undefined, proformaAt: undefined, validUntil: undefined, items: undefined, proformaApproval: undefined, proformaFields: undefined, proformaIssuerId: undefined,
        discountPercent: undefined, taxPercent: undefined, terms: undefined, expectedClose: undefined, expectedCloseTime: undefined,
      })));
    }
  };
  return (
    <form onSubmit={submit} data-form-id="deal">
      <Modal
        title={isNew ? 'فرصت فروش جدید' : 'ویرایش فرصت فروش'}
        onClose={onClose}
        footer={
          <>
            <div>
              {canDelete && (
                <button type="button" onClick={onDelete} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black text-rose-600 hover:bg-rose-50 cursor-pointer">
                  <Trash2 className="w-4 h-4" />
                  <span className="max-sm:sr-only">حذف</span>
                </button>
              )}
            </div>
            <div className="flex gap-2 flex-wrap">
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer">انصراف</button>
              {valid && proformaOn && (
                <button type="button" onClick={async () => {
                  const owner = staff.find((u) => u.id === d.ownerId)?.fullName || d.ownerName;
                  if (!filledMore.length) { onProforma({ ...named(d), ownerName: owner }); return; }
                  // several lines written together: they all are opportunities of this customer; they become ONE opportunity with one proforma
                  const lines = [{ title: d.title.trim(), qty: d.quantity && d.quantity > 0 ? d.quantity : 1, unitPrice: unitNow, code: d.productCode }, ...filledMore.map((r) => ({ title: r.title.trim(), qty: r.qty || 1, unitPrice: unitOfMore(r), code: r.code.trim() || undefined }))];
                  const who = customers.find((c) => c.id === d.customerId)?.name || d.customerName || 'این مشتری';
                  if (!(await askConfirm(`این ${toPersianDigits(lines.length)} ردیف همگی فرصت‌های «${who}» هستند. همه در یک فرصت و یک پیش‌فاکتور یکی می‌شوند. ادامه می‌دهید؟`, { tone: 'info', title: 'پیش‌فاکتور برای همهٔ ردیف‌ها', confirmText: 'بله، یکی شوند' }))) return;
                  onProforma({ ...d, ownerName: owner, items: lines, amount: lines.reduce((t, l) => t + l.qty * l.unitPrice, 0), quantity: undefined, unitPrice: undefined, groupId: undefined, groupSeq: undefined });
                }} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-violet-700 bg-violet-50 hover:bg-violet-100 cursor-pointer">
                  <FileText className="w-4 h-4" />
                  {filledMore.length ? `پیش‌فاکتور برای همهٔ ${toPersianDigits(filledMore.length + 1)} ردیف` : 'پیش‌فاکتور'}
                </button>
              )}
              <button type="submit" disabled={!valid} className="px-5 py-2 rounded-xl text-xs font-black text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 cursor-pointer">{filledMore.length ? `ثبت ${toPersianDigits(filledMore.length + 1)} فرصت` : isNew ? 'ثبت فرصت' : 'ذخیره'}</button>
            </div>
          </>
        }
      >
        {!isNew && (
          <div className="rounded-xl bg-[#FAF5F1] border border-[#EBDBCE] px-3 py-2 text-[11px] font-bold text-[#503730]" data-deal-creator>
            <span className="text-[#8C6F66] font-medium">ایجاد شده توسط: </span>
            {staff.find((u) => u.id === d.createdById)?.fullName || d.createdByName || d.ownerName || 'نامشخص'}
            {d.createdAt && <span className="text-[#8C6F66] font-medium"> · {formatDateTime(d.createdAt)}</span>}
          </div>
        )}
        {!isNew && <DealWorkflows dealId={d.id} />}
        {/* every opportunity is a card; the cards stand one under another: the title on its own line, the code and the amount under it */}
        <div className="space-y-3" data-deal-cards>
          <div className="rounded-2xl border border-[#EBDBCE] bg-white p-3.5 space-y-3 shadow-2xs" data-deal-card-main>
            <div data-fc-field="عنوان فرصت" data-fc-single className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-violet-600 text-white text-[11px] font-black flex items-center justify-center">۱</span>
              <label data-fc-title className="text-[11px] font-black text-[#3A241F]">عنوان فرصت</label>
              {whProducts.length > 0 && <button type="button" onClick={() => setPickFrom('main')} className="mr-auto flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-black text-violet-700 bg-violet-50 hover:bg-violet-100 cursor-pointer" data-deal-pick-warehouse>از انبار</button>}
            </div>
            <ProductTitleInput
              className={field}
              value={d.title}
              products={whProducts}
              onChange={(t) => patch({ title: t, ...(d.productCode && whTitleOf(d.productCode) !== t.trim() ? { productCode: '' } : {}) })}
              onPick={(p) => patch({ title: p.title, productCode: p.code || d.productCode })}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enterAt(null, 'title'); } }}
              autoFocus={isNew}
              placeholder="مثلاً: قرارداد پشتیبانی سالانه (با Enter فیلد بعدی)"
              fid="main-title"
              extraAttrs={{ 'data-deal-title': true }}
            />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.55fr)_minmax(0,1.7fr)_minmax(0,1.7fr)] gap-3 [&>div]:min-w-0">
              <div>
                <label className="block text-[10px] font-black text-[#8C6F66] mb-1">کد کالا</label>
                <input className={field + CODE_LOCK_CLASS} dir="ltr" value={d.productCode || ''} readOnly title={DEAL_CODE_HINT} onChange={() => undefined} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enterAt(null, 'code'); } }} placeholder="مثلاً A-1024" data-fid="main-code" />
              </div>
              <div>
                <label className="block text-[10px] font-black text-[#8C6F66] mb-1">تعداد</label>
                <input
                  className={field}
                  inputMode="numeric"
                  dir="ltr"
                  value={qtyText}
                  onChange={(e) => { const n = Math.max(0, parseNumber(e.target.value) || 0); setQtyText(n ? formatNumber(n) : ''); patch({ quantity: n || undefined, amount: unitNow * (n || 1) }); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enterAt(null, 'qty'); } }}
                  placeholder="۱"
                  data-deal-qty
                  data-fid="main-qty"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-[#8C6F66] mb-1">قیمت واحد</label>
                <div className="relative">
                  <input
                    className={`${field} pl-14 text-left`}
                    inputMode="numeric"
                    dir="ltr"
                    value={amountText}
                    onChange={(e) => { const n = parseNumber(e.target.value); const unit = fromDisplay(n); setAmountText(n ? formatNumber(n) : ''); setUnitNow(unit); patch({ unitPrice: unit, amount: unit * (d.quantity || 1), priceChoice: undefined }); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enterAt(null, 'amount'); } }}
                    placeholder="۰"
                    data-deal-amount
                    data-fid="main-amount"
                  />
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[9px] font-black rounded-md px-1.5 py-0.5 bg-violet-50 text-violet-700 border border-violet-200 pointer-events-none">{unitName()}</span>
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-black text-[#8C6F66] mb-1">جمع این ردیف</label>
                <div className={`${field} bg-violet-50 border-violet-200 font-black text-violet-900`} data-deal-line-total>{toman(d.amount || 0)}</div>
              </div>
            </div>
            <div className="rounded-xl border border-dashed border-violet-200 bg-violet-50/40 p-2.5 space-y-2" data-deal-prices>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-black text-[#3A241F]">قیمت نقدی و قیمت مدت‌دار (هر واحد)</span>
                <span className="text-[10px] font-bold text-[#8C6F66]">اگر مشتری نقد بخرد یک قیمت و اگر مدت‌دار بخواهد قیمت دیگر؛ هر کدام را بخواهید «استفاده» بزنید تا در قیمت واحد بنشیند.</span>
              </div>
              {(() => {
                const prod = whProducts.find((x) => x.code && x.code === d.productCode);
                const ps = prod?.prices || [];
                if (!ps.length) return null;
                return (
                  <div className="flex flex-wrap items-center gap-1.5" data-product-prices>
                    <span className="text-[10px] font-black text-amber-800">قیمت‌های تعریف‌شدهٔ این کالا (یکی را بزنید تا در «قیمت واحد» بنشیند):</span>
                    {ps.map((x) => (
                      <button
                        key={x.title}
                        type="button"
                        onClick={() => { setUnitNow(x.amount); setAmountText(x.amount ? toman(x.amount) : ''); patch({ unitPrice: x.amount, amount: x.amount * (d.quantity || 1), priceChoice: undefined }); }}
                        className={`px-2.5 py-1 rounded-full border text-[10.5px] font-black cursor-pointer ${unitNow === x.amount ? 'bg-amber-500 text-white border-amber-500' : 'bg-amber-50 text-amber-800 border-amber-200'}`}
                      >
                        {x.title}: {toman(x.amount)}
                      </button>
                    ))}
                  </div>
                );
              })()}
              {options.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center gap-2" data-price-option>
                  {o.term === '' ? (
                    <span className="w-40 text-[11px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-2">قیمت نقدی</span>
                  ) : (
                    <div className="flex items-center gap-1.5 w-40">
                      <select className={`${field} !py-1.5 !text-[11px]`} value={PRICE_TERMS.includes(o.term) ? o.term : 'سایر'} onChange={(e) => editOption(o.id, { term: e.target.value === 'سایر' ? 'مدت دلخواه' : e.target.value })} aria-label="مدت پرداخت">
                        {PRICE_TERMS.map((t) => <option key={t} value={t}>مدت‌دار: {t}</option>)}
                        <option value="سایر">مدت‌دار: سایر…</option>
                      </select>
                    </div>
                  )}
                  {o.term !== '' && !PRICE_TERMS.includes(o.term) && (
                    <input className={`${field} !py-1.5 !text-[11px] w-32`} value={o.term} onChange={(e) => editOption(o.id, { term: e.target.value })} placeholder="مثلاً ۷۵ روزه" aria-label="مدت دلخواه" />
                  )}
                  <div className="relative w-44">
                    <input className={`${field} pl-14 text-left !py-1.5`} inputMode="numeric" dir="ltr" value={o.unitPrice ? toman(o.unitPrice) : ''} onChange={(e) => editOption(o.id, { unitPrice: fromDisplay(parseNumber(e.target.value)) })} placeholder="قیمت یک واحد" aria-label="قیمت" />
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[9px] font-black rounded-md px-1.5 py-0.5 bg-violet-50 text-violet-700 border border-violet-200 pointer-events-none">{unitName()}</span>
                  </div>
                  <button type="button" onClick={() => useOption(o)} disabled={!o.unitPrice} className={`px-3 py-1.5 rounded-lg text-[11px] font-black border cursor-pointer disabled:opacity-40 ${d.priceChoice === o.id ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-violet-700 border-violet-200 hover:bg-violet-50'}`}>{d.priceChoice === o.id ? '✓ در حال استفاده' : 'استفاده'}</button>
                  <button type="button" onClick={() => { setOptions(options.filter((x) => x.id !== o.id)); if (d.priceChoice === o.id) patch({ priceChoice: undefined }); }} className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer" aria-label="حذف این قیمت"><X className="w-4 h-4" /></button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                {!cashOption && <button type="button" onClick={() => setOptions([{ id: uid('po'), term: '', unitPrice: 0 }, ...options])} className="px-3 py-1.5 rounded-lg text-[11px] font-black text-emerald-800 bg-white border border-emerald-200 hover:bg-emerald-50 cursor-pointer" data-add-cash>+ قیمت نقدی</button>}
                <button type="button" onClick={() => setOptions([...options, { id: uid('po'), term: '۳۰ روزه (یک‌ماهه)', unitPrice: 0 }])} className="px-3 py-1.5 rounded-lg text-[11px] font-black text-violet-700 bg-white border border-violet-200 hover:bg-violet-50 cursor-pointer" data-add-term>+ قیمت مدت‌دار</button>
              </div>
            </div>
          </div>
          {pickFrom !== null && (
            <WarehousePicker
              products={whProducts as unknown as WarehouseProduct[]}
              priceFor={(p) => (p.prices && p.prices[0] ? p.prices[0].amount : 0)}
              onPick={(p) => {
                if (pickFrom === 'main') patch({ title: p.title, productCode: p.code || d.productCode });
                else patchMore(pickFrom, { title: p.title, code: p.code || '' });
                setPickFrom(null);
              }}
              onClose={() => setPickFrom(null)}
            />
          )}
          {more.map((r, i) => (
            <div key={r.id} className="rounded-2xl border border-[#EBDBCE] bg-white p-3.5 space-y-3 shadow-2xs" data-deal-more-row>
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-violet-600 text-white text-[11px] font-black flex items-center justify-center">{toPersianDigits(i + 2)}</span>
                <span className="flex-1 text-[11px] font-black text-[#3A241F]">عنوان فرصت {toPersianDigits(i + 2)}</span>
                <button type="button" onClick={() => setMore((p) => p.filter((x) => x.id !== r.id))} className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer" aria-label="حذف این فرصت"><X className="w-4 h-4" /></button>
              </div>
              <ProductTitleInput
                className={field}
                value={r.title}
                products={whProducts}
                fid={`${r.id}-title`}
                onChange={(t) => patchMore(r.id, { title: t, ...(r.code && whTitleOf(r.code) !== t.trim() ? { code: '' } : {}) })}
                onPick={(p) => patchMore(r.id, { title: p.title, code: p.code || r.code })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); enterAt(r.id, 'title'); }
                  if (e.key === 'Backspace' && !r.title && !r.code && !r.amountText) { e.preventDefault(); setMore((p) => p.filter((x) => x.id !== r.id)); }
                }}
                placeholder="عنوان فرصت"
              />
              <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.55fr)_minmax(0,1.7fr)_minmax(0,1.7fr)] gap-3 [&>div]:min-w-0">
                <div>
                  <label className="block text-[10px] font-black text-[#8C6F66] mb-1">کد کالا</label>
                  <input className={field + CODE_LOCK_CLASS} dir="ltr" value={r.code} readOnly title={DEAL_CODE_HINT} onChange={() => undefined} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enterAt(r.id, 'code'); } }} placeholder="مثلاً A-1024" data-fid={`${r.id}-code`} />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-[#8C6F66] mb-1">تعداد</label>
                  <input
                    className={field}
                    inputMode="numeric"
                    dir="ltr"
                    value={r.qtyText}
                    onChange={(e) => { const n = Math.max(0, parseNumber(e.target.value) || 0); patchMore(r.id, { qtyText: n ? formatNumber(n) : '', qty: n || 1, amount: unitOfMore(r) * (n || 1) }); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enterAt(r.id, 'qty'); } }}
                    placeholder="۱"
                    data-fid={`${r.id}-qty`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-[#8C6F66] mb-1">قیمت واحد</label>
                  <div className="relative">
                    <input
                      className={`${field} pl-14 text-left`}
                      inputMode="numeric"
                      dir="ltr"
                      value={r.amountText}
                      onChange={(e) => { const n = parseNumber(e.target.value); const unit = fromDisplay(n); patchMore(r.id, { amountText: n ? formatNumber(n) : '', amount: unit * (r.qty || 1) }); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enterAt(r.id, 'amount'); } }}
                      data-fid={`${r.id}-amount`}
                      placeholder="۰"
                    />
                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-[9px] font-black rounded-md px-1.5 py-0.5 bg-violet-50 text-violet-700 border border-violet-200 pointer-events-none">{unitName()}</span>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-black text-[#8C6F66] mb-1">جمع این ردیف</label>
                  <div className={`${field} bg-violet-50 border-violet-200 font-black text-violet-900`}>{toman(r.amount || 0)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={`${label} flex items-center justify-between`}>
              <span>مشتری *</span>
              <button type="button" onClick={() => onCreateCustomer((c) => patch({ customerId: c.id, customerName: c.name }))} className="text-[11px] font-black text-violet-700 hover:underline cursor-pointer">
                + مشتری جدید
              </button>
            </label>
            <PersonPicker title="انتخاب مشتری" items={customerItems(customers)} value={d.customerId} onChange={(id) => patch({ customerId: id })} emptyLabel="انتخاب مشتری..." />
          </div>
          <div>
            <label className={label}>مبلغ کل ({unitName()})</label>
            <div className={`${field} bg-violet-50 border-violet-200 font-black text-violet-900`} data-deal-total>{toman((d.amount || 0) + more.reduce((t, r) => t + (r.amount || 0), 0))}</div>
          </div>
          {d.customerId && <div className="sm:col-span-2 -mt-2"><CustomerPhoneStrip customer={customers.find((x) => x.id === d.customerId)} canCall={canCall} onCall={(n, nm) => onCall?.(n, nm)} onCallHidden={onCallHidden} /></div>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={label}>مرحله</label>
            <select className={field} value={d.stage} onChange={(e) => patch({ stage: e.target.value as DealStage, ...(e.target.value !== 'LOST' ? { lostReason: undefined, lostNote: undefined } : {}) })}>
              {STAGES.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>مسئول اصلی</label>
            <PersonPicker title="مسئول اصلی" items={staffItems(staff)} value={d.ownerId} onChange={(id) => patch({ ownerId: id, coOwnerIds: (d.coOwnerIds || []).filter((x) => x !== id) })} />
          </div>
        </div>
        {d.stage === 'WON' && d.customerId && (
          <div className="rounded-2xl border border-emerald-200 bg-gradient-to-l from-emerald-50 to-white p-3.5 space-y-2" data-deal-receipts>
            <div className="text-xs font-black text-emerald-900">فیش واریزی این فروش</div>
            <p className="text-[11px] font-bold text-emerald-800 leading-6">تصویر یا PDF فیش واریزی را اینجا بگذارید (عکس را می‌توانید با Ctrl+V هم بچسبانید). عکس‌ها خودکار کوچک می‌شوند.</p>
            <CustomerFiles customerId={d.customerId} files={d.receipts || []} me={currentUser.id} isAdmin={currentUser.role === 'SUPER_ADMIN'} onChange={(receipts) => patch({ receipts: receipts.length ? receipts : undefined })} accept="image/*,application/pdf" hint="هنوز فیشی نگذاشته‌اید." canAdd />
          </div>
        )}
        {d.stage === 'LOST' && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5 space-y-3" data-lost-reason>
            <div>
              <label className={label}>چرا این فروش از دست رفت؟ *</label>
              <select className={field} value={d.lostReason || ''} onChange={(e) => patch({ lostReason: e.target.value || undefined })}>
                <option value="">انتخاب کنید...</option>
                {LOST_REASONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>توضیح بیشتر (اختیاری)</label>
              <input className={field} value={d.lostNote || ''} onChange={(e) => patch({ lostNote: e.target.value })} placeholder="مثلاً قیمت رقیب چقدر بود" />
            </div>
          </div>
        )}
        <div>
          <label className={label}>مسئولان همراه (هر چند نفر)</label>
          <div className="flex flex-wrap gap-1.5 mb-2 empty:hidden">
            {(d.coOwnerIds || []).map((id) => (
              <span key={id} className="flex items-center gap-1 bg-violet-50 text-violet-800 border border-violet-200 rounded-full pl-1.5 pr-3 py-1 text-[11px] font-bold">
                {staff.find((u) => u.id === id)?.fullName || (d.coOwnerNames || [])[(d.coOwnerIds || []).indexOf(id)] || id}
                <button type="button" onClick={() => patch({ coOwnerIds: (d.coOwnerIds || []).filter((x) => x !== id) })} className="cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <PersonPicker
            title="مسئول همراه"
            items={staffItems(staff.filter((u) => u.id !== d.ownerId && !(d.coOwnerIds || []).includes(u.id)))}
            value=""
            onChange={(id) => { if (id) patch({ coOwnerIds: [...(d.coOwnerIds || []), id] }); }}
            emptyLabel="+ افزودن مسئول همراه..."
          />
        </div>
        {proformaOn && <ProformaSection
          deal={d}
          customer={customers.find((c) => c.id === d.customerId)}
          ready={!!valid}
          onOpen={(issuerId) => onProforma({ ...d, ownerName: staff.find((u) => u.id === d.ownerId)?.fullName || d.ownerName, ...(issuerId ? { proformaIssuerId: issuerId } : {}) })}
        />}
        <div>
          <label className={label}>تاریخ پیش‌بینی‌شدهٔ بستن</label>
          <div className="flex gap-2 items-center">
            <div className="flex-1 min-w-0"><JalaliDateField value={d.expectedClose} onChange={(v) => patch(v ? { expectedClose: v, expectedCloseTime: dealCloseTime(d) } : { expectedClose: v, expectedCloseTime: undefined })} /></div>
            {d.expectedClose && (
              <label className="flex items-center gap-1.5 shrink-0 text-[11px] font-black text-[#8C6F66]">
                ساعت
                <input type="time" value={dealCloseTime(d)} onChange={(e) => patch({ expectedCloseTime: e.target.value || undefined })} className={`${field} w-[110px] text-center`} dir="ltr" data-deal-close-time />
              </label>
            )}
          </div>
          {d.expectedClose && <div className="text-[10px] font-bold text-[#8C6F66] mt-1">ساعت را پیش‌فرض همان ساعت ساخت فرصت گذاشته‌ایم؛ در همین روز و ساعت برایتان اعلان یادآوری می‌آید.</div>}
        </div>
        <DealReminder deal={d} customerName={customers.find((c) => c.id === d.customerId)?.name || d.customerName || ''} />
        <div>
          <label className={label}>توضیحات</label>
          <ParagraphNotes log={d.noteLog} text={d.notes} onChange={(noteLog, notes) => patch({ noteLog, notes })} />
        </div>
      </Modal>
      {ask && (
        <Modal onTop="max" title="این یادداشت برای کدام فرصت‌ها باشد؟" onClose={() => setAsk(null)}
          footer={<>
            <button type="button" onClick={() => { const f = ask.fresh; setAsk(null); commit([], f); }} data-note-only-this className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">فقط همین فرصت</button>
            <button type="button" disabled={ask.pick.length === 0} onClick={() => { const a = ask; setAsk(null); commit(a.pick, a.fresh); }} data-note-copy className="px-5 py-2.5 rounded-xl bg-violet-600 text-white text-xs font-black cursor-pointer disabled:opacity-50">برای انتخاب‌شده‌ها هم ثبت شود ({toPersianDigits(ask.pick.length)})</button>
          </>}>
          <p className="text-xs text-[#3A241F] leading-6">این فرصت با چند فرصت دیگر پشت‌سرهم است. یادداشتی که نوشتید فقط برای همین فرصت بماند، یا برای فرصت‌های دیگر هم ثبت شود؟</p>
          <div className="rounded-xl bg-[#FAF5F1] border border-[#EBDBCE] p-3 text-xs space-y-1">{ask.fresh.map((e, i) => <div key={i}>• {e.text}</div>)}</div>
          <div className="flex items-center justify-between"><span className="text-[11px] font-black text-[#8C6F66]">فرصت‌های دیگر زنجیره</span><button type="button" onClick={() => setAsk({ ...ask, pick: ask.pick.length === groupMates.length ? [] : groupMates.map((g) => g.id) })} className="text-[11px] font-black text-violet-700 hover:underline cursor-pointer">{ask.pick.length === groupMates.length ? 'هیچ‌کدام' : 'همه'}</button></div>
          <div className="space-y-1.5">
            {groupMates.map((g) => (
              <label key={g.id} className="flex items-center gap-2 rounded-xl border border-[#EBDBCE] px-3 py-2 text-xs font-bold cursor-pointer">
                <input type="checkbox" checked={ask.pick.includes(g.id)} onChange={(e) => setAsk({ ...ask, pick: e.target.checked ? [...ask.pick, g.id] : ask.pick.filter((x) => x !== g.id) })} />
                <span className="truncate">{g.title || g.productCode || 'فرصت'}</span>
              </label>
            ))}
          </div>
        </Modal>
      )}
    </form>
  );
};

// ======================= customer detail =======================

/** The notes of a customer on his page: type, press Enter and the paragraph is saved with the writer's name, the date and the hour. */
const CustomerNotesInline: React.FC<{ customer: Customer; me: User; onSave: (noteLog: NoteEntry[], notes: string) => void }> = ({ customer, me, onSave }) => {
  const [live, setLive] = useState<NoteEntry[]>(() => noteEntries(customer.noteLog, customer.notes));
  const saved = React.useRef(JSON.stringify(noteEntries(customer.noteLog, customer.notes)));
  useEffect(() => {
    const now = noteEntries(customer.noteLog, customer.notes);
    saved.current = JSON.stringify(now);
    setLive(now);
  }, [customer.id, customer.noteLog, customer.notes]);
  return (
    <ParagraphNotes
      log={live}
      onChange={(log) => {
        setLive(log);
        const clean = log.filter((e) => !e.draft).map(({ draft, ...e }) => { void draft; return e; });
        if (JSON.stringify(clean) === saved.current) return; // only a typed-but-not-entered line changed
        saved.current = JSON.stringify(clean);
        onSave(clean, clean.map((e) => e.text).join('\n'));
      }}
      canEdit={(e) => canEditNote(me, e, customer.ownerId)}
      placeholder="توضیحات را بنویسید و اینتر بزنید…"
    />
  );
};

const CustomerDetail: React.FC<{
  customer: Customer;
  deals: Deal[];
  activities: CrmActivity[];
  staff: User[];
  me: User;
  referred: Customer[];
  allDeals: Deal[];
  allTexts: string[];
  canCall: boolean;
  onCall: (number: string, name: string) => void;
  onClose: () => void;
  onEdit: () => void;
  onNewDeal: () => void;
  onOpenDeal: (d: Deal) => void;
  onAddActivity: (type: ActivityType, text: string, extra?: Partial<CrmActivity>) => void;
  onToggle: (a: CrmActivity) => void;
  onDeleteActivity: (a: CrmActivity) => void;
  onMerge?: () => void;
  onNotes: (noteLog: NoteEntry[], notes: string) => void;
  onSocial: (social: Record<string, SocialEntry>) => void;
  /** a logo beside «تعاملات مجازی»: go into that network */
  onNetwork: (network: string) => void;
  onAttachments: (files: CustomerFile[]) => void;
}> = ({ customer: c, deals, activities, staff, me, referred, allDeals, allTexts, canCall, onCall, onClose, onEdit, onMerge, onNotes, onSocial, onNetwork, onAttachments, onNewDeal, onOpenDeal, onAddActivity, onToggle, onDeleteActivity }) => {
  const [socialOpen, setSocialOpen] = useState(false);
  const [panel, setPanel] = useState<null | 'sepidar' | 'warranty' | 'support'>(null);
  const [type, setType] = useState<ActivityType>('NOTE');
  const [text, setText] = useState('');
  // «the customer looked for a product we did not have»: ticked, then the product's name (and how many, if known)
  const [missingOn, setMissingOn] = useState(false);
  const [missingName, setMissingName] = useState('');
  const [missingQty, setMissingQty] = useState('');
  const [due, setDue] = useState<string | undefined>(undefined);
  const [owner, setOwner] = useState(me.id);
  const isAdmin = me.role === 'SUPER_ADMIN';
  const st = STATUS[c.status];
  const [calls, setCalls] = useState<VoipCall[]>([]);
  const [smsOn, setSmsOn] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  // this customer's warranties (only for people who may use the warranty menu; the server refuses the others)
  const [warr, setWarr] = useState<Warranty[] | null>(null);
  useEffect(() => {
    let alive = true;
    api.warrantyList().then((r) => alive && setWarr(r.warranties.filter((w) => w.customerId === c.id))).catch(() => alive && setWarr(null));
    return () => { alive = false; };
  }, [c.id]);
  const [sup, setSup] = useState<{ subs: SupportSub[]; tickets: SupportTicket[] } | null>(null);
  useEffect(() => {
    let alive = true;
    api.supportList().then((r) => alive && setSup({ subs: r.subs.filter((x) => x.customerId === c.id), tickets: r.tickets.filter((x) => x.customerId === c.id) })).catch(() => alive && setSup(null));
    return () => { alive = false; };
  }, [c.id]);
  const openSupport = (o: { type: string; customerId?: string }) => {
    try {
      sessionStorage.setItem('support_open', JSON.stringify(o));
    } catch {
      /* storage unavailable */
    }
    window.dispatchEvent(new Event('goto-support'));
    window.dispatchEvent(new Event('open-support-item'));
    onClose();
  };
  const openWarranty = (o: { type: string; customerId?: string }) => {
    try {
      sessionStorage.setItem('warranty_open', JSON.stringify(o));
    } catch {
      /* storage unavailable */
    }
    window.dispatchEvent(new Event('goto-warranty'));
    window.dispatchEvent(new Event('open-warranty-item'));
    onClose();
  };
  useEffect(() => {
    api.smsStatus().then((s) => setSmsOn(s.enabled && s.canSend)).catch(() => {});
  }, []);
  useEffect(() => {
    let alive = true;
    api
      .voipCalls({ customer: c.id, limit: 30 })
      .then((r) => alive && setCalls(r.calls))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [c.id]);

  const addMissing = () => {
    const name = missingName.trim();
    if (!name) return;
    const qty = Number(normText(missingQty).replace(/[^0-9.]/g, ''));
    onAddActivity('MISSING', `کالای ناموجود: ${name}${qty > 0 ? ' × ' + toPersianDigits(qty) : ''}`, { itemName: name, ...(qty > 0 ? { qty } : {}) });
    setMissingName('');
    setMissingQty('');
    setMissingOn(false);
  };

  const add = () => {
    const t = text.trim();
    if (!t) return;
    if (type === 'FOLLOWUP' && !due) {
      window.alert('برای پیگیری، تاریخ را انتخاب کنید.');
      return;
    }
    const o = staff.find((u) => u.id === owner);
    onAddActivity(type, t, type === 'FOLLOWUP' ? { dueDate: due, done: false, ownerId: owner, ownerName: o?.fullName || me.fullName } : {});
    setText('');
    setDue(undefined);
  };

  return (
    <Modal
      wide
      title={<span className="flex items-center gap-3 min-w-0"><span className="truncate">{c.name}</span>{!c.hiddenContact && <SocialButton customer={c} onClick={() => setSocialOpen(true)} onPick={onNetwork} />}</span>}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={() => setReportOpen(true)} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 cursor-pointer">
            <BarChart3 className="w-4 h-4" />
            <span className="max-sm:sr-only">گزارش مشتری</span>
          </button>
          {onMerge && <MergeButton onClick={onMerge} />}
          <button type="button" onClick={onEdit} className="px-4 py-2 rounded-xl text-xs font-black text-violet-700 bg-violet-50 border border-violet-200 hover:bg-violet-100 cursor-pointer">ویرایش مشتری</button>
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer">بستن</button>
        </>
      }
    >
      {(
        <section className="space-y-1.5 rounded-2xl border-2 border-violet-300 bg-violet-50 p-3" data-open-deals>
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-black text-xs text-violet-900">فرصت فروش باز این مشتری</h4>
            <button type="button" onClick={onNewDeal} className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-black text-white bg-violet-600 hover:bg-violet-700 cursor-pointer" data-open-deals-new>
              <Plus className="w-3.5 h-3.5" />
              <span className="max-sm:sr-only">ایجاد فرصت</span>
            </button>
          </div>
          {!deals.some((d) => d.stage !== 'WON' && d.stage !== 'LOST') && (
            <div className="rounded-xl bg-white border border-dashed border-violet-300 px-4 py-3.5 text-center space-y-0.5" data-open-deals-empty>
              <div className="text-xs font-black text-[#3A241F]">این مشتری فرصت فروش بازی ندارد</div>
              <div className="text-[11px] font-bold text-[#8C6F66]">{deals.length ? `${toPersianDigits(deals.length)} فرصت بسته‌شده دارد؛ برای فروش تازه «ایجاد فرصت» را بزنید.` : 'هنوز فرصتی برایش ثبت نشده؛ «ایجاد فرصت» را بزنید.'}</div>
            </div>
          )}
          {(() => {
            // a minimal summary: how much is open in all, and how much of it stands in which stage
            const open = deals.filter((d) => d.stage !== 'WON' && d.stage !== 'LOST');
            if (!open.length) return null;
            const total = open.reduce((t, d) => t + (d.amount || 0), 0);
            const parts = STAGES.filter((x) => x.id !== 'WON' && x.id !== 'LOST').map((x) => ({ st: x, n: open.filter((d) => d.stage === x.id).length, sum: open.filter((d) => d.stage === x.id).reduce((t, d) => t + (d.amount || 0), 0) })).filter((x) => x.n > 0);
            return (
              <div className="rounded-xl bg-white border border-violet-200 px-3.5 py-3 space-y-2.5" data-open-deals-summary>
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-bold text-[#8C6F66]">جمع فرصت‌های باز</div>
                    <div className="text-lg font-black text-violet-800 leading-7">{toman(total)} <span className="text-[11px] font-bold text-[#8C6F66]">{unitName()}</span></div>
                  </div>
                  <div className="text-[11px] font-black text-[#503730]">{toPersianDigits(open.length)} فرصت</div>
                </div>
                {total > 0 && (
                  <div className="flex h-2 rounded-full overflow-hidden bg-[#FAF5F1] gap-px" aria-hidden>
                    {parts.filter((x) => x.sum > 0).map((x) => <span key={x.st.id} className={`${x.st.dot} h-full`} style={{ width: `${(x.sum / total) * 100}%` }} />)}
                  </div>
                )}
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {parts.map((x) => (
                    <span key={x.st.id} className="flex items-center gap-1.5 text-[11px] font-bold text-[#3A241F]" data-open-deals-stage={x.st.id}>
                      <span className={`w-2 h-2 rounded-full ${x.st.dot}`} />
                      {x.st.label}
                      <span className="text-violet-800 font-black">{toman(x.sum)}</span>
                      <span className="text-[10px] text-[#8C6F66]">({toPersianDigits(x.n)})</span>
                    </span>
                  ))}
                </div>
              </div>
            );
          })()}
          {(() => {
            const open = deals.filter((d) => d.stage !== 'WON' && d.stage !== 'LOST');
            // the linked ones (written one after another) are drawn together in one block, the others stand alone
            const blocks: { key: string; members: Deal[] }[] = [];
            for (const d of open) {
              const g = d.groupId && open.filter((x) => x.groupId === d.groupId).length > 1 ? d.groupId : '';
              const at = g ? blocks.find((b) => b.key === g) : undefined;
              if (at) at.members.push(d);
              else blocks.push({ key: g || d.id, members: [d] });
            }
            const row = (d: Deal, inGroup: boolean) => {
              const st = stageOf(d.stage);
              return (
                <button key={d.id} type="button" onClick={() => onOpenDeal(d)} className={`w-full grid grid-cols-[minmax(0,1fr)_8.5rem_11rem] items-center gap-3 rounded-xl px-3 py-2 text-right hover:shadow-sm hover:bg-violet-50/60 cursor-pointer ${inGroup ? 'bg-white/90 border border-transparent' : 'bg-white border border-violet-200'}`} data-deal-table-row>
                  <span className="text-xs font-black text-[#3A241F] truncate">{d.title}</span>
                  <span className={`text-[10px] font-black flex items-center gap-1.5 whitespace-nowrap ${st.head}`}><span className={`w-2 h-2 rounded-full ${st.dot}`} />{st.label}</span>
                  <MoneyTag amount={d.amount} className="justify-self-start" />
                </button>
              );
            };
            const head = (
              <div className="grid grid-cols-[minmax(0,1fr)_8.5rem_11rem] gap-3 px-3 text-[10px] font-black text-violet-700/80" data-deal-table-head>
                <span>عنوان فرصت</span><span>مرحله</span><span>مبلغ</span>
              </div>
            );
            return [<React.Fragment key="head">{head}</React.Fragment>, ...blocks.map((b) => {
              if (b.members.length === 1) return row(b.members[0], false);
              b.members.sort(bySeq);
              const grp = dealGroup(deals, b.members[0]);
              const sum = b.members.reduce((t, x) => t + (x.amount || 0), 0);
              return (
                <div key={b.key} className="rounded-2xl p-2 space-y-1.5 border" style={{ borderColor: grp?.color.bar, borderRightWidth: 5, background: `${grp?.color.bar}12` }} data-deal-group>
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-black" style={{ color: grp?.color.bar }}><Link2 className="w-3.5 h-3.5" />فرصت‌های پیوسته · {toPersianDigits(b.members.length)} فرصت</span>
                    <span className="flex items-center gap-1.5 text-[11px] font-black text-[#3A241F] whitespace-nowrap">جمع <MoneyTag amount={sum} tone="plain" /></span>
                  </div>
                  {b.members.map((m) => row(m, true))}
                </div>
              );
            })];
          })()}
        </section>
      )}
      <CustomerSummaryStrip customer={c} deals={allDeals.filter((d) => d.customerId === c.id)} activities={activities} calls={calls} />
      <CustomerFiles customerId={c.id} files={c.attachments || []} me={me.id} isAdmin={isAdmin} onChange={onAttachments} />
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-[10px] font-black px-2.5 py-1 rounded-full border ${st.cls}`}>{st.label}</span>
        {c.company && c.company !== c.name && (
          <span className="flex items-center gap-1 text-[11px] font-bold text-[#8C6F66]">
            <Building2 className="w-3.5 h-3.5" />
            {c.company}
          </span>
        )}
        <span className="flex items-center gap-1 text-[11px] font-bold text-[#8C6F66]">
          <Users className="w-3.5 h-3.5" />
          مسئول: {c.ownerName}
        </span>
        {c.source && <span className="text-[11px] font-bold text-[#8C6F66]">منبع: {c.source}</span>}
      </div>

      {c.phones.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
          {([
            ['موبایل‌ها', c.phones.filter((p) => isMobileNumber(p)), Smartphone, 'text-emerald-600'],
            ['تلفن‌های ثابت', c.phones.filter((p) => !isMobileNumber(p)), Phone, 'text-sky-600'],
          ] as const).map(([title, list, Icon, tone]) =>
            list.length === 0 ? null : (
              <div key={title} className="rounded-2xl border border-[#EBDBCE] bg-white p-3 space-y-2">
                <div className="flex items-center gap-2 text-[11px] font-black text-[#3A241F]">
                  <Icon className={`w-4 h-4 ${tone}`} />
                  {title} ({toPersianDigits(list.length)})
                </div>
                {list.map((p) => (
                  <div key={p} className="flex items-center justify-between gap-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl px-3 py-2">
                    <span className="text-xs font-black text-[#3A241F] flex items-center gap-1.5" dir="ltr">{toPersianDigits(p)}{c.phones[0] === p && <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800" dir="rtl">اصلی</span>}{c.faxNumber === p && <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-sky-600 text-white" dir="rtl">فکس</span>}</span>
                    <span className="flex items-center gap-3">
                      {canCall && c.faxNumber !== p && (
                        <button type="button" onClick={() => onCall(p, c.name)} className="flex items-center gap-1 text-[11px] font-black text-emerald-700 hover:underline cursor-pointer">
                          <PhoneCall className="w-3.5 h-3.5" />
                          <span className="max-sm:sr-only">تماس</span>
                        </button>
                      )}
                      {smsOn && title === 'موبایل‌ها' && (
                        <button type="button" onClick={() => setSmsOpen(true)} className="flex items-center gap-1 text-[11px] font-black text-sky-700 hover:underline cursor-pointer">
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span className="max-sm:sr-only">پیامک</span>
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      )}
      {socialOpen && <SocialDialog customer={c} onClose={() => setSocialOpen(false)} onSave={onSocial} />}
      {!c.hiddenContact && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-3 space-y-2" data-customer-notes>
          <div className="text-[11px] font-black text-[#3A241F]">توضیحات</div>
          <CustomerNotesInline customer={c} me={me} onSave={onNotes} />
        </div>
      )}
      <CustomerTasks customerId={c.id} />
      {calls.length > 0 && (
        <CustomerCalls
          calls={calls}
          me={me}
          onCall={canCall ? (n) => onCall(n, c.name) : undefined}
          onSummary={c.hiddenContact ? undefined : (call, summary) => {
            const line = `خلاصهٔ مکالمهٔ ${call.direction === 'in' ? 'ورودی' : 'خروجی'} (${formatDateTime(call.startedAt)}${call.userName ? ' · ' + call.userName : ''}): ${summary.replace(/\s+/g, ' ').trim()}`;
            const log = [...noteEntries(c.noteLog, c.notes).filter((e) => !e.draft), { text: line, at: new Date().toISOString(), byId: me.id, byName: me.fullName }];
            onNotes(log, log.map((e) => e.text).join(String.fromCharCode(10)));
          }}
        />
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {reportOpen && <CustomerReportModal customer={c} deals={deals} onClose={() => setReportOpen(false)} />}
      {smsOpen && <SmsModal customerId={c.id} customerName={c.name} phones={c.phones} onClose={() => setSmsOpen(false)} />}
        {c.email && (
          <div className="flex items-center gap-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl px-3 py-2 text-xs font-bold text-[#3A241F] min-w-0">
            <Mail className="w-3.5 h-3.5 shrink-0 text-[#8C6F66]" />
            <span className="truncate" dir="ltr">{c.email}</span>
          </div>
        )}
        {(c.address || c.province || c.city || c.postalCode) && (() => {
          // the whole address: province, city, then the street address (a part that the address text already holds is not written twice), all of it on screen
          const addr = (c.address || '').trim();
          const parts = [c.province, c.city].filter((x) => x && !addr.includes(x as string)) as string[];
          const full = [...parts, addr].filter(Boolean).join('، ');
          return (
            <div className="sm:col-span-2 flex items-start gap-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl px-3 py-2 text-xs font-bold text-[#3A241F] min-w-0" data-customer-address>
              <MapPin className="w-3.5 h-3.5 shrink-0 text-[#8C6F66] mt-1" />
              <span className="min-w-0 leading-6 whitespace-pre-wrap break-words">
                {toPersianDigits(full)}
                {c.postalCode ? <span className="block text-[11px] text-[#8C6F66]">کد پستی: {toPersianDigits(c.postalCode)}</span> : null}
              </span>
            </div>
          );
        })()}
      </div>
      {(() => {
        const rows: [string, string | undefined][] =
          c.kind === 'SHOP'
            ? [
                ['نوع فعالیت', c.shopType],
                ['شمارهٔ پروانهٔ کسب', c.licenseNumber],
                ['مالک', `${c.firstName || ''} ${c.lastName || ''}`.trim() || undefined],
                ['کد ملی مالک', c.nationalCode],
                ['کد اقتصادی', c.economicCode],
                ['تاریخ تولد مالک', c.birthDate ? formatTaskDate(c.birthDate) : undefined],
              ]
            : c.kind === 'COMPANY'
            ? [
                ['نوع شرکت', c.companyType],
                ['شناسهٔ ملی', c.nationalId],
                ['کد اقتصادی', c.economicCode],
                ['شمارهٔ ثبت', c.registrationNumber],
                ['تاریخ ثبت', c.registrationDate ? formatTaskDate(c.registrationDate) : undefined],
                ['نماینده', [c.repName, c.repPosition].filter(Boolean).join(' - ') || undefined],
                ['موبایل نماینده', c.repMobile],
                ...((c.reps || []).filter((r) => r.name || r.mobile).map((r, i) => [`نمایندهٔ ${toPersianDigits(i + 2)}`, [r.name, r.position, r.mobile].filter(Boolean).join(' - ')] as [string, string | undefined])),
              ]
            : [
                ['نام پدر', c.fatherName],
                ['کد ملی', c.nationalCode],
                ['شمارهٔ شناسنامه', c.idNumber],
                ['تاریخ تولد', c.birthDate ? formatTaskDate(c.birthDate) : undefined],
                ['جنسیت', c.gender === 'M' ? 'آقا' : c.gender === 'F' ? 'خانم' : undefined],
              ];
        const loc = [c.province, c.city].filter(Boolean).join('، ');
        const all: [string, string | undefined][] = [...rows, ['دنبال چه کالایی است', c.interest],
          ['استان / شهر', loc || undefined], ['کد پستی', c.postalCode], ['وب‌سایت', c.website], ['معرف', c.referrer?.name ? `${c.referrer.name}${c.referrer.phone ? ` (${c.referrer.phone})` : ''}` : undefined]];
        const shown = all.filter(([, v]) => v);
        return shown.length === 0 ? null : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-sm:[&>*:last-child:nth-child(odd)]:col-span-2">
            {shown.map(([k, v]) => (
              <div key={k} className="bg-white border border-[#EBDBCE] rounded-xl px-3 py-2 min-w-0">
                <div className="text-[10px] font-black text-[#8C6F66]">{k}</div>
                <div className="text-xs font-bold text-[#3A241F] truncate">{toPersianDigits(v!)}</div>
              </div>
            ))}
          </div>
        );
      })()}
      {referred.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs font-bold text-emerald-900">
          این مشتری {toPersianDigits(referred.length)} مشتری را معرفی کرده است: {referred.map((x) => x.name).join('، ')}.
          {canSeeSalesTotals(me) && <> فروش موفق از آن‌ها:{' '}
          {toman(allDeals.filter((d) => d.stage === 'WON' && referred.some((x) => x.id === d.customerId)).reduce((s, d) => s + d.amount, 0))} {unitName()}</>}
        </div>
      )}
      {c.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {c.tags.map((t) => (
            <span key={t} className="bg-violet-50 text-violet-800 border border-violet-200 rounded-full px-2.5 py-0.5 text-[11px] font-bold">{t}</span>
          ))}
        </div>
      )}



      {/* timeline */}
      <section className="space-y-2.5">
        <div className="rounded-2xl border border-rose-200 bg-rose-50/50 p-3 space-y-2" data-missing-form>
          <label className="flex items-center gap-2.5 cursor-pointer min-h-[28px]">
            <input type="checkbox" checked={missingOn} onChange={(e) => setMissingOn(e.target.checked)} className="w-4 h-4 accent-rose-600" />
            <span className="text-xs font-black text-rose-800">مشتری دنبال کالایی بود که موجود نبود</span>
          </label>
          {missingOn && (
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px_auto] gap-2">
              <input className={field} value={missingName} onChange={(e) => setMissingName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addMissing()} placeholder="نام کالا (مثلاً میل لنگ سانز)" />
              <input className={field} value={missingQty} onChange={(e) => setMissingQty(e.target.value)} inputMode="numeric" placeholder="تعداد (اختیاری)" />
              <button type="button" onClick={addMissing} disabled={!missingName.trim()} className="px-4 py-2 min-h-[44px] sm:min-h-0 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer">ثبت کالای ناموجود</button>
            </div>
          )}
        </div>
        <h4 className="font-black text-xs text-[#3A241F]">سابقهٔ تعامل</h4>
        <div className="bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl p-3 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(ACTIVITY) as ActivityType[]).filter((k) => k !== 'MISSING').map((k) => (
              <button key={k} type="button" onClick={() => setType(k)} className={`px-3 py-1.5 rounded-xl text-[11px] font-black cursor-pointer border ${type === k ? 'bg-violet-600 text-white border-violet-600' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`}>
                {ACTIVITY[k].label}
              </button>
            ))}
          </div>
          {type === 'QUOTE' ? (
            <QuoteForm onSave={(t, extra) => onAddActivity('QUOTE', t, extra)} />
          ) : (
            <PhraseChips sources={allTexts} onPick={(t) => setText((cur) => (cur ? cur.replace(/\s+$/, '') + ' ' : '') + t)} />
          )}
          {type !== 'QUOTE' && <textarea className={`${field} min-h-[64px] leading-6`} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (text.trim()) add(); } }}placeholder={type === 'FOLLOWUP' ? 'چه کاری باید پیگیری شود؟' : type === 'CALL' ? 'خلاصهٔ تماس...' : type === 'MEETING' ? 'خلاصهٔ جلسه...' : 'یادداشت...'} />}
          {type === 'FOLLOWUP' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={label}>تاریخ پیگیری</label>
                <JalaliDateField value={due} onChange={setDue} />
              </div>
              <div>
                <label className={label}>مسئول پیگیری</label>
                <PersonPicker title="مسئول پیگیری" items={staffItems(staff)} value={owner} onChange={setOwner} />
              </div>
            </div>
          )}
          {type !== 'QUOTE' && <button type="button" onClick={add} disabled={!text.trim()} className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer">
            <MessageSquare className="w-4 h-4" />
            <span className="max-sm:sr-only">ثبت در سابقه</span>
          </button>}
        </div>

        <div className="space-y-2">
          {activities.map((a) => {
            const t = ACTIVITY[a.type];
            const late = a.type === 'FOLLOWUP' && !a.done && isOverdue(a.dueDate, false);
            return (
              <div key={a.id} className="flex items-start gap-2.5 bg-white border border-[#EBDBCE] rounded-xl px-3 py-2.5">
                {a.type === 'FOLLOWUP' ? (
                  <button type="button" onClick={() => onToggle(a)} title={a.done ? 'بازگرداندن' : 'انجام شد'} className={`mt-0.5 shrink-0 cursor-pointer ${a.done ? 'text-emerald-600' : 'text-[#8C6F66] hover:text-emerald-600'}`}>
                    <CheckCircle2 className="w-5 h-5" />
                  </button>
                ) : (
                  <span className={`mt-0.5 shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full ${t.cls}`}>{t.label}</span>
                )}
                <div className="flex-1 min-w-0">
                  {a.type === 'QUOTE' ? (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs leading-6">
                      <div className="font-black text-amber-900">{a.itemName}{a.spec ? <span className="font-bold"> ({a.spec})</span> : null}</div>
                      <div className="font-bold text-[#3A241F]">{a.qty ? `${toPersianDigits(a.qty)}${a.unit ? ' ' + a.unit : ''} × ` : ''}{formatMoney(a.price || 0)} {unitName()}{a.askedPrice ? <span className="text-[#8C6F66]"> · مشتری {formatMoney(a.askedPrice)} می‌خواست</span> : null}</div>
                    </div>
                  ) : (
                    <p className={`text-xs leading-6 whitespace-pre-wrap ${a.done ? 'line-through text-gray-400' : 'text-[#3A241F]'}`}>{a.text}</p>
                  )}
                  <div className="text-[10px] text-[#8C6F66] font-bold flex flex-wrap gap-x-3">
                    <span>{a.authorName}</span>
                    <span>{timeText(a.createdAt)}</span>
                    {a.type === 'FOLLOWUP' && a.dueDate && (
                      <span className={`flex items-center gap-1 ${late ? 'text-rose-600' : ''}`}>
                        <Clock className="w-3 h-3" />
                        موعد: {formatTaskDate(a.dueDate)}
                        {a.ownerId !== a.authorId && ` · مسئول: ${a.ownerName}`}
                      </span>
                    )}
                  </div>
                </div>
                {(isAdmin || a.authorId === me.id) && (
                  <button type="button" onClick={async () => (await askConfirm('این مورد از سابقهٔ مشتری حذف شود؟')) && onDeleteActivity(a)} className="text-gray-300 hover:text-rose-500 cursor-pointer shrink-0">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
          {activities.length === 0 && <div className="text-center text-[11px] text-gray-400 font-bold py-4">هنوز تعاملی ثبت نشده است.</div>}
        </div>
      </section>

      {/* the Sepidar details, the warranties and the support of the customer: three buttons at the very end of the card; each opens its own window (closed by default) */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EBDBCE]" data-card-extras>
        {c.sepidarInfo && SEPIDAR_FIELDS.some((f) => c.sepidarInfo?.[f.id]) && (
          <button type="button" onClick={() => setPanel('sepidar')} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black text-rose-800 bg-rose-50 border border-rose-200 hover:bg-rose-100 cursor-pointer" data-extra-sepidar>
            <Landmark className="w-4 h-4" />
            <span className="max-sm:sr-only">اطلاعات سپیدار</span>
          </button>
        )}
        {warr !== null && (
          <button type="button" onClick={() => setPanel('warranty')} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 cursor-pointer" data-extra-warranty>
            <ShieldCheck className="w-4 h-4" />
            گارانتی‌ها
            <span className="bg-teal-600 text-white rounded-full px-1.5 min-w-[18px] text-center text-[10px]">{toPersianDigits(warr.length)}</span>
          </button>
        )}
        {sup !== null && (
          <button type="button" onClick={() => setPanel('support')} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 cursor-pointer" data-extra-support>
            <Headset className="w-4 h-4" />
            پشتیبانی
            <span className="bg-sky-600 text-white rounded-full px-1.5 min-w-[18px] text-center text-[10px]">{toPersianDigits(sup.subs.length)}</span>
          </button>
        )}
      </div>
      {panel && (
        <Modal
          onTop="max"
          wide
          title={`${panel === 'sepidar' ? 'اطلاعات سپیدار' : panel === 'warranty' ? 'گارانتی‌ها' : 'پشتیبانی'} ${c.name}`}
          onClose={() => setPanel(null)}
          footer={<><span /><button type="button" onClick={() => setPanel(null)} className="px-5 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer" data-extra-close>بستن</button></>}
        >
          <div data-card-extra-window>
            {panel === 'sepidar' && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-3 space-y-2" data-sepidar-info>
          <div className="text-[11px] font-black text-rose-800">اطلاعات سپیدار</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {SEPIDAR_FIELDS.filter((f) => c.sepidarInfo?.[f.id]).map((f) => (
              <div key={f.id} className="bg-white border border-[#EBDBCE] rounded-xl px-3 py-2 min-w-0">
                <div className="text-[10px] font-black text-[#8C6F66]">{f.label}</div>
                <div className="text-xs font-bold text-[#3A241F] truncate">{toPersianDigits(sepidarValueText(f, c.sepidarInfo![f.id]))}</div>
              </div>
            ))}
          </div>
        </div>
            )}
            {panel === 'warranty' && warr !== null && (
        <section className="space-y-2" data-customer-warranties>
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-black text-xs text-[#3A241F] flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-teal-600" />گارانتی‌ها ({toPersianDigits(warr.length)})</h4>
            <button type="button" onClick={() => openWarranty({ type: 'new', customerId: c.id })} className="text-[11px] font-black text-teal-700 hover:underline cursor-pointer flex items-center gap-1"><Plus className="w-3.5 h-3.5" />ثبت گارانتی</button>
          </div>
          {warr.length === 0 ? (
            <div className="text-center text-[11px] text-gray-400 font-bold py-3 bg-white border border-[#EBDBCE] rounded-xl">برای این مشتری هنوز گارانتی ثبت نشده است.</div>
          ) : (
            warr.map((w) => {
              const sst = warrantyState(w);
              return (
                <button key={w.id} type="button" onClick={() => openWarranty({ type: 'customer', customerId: c.id })} className="w-full flex items-center justify-between gap-2 bg-white border border-[#EBDBCE] rounded-xl px-3 py-2 text-right hover:shadow-sm cursor-pointer">
                  <span className="min-w-0">
                    <span className="block text-xs font-black text-[#3A241F] truncate">{w.productName}</span>
                    <span className="block text-[10px] text-[#8C6F66]">{codeText(w.warrantyNo)} · {remainingText(w)}</span>
                  </span>
                  <span className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border ${STATE_LABEL[sst].cls}`}>{STATE_LABEL[sst].label}</span>
                </button>
              );
            })
          )}
        </section>
            )}
            {panel === 'support' && sup !== null && (
        <section className="space-y-2" data-customer-support>
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-black text-xs text-[#3A241F] flex items-center gap-1.5"><Headset className="w-4 h-4 text-teal-600" />پشتیبانی ({toPersianDigits(sup.subs.length)} اشتراک · {toPersianDigits(sup.tickets.filter(isOpenTicket).length)} درخواست باز)</h4>
            <span className="flex items-center gap-3">
              <button type="button" onClick={() => openSupport({ type: 'newTicket', customerId: c.id })} className="text-[11px] font-black text-teal-700 hover:underline cursor-pointer">درخواست</button>
              <button type="button" onClick={() => openSupport({ type: 'newSub', customerId: c.id })} className="text-[11px] font-black text-teal-700 hover:underline cursor-pointer flex items-center gap-1"><Plus className="w-3.5 h-3.5" />اشتراک</button>
            </span>
          </div>
          {sup.subs.length === 0 ? (
            <div className="text-center text-[11px] text-gray-400 font-bold py-3 bg-white border border-[#EBDBCE] rounded-xl">این مشتری پلن پشتیبانی ندارد.</div>
          ) : (
            sup.subs.map((x) => {
              const sst = subState(x);
              return (
                <div key={x.id} className="flex items-center justify-between gap-2 bg-white border border-[#EBDBCE] rounded-xl px-3 py-2 text-right">
                  <span className="min-w-0">
                    <span className="block text-xs font-black text-[#3A241F] truncate">{x.planName}</span>
                    <span className="block text-[10px] text-[#8C6F66]">{codeText(x.subNo)} · {subRemaining(x)}</span>
                  </span>
                  <span className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border ${SUB_STATE[sst].cls}`}>{SUB_STATE[sst].label}</span>
                </div>
              );
            })
          )}
        </section>
            )}
          </div>
        </Modal>
      )}
    </Modal>
  );
};
