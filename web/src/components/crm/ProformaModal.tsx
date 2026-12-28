import { CODE_LOCK_CLASS, CODE_LOCK_HINT, useWarehouseCodeLock } from '../../lib/warehouseCodes';
import { matchesScan } from '../../lib/productLabels';
import { ScanBarcode, Receipt } from 'lucide-react';
import { InvoiceBlock } from './InvoiceBlock';
import { canIssueInvoice } from '../../lib/invoice';
import { hasPendingWrites } from '../../lib/useServerSync';
import { PriceBox } from '../common/PriceBox';
import { enterNextKeyDown } from '../../lib/enterNext';
import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, FileDown, FileText, Image as ImageIcon, Link2, PackageSearch, Plus, Save, Send, Share2, ClipboardCheck, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { downloadBlob, renderProformaJpeg, renderProformaPdf } from '../../lib/proformaFile';
import { formatTaskDate } from '../../lib/taskDates';
import { useAppContext } from '../../context/AppContext';
import { approvalRequired, canApproveProforma, dealChain, proformaReleased } from '../../lib/proformaApproval';
import { defaultTaxPercent, issuersOf, MAIN_ISSUER_ID, officialProblems, titleFor } from '../../lib/proformaIssuer';
import { toPersianDigits } from '../../lib/jalali';
import { addDaysIso, DEFAULT_PROFORMA_TERMS, nextProformaNumber, openProformaPdf, proformaTotals } from '../../lib/proformaPdf';
import { normalizeTemplate } from '../../lib/proformaTemplates';
import { todayIso } from '../../lib/taskDates';
import { Customer, Deal, DealCampaign, ProformaFields, ProformaIssuer, ProformaItem, SystemSettings } from '../../types';
import { JalaliDateField } from '../tasks/TasksView';
import { formatMoney, fromDisplay, toDisplay, unitName } from '../../lib/money';
import { WarehousePicker, WarehouseProduct, LineStockNote } from './WarehousePicker';
import { DeliveryMinutesDialog } from '../minutes/DeliveryMinutesDialog';
import { ProformaShareDialog } from './ProformaShare';
import { fold, matchesQuery, titledName } from '../../lib/customerSearch';
import { CampaignPick, joinCampaign, useCampaignDiscount, useJoinableCampaigns } from '../../lib/campaignDiscount';
import { CampaignChoice } from './CampaignChoice';

const toman = formatMoney;
const parseNumber = (s: string) => {
  const latin = s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[^0-9]/g, '');
  return latin ? parseInt(latin, 10) : 0;
};

const field = 'w-full px-3 py-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-medium text-[#3A241F] outline-hidden focus:ring-2 focus:ring-violet-500/20';
const label = 'block text-[11px] font-black text-[#3A241F] mb-1.5';

