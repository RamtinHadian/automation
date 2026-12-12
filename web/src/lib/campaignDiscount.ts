import { useEffect, useState } from 'react';
import { api } from './api';
import type { Campaign } from '../types';

export interface CampaignDiscount { percent: number; name: string; id: string; servicesOnly?: boolean }

const atTime = (day: string | undefined, time: string | undefined, fallback: string) => (day ? new Date(`${day}T${/^\d{1,2}:\d{2}$/.test(time || '') ? (time as string).padStart(5, '0') : fallback}:00`) : null);

/** Is this campaign's discount running right now (switched on, not cancelled/finished, between its start and end day + time)? */
export const discountRunning = (c: Campaign, at = new Date()) => {
  if (!c.discountOn || !(c.discountPercent && c.discountPercent > 0)) return false;
  if (c.status === 'CANCELLED' || c.status === 'INACTIVE' || c.status === 'COMPLETE') return false;
  const from = atTime(c.discountFrom, c.discountFromTime, '00:00');
  const to = atTime(c.discountTo, c.discountToTime, '23:59');
  if (from && at < from) return false;
  if (to && at > to) return false;
  return true;
};

/** The biggest running campaign discount for a customer (he must be among the campaign's customers), or null. */
export const campaignDiscountFor = (list: Campaign[], customerId: string | undefined, at = new Date()): CampaignDiscount | null => {
  if (!customerId) return null;
  let best: CampaignDiscount | null = null;
  for (const c of list) {
    if (!(c.customerIds || []).includes(customerId) || !discountRunning(c, at)) continue;
    const pct = Math.min(100, c.discountPercent || 0);
    if (!best || pct > best.percent) best = { percent: pct, name: c.name, id: c.id, servicesOnly: !!c.discountServicesOnly };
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
