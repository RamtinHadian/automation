import { useEffect, useState } from 'react';
import { api } from './api';
import { isoToJalaliParts, jalaliPartsToIso } from './taskDates';
import type { Campaign, CampaignDiscountMember } from '../types';

export interface CampaignDiscount { percent: number; name: string; id: string; servicesOnly?: boolean }

const atTime = (day: string | undefined, time: string | undefined, fallback: string) => (day ? new Date(`${day}T${/^\d{1,2}:\d{2}$/.test(time || '') ? (time as string).padStart(5, '0') : fallback}:00`) : null);

/** Is this campaign's own discount running right now (switched on, not cancelled/finished, between its start and end day + time)? */
export const discountRunning = (c: Campaign, at = new Date()) => {
  if (!c.discountOn || !(c.discountPercent && c.discountPercent > 0)) return false;
  if (c.status === 'CANCELLED' || c.status === 'INACTIVE' || c.status === 'COMPLETE') return false;
  const from = atTime(c.discountFrom, c.discountFromTime, '00:00');
  const to = atTime(c.discountTo, c.discountToTime, '23:59');
  if (from && at < from) return false;
  if (to && at > to) return false;
  return true;
};

/** The state of one subscriber's own window: not started yet, running, or over (then his discount is off by itself, whatever the campaign does). */
export type MemberState = 'SOON' | 'ACTIVE' | 'ENDED';
export const memberState = (m: Pick<CampaignDiscountMember, 'from' | 'fromTime' | 'to' | 'toTime'>, at = new Date()): MemberState => {
  const from = atTime(m.from, m.fromTime, '00:00');
  const to = atTime(m.to, m.toTime, '23:59');
  if (from && at < from) return 'SOON';
  if (to && at > to) return 'ENDED';
  return 'ACTIVE';
};

/** A day plus some Persian months (the day is kept, or the last day of a shorter month). */
export const addJalaliMonths = (iso: string, months: number): string => {
  const p = isoToJalaliParts(iso);
  if (!p) return iso;
  const total = p[0] * 12 + (p[1] - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  for (let d = p[2]; d >= 1; d--) {
    const out = jalaliPartsToIso(y, m, d);
    const back = isoToJalaliParts(out);
    if (back && back[1] === m && back[2] === d) return out;
  }
  return jalaliPartsToIso(y, m, 1);
};

/**
 * The biggest running campaign discount for a customer, or null.
 * A customer who is a subscriber of a campaign (discountMembers) gets that campaign's discount only inside HIS OWN window and with HIS OWN percent, even while
 * the campaign itself is still running; when his window is over the discount is off by itself. A customer who is only in the campaign's customer list (the older way)
 * gets the campaign's own percent while the campaign runs.
 */
export const campaignDiscountFor = (list: Campaign[], customerId: string | undefined, at = new Date()): CampaignDiscount | null => {
  if (!customerId) return null;
  let best: CampaignDiscount | null = null;
  for (const c of list) {
    if (!c.discountOn || c.status === 'CANCELLED' || c.status === 'INACTIVE') continue;
    const m = (c.discountMembers || []).find((x) => x.customerId === customerId);
    let pct = 0;
    if (m) {
      if (memberState(m, at) === 'ACTIVE') pct = Math.min(100, m.percent || 0);
    } else if ((c.customerIds || []).includes(customerId) && discountRunning(c, at)) {
      pct = Math.min(100, c.discountPercent || 0);
    }
    if (pct > 0 && (!best || pct > best.percent)) best = { percent: pct, name: c.name, id: c.id, servicesOnly: !!c.discountServicesOnly };
  }
  return best;
};

let cache: { at: number; list: Campaign[] } | null = null;
const load = async (): Promise<Campaign[]> => {
  if (cache && Date.now() - cache.at < 30000) return cache.list;
  try { const r = await api.campaignList(); cache = { at: Date.now(), list: r.campaigns || [] }; } catch { cache = { at: Date.now(), list: [] }; }
  return cache.list;
};
export const forgetCampaignCache = () => { cache = null; };

/** The campaign discount that applies to this customer right now (loaded from the server; none for who may not see campaigns). */
export const useCampaignDiscount = (customerId?: string): CampaignDiscount | null => {
  const [found, setFound] = useState<CampaignDiscount | null>(null);
  useEffect(() => {
    let live = true;
    if (!customerId) { setFound(null); return; }
    load().then((list) => { if (live) setFound(campaignDiscountFor(list, customerId)); });
    return () => { live = false; };
  }, [customerId]);
  return found;
};