/** Lines that are exactly the same (title, code, quantity, price, discount) are one line: earlier merges could leave the same line more than once. */
const dedupeLines = (list: ProformaItem[]): ProformaItem[] => {
  const seen = new Set<string>();
  return list.filter((l) => {
    const k = [(l.title || '').trim(), l.code || '', l.qty, l.unitPrice, l.discount || 0].join('|');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

export const ProformaModal: React.FC<{
  deal: Deal;
  allDeals: Deal[];
  customer?: Customer;
  settings: SystemSettings;
  issuerName: string;
  /** The discount management set for this kind of customer (percent), used when the deal has none yet. */
  defaultDiscount?: number;
  onClose: () => void;
  /** Called with the deal updated by the proforma (items, number, amount...). */
  onSave: (d: Deal) => void;
}> = ({ deal, allDeals, customer, settings, issuerName, defaultDiscount, onClose, onSave: onSaveProp }) => {
  // A proforma that is made for the first time starts with every OPEN opportunity of this customer as a line (this one first); the lines that are not wanted are removed.
  // A proforma that already has its lines keeps them.
  const OPEN = ['NEW', 'CONTACTED', 'PROPOSAL', 'NEGOTIATION'];
  // only what the person ticked goes in a proforma (the lines come with the deal); no other opportunity is pulled in by itself
  // the opportunities that came into THIS proforma (this one and the ones that were put under it): one line each, nothing else
  const ownLines = (): ProformaItem[] =>
    [deal, ...allDeals.filter((d) => d.mergedInto === deal.id)].map((d) => {
      const q = d.quantity && d.quantity > 0 ? d.quantity : 1;
      const amount = d.mergedAmount ?? d.amount ?? 0;
      return { title: d.title, qty: q, unitPrice: d.unitPrice ?? amount / q, code: d.productCode };
    });
  const removedDup = deal.items && deal.items.length ? deal.items.length - dedupeLines(deal.items).length : 0;
  const [pulled] = useState<Deal[]>(() => (true ? [] : allDeals.filter((d) => d.id !== deal.id && d.customerId === deal.customerId && OPEN.includes(d.stage) && !d.proformaNumber && !d.mergedInto && !(d.items && d.items.length))));
  const [items, setItems] = useState<ProformaItem[]>(() =>
    deal.items && deal.items.length
      ? dedupeLines(deal.items)
      : [deal, ...pulled].map((d) => ({ title: d.title, qty: d.quantity && d.quantity > 0 ? d.quantity : 1, unitPrice: d.unitPrice ?? (d.amount || 0) / (d.quantity && d.quantity > 0 ? d.quantity : 1), code: d.productCode }))
  );
  const [discountPercent, setDiscountPercent] = useState(deal.discountPercent ?? (deal.proformaNumber ? 0 : defaultDiscount || 0));
  // a running campaign discount of this customer is put in by itself (only for a proforma not yet issued whose discount was never set, and until the user types his own)
  const autoCampaign = useCampaignDiscount(customer?.id || deal.customerId);
  // the person may also put the customer into a running campaign right here (the campaign picker): the customer becomes its subscriber and the percent is given on this document
  const joinable = useJoinableCampaigns();
  const [pick, setPick] = useState<CampaignPick | null>(null);
  const pickWasSet = React.useRef(false);
  const campaign = pick ? { percent: pick.percent, name: pick.name, id: pick.id, servicesOnly: pick.servicesOnly } : autoCampaign;
  const joinedKey = React.useRef('');
  const onSave = (d: Deal) => {
    const cid = customer?.id || deal.customerId;
    if (pick && !pick.keep && cid && pick.percent > 0) {
      const key = `${pick.id}|${cid}|${pick.months}|${pick.percent}`;
      const c = joinable.find((x) => x.id === pick.id);
      if (c && joinedKey.current !== key) {
        joinedKey.current = key;
        joinCampaign(c, pick, cid).catch((e) => { joinedKey.current = ''; showToast(e instanceof Error ? e.message : 'اضافه شدن مشتری به کمپین انجام نشد.'); });
      }
    }
    onSaveProp(d);
  };
  const discountTouched = React.useRef(false);
  const pickFirst = React.useRef(true);
  useEffect(() => {
    if (pickFirst.current) { pickFirst.current = false; return; }
    if (pick) {
      pickWasSet.current = true;
      discountTouched.current = true;
      if (!pick.servicesOnly) setDiscountPercent(pick.percent);
    } else if (pickWasSet.current) {
      discountTouched.current = false;
      setDiscountPercent(deal.discountPercent ?? (deal.proformaNumber ? 0 : defaultDiscount || 0));
    }
  }, [pick?.id, pick?.percent, pick?.servicesOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  // a «services only» campaign never sets the overall percent: it puts a discount on each service line instead (see the effect below)
  const campaignApplied = !!campaign && !campaign.servicesOnly && (pick ? discountPercent >= campaign.percent : deal.discountPercent === undefined && !deal.proformaNumber && !discountTouched.current && discountPercent >= campaign.percent);
  useEffect(() => {
    if (campaign && !campaign.servicesOnly && deal.discountPercent === undefined && !deal.proformaNumber && !discountTouched.current) setDiscountPercent((cur) => Math.max(cur, campaign.percent));
  }, [campaign]); // eslint-disable-line react-hooks/exhaustive-deps
  // the warehouse: what is in stock and the prices of the product, to put next to each line
  const codeLocked = useWarehouseCodeLock();
  const [catalog, setCatalog] = useState<WarehouseProduct[]>([]);
  useEffect(() => {
    api.crmProducts().then((r) => setCatalog(r.products)).catch(() => setCatalog([]));
  }, []);
  // the last price given to this same customer for a product code (from their earlier proformas)
  const lastPriceFor = (code?: string) => {
    if (!code) return null;
    const earlier = allDeals
      .filter((d) => d.customerId === deal.customerId && d.id !== deal.id && d.items?.length)
      .sort((a, b) => (b.proformaAt || b.createdAt || '').localeCompare(a.proformaAt || a.createdAt || ''));
    for (const d of earlier) {
      const it = d.items!.find((x) => x.code === code && x.unitPrice);
      if (it) return { price: it.unitPrice, at: d.proformaAt || d.createdAt };
    }
    return null;
  };
  const [taxPercent, setTaxPercent] = useState(deal.taxPercent ?? defaultTaxPercent(settings));
  const [date, setDate] = useState(deal.proformaAt || todayIso());
  const [valid, setValid] = useState(deal.validUntil || addDaysIso(deal.proformaAt || todayIso(), settings.proformaValidDays || 7));
  const [terms, setTerms] = useState(deal.terms ?? settings.proformaTerms ?? DEFAULT_PROFORMA_TERMS);

  // the warehouse picker: it fills row `pickFor` (a number) or adds a new row ('new')
  const [pickFor, setPickFor] = useState<number | 'new' | null>(null);
  const priceFor = (p: WarehouseProduct) => lastPriceFor(p.code)?.price || (p.prices && p.prices[0] ? p.prices[0].amount : 0);
  // suggestions while a description is typed: the warehouse products that match the words, with price and stock (or «خدمات»)
  const [sugRow, setSugRow] = useState<number | null>(null);
  const catLines = useMemo(() => new Map(catalog.map((p) => [p.id, fold([p.code, p.title, p.group || ''].join(' '))])), [catalog]);
  const suggestionsFor = (text: string) => (text.trim() ? catalog.filter((p) => matchesQuery(catLines.get(p.id), text)).slice(0, 7) : []);
  const fillRow = (i: number, p: WarehouseProduct) => {
    setItems((cur) => cur.map((x, idx) => (idx === i ? { ...x, title: p.title, unit: p.unit, unitPrice: priceFor(p), code: p.code, qty: x.qty || 1 } : x)));
    setSugRow(null);
  };
  // a bar code scanner types the code and presses Enter: the product is added as a line (the same product again makes its count one more)
  const [scanText, setScanText] = useState('');
  const scanAdd = () => {
    const text = scanText.trim();
    if (!text) return;
    setScanText('');
    const p = catalog.find((x) => matchesScan(x, text));
    if (!p) { showToast(`کالایی با کد یا بارکد «${text}» پیدا نشد.`); return; }
    setItems((cur) => {
      const at = cur.findIndex((x) => x.code && x.code === p.code);
      if (at >= 0) return cur.map((x, i) => (i === at ? { ...x, qty: (x.qty || 0) + 1 } : x));
      const line = { title: p.title, qty: 1, unit: p.unit, unitPrice: priceFor(p), code: p.code };
      const last = cur[cur.length - 1];
      if (last && !last.title.trim() && !last.code && !last.unitPrice) return [...cur.slice(0, -1), line];
      return [...cur, line];
    });
  };
  const pickProduct = (p: WarehouseProduct, wh?: { id: string; title: string }) => {
    const line = { title: p.title, qty: 1, unit: p.unit, unitPrice: priceFor(p), code: p.code, warehouseId: wh?.id, warehouseTitle: wh?.title };
    setItems((cur) => {
      if (typeof pickFor === 'number' && cur[pickFor]) return cur.map((x, idx) => (idx === pickFor ? { ...x, ...line, qty: x.qty || 1 } : x));
      const last = cur[cur.length - 1];
      // an empty last row is used instead of leaving it blank above the new one
      if (last && !last.title.trim() && !last.code && !last.unitPrice) return [...cur.slice(0, -1), line];
      return [...cur, line];
    });
    setPickFor(null);
  };

  // Every text on the invoice can be changed here; what is typed is kept with this proforma.
  const tpl = useMemo(() => normalizeTemplate(settings.proformaTemplate), [settings.proformaTemplate]);
  // Which company issues it: the organisation itself or another company / office (official or not).
  const issuers = issuersOf(settings);
  const [issuerId, setIssuerId] = useState(deal.proformaIssuerId && issuers.some((i) => i.id === deal.proformaIssuerId) ? deal.proformaIssuerId : MAIN_ISSUER_ID);
  const issuer = issuers.find((i) => i.id === issuerId) || issuers[0];
  const official = issuer.kind === 'OFFICIAL';
  // every company counts its own proformas (with its own prefix)
  const numberFor = (iss: ProformaIssuer) => {
    const pre = iss.numberPrefix || '';
    const same = allDeals
      .filter((d) => (d.proformaIssuerId || MAIN_ISSUER_ID) === iss.id)
      .map((d) => ({ ...d, proformaNumber: pre && d.proformaNumber?.startsWith(pre) ? d.proformaNumber.slice(pre.length) : d.proformaNumber }));
    return pre + nextProformaNumber(same, tpl);
  };
  // an official proforma is headed «پیش‌فاکتور رسمی» unless the admin gave the template its own title
  const defaultTitleFor = (iss: ProformaIssuer) => titleFor(iss, tpl.title);
  const [number, setNumber] = useState(deal.proformaNumber || numberFor(issuer));
  const [f, setF] = useState<Required<Omit<ProformaFields, 'showStamp' | 'showSignature'>>>(() => {
    const o = deal.proformaFields || {};
    return {
      title: o.title ?? defaultTitleFor(issuer),
      subject: o.subject ?? deal.title,
      sellerName: issuer.name,
      sellerAddress: issuer.address ?? '',
      sellerPhone: issuer.phone ?? '',
      sellerEconomicCode: issuer.economicCode ?? '',
      sellerNationalId: issuer.nationalId ?? '',
      sellerRegistrationNumber: issuer.registrationNumber ?? '',
      sellerPostalCode: issuer.postalCode ?? '',
      sellerProvince: issuer.province ?? '',
      sellerCounty: issuer.county ?? '',
      sellerCity: issuer.city ?? '',
      buyerProvince: o.buyerProvince ?? customer?.province ?? '',
      buyerCounty: o.buyerCounty ?? '',
      buyerCity: o.buyerCity ?? customer?.city ?? '',
      paymentType: o.paymentType ?? 'CASH',
      buyerName: o.buyerName ?? titledName(customer, deal.customerName),
      buyerCompany: o.buyerCompany ?? customer?.company ?? '',
      buyerPhones: o.buyerPhones ?? (customer?.phones || []).join('، '),
      buyerAddress: o.buyerAddress ?? customer?.address ?? '',
      buyerEmail: o.buyerEmail ?? customer?.email ?? '',
      buyerNationalId: o.buyerNationalId ?? (customer?.kind === 'COMPANY' ? customer.nationalId : customer?.nationalCode) ?? '',
      buyerEconomicCode: o.buyerEconomicCode ?? customer?.economicCode ?? '',
      buyerPostalCode: o.buyerPostalCode ?? customer?.postalCode ?? '',
      bankInfo: o.bankInfo ?? issuer.bankInfo ?? '',
      footerText: o.footerText ?? tpl.footerText,
    };
  });
  const setField = (k: Exclude<keyof ProformaFields, 'showStamp' | 'showSignature' | 'paymentType'>, v: string) => setF((p) => ({ ...p, [k]: v }));
  const changeIssuer = (id: string) => {
    const iss = issuers.find((i) => i.id === id);
    if (!iss) return;
    setIssuerId(id);
    setF((p) => ({
      ...p,
      title: p.title === defaultTitleFor(issuer) ? defaultTitleFor(iss) : p.title,
      sellerName: iss.name,
      sellerAddress: iss.address ?? '',
      sellerPhone: iss.phone ?? '',
      sellerEconomicCode: iss.economicCode ?? '',
      sellerNationalId: iss.nationalId ?? '',
      sellerRegistrationNumber: iss.registrationNumber ?? '',
      sellerPostalCode: iss.postalCode ?? '',
      sellerProvince: iss.province ?? '',
      sellerCounty: iss.county ?? '',
      sellerCity: iss.city ?? '',
      bankInfo: iss.bankInfo ?? '',
    }));
    if (!deal.proformaNumber) setNumber(numberFor(iss));
    if (iss.taxPercent !== undefined) setTaxPercent(iss.taxPercent);
  };
  // The stamp and the signature picture of the company are optional on each proforma.
  const [showStamp, setShowStamp] = useState(deal.proformaFields?.showStamp !== false);
  const [showSignature, setShowSignature] = useState(deal.proformaFields?.showSignature !== false);
  // ---- send straight to the customer's Telegram / Bale ----
  const { showToast, currentUser, staffList } = useAppContext();
  const nameOf = (id: string) => staffList.find((u) => u.id === id)?.fullName || 'تأییدکننده';
  // CEO approval: with the setting on, only an approved proforma may be printed or sent
  const required = approvalRequired(settings, issuerId);
  const isCeo = canApproveProforma(currentUser, settings, issuerId, deal);
  const chain = dealChain(deal, settings, issuerId);
  const released = proformaReleased({ ...deal, proformaIssuerId: issuerId }, settings);
  const approval = deal.proformaApproval;
  const [msgr, setMsgr] = useState<{ telegram: boolean; bale: boolean } | null>(null);
  const [chat, setChat] = useState({ telegram: customer?.telegramChatId || '', bale: customer?.baleChatId || '' });
  const [sending, setSending] = useState<string | null>(null);
  useEffect(() => {
    api.msgrStatus().then(setMsgr).catch(() => {});
  }, []);
  const numberTaken =  !!number.trim() && allDeals.some((d) => d.id !== deal.id && d.proformaNumber === number.trim());

  const totals = useMemo(() => proformaTotals(items, discountPercent, taxPercent), [items, discountPercent, taxPercent]);
  const patchItem = (i: number, u: Partial<ProformaItem>) => setItems((p) => p.map((x, idx) => (idx === i ? { ...x, ...u } : x)));
  // a running «services only» campaign: each service line (a product the warehouse marks as a service) gets the campaign percent as its own row discount; it follows the line's
  // quantity and price until the person types a discount of his own on that line. Goods and free-text lines are never touched. Only for a proforma not yet issued.
  const svcCampaign = campaign?.servicesOnly && (pick || !deal.proformaNumber) ? campaign : null;
  const campaignSvcPercent = svcCampaign?.percent;
  useEffect(() => {
    if (campaignSvcPercent === undefined) {
      // the campaign was taken off this document: the row discounts it had put in go too
      if (pickWasSet.current) setItems((cur) => (cur.some((it) => it.campaignDiscount) ? cur.map((it) => (it.campaignDiscount ? { ...it, discount: undefined, campaignDiscount: undefined } : it)) : cur));
      return;
    }
    if (!catalog.length) return;
    const isSvc = (code?: string) => !!code && catalog.some((p) => p.code === code && p.kind === 'service');
    setItems((cur) => {
      let changed = false;
      const next = cur.map((it) => {
        if (!isSvc(it.code)) return it;
        if ((it.discount || 0) > 0 && !it.campaignDiscount) return it; // the person's own discount stays
        const d = Math.round((Math.max(0, it.qty * it.unitPrice) * campaignSvcPercent) / 100);
        if (it.campaignDiscount && (it.discount || 0) === d) return it;
        changed = true;
        return { ...it, discount: d, campaignDiscount: true };
      });
      return changed ? next : cur;
    });
  }, [campaignSvcPercent, catalog, items]);
  const okItems = items.filter((i) => i.title.trim() && i.qty > 0);
  const problems = official ? officialProblems(f, okItems) : [];

  // what the campaign gave on this document (for the campaign report): the percent part of the discount, or the discounts of the service lines
  const campaignRecord: DealCampaign | undefined = (() => {
    if (!campaign) return pickWasSet.current ? undefined : deal.campaign;
    const svc = items.filter((i) => i.campaignDiscount).reduce((s, i) => s + (i.discount || 0), 0);
    if (campaign.servicesOnly) return pick || svc > 0 ? { id: campaign.id, name: campaign.name, percent: campaign.percent, amount: svc } : deal.campaign;
    return pick || campaignApplied ? { id: campaign.id, name: campaign.name, percent: campaign.percent, amount: totals.discount } : deal.campaign;
  })();

  const build = (): Deal => ({
    ...deal,
    campaign: campaignRecord,
    items: okItems.map((i) => ({ ...i, title: i.title.trim() })),
    discountPercent,
    taxPercent,
    proformaAt: date,
    validUntil: valid,
    terms,
    proformaNumber: number.trim() || nextProformaNumber(allDeals, tpl),
    proformaFields: (({ sellerName, sellerAddress, sellerPhone, sellerEconomicCode, sellerNationalId, sellerRegistrationNumber, sellerPostalCode, sellerProvince, sellerCounty, sellerCity, ...rest }) => ({ ...rest, showStamp, showSignature }))(f),
    proformaIssuerId: issuerId,
    // the opportunity keeps its OWN amount (quantity x unit price that the person wrote); the proforma's total (all lines, tax, discount) stays on the proforma
    amount: deal.unitPrice !== undefined && deal.amount > 0 ? deal.amount : totals.payable,
  });

  const sendTo = async (ch: 'telegram' | 'bale', format: 'pdf' | 'jpg' = 'pdf') => {
    if (!okItems.length || !released) return;
    if (problems.length) {
      showToast('اطلاعات پیش‌فاکتور رسمی کامل نیست: ' + problems.join('، '));
      return;
    }
    if (!customer) {
      showToast('برای ارسال، فرصت باید به یک مشتری وصل باشد.');
      return;
    }
    setSending(ch);
    try {
      const next = build();
      onSave(next);
      const blob = format === 'jpg' ? await renderProformaJpeg({ deal: next, customer, settings, issuerName }) : await renderProformaPdf({ deal: next, customer, settings, issuerName });
      const caption = toPersianDigits(`پیش‌فاکتور شمارهٔ ${next.proformaNumber}\nمبلغ قابل پرداخت: ${toman(totals.payable)} ${unitName()}\nاعتبار تا: ${formatTaskDate(valid)}`);
      await api.msgrSendFile({ channel: ch, chatId: chat[ch].trim(), customerId: customer.id, caption, file: blob, filename: `${next.proformaNumber || 'proforma'}.${format}` });
      showToast(`پیش‌فاکتور در ${ch === 'bale' ? 'بله' : 'تلگرام'} ارسال شد.`);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'ارسال نشد.');
    } finally {
      setSending(null);
    }
  };

  const copyLink = async (ch: 'telegram' | 'bale') => {
    if (!customer) return;
    try {
      const { link } = await api.msgrLink(ch, customer.id);
      if (!link) {
        showToast('اول در تنظیمات، ربات را بررسی اتصال کنید تا لینک ساخته شود.');
        return;
      }
      await navigator.clipboard.writeText(link);
      showToast('لینک اتصال کپی شد؛ آن را برای مشتری بفرستید.');
    } catch {
      showToast('کپی لینک ممکن نشد.');
    }
  };

  const decide = (status: 'PENDING' | 'APPROVED' | 'REJECTED') => {
    if (!okItems.length) return;
    if (status !== 'REJECTED' && problems.length) {
      showToast('اطلاعات پیش‌فاکتور رسمی کامل نیست: ' + problems.join('، '));
      return;
    }
    let note = '';
    if (status === 'REJECTED') {
      const answer = window.prompt('دلیل رد پیش‌فاکتور (اختیاری):', '');
      if (answer === null) return;
      note = answer.trim();
    }
    const base = build();
    // a chain of approvers: an approval that is not the last one only passes the proforma on to the next person (it stays «waiting»)
    const stepNow = deal.proformaApproval?.step || 0;
    const middle = status === 'APPROVED' && chain.length > 0 && stepNow + 1 < chain.length && deal.proformaApproval?.status === 'PENDING';
    const next: Deal = middle
      ? { ...base, proformaApproval: { ...(deal.proformaApproval || {}), status: 'PENDING', decision: 'APPROVED', chain, step: stepNow + 1, steps: [...(deal.proformaApproval?.steps || []), { id: currentUser.id, name: currentUser.fullName, status: 'APPROVED', at: new Date().toISOString() }] } }
      : { ...base, proformaApproval: { ...(deal.proformaApproval || {}), status, ...(note ? { note } : {}) } };
    onSave(next);
    if (middle) {
      showToast(`تایید شما ثبت شد؛ پیش‌فاکتور برای ${nameOf(chain[stepNow + 1])} (مرحلهٔ ${toPersianDigits(stepNow + 2)} از ${toPersianDigits(chain.length)}) فرستاده شد.`);
      onClose();
      return;
    }
    showToast(
      status === 'PENDING' ? 'پیش‌فاکتور برای تایید مدیرعامل فرستاده شد.' : status === 'APPROVED' ? 'پیش‌فاکتور تایید شد؛ مهر و امضای مدیرعامل درج شد.' : 'پیش‌فاکتور رد شد.'
    );
    // approved: the next step is sending it to the customer on his networks (the window closes after that)
    if (status === 'APPROVED' && customer) {
      setShareDeal(next);
      return;
    }
    onClose();
  };

  // «ذخیره و دریافت JPG»: saves the proforma and downloads the invoice as one picture
  const [jpgBusy, setJpgBusy] = useState(false);
  const [deliveryDeal, setDeliveryDeal] = useState<Deal | null>(null);
  // after approval (and on demand) the proforma is offered for sending on every network of the customer
  const [shareDeal, setShareDeal] = useState<Deal | null>(null);
  // «تبدیل به فاکتور»: the proforma is saved first (the server issues the invoice from the saved copy), then the invoice window opens on it
  const [invoiceDeal, setInvoiceDeal] = useState<{ deal: Deal; ready: boolean } | null>(null);
  const toInvoice = () => {
    if (problems.length) { showToast('اطلاعات پیش‌فاکتور رسمی کامل نیست: ' + problems.join('، ')); return; }
    const next = build();
    onSave(next);
    setInvoiceDeal({ deal: next, ready: false });
    const started = Date.now();
    const wait = () => (Date.now() - started > 8000 || (Date.now() - started > 900 && !hasPendingWrites()) ? setInvoiceDeal((x) => (x ? { ...x, ready: true } : x)) : window.setTimeout(wait, 250));
    window.setTimeout(wait, 250);
  };
  const saveJpg = async () => {
    if (!okItems.length || jpgBusy) return;
    if (problems.length) {
      showToast('اطلاعات پیش‌فاکتور رسمی کامل نیست: ' + problems.join('، '));
      return;
    }
    setJpgBusy(true);
    try {
      const next = build();
      onSave(next);
      const blob = await renderProformaJpeg({ deal: next, customer, settings, issuerName });
      downloadBlob(blob, `${next.proformaNumber || 'proforma'}.jpg`);
      showToast('تصویر JPG پیش‌فاکتور ساخته و دریافت شد.');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'ساخت JPG ممکن نشد.');
    } finally {
      setJpgBusy(false);
    }
  };

  const save = (pdf: boolean) => {
    if (!okItems.length) return;
    if (pdf && problems.length) {
      showToast('اطلاعات پیش‌فاکتور رسمی کامل نیست: ' + problems.join('، '));
      return;
    }
    const next = build();
    onSave(next);
    if (pdf) openProformaPdf(next, customer, settings, issuerName);
    onClose();
  };

  return (
    <>
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3" onMouseDown={onClose} onKeyDown={enterNextKeyDown}>
      <div dir="rtl" onMouseDown={(e) => e.stopPropagation()} className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col border border-[#EBDBCE] text-right">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EBDBCE]">
          <h3 className="font-black text-sm text-[#3A241F] flex items-center gap-2">
            <FileText className="w-4 h-4 text-violet-600" />
            پیش‌فاکتور «{deal.title}»{deal.proformaNumber ? ` — ${toPersianDigits(deal.proformaNumber)}` : ''}
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 text-[#8C6F66] hover:text-[#3A241F] rounded-xl cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {(
            <div className="rounded-2xl border border-[#EBDBCE] bg-[#FDFAF7] px-4 py-3 flex flex-wrap items-center gap-3">
              <label className="text-xs font-black text-[#3A241F]">پیش‌فاکتور با نام کدام شرکت صادر شود؟</label>
              <select className={`${field} sm:max-w-xs`} value={issuerId} onChange={(e) => changeIssuer(e.target.value)}>
                {issuers.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label} — {i.kind === 'OFFICIAL' ? 'رسمی' : 'غیررسمی'}
                  </option>
                ))}
              </select>
              <span className={`text-[11px] font-black rounded-full px-3 py-1 border ${official ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                {official ? 'پیش‌فاکتور رسمی (با شناسه‌های مالیاتی)' : 'پیش‌فاکتور غیررسمی'}
              </span>
            </div>
          )}
          {official && problems.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-bold leading-6 text-amber-900">
              برای پیش‌فاکتور رسمی این موارد را تکمیل کنید (مشخصات فروشنده را در «کنسول مدیریت ← تنظیمات ← پیش‌فاکتور» پر کنید؛ مشخصات خریدار و ردیف‌ها همین‌جا): {problems.join('، ')}.
            </div>
          )}
          {required && (
            <div
              className={`rounded-2xl border px-4 py-3 text-xs font-bold leading-6 ${
                approval?.status === 'APPROVED'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : approval?.status === 'REJECTED'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              {approval?.status === 'APPROVED' ? (
                <>تایید شد توسط {approval.decidedByName || 'مدیرعامل'}؛ مهر و امضا درج شده و می‌توانید پیش‌فاکتور را چاپ یا ارسال کنید.</>
              ) : approval?.status === 'REJECTED' ? (
                <>رد شد توسط {approval.decidedByName || 'مدیرعامل'}{approval.note ? `: ${approval.note}` : ''}. پس از اصلاح می‌توانید دوباره برای تایید بفرستید.</>
              ) : approval?.status === 'PENDING' ? (
                <>{chain.length > 1 ? `در انتظار تایید ${nameOf(chain[approval.step || 0])} (مرحلهٔ ${toPersianDigits((approval.step || 0) + 1)} از ${toPersianDigits(chain.length)})` : 'در انتظار تایید مدیرعامل'}{approval.requestedByName ? ` (ارسال‌کننده: ${approval.requestedByName})` : ''}. {isCeo ? ' شما می‌توانید قبل از تایید، هر بخشی از پیش‌فاکتور (ردیف‌ها، قیمت، تخفیف، مالیات، مشخصات خریدار و ...) را تغییر دهید؛ «تایید و آمادهٔ ارسال» همین نسخهٔ اصلاح‌شده را امضا می‌کند. تیک‌های «مهر شرکت» و «امضا» (پایین‌تر در همین پنجره) را هم شما تعیین می‌کنید: هر کدام را نزنید روی پیش‌فاکتور درج نمی‌شود.' : ' چاپ و ارسال پس از تایید ممکن می‌شود.'}</>
              ) : (
                <>این پیش‌فاکتور پیش از ارسال باید مدیرعامل تایید کند؛ پس از تایید، مهر و امضای مدیرعامل خودکار درج می‌شود.</>
              )}
            </div>
          )}
          {required && chain.length > 1 && (
            <div className="rounded-2xl border border-[#EBDBCE] bg-[#FDFAF7] px-4 py-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-black text-[#3A241F]" data-approval-chain>
              <span className="text-[#8C6F66]">مراحل تایید:</span>
              {chain.map((id, i) => {
                const done = (approval?.steps || []).find((x, k) => k === i && x.status === 'APPROVED');
                const cur = approval?.status === 'PENDING' && (approval.step || 0) === i;
                const rejected = approval?.status === 'REJECTED' && (approval.steps || [])[i]?.status === 'REJECTED';
                return (
                  <React.Fragment key={id + i}>
                    {i > 0 && <span className="text-[#C9B8AE]">←</span>}
                    <span className={`rounded-full border px-2.5 py-0.5 ${done || (approval?.status === 'APPROVED') ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : rejected ? 'bg-rose-50 border-rose-300 text-rose-800' : cur ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-white border-[#EBDBCE] text-[#8C6F66]'}`}>
                      {toPersianDigits(i + 1)}. {nameOf(id)}{done || approval?.status === 'APPROVED' ? ' ✓' : rejected ? ' ✕' : ''}
                    </span>
                  </React.Fragment>
                );
              })}
            </div>
          )}
          {(allDeals.some((d) => d.mergedInto === deal.id) || items.length > 1) && (
            <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-[11px] font-bold text-violet-900 leading-6 flex flex-wrap items-center gap-2" data-proforma-rebuild>
              اگر ردیف‌ها بیش از فرصت‌های همین پیش‌فاکتور (خود این فرصت و فرصت‌هایی که زیرش آمده‌اند) است:
              <button type="button" onClick={() => setItems(ownLines())} className="px-3 py-1 rounded-lg bg-violet-600 text-white font-black cursor-pointer">فقط ردیف همین فرصت (و فرصت‌های زیرش) بماند</button>
            </div>
          )}
          {removedDup > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 leading-6" data-proforma-dedup>
              {toPersianDigits(removedDup)} ردیف کاملاً تکراری (همان کالا، تعداد و قیمت) برداشته شد. اگر لازم بود، با «افزودن ردیف» برگردانید.
            </div>
          )}
          {pulled.length > 0 && !deal.items?.length && (
            <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-[11px] font-bold text-violet-900 leading-6" data-proforma-pulled>
              {toPersianDigits(pulled.length)} فرصت بازِ دیگر این مشتری هم به‌عنوان ردیف آمد. ردیف‌هایی را که نمی‌خواهید با «حذف» بردارید.
            </div>
          )}
          <div className="space-y-2">
            {items.map((it, i) => (
              <div key={i} className="rounded-2xl border border-[#EBDBCE] p-3 space-y-2" style={{ background: `color-mix(in srgb, var(--theme-badge-bg, #F6D9CD) ${items.length > 1 ? Math.round(85 - (i / (items.length - 1)) * 75) : 70}%, #fff)` }}>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      className={field}
                      placeholder="شرح کالا یا خدمات * (برای پیشنهاد از انبار بنویسید)"
                      value={it.title}
                      onChange={(e) => { patchItem(i, { title: e.target.value }); setSugRow(i); }}
                      onFocus={() => setSugRow(i)}
                      onBlur={() => setSugRow((r) => (r === i ? null : r))}
                      onKeyDown={(e) => { if (e.key === 'Escape') setSugRow(null); }}
                      autoComplete="off"
                      data-title-input
                    />
                    {sugRow === i && (() => {
                      const list = suggestionsFor(it.title).filter((p) => !(p.code && p.code === it.code && p.title === it.title));
                      if (list.length === 0) return null;
                      return (
                        <div className="absolute z-30 inset-x-0 top-full mt-1 rounded-xl border border-[#EBDBCE] bg-white shadow-xl overflow-hidden" data-title-suggestions>
                          {list.map((p) => {
                            const price = priceFor(p);
                            return (
                              <button key={p.id} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => fillRow(i, p)} className="w-full text-right flex items-center justify-between gap-3 px-3 py-2 hover:bg-violet-50 cursor-pointer border-b border-[#EBDBCE]/50 last:border-b-0">
                                <span className="min-w-0">
                                  <span className="block text-xs font-black text-[#3A241F] truncate">{p.title}</span>
                                  <span className="block text-[10px] font-bold text-[#8C6F66] truncate" dir="ltr">{p.code}{p.group ? ` · ${p.group}` : ''}</span>
                                </span>
                                <span className="shrink-0 text-left">
                                  <span className="block text-[11px] font-black text-violet-700">{price ? `${toman(price)} ${unitName()}` : 'بدون قیمت'}</span>
                                  {p.kind === 'service' ? (
                                    <span className="block text-[10px] font-black text-sky-700">خدمات</span>
                                  ) : p.noStock ? null : (
                                    <span className={`block text-[10px] font-bold ${p.total > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>موجودی: {toPersianDigits(p.total)} {p.unit}</span>
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                  <button type="button" onClick={() => setPickFor(i)} className="shrink-0 flex items-center gap-1 px-2.5 py-2 rounded-xl text-[11px] font-black text-violet-700 bg-violet-50 hover:bg-violet-100 cursor-pointer" title="پر کردن این ردیف از انبار" data-row-from-warehouse>
                    <PackageSearch className="w-3.5 h-3.5" />
                    <span className="max-sm:sr-only">از انبار</span>
                  </button>
                  <button
                    type="button"
                    disabled={items.length === 1}
                    onClick={() => setItems((p) => p.filter((_, idx) => idx !== i))}
                    className="p-2 text-rose-500 hover:bg-rose-50 rounded-xl disabled:opacity-30 cursor-pointer"
                    title="حذف ردیف"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-[84px_104px_minmax(0,1.5fr)_minmax(0,1fr)] gap-2">
                  <div>
                    <label className={label}>تعداد</label>
                    <input className={field} inputMode="numeric" value={it.qty ? toPersianDigits(it.qty) : ''} onChange={(e) => patchItem(i, { qty: parseNumber(e.target.value) })} />
                  </div>
                  <div>
                    <label className={label}>واحد</label>
                    <input className={field} placeholder="عدد، ماه، ..." value={it.unit || ''} onChange={(e) => patchItem(i, { unit: e.target.value })} />
                  </div>
                  <div>
                    <label className={label}>قیمت واحد ({unitName()})</label>
                    <PriceBox value={it.unitPrice ? String(toDisplay(it.unitPrice)) : ''} onChange={(d) => patchItem(i, { unitPrice: fromDisplay(Number(d) || 0) })} className={field} prices={catalog.find((x) => x.code && x.code === it.code)?.prices || []} onPick={(a) => patchItem(i, { unitPrice: a })} />
                  </div>
                  <div>
                    <label className={label}>تخفیف ردیف ({unitName()})</label>
                    <input className={field} inputMode="numeric" value={it.discount ? toman(it.discount) : ''} onChange={(e) => patchItem(i, { discount: fromDisplay(parseNumber(e.target.value)), campaignDiscount: false })} />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input className={field + (codeLocked(it.code, it.title) ? CODE_LOCK_CLASS : '')} dir="ltr" placeholder={official ? 'شناسه کالا / خدمت (لازم)' : 'شناسه / کد کالا (اختیاری)'} value={it.code || ''} readOnly={codeLocked(it.code, it.title)} title={codeLocked(it.code, it.title) ? CODE_LOCK_HINT : undefined} onChange={(e) => patchItem(i, { code: e.target.value })} />
                  <LineStockNote product={catalog.find((x) => x.code && x.code === it.code)} qty={Number(it.qty) || 0} warehouseId={it.warehouseId} warehouseTitle={it.warehouseTitle} />
                  <input className={`${field} sm:col-span-2`} placeholder="توضیح بیشتر (اختیاری)" value={it.description || ''} onChange={(e) => patchItem(i, { description: e.target.value })} />
                </div>
                {(() => {
                  const p = catalog.find((x) => x.code && x.code === it.code);
                  if (!p) return null;
                  const last = lastPriceFor(it.code);
                  return (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px] font-bold" data-item-hints>
                      {p.kind === 'service' ? <span className="text-sky-700">خدمات (موجودی ندارد)</span> : p.noStock ? null : <span className={p.total <= 0 || p.total < (it.qty || 0) ? 'text-rose-600' : 'text-emerald-700'}>موجودی انبار: {toPersianDigits(p.total)} {p.unit}{p.total < (it.qty || 0) ? ' (کمتر از تعداد درخواستی)' : ''}</span>}
                      {last && <button type="button" onClick={() => patchItem(i, { unitPrice: last.price })} className="text-violet-700 underline cursor-pointer">آخرین قیمت به این مشتری: {formatMoney(last.price)}</button>}
                    </div>
                  );
                })()}
              </div>
            ))}
            <div className="flex flex-wrap gap-2" data-add-item-options>
              <div className="relative min-w-[180px] flex-1 max-w-xs" data-proforma-scan>
                <ScanBarcode className="w-4 h-4 text-violet-700 absolute right-3 top-1/2 -translate-y-1/2" />
                <input value={scanText} onChange={(e) => setScanText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); scanAdd(); } }} className={`${field} pr-9`} dir="ltr" placeholder="اسکن بارکد کالا (Enter)" autoComplete="off" data-scan-input />
              </div>
              <button type="button" onClick={() => setPickFor('new')} className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-black text-white bg-violet-600 hover:bg-violet-700 cursor-pointer" data-add-from-warehouse>
                <PackageSearch className="w-4 h-4" />
                <span className="max-sm:sr-only">افزودن کالا از انبار</span>
              </button>
              <button type="button" onClick={() => setItems((p) => [...p, { title: '', qty: 1, unitPrice: 0 }])} className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-black text-violet-700 bg-violet-50 hover:bg-violet-100 cursor-pointer" data-add-manual>
                <Plus className="w-4 h-4" />
                <span className="max-sm:sr-only">افزودن ردیف دستی</span>
              </button>
            </div>
          </div>

          <CampaignChoice customerId={customer?.id || deal.customerId} value={pick} onChange={setPick} />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className={label}>تخفیف کل (٪)</label>
              <input className={field} inputMode="numeric" value={discountPercent ? toPersianDigits(discountPercent) : ''} onChange={(e) => { discountTouched.current = true; setDiscountPercent(Math.min(100, parseNumber(e.target.value))); }} placeholder="۰" />
              {campaign && campaignApplied && <div className="mt-1 text-[10.5px] font-black text-fuchsia-700" data-campaign-discount>تخفیف کمپین «{campaign.name}» اعمال شد</div>}
              {svcCampaign && <div className="mt-1 text-[10.5px] font-black text-fuchsia-700" data-campaign-services-discount>تخفیف کمپین «{svcCampaign.name}» ({toPersianDigits(svcCampaign.percent)}٪) فقط روی ردیف‌های خدمات اعمال می‌شود.</div>}
            </div>
            <div>
              <label className={label}>مالیات (٪)</label>
              <input className={field} inputMode="numeric" value={taxPercent ? toPersianDigits(taxPercent) : ''} onChange={(e) => setTaxPercent(Math.min(100, parseNumber(e.target.value)))} placeholder="۰" />
            </div>
            <div>
              <label className={label}>تاریخ صدور</label>
              <JalaliDateField value={date} onChange={(v) => v && setDate(v)} />
            </div>
            <div>
              <label className={label}>اعتبار تا</label>
              <JalaliDateField value={valid} onChange={(v) => v && setValid(v)} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={label}>شمارهٔ پیش‌فاکتور</label>
              <input className={field} dir="ltr" value={number} onChange={(e) => setNumber(e.target.value)} />
              {numberTaken && <p className="text-[10px] font-bold text-rose-600 mt-1">این شماره برای پیش‌فاکتور دیگری استفاده شده است.</p>}
            </div>
            <div>
              <label className={label}>عنوان بالای برگه</label>
              <input className={field} value={f.title} onChange={(e) => setField('title', e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className={label}>موضوع</label>
              <input className={field} value={f.subject} onChange={(e) => setField('subject', e.target.value)} />
            </div>
          </div>

          <details className="rounded-2xl border border-[#EBDBCE] bg-[#FDFAF7] p-3">
            <summary className="cursor-pointer text-xs font-black text-[#3A241F]">مشخصات خریدار</summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
              <div><label className={label}>نام</label><input className={field} value={f.buyerName} onChange={(e) => setField('buyerName', e.target.value)} /></div>
              <div><label className={label}>شرکت</label><input className={field} value={f.buyerCompany} onChange={(e) => setField('buyerCompany', e.target.value)} /></div>
              <div><label className={label}>کد ملی / شناسه ملی</label><input className={field} value={f.buyerNationalId} onChange={(e) => setField('buyerNationalId', e.target.value)} /></div>
              <div><label className={label}>کد اقتصادی</label><input className={field} value={f.buyerEconomicCode} onChange={(e) => setField('buyerEconomicCode', e.target.value)} /></div>
              <div><label className={label}>کد پستی</label><input className={field} value={f.buyerPostalCode} onChange={(e) => setField('buyerPostalCode', e.target.value)} /></div>
              <div><label className={label}>تلفن</label><input className={field} value={f.buyerPhones} onChange={(e) => setField('buyerPhones', e.target.value)} /></div>
              <div><label className={label}>ایمیل</label><input className={field} dir="ltr" value={f.buyerEmail} onChange={(e) => setField('buyerEmail', e.target.value)} /></div>
              {official && <div><label className={label}>استان</label><input className={field} value={f.buyerProvince} onChange={(e) => setField('buyerProvince', e.target.value)} /></div>}
              {official && <div><label className={label}>شهرستان</label><input className={field} value={f.buyerCounty} onChange={(e) => setField('buyerCounty', e.target.value)} /></div>}
              {official && <div><label className={label}>شهر</label><input className={field} value={f.buyerCity} onChange={(e) => setField('buyerCity', e.target.value)} /></div>}
              <div className="sm:col-span-2"><label className={label}>نشانی</label><input className={field} value={f.buyerAddress} onChange={(e) => setField('buyerAddress', e.target.value)} /></div>
              {official && (
                <div className="sm:col-span-2 flex items-center gap-5 text-xs font-black text-[#3A241F]">
                  <span className="text-[#8C6F66]">شرایط فروش:</span>
                  {([['CASH', 'نقدی'], ['CREDIT', 'غیرنقدی']] as const).map(([k, t]) => (
                    <label key={k} className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name="pf-payment" checked={f.paymentType === k} onChange={() => setF((p) => ({ ...p, paymentType: k }))} className="accent-violet-600 w-4 h-4" />
                      {t}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </details>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border border-[#EBDBCE] bg-[#FDFAF7] px-4 py-3 text-xs font-black text-[#3A241F]">
            <span className="text-[#8C6F66]">در پیش‌فاکتور درج شود:</span>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" disabled={required && !released && !(isCeo && approval?.status === 'PENDING')} checked={showStamp} onChange={(e) => setShowStamp(e.target.checked)} className="accent-violet-600 w-4 h-4" />
              مهر شرکت
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" disabled={required && !released && !(isCeo && approval?.status === 'PENDING')} checked={showSignature} onChange={(e) => setShowSignature(e.target.checked)} className="accent-violet-600 w-4 h-4" />
              امضا
            </label>
          </div>

          <details className="rounded-2xl border border-[#EBDBCE] bg-[#FDFAF7] p-3">
            <summary className="cursor-pointer text-xs font-black text-[#3A241F]">اطلاعات پرداخت و پاورقی</summary>
            <div className="space-y-3 mt-3">
              <div><label className={label}>شماره حساب / شبا</label><textarea className={`${field} min-h-[56px] leading-6`} value={f.bankInfo} onChange={(e) => setField('bankInfo', e.target.value)} /></div>
              <div><label className={label}>متن پاورقی</label><input className={field} value={f.footerText} onChange={(e) => setField('footerText', e.target.value)} /></div>
            </div>
          </details>

          <div>
            <label className={label}>شرایط و توضیحات (هر خط یک مورد)</label>
            <textarea className={`${field} min-h-[80px] leading-6`} value={terms} onChange={(e) => setTerms(e.target.value)} />
          </div>

          {msgr && (msgr.telegram || msgr.bale) && (
            <details className="rounded-2xl border border-sky-200 bg-sky-50/50 p-3">
              <summary className="cursor-pointer text-xs font-black text-sky-900">ارسال مستقیم به تلگرام / بله</summary>
              <div className="space-y-3 mt-3">
                {(['bale', 'telegram'] as const).filter((ch) => msgr[ch]).map((ch) => (
                  <div key={ch} className="rounded-xl bg-white border border-[#EBDBCE] p-3 space-y-2">
                    <div className="text-[11px] font-black text-[#3A241F]">{ch === 'bale' ? 'بله' : 'تلگرام'}</div>
                    <input
                      className={field}
                      dir="ltr"
                      inputMode="numeric"
                      value={chat[ch]}
                      onChange={(e) => setChat((p) => ({ ...p, [ch]: e.target.value }))}
                      placeholder="شناسهٔ گفتگوی مشتری (خودکار پر می‌شود وقتی مشتری ربات را با لینک شما باز کند)"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={sending !== null || !okItems.length || !chat[ch].trim() || !released} onClick={() => sendTo(ch)} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-[11px] font-black text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-40 cursor-pointer">
                        <Send className="w-3.5 h-3.5" />
                        {sending === ch ? 'در حال ساخت و ارسال...' : 'ذخیره و ارسال PDF'}
                      </button>
                      <button type="button" disabled={sending !== null || !okItems.length || !chat[ch].trim() || !released} onClick={() => sendTo(ch, 'jpg')} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-[11px] font-black text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 cursor-pointer" data-send-jpg>
                        <Send className="w-3.5 h-3.5" />
                        <span className="max-sm:sr-only">ذخیره و ارسال JPG</span>
                      </button>
                      <button type="button" onClick={() => copyLink(ch)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-black text-[#3A241F] bg-white border border-[#EBDBCE] cursor-pointer">
                        <Link2 className="w-3.5 h-3.5" />
                        <span className="max-sm:sr-only">کپی لینک اتصال مشتری</span>
                      </button>
                    </div>
                  </div>
                ))}
                <p className="text-[10px] text-[#8C6F66] leading-5">ربات فقط به کسی پیام می‌دهد که آن را استارت کرده باشد. لینک اتصال را برای مشتری بفرستید؛ وقتی او باز کند، شناسه خودکار ثبت می‌شود.</p>
              </div>
            </details>
          )}

          <div className="rounded-2xl bg-[#FAF5F1] border border-[#EBDBCE] p-3 text-xs space-y-1">
            <div className="flex justify-between"><span>جمع مبلغ کل (بدون تخفیف)</span><b>{toman(totals.gross)}</b></div>
            <div className="flex justify-between"><span>مبلغ تخفیف داده‌شده</span><b>{totals.totalDiscount > 0 ? '−' : ''}{toman(totals.totalDiscount)}</b></div>
            <div className="flex justify-between"><span>مبلغ پس از تخفیف</span><b>{toman(totals.afterDiscount)}</b></div>
            {totals.tax > 0 && <div className="flex justify-between"><span>مالیات</span><b>{toman(totals.tax)}</b></div>}
            <div className="flex justify-between text-sm font-black text-violet-700 pt-1 border-t border-[#EBDBCE]"><span>قابل پرداخت پس از تخفیف{totals.tax > 0 ? ' و مالیات' : ''} ({unitName()})</span><span>{toman(totals.payable)}</span></div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-4 border-t border-[#EBDBCE] flex-wrap max-sm:flex-nowrap max-sm:px-3" data-icon-footer>
          <button type="button" onClick={onClose} title="بعداً" aria-label="بعداً" className="px-4 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer max-sm:px-3 max-sm:h-11 flex items-center justify-center gap-1.5"><Clock className="w-4 h-4 sm:hidden" /><span className="max-sm:sr-only">بعداً</span></button>
          <div className="flex gap-2 max-sm:flex-1 max-sm:justify-end">
            <button type="button" disabled={!okItems.length} onClick={() => save(false)} title="فقط ذخیره" aria-label="فقط ذخیره" className="px-4 py-2 rounded-xl text-xs font-black text-violet-700 bg-violet-50 hover:bg-violet-100 disabled:opacity-50 cursor-pointer max-sm:px-3 max-sm:h-11 flex items-center justify-center gap-1.5"><Save className="w-4 h-4 sm:hidden" /><span className="max-sm:sr-only">فقط ذخیره</span></button>
            {required && !released ? (
              approval?.status === 'PENDING' ? (
                isCeo ? (
                <>
                  <button type="button" disabled={!okItems.length} onClick={() => decide('REJECTED')} className="px-4 py-2 rounded-xl text-xs font-black text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 cursor-pointer">رد</button>
                  <button type="button" disabled={!okItems.length} onClick={() => decide('APPROVED')} className="px-5 py-2 rounded-xl text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 cursor-pointer">تایید و آمادهٔ ارسال</button>
                </>
                ) : (
                <span className="px-5 py-2 rounded-xl text-xs font-black text-amber-800 bg-amber-100 border border-amber-200">{chain.length > 1 ? `در انتظار تایید ${nameOf(chain[approval?.step || 0])}` : 'در انتظار تایید مدیرعامل'}</span>
                )
              ) : (
                <button type="button" disabled={!okItems.length} onClick={() => decide('PENDING')} className="px-5 py-2 rounded-xl text-xs font-black text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 cursor-pointer">
                  {approval?.status === 'REJECTED' ? 'ارسال دوباره برای تایید' : 'ارسال برای تایید'}
                </button>
              )
            ) : (
              <>
              {canIssueInvoice(currentUser) && !deal.invoice && <button type="button" disabled={!okItems.length} onClick={toInvoice} className="px-4 py-2 rounded-xl text-xs font-black text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 cursor-pointer max-sm:px-3 max-sm:h-11 flex items-center justify-center gap-1.5" title="ذخیره و تبدیل به فاکتور" aria-label="تبدیل به فاکتور" data-modal-to-invoice><Receipt className="w-4 h-4 sm:hidden" /><span className="max-sm:sr-only">تبدیل به فاکتور</span></button>}
              <button type="button" disabled={!okItems.length} onClick={() => save(true)} title="ذخیره و ساخت PDF" aria-label="ذخیره و ساخت PDF" className="px-5 py-2 rounded-xl text-xs font-black text-white bg-violet-600 hover:bg-violet-700 disabled:opacity-50 cursor-pointer max-sm:px-3 max-sm:h-11 flex items-center justify-center gap-1.5"><FileDown className="w-4 h-4 sm:hidden" /><span className="max-sm:sr-only">ذخیره و ساخت PDF</span></button>
              <button type="button" disabled={!okItems.length} onClick={() => { const next = build(); onSave(next); setDeliveryDeal(next); }} className="px-4 py-2 rounded-xl text-xs font-black text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-50 cursor-pointer max-sm:px-3 max-sm:h-11 flex items-center justify-center gap-1.5" title="صورتجلسه تحویل" aria-label="صورتجلسه تحویل" data-delivery-minutes><ClipboardCheck className="w-4 h-4 sm:hidden" /><span className="max-sm:sr-only">صورتجلسه تحویل</span></button>
              {customer && <button type="button" disabled={!okItems.length} onClick={() => { if (problems.length) { showToast('اطلاعات پیش‌فاکتور رسمی کامل نیست: ' + problems.join('، ')); return; } const next = build(); onSave(next); setShareDeal(next); }} className="px-4 py-2 rounded-xl text-xs font-black text-violet-800 bg-violet-50 hover:bg-violet-100 border border-violet-200 disabled:opacity-50 cursor-pointer max-sm:px-3 max-sm:h-11 flex items-center justify-center gap-1.5" title="ارسال در شبکه‌های مشتری" aria-label="ارسال در شبکه‌های مشتری" data-share-open><Share2 className="w-4 h-4 sm:hidden" /><span className="max-sm:sr-only">ارسال در شبکه‌های مشتری</span></button>}
              <button type="button" disabled={!okItems.length || jpgBusy} onClick={saveJpg} className="px-5 py-2 rounded-xl text-xs font-black text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 cursor-pointer max-sm:px-3 max-sm:h-11 flex items-center justify-center gap-1.5" title="ذخیره و دریافت JPG" aria-label="ذخیره و دریافت JPG" data-save-jpg><ImageIcon className={`w-4 h-4 sm:hidden ${jpgBusy ? 'animate-pulse' : ''}`} /><span className="max-sm:sr-only">{jpgBusy ? 'در حال ساخت JPG...' : 'ذخیره و دریافت JPG'}</span></button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
      {invoiceDeal && (
        <div className="fixed inset-0 z-[2147483200] bg-black/40 flex items-center justify-center p-3" onClick={() => setInvoiceDeal(null)} dir="rtl" data-modal-invoice-window>
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="text-sm font-black text-[#3A241F]">{customer?.name || deal.customerName} · پیش‌فاکتور {toPersianDigits(invoiceDeal.deal.proformaNumber || '')}</div>
            {invoiceDeal.ready ? <InvoiceBlock deal={invoiceDeal.deal} customer={customer} onChanged={() => { setInvoiceDeal(null); onClose(); }} /> : <div className="text-xs font-bold text-[#8C6F66] py-6 text-center">در حال ذخیرهٔ پیش‌فاکتور…</div>}
            <button type="button" onClick={() => setInvoiceDeal(null)} className="px-4 py-2 rounded-xl bg-white border border-[#EBDBCE] text-[#6E1B1B] text-xs font-black cursor-pointer">بستن</button>
          </div>
        </div>
      )}
      {shareDeal && customer && <ProformaShareDialog deal={shareDeal} customer={customer} settings={settings} issuerName={issuerName} onClose={() => { setShareDeal(null); onClose(); }} />}
      {deliveryDeal && <DeliveryMinutesDialog deal={deliveryDeal} customer={customer} issuerName={issuerName} onClose={() => setDeliveryDeal(null)} />}
      {pickFor !== null && <WarehousePicker askWarehouse products={catalog} priceFor={priceFor} onPick={pickProduct} onClose={() => setPickFor(null)} />}
    </>
  );
};
