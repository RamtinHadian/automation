import type { StoredReport } from '../components/admin/AiSalesReport';
import { toWebpIfImage } from './imageWebp';
import type { AppNotification } from './notifications';
import { User, FileTransfer, AuditLog, SystemSettings, Department, Task, DailyReport, Customer, Deal, CrmActivity, Warranty, WarrantyClaim, SupportPlan, SupportSettings, SupportSub, SupportTicket, TicketStatus, WarrantySettings, ClaimStatus, ClaimResolution } from '../types';

const TOKEN_KEY = 'app_token_v6';

// Every browser tab keeps ITS OWN login (sessionStorage); localStorage only hands the last login to tabs opened later.
// With one shared token, signing in as somebody else in a second tab silently changed who the first tab acted as: the admin console
// then saved as an ordinary employee and the server answered «forbidden».
export const getToken = (): string | null => {
  try {
    const own = sessionStorage.getItem(TOKEN_KEY);
    if (own) return own;
    const shared = localStorage.getItem(TOKEN_KEY);
    if (shared) sessionStorage.setItem(TOKEN_KEY, shared); // this tab now belongs to that login
    return shared;
  } catch {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }
};

export const setToken = (token: string | null) => {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    /* storage unavailable */
  }
};

/** A key given to another program (the secret itself is never sent again after it was made). */
export interface ApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  actAs: string;
  actAsName: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  uses: number;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => {
  onUnauthorized = fn;
};

export interface VoipCall {
  id: string;
  startedAt: string;
  direction: 'in' | 'out' | 'internal';
  status: 'answered' | 'missed' | 'busy' | 'failed';
  ext: string;
  userId: string;
  userName: string;
  number: string;
  name: string;
  customerId: string;
  customerName: string;
  duration: number;
  /** The phone system recorded this call and the file is available. */
  hasRecording?: boolean;
  hasTranscript?: boolean;
}

export interface Announcement {
  id: string;
  title: string;
  text: string;
  important?: boolean;
  pinned?: boolean;
  authorId: string;
  authorName: string;
  createdAt: string;
  /** shown on top of every page until bannerUntil */
  banner?: boolean;
  bannerDays?: number;
  bannerUntil?: string;
  eventDate?: string;
}

/** One step in the life of an internal letter (who did what, to whom, when). */
export interface InternalLetterEvent {
  at: string;
  byId: string;
  byName: string;
  action: 'CREATED' | 'SENT' | 'FORWARDED' | 'DELIVERED' | 'RETURNED' | 'EDITED' | 'NOTE' | 'REPLY' | 'READ' | 'REFERRED' | 'ACTED' | 'ARCHIVED' | 'UNARCHIVED';
  toId?: string;
  toName?: string;
  note?: string;
  paraph?: string;
}

/** A referral («ارجاع») of an internal letter to one person, with the instruction and, later, what was done. */
export interface InternalLetterReferral {
  id: string;
  byId: string;
  byName: string;
  toId: string;
  toName: string;
  note?: string;
  at: string;
  status: 'PENDING' | 'DONE';
  doneAt?: string;
  doneNote?: string;
  /** the handwritten paraph (a small picture) put on the letter when it was referred */
  paraph?: string;
}

/** An internal letter («مکاتبهٔ داخلی»): climbs the organisation chart, every step is kept in the history. */
export interface IncomingLetter {
  id: string; number: string; subject: string; senderName: string; senderLetterNo?: string; letterDate?: string; receivedDate?: string; summary?: string; category?: string;
  registeredByName: string; createdAt: string; circulation?: { icId: string; number: string; at: string; byName: string; toName: string }[]; hasFile?: boolean; files?: { id: string; name: string; type: string; size: number; originalSize?: number; hasThumb?: boolean }[];
  referrals: { toId: string; toName: string; note?: string; at: string; byName: string; status: 'PENDING' | 'DONE'; doneAt?: string; doneNote?: string }[];
}

export interface ArchiveFolder { id: string; parentId: string; name: string }
export interface ArchiveItem { id: string; folderId: string; kind: 'incoming' | 'internal' | 'official'; refId: string; number?: string; subject?: string; party?: string; date?: string; note?: string; byName?: string; byId: string; at: string; mine: boolean }

export interface TaskFormField { id: string; label: string; type: 'text' | 'longtext' | 'number' | 'date' | 'select'; required?: boolean; options?: string[] }
export interface TaskForm { id: string; name: string; description?: string; assigneeId?: string; approverId?: string; priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'; dueDays: number; fields: TaskFormField[] }
export interface TaskAutoEvent { on: boolean; assigneeId?: string; dueDays: number }

export interface InternalLetter {
  id: string;
  /** set when the letter was put into circulation from the register of incoming letters */
  incomingRef?: { id: string; number: string; subject: string };
  number: string;
  subject: string;
  body: string;
  senderId: string;
  senderName: string;
  senderDept?: string;
  /** the writer's sample signature, copied into the letter when it was sent */
  senderSignature?: string;
  /** a letter written in the rich editor: the formatted body and the sheet's settings */
  bodyHtml?: string;
  layout?: Record<string, unknown>;
  toId: string;
  toName: string;
  holderId: string;
  holderName: string;
  status: 'IN_CHAIN' | 'DELIVERED' | 'RETURNED';
  createdAt: string;
  people: string[];
  history: InternalLetterEvent[];
  referrals?: InternalLetterReferral[];
  read?: boolean;
  /** in my own archive */
  archived?: boolean;
}

export interface ChainPerson {
  id: string;
  name: string;
  sub?: string;
}

/** An administrative order («دستور اداری») written by the CEO to one or more people. */
export interface AdminOrder {
  id: string;
  number: string;
  subject: string;
  body: string;
  senderId: string;
  senderName: string;
  senderTitle: string;
  recipientIds: string[];
  recipientNames: string[];
  /** the people who got a copy («رونوشت») */
  copyIds?: string[];
  copyNames?: string[];
  createdAt: string;
  kind?: string;
  read?: boolean;
  /** true when I got it as a copy */
  copy?: boolean;
}

export interface LeaveRequest {
  id: string;
  /** a leave (default) or an advance payment */
  kind?: 'leave' | 'advance';
  amount?: number;
  installments?: number;
  needDate?: string;
  /** after the approval: who the request was sent on to */
  forwardIds?: string[];
  forwardNames?: string[];
  userId: string;
  userName: string;
  departmentName?: string;
  type: string;
  typeLabel: string;
  fromDate: string;
  toDate: string;
  fromTime?: string;
  toTime?: string;
  reason?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  decidedByName?: string;
  decidedAt?: string;
  note?: string;
}

export interface LicenseStatus {
  mode: 'active' | 'grace' | 'expired' | 'none';
  licensed: boolean;
  readOnly: boolean;
  customer?: string;
  serial?: string;
  expires?: string;
  daysLeft: number;
  maxUsers: number;
  installId: string;
}

export interface ChatMessage {
  id: string;
  from: string;
  to: string;
  text: string;
  at: string;
  read: boolean;
}

export interface ChatGroup {
  id: string;
  name: string;
  memberIds: string[];
  lastText: string;
  lastAt: string;
  lastFrom: string;
  unread: number;
  canManage: boolean;
  createdAt: string;
}

export interface ChatConversation {
  userId: string;
  lastText: string;
  lastAt: string;
  lastFromMe: boolean;
  lastRead: boolean;
  unread: number;
}

export interface BackupInfo {
  enabled: boolean;
  pending: boolean;
  items: { name: string; size: number; at: string; kind: 'auto' | 'manual' | 'prerestore' | 'uploaded' }[];
  status: { result: 'ok' | 'error'; at: string; text: string; net?: 'ok' | 'error' | 'off'; netText?: string } | null;
  nettest: { result: 'ok' | 'error'; at: string; text: string } | null;
  nettestPending: boolean;
  cloud: { result: 'ok' | 'error'; at: string; text: string } | null;
  cloudPending: boolean;
  folders?: Partial<Record<'files' | 'recordings', { result: 'ok' | 'error'; at: string; text: string; size?: string }>>;
  foldersPending?: Partial<Record<'files' | 'recordings', boolean>>;
  restore: { result: 'ok' | 'error'; at: string; text: string } | null;
}

export interface BackupSettings {
  scheduleEnabled?: boolean;
  scheduleMode?: 'daily' | 'interval' | 'window';
  scheduleFrom?: string;
  scheduleTo?: string;
  scheduleEveryMinutes?: number;
  scheduleTime?: string;
  scheduleDays?: number[];
  scheduleEveryHours?: number;
  netEnabled?: boolean;
  netHost?: string;
  netShare?: string;
  netFolder?: string;
  netUser?: string;
  netDomain?: string;
  hasPassword?: boolean;
  cloudEnabled?: boolean;
  cloudType?: 'drive' | 'onedrive';
  cloudFolder?: string;
  hasCloudToken?: boolean;
  /** also copy the folder of sent files and the call recordings */
  filesBackupEnabled?: boolean;
  filesBackupFreq?: 'daily' | 'weekly';
  recBackupEnabled?: boolean;
  recBackupFreq?: 'daily' | 'weekly';
}

export interface VoipStatRow {
  key: string;
  total: number;
  answered: number;
  missed: number;
  seconds: number;
}

export interface SmsSettings {
  provider?: string;
  sender: string;
  footer: string;
  /** ready-made texts shown in the send window (null = the four originals) and the company's own texts */
  library: string[] | null;
  custom: { id: string; title: string; text: string }[];
  /** kinds of automatic messages to customers that are switched on */
  auto: string[];
  /** shown while no footer is written: the company's name */
  defaultFooter?: string;
  enabled: boolean;
  labels: string[];
  hasKey: boolean;
  keyTail: string;
}

/** One ready-made SMS text: the registered original and the administrator's edit (empty = not edited). */
export interface SmsKV { key: string; name: string; text: string; override: string; viaTemplate?: boolean; auto: boolean; staff: boolean }

export interface SmsLogRow {
  at: string;
  by: string;
  to: string;
  text: string;
  status: string;
  detail: string;
}

export interface MsgrBotInfo {
  enabled: boolean;
  hasToken: boolean;
  tokenTail: string;
  username: string;
}

export interface MsgrSettings {
  telegram: MsgrBotInfo;
  bale: MsgrBotInfo;
  proxy: string;
}

export interface UploadedSound {
  id: string;
  name: string;
  mime: string;
  size: number;
}

export interface DemoInfo {
  demo: boolean;
  resetMinutes?: number;
  /** ISO time of the next automatic reset to the starting data. */
  nextResetAt?: string;
  accounts?: { name: string; title: string; identifier: string; password: string }[];
}

export interface WhProduct {
  /** the person has no right to the warehouse: names are shown, the stock is not */
  noStock?: boolean;
  /** when the photos of the product were last changed (unix seconds) and how many there are; missing = no photo */
  imageAt?: number;
  imageCount?: number;
  id: string;
  code: string;
  title: string;
  unit: string;
  group?: string;
  /** «service» = a service (a licence, an installation…): it is sold and priced but has no stock, no warehouse documents */
  kind?: 'good' | 'service';
  /** everything the accounting program keeps about the product (name → text) */
  sepidar?: Record<string, string>;
  barcode?: string;
  minQty?: number;
  /** months of warranty the product carries (0 or missing = none) */
  warrantyMonths?: number;
  /** several named prices (retail, wholesale…) */
  prices?: { title: string; amount: number }[];
  note?: string;
  /** what the product costs the company (Toman, per unit); used for the profit report */
  cost?: number;
  active?: boolean;
  total: number;
  byWarehouse: Record<string, number>;
}
export interface WhWarehouse {
  id: string;
  title: string;
  code?: string;
  location?: string;
  keeperId?: string;
  note?: string;
  active?: boolean;
  /** everything the accounting program keeps about the warehouse (name → text) */
  sepidar?: Record<string, string>;
}
export type WhKind = 'receipt' | 'issue' | 'transfer' | 'adjust';
export interface WhDocLine {
  productId: string;
  code: string;
  title: string;
  unit: string;
  qty: number;
  before?: number;
  delta?: number;
}
export interface WhDoc {
  id: string;
  kind: WhKind;
  number: number;
  date: string;
  warehouseId: string;
  warehouseName: string;
  toWarehouseId?: string;
  toWarehouseName?: string;
  party?: string;
  customerId?: string;
  note?: string;
  reason?: string;
  lines: WhDocLine[];
  createdByName?: string;
  createdAt?: string;
  voided?: boolean;
  voidReason?: string;
  voidedByName?: string;
  /** a copy of a Sepidar sales invoice (goods that left the warehouse), shown read-only */
  source?: 'sepidar';
  /** a document of Sepidar: «issueReturn» is a return of a warehouse exit */
  subtype?: 'issue' | 'issueReturn';
}
export interface WhState {
  /** what this person may see (the permission table): the numbers of stock, the money, and which sorts of document */
  limits?: { qty: boolean; money: boolean; kinds: WhKind[] };
  warehouses: WhWarehouse[];
  products: WhProduct[];
  recent: WhDoc[];
  kinds: Record<WhKind, string>;
  mode: 'standalone' | 'sepidar';
  lastSyncAt?: string;
  source?: string;
}
export interface WhCard {
  product: WhProduct;
  rows: { date: string; kind: WhKind; number: number; docId: string; warehouseId: string; party: string; note: string; in: number; out: number; balance: number }[];
  balance: number;
}

/** A thing that expires on a day (insurance, inspection, licence …) with its warnings; each warning is a reminder. */
export interface Deadline { id: string; title: string; category: string; date: string; time: string; warnDays: number[]; note: string; files?: { id: string; name: string; mime: string; size: number; at: string }[] }

export interface Reminder {
  id: string;
  title: string;
  note: string;
  dueAt: string;
  /** the day and the clock in Tehran */
  date: string;
  time: string;
  repeat: 'none' | 'daily' | 'weekly';
  status: 'pending' | 'fired' | 'done';
  firedAt?: string;
  /** 'payment' = a money payment of a contract (made by the program, ref «contract:<id>:<payment>») */
  kind?: string;
  ref?: string;
}

async function request<T>(method: string, url: string, body?: unknown, opts?: { headers?: Record<string, string>; onRes?: (r: Response) => void }): Promise<T> {
  const token = getToken();
  const send = () =>
    fetch(url, {
      method,
      cache: method === 'GET' ? 'no-store' : undefined,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opts?.headers || {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  // The server may be restarting for an update for a few seconds («Failed to fetch»): a request that can safely be sent twice (reading, saving the same
  // record, deleting) is tried again after 2 and 5 seconds; a new record (POST) is not repeated, because it could be created twice.
  const again = method === 'GET' || method === 'PUT' || method === 'DELETE';
  let res: Response;
  try {
    res = await send();
  } catch {
    res = undefined as unknown as Response;
    if (again) {
      for (const wait of [2000, 5000]) {
        await new Promise((r) => setTimeout(r, wait));
        try {
          res = await send();
          break;
        } catch {
          /* the next try */
        }
      }
    }
    if (!res) throw new ApiError(0, 'ارتباط با سرور برقرار نشد؛ شاید سرور همین حالا برای به‌روزرسانی چند ثانیه دوباره راه می‌افتد. کمی بعد دوباره امتحان کنید.');
  }
  opts?.onRes?.(res);
  if (res.status === 304) return undefined as T; // «not changed» (only asked for with a tag): no body
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, json.error || `HTTP ${res.status}`);
  }
  return json as T;
}

export type CollectionName = 'staff' | 'departments' | 'transfers' | 'audit' | 'settings' | 'tasks' | 'reports' | 'customers' | 'deals' | 'activities';

export interface ServerState {
  me: User;
  staff: User[];
  departments: Department[];
  transfers: FileTransfer[];
  tasks: Task[];
  reports: DailyReport[];
  customers: Customer[];
  deals: Deal[];
  activities: CrmActivity[];
  auditLogs: AuditLog[];
  settings: SystemSettings | null;
}

export interface StatsData { staff: User[]; transfers: FileTransfer[]; tasks: Task[]; reports: DailyReport[]; customers: Customer[]; deals: Deal[]; missing?: CrmActivity[]; activities?: CrmActivity[]; warranties?: Warranty[]; warrantyClaims?: WarrantyClaim[]; supportSubs?: SupportSub[]; supportTickets?: SupportTicket[] }

// the big answers that are asked for again and again (the state, the reports' numbers, the Sepidar page): the server tags each answer, and asking again with the same tag
// brings «not changed» (no body) instead of the megabytes; the same object is handed back, so nothing is compared or drawn again. Tags and answers live in memory only.
const taggedMemo = new Map<string, { token: string | null; tag: string; data: unknown }>();
async function tagged<T>(url: string): Promise<T> {
  const token = getToken();
  const m = taggedMemo.get(url);
  const keep = m && m.token === token ? m : null;
  let tag = '';
  const out = await request<T | undefined>('GET', url, undefined, { headers: keep ? { 'If-None-Match': keep.tag } : {}, onRes: (r) => { tag = r.headers.get('ETag') || ''; } });
  if (out === undefined && keep) return keep.data as T;
  if (!out) throw new ApiError(0, 'پاسخ سرور خالی بود.');
  if (tag) taggedMemo.set(url, { token, tag, data: out });
  else taggedMemo.delete(url);
  return out;
}

export const api = {
  smsLoginState: () => request<{ enabled: boolean; byConsole: boolean; mobile: string; hasMobile: boolean; ready: boolean }>('GET', '/api/auth/sms-login'),
  smsLoginSend: () => request<{ ok: boolean; mobile: string }>('POST', '/api/auth/sms-login/send'),
  smsLoginSet: (enabled: boolean, code = '') => request<unknown>('POST', '/api/auth/sms-login', { enabled, code }),
  adminForgot: (identifier: string) => request<{ ok: boolean; message: string }>('POST', '/api/auth/admin-forgot', { identifier }),
  adminVerify: (identifier: string, code: string) => request<{ token: string }>('POST', '/api/auth/admin-verify', { identifier, code }),
  adminReset: (identifier: string, token: string, newPassword: string, newPassword2: string) => request<unknown>('POST', '/api/auth/admin-reset', { identifier, token, newPassword, newPassword2 }),
  login: (identifier: string, password: string, adminOnly = false, code = '') =>
    request<{ token: string; user: User }>('POST', '/api/auth/login', { identifier, password, adminOnly, code }),
  twoFactorStatus: () => request<{ enabled: boolean; recoveryLeft: number }>('GET', '/api/auth/2fa'),
  twoFactorSetup: () => request<{ secret: string; uri: string }>('POST', '/api/auth/2fa/setup'),
  twoFactorEnable: (code: string) => request<{ ok: true; recoveryCodes: string[] }>('POST', '/api/auth/2fa/enable', { code }),
  twoFactorDisable: (password: string, code: string) => request<{ ok: true }>('POST', '/api/auth/2fa/disable', { password, code }),
  twoFactorReset: (userId: string) => request<{ ok: true }>('POST', '/api/auth/2fa/reset', { userId }),
  twoFactorUsers: () => request<{ users: string[] }>('GET', '/api/auth/2fa/users'),
  /** Ends this sign-in on the server too (the token stops working everywhere it was copied to). */
  logout: () => request<{ ok: true }>('POST', '/api/auth/logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('POST', '/api/auth/change-password', { currentPassword, newPassword }),
  state: (): Promise<ServerState> => tagged<ServerState>('/api/state'),
  upsert: (collection: CollectionName, id: string, data: unknown) =>
    request<{ ok: true }>('PUT', `/api/${collection}/${encodeURIComponent(id)}`, { data }),
  pushKey: () => request<{ publicKey: string }>('GET', '/api/push/key'),
  pushSubscribe: (subscription: unknown) => request<{ ok: true }>('POST', '/api/push/subscribe', { subscription }),
  pushKnown: (endpoint: string) => request<{ known: boolean }>('POST', '/api/push/known', { endpoint }),
  pushTest: () => request<{ devices: { device: string; registered: string; host: string; ok: boolean; status: number; error: string; removed: boolean }[] }>('POST', '/api/push/test', {}),
  pushUnsubscribe: (endpoint: string) => request<{ ok: true }>('POST', '/api/push/unsubscribe', { endpoint }),
  voipStatus: () => request<{ enabled: boolean; connected: boolean; extension: string; areaCode?: string }>('GET', '/api/voip/status'),
  voipArea: () => request<{ code: string; city: string }>('GET', '/api/voip/area'),
  voipSetArea: (code: string, city: string) => request<{ code: string; city: string }>('PUT', '/api/voip/area', { code, city }),
  demoInfo: () => request<DemoInfo>('GET', '/api/demo/info'),
  adminFileInfo: () => request<{ sizes: Record<string, number>; totalBytes: number; retentionDays: number }>('GET', '/api/admin/files/info'),
  adminFilePurge: (id: string) => request<{ ok: true }>('POST', `/api/admin/files/${encodeURIComponent(id)}/purge`),
  adminFileKeep: (id: string, keep: boolean) => request<{ ok: true }>('POST', `/api/admin/files/${encodeURIComponent(id)}/keep`, { keep }),
  announcements: () => request<{ announcements: Announcement[]; canPost: boolean }>('GET', '/api/announcements'),
  announcementCreate: (b: { title: string; text: string; important: boolean; pinned: boolean; banner?: boolean; bannerDays?: number; eventDate?: string }) => request<{ ok: true; id: string }>('POST', '/api/announcements', b),
  announcementDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/announcements/${encodeURIComponent(id)}`),
  announcementPin: (id: string, pinned: boolean) => request<{ ok: true }>('POST', `/api/announcements/${encodeURIComponent(id)}/pin`, { pinned }),
leaves: (scope: 'mine' | 'all' | 'forwarded') => request<{ leaves: LeaveRequest[]; canDecide: boolean }>('GET', '/api/leaves?scope=' + scope),
leaveCreate: (b: { kind?: 'leave' | 'advance'; type?: string; fromDate?: string; toDate?: string; fromTime?: string; toTime?: string; reason: string; amount?: number; installments?: number; needDate?: string }) => request<{ ok: true; to?: string[]; id: string }>('POST', '/api/leaves', b),
leaveDecide: (id: string, status: 'APPROVED' | 'REJECTED', note: string, forwardTo: string[] = []) => request<{ ok: true }>('POST', `/api/leaves/${encodeURIComponent(id)}/decide`, { status, note, forwardTo }),
  leaveCancel: (id: string) => request<{ ok: true }>('DELETE', `/api/leaves/${encodeURIComponent(id)}`),
  netWatch: () => request<any>('GET', '/api/admin/netwatch'),
  serverInfo: () => request<any>('GET', '/api/admin/server-info'),
  warrantyList: () => request<{ warranties: Warranty[]; claims: WarrantyClaim[]; settings: WarrantySettings; canManage: boolean }>('GET', '/api/warranty'),
  warrantySaveSettings: (b: WarrantySettings) => request<WarrantySettings>('PUT', '/api/warranty/settings', b),
  warrantyPut: (id: string, b: Partial<Warranty>) => request<Warranty>('PUT', `/api/warranty/items/${encodeURIComponent(id)}`, b),
  warrantyVoid: (id: string, reason: string) => request<{ ok: true }>('POST', `/api/warranty/items/${encodeURIComponent(id)}/void`, { reason }),
  claimCreate: (b: { warrantyId: string; description: string; reportedAt: string; vehicle: { model: string; plate: string; km: number }; handlerId?: string; photos: string[] }) => request<WarrantyClaim>('POST', '/api/warranty/claims', b),
  claimStatus: (id: string, b: { status: ClaimStatus; note?: string; resolution?: ClaimResolution; replacementSerial?: string; cost?: number }) => request<WarrantyClaim>('POST', `/api/warranty/claims/${encodeURIComponent(id)}/status`, b),
  claimNote: (id: string, text: string) => request<WarrantyClaim>('POST', `/api/warranty/claims/${encodeURIComponent(id)}/note`, { text }),
  claimAssign: (id: string, handlerId: string) => request<WarrantyClaim>('POST', `/api/warranty/claims/${encodeURIComponent(id)}/assign`, { handlerId }),
  supportList: () => request<{ plans: SupportPlan[]; subs: SupportSub[]; tickets: SupportTicket[]; canManage: boolean }>('GET', '/api/support'),
  supportPlanPut: (id: string, b: Partial<SupportPlan>) => request<SupportPlan>('PUT', `/api/support/plans/${encodeURIComponent(id)}`, b),
  supportSubPut: (id: string, b: Record<string, unknown>) => request<SupportSub>('PUT', `/api/support/subs/${encodeURIComponent(id)}`, b),
  supportSubCancel: (id: string, reason: string) => request<{ ok: true }>('POST', `/api/support/subs/${encodeURIComponent(id)}/cancel`, { reason }),
  ticketCreate: (b: Record<string, unknown>) => request<SupportTicket>('POST', '/api/support/tickets', b),
  ticketStatus: (id: string, b: { status: TicketStatus; note?: string; minutes?: number; visit?: boolean }) => request<SupportTicket>('POST', `/api/support/tickets/${encodeURIComponent(id)}/status`, b),
  ticketNote: (id: string, text: string, pub = false) => request<SupportTicket>('POST', `/api/support/tickets/${encodeURIComponent(id)}/note`, { text, public: pub }),
  supportGetSettings: () => request<SupportSettings>('GET', '/api/support/settings'),
  supportSaveSettings: (b: Record<string, unknown>) => request<SupportSettings>('PUT', '/api/support/settings', b),
  /** The text read aloud by the AI service (mp3), for the test button of the AI settings. */
  aiSpeech: async (text: string, model?: string, voice?: string): Promise<Blob> => {
    const res = await fetch('/api/ai/speech', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, body: JSON.stringify({ text, model, voice }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'صدا ساخته نشد.');
    return res.blob();
  },
  fieldSelfFields: () => request<{ fields: unknown[]; defaultHidden: string[]; defaultRequired: string[]; quickDefaultHidden: string[]; quickDefaultRequired: string[] }>('GET', '/api/field/self-fields'),
  // registering customers in the field (/field) and from the web site (/lead)
  fieldSettings: () => request<{ require2fa: boolean; smsWelcome: boolean; smsEnabled: boolean; keys: { key: string; userId: string; userName: string; createdAt: string }[]; isAdmin: boolean; allowed: boolean; slug: string; allowedUsers: string[]; onlyUsers: string[] }>('GET', '/api/field/settings'),
  fieldSaveSettings: (b: { require2fa?: boolean; slug?: string; allowedUsers?: string[]; onlyUsers?: string[] }) => request<{ require2fa: boolean }>('PUT', '/api/field/settings', b),
  fieldNewKey: (userId?: string) => request<{ key: string }>('POST', '/api/field/site-keys', { userId }),
  fieldDeleteKey: (key: string) => request<{ ok: true }>('DELETE', `/api/field/site-keys/${encodeURIComponent(key)}`),
  supportAiTest: (tool?: string) => request<{ reply: string }>('POST', `/api/support/ai-test${tool ? '?tool=' + encodeURIComponent(tool) : ''}`, {}),
  ticketAssign: (id: string, handlerId: string) => request<SupportTicket>('POST', `/api/support/tickets/${encodeURIComponent(id)}/assign`, { handlerId }),
  reportAiSales: (rangeLabel: string, data: unknown) => request<StoredReport>('POST', '/api/reports/ai-sales', { rangeLabel, data }),
  customerCallReport: (id: string) => request<{ customer: Customer; deals: Deal[]; activities: CrmActivity[] }>('GET', `/api/customers/${encodeURIComponent(id)}/call-report`),
  customerAiGet: (id: string) => request<{ createdAt: string; analysis: Record<string, unknown> | null }>('GET', `/api/customers/${encodeURIComponent(id)}/ai-analysis`),
  customerAiRun: (id: string) => request<{ createdAt: string; analysis: Record<string, unknown> | null }>('POST', `/api/customers/${encodeURIComponent(id)}/ai-analysis`, {}),
  customerDupCheck: (phones: string[], codes: string[]) => request<{ phones: Record<string, { name: string; visible: boolean }>; codes: Record<string, { name: string; visible: boolean }> }>('POST', '/api/customers/dup-check', { phones, codes }),
  reportAiDaily: (b: { from: string; to: string; userId?: string }) => request<unknown>('POST', '/api/reports/ai-daily', b),
  reportAiHistory: () => request<{ reports: { id: string; createdAt: string; trigger: string; periodDays: number; headline?: string; mood?: string }[] }>('GET', '/api/reports/ai-history'),
  reportAiOne: (id: string) => request<StoredReport>('GET', `/api/reports/ai-history/${encodeURIComponent(id)}`),
  reportAiScheduleGet: () => request<{ enabled: boolean; everyDays: number; periodDays: number; lastRunAt?: string; lastError?: string }>('GET', '/api/reports/ai-schedule'),
  reportAiSchedulePut: (b: { enabled: boolean; everyDays: number; periodDays: number }) => request<{ enabled: boolean; everyDays: number; periodDays: number; lastRunAt?: string; lastError?: string }>('PUT', '/api/reports/ai-schedule', b),
  reportAiScheduleRun: () => request<StoredReport>('POST', '/api/reports/ai-schedule/run', {}),
  minutesTranscribeStart: async (blob: Blob, ext: 'wav' | 'mp3') => {
    const res = await fetch('/api/minutes/transcribe?ext=' + ext, { method: 'POST', headers: { Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/octet-stream' }, body: blob });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, json.error || 'فرستادن صدا انجام نشد.');
    return json as { id: string };
  },
  minutesTranscribeGet: (id: string) => request<{ status: 'running' | 'done' | 'error'; text: string; error: string }>('GET', '/api/minutes/transcribe/' + id),
  minutesAi: (b: { mode: 'draft' | 'summary'; text: string; people?: string[] }) => request<{ draft?: { title?: string; agenda?: string[]; discussion?: string; decisions?: { text: string; owner?: string; dueInDays?: number | null }[] }; discussion?: string }>('POST', '/api/minutes/ai', b),
  letterAi: (b: { subject: string; instruction: string; currentText: string; recipient: string; sender: string; tone: string }) => request<{ draft: { subject?: string; paragraphs: string[] } }>('POST', '/api/letters/ai', b),
  voipTranscribe: (id: string) => request<{ status: string }>('POST', `/api/voip/transcribe/${encodeURIComponent(id)}`, {}),
  voipSummary: (id: string) => request<{ summary: string }>('POST', `/api/voip/summary/${encodeURIComponent(id)}`, {}),
  voipTranscript: (id: string) => request<{ status: 'none' | 'running' | 'done' | 'error'; text?: string; error?: string }>('GET', `/api/voip/transcript/${encodeURIComponent(id)}`),
  voipRecordingSetup: () => request<{ key: string; mountedDir: string; mountedFiles: number }>('GET', '/api/voip/recording-setup'),
  /** The recording of a call as a playable blob (the request carries the login, so a plain <audio src> cannot be used). */
  /** A one-time download link of a signed letter: the PDF (made on this device) is kept on the server and opens once for anybody, without logging in. */
  oneshotCreate: async (transferId: string, name: string, pdf: Blob, uses = 1) => {
    const res = await fetch(`/api/oneshot?transferId=${encodeURIComponent(transferId)}&name=${encodeURIComponent(name)}&uses=${uses}`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/pdf' }, body: pdf });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'ساخت لینک انجام نشد.');
    return j as { ok: true; id: string; url: string; expiresAt: string; name: string; maxUses: number };
  },
  oneshotList: (transferId: string) => request<{ links: { id: string; by: string; createdAt: string; expiresAt: string; status: 'ACTIVE' | 'USED' | 'REVOKED' | 'EXPIRED'; usedAt?: string; maxUses?: number; uses?: number }[] }>('GET', `/api/oneshot?transferId=${encodeURIComponent(transferId)}`),
  oneshotRevoke: (id: string) => request<{ ok: true }>('DELETE', `/api/oneshot/${encodeURIComponent(id)}`),
  voipRecording: async (id: string): Promise<Blob> => {
    const res = await fetch('/api/voip/recording/' + encodeURIComponent(id), { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || 'ضبط مکالمه در دسترس نیست.');
    }
    return res.blob();
  },
  voipCalls: (o: { scope?: 'all' | 'mine'; customer?: string; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (o.scope === 'all') p.set('scope', 'all');
    if (o.customer) p.set('customer', o.customer);
    if (o.limit) p.set('limit', String(o.limit));
    return request<{ calls: VoipCall[] }>('GET', '/api/voip/calls' + (p.toString() ? '?' + p : ''));
  },
  msgrStatus: () => request<{ telegram: boolean; bale: boolean }>('GET', '/api/msgr/status'),
  msgrSettings: () => request<MsgrSettings>('GET', '/api/msgr/settings'),
  msgrSave: (b: { telegram: { enabled: boolean; token: string }; bale: { enabled: boolean; token: string }; proxy: string }) => request<MsgrSettings>('PUT', '/api/msgr/settings', b),
  msgrCheck: (channel: string, chatId: string) => request<{ username: string }>('POST', '/api/msgr/check', { channel, chatId }),
  msgrLink: (channel: string, customer: string) => request<{ link: string }>('GET', `/api/msgr/link?channel=${channel}&customer=${encodeURIComponent(customer)}`),
  msgrSendFile: async (f: { channel: string; chatId: string; customerId: string; caption: string; file: Blob; filename: string }) => {
    const fd = new FormData();
    fd.set('channel', f.channel);
    fd.set('chatId', f.chatId);
    fd.set('customerId', f.customerId);
    fd.set('caption', f.caption);
    fd.set('file', f.file, f.filename);
    const res = await fetch('/api/msgr/send', { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: fd });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'ارسال نشد.');
    return j as { ok: true };
  },
  sounds: () => request<{ sounds: UploadedSound[] }>('GET', '/api/sounds'),
  soundUpload: async (file: File, name: string) => {
    const fd = new FormData();
    fd.set('file', file, file.name);
    fd.set('name', name);
    const res = await fetch('/api/sounds', { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: fd });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'آپلود نشد.');
    return j as UploadedSound;
  },
  soundDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/sounds/${encodeURIComponent(id)}`),
  notifyTest: (kind: string, label: string) => request<{ ok: true }>('POST', '/api/notify/test', { kind, label }),
  crmDuplicates: (b: { phones: string[]; nationalCode?: string; nationalId?: string; exceptId?: string }) =>
    request<{
      matches: { id: string; name: string; ownerName: string; mine: boolean }[];
      sepidar?: { sepidarId: number; name: string; code?: string; linkedCustomerId?: string }[];
      sepidarLinked?: { sepidarId: number; name: string; code?: string } | null;
    }>('POST', '/api/crm/duplicates', b),
  crmSepidarLink: (customerId: string, sepidarId: number) => request<{ ok: true; name?: string }>('POST', '/api/crm/sepidar-link', { customerId, sepidarId }),
  crmMerge: (keepId: string, dropId: string) => request<{ ok: true; keepId: string }>('POST', '/api/crm/merge', { keepId, dropId }),
  crmTransfer: (b: { fromId: string; toId: string; customers: boolean; deals: boolean; followups: boolean }) => request<{ ok: true; customers: number; deals: number; followups: number }>('POST', '/api/crm/transfer', b),
  crmTargets: () => request<Record<string, unknown>>('GET', '/api/crm/targets'),
  crmTargetsSave: (b: unknown) => request<{ ok: true }>('PUT', '/api/crm/targets', b),
  crmRules: () => request<Record<string, unknown>>('GET', '/api/crm/rules'),
  crmRulesSave: (b: unknown) => request<{ ok: true }>('PUT', '/api/crm/rules', b),
  clubGet: () => request<Record<string, unknown>>('GET', '/api/crm/club'),
  clubSave: (c: unknown) => request<{ ok: true }>('PUT', '/api/crm/club', c),
  smsStatus: () => request<{ enabled: boolean; canSend: boolean; library: string[] | null; custom: { id: string; title: string; text: string }[] }>('GET', '/api/sms/status'),
  smsBulkStart: (b: { customerIds: string[]; templateKey: string }) => request<{ id: string; total: number; sent: number; failed: number; skipped: number; done: boolean; error: string }>('POST', '/api/sms/bulk', b),
  smsBulkProgress: (id: string) => request<{ id: string; total: number; sent: number; failed: number; skipped: number; done: boolean; error: string }>('GET', `/api/sms/bulk/${encodeURIComponent(id)}`),
  smsTemplates: () => request<{ templates: { key: string; title: string; when: string; sample: string }[] }>('GET', '/api/sms/templates'),
  smsSettings: () => request<SmsSettings>('GET', '/api/sms/settings'),
  smsKV: () => request<{ templates: SmsKV[] }>('GET', '/api/sms/kv'),
  smsOverride: (key: string, text: string, viaTemplate?: boolean) => request<{ templates: SmsKV[] }>('PUT', '/api/sms/override', { key, text, viaTemplate }),
  smsSave: (b: { footer: string; auto: string[]; library: string[] | null; custom: { id: string; title: string; text: string }[]; sender: string; enabled: boolean; labels: string[]; apiKey: string }) => request<SmsSettings>('PUT', '/api/sms/settings', b),
  smsBalance: () => request<{ balance: string }>('GET', '/api/sms/balance'),
  smsLog: () => request<{ log: SmsLogRow[] }>('GET', '/api/sms/log'),
  apiKeys: () => request<{ keys: ApiKeyRow[]; scopes: Record<string, string> }>('GET', '/api/apikeys'),
  apiKeyCreate: (b: { name: string; scopes: string[]; actAs: string; expiresDays: number }) => request<{ key: string; id: string }>('POST', '/api/apikeys', b),
  apiKeyDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/apikeys/${encodeURIComponent(id)}`),
  smsTest: (to: string, key = '') => request<{ ok: true; text?: string }>('POST', '/api/sms/test', { to, key }),
  smsSend: (b: { to: string; templateKey: string; customerId: string }) => request<{ ok: true }>('POST', '/api/sms/send', b),
  /** The whole company's numbers for the reports; asked again with the tag of the last answer, so an unchanged answer costs nothing (the last answer stays in memory: see statsDataLast). */
  statsData: (): Promise<StatsData> => tagged<StatsData>('/api/stats-data'),
  statsDataLast: (): StatsData | null => (taggedMemo.get('/api/stats-data')?.token === getToken() ? (taggedMemo.get('/api/stats-data')?.data as StatsData) : null),
  backups: () => request<BackupInfo>('GET', '/api/backups'),
  backupSettings: () => request<BackupSettings>('GET', '/api/backups/settings'),
  backupSaveSettings: (b: BackupSettings & { netPassword: string; cloudToken?: string }) => request<BackupSettings>('PUT', '/api/backups/settings', b),
  backupNetTest: () => request<{ ok: true }>('POST', '/api/backups/net-test'),
  backupFolders: (which: 'files' | 'recordings') => request<{ ok: true }>('POST', `/api/backups/folders?which=${which}`),
  backupCloudTest: () => request<{ ok: true }>('POST', '/api/backups/cloud-test'),
  backupRestore: (file: string) => request<{ ok: true }>('POST', '/api/backups/restore', { file, confirm: true }),
  restoreStatus: async () => (await (await fetch('/api/backups/restore-status')).json()) as { restoring: boolean; result?: 'ok' | 'error'; text?: string },
  backupBrowse: (b: { host: string; path: string; user: string; domain: string; password: string }) => request<{ id: string }>('POST', '/api/backups/browse', b),
  backupBrowseResult: () => request<{ pending?: boolean; id?: string; result?: 'ok' | 'error'; text?: string; items?: string[] }>('GET', '/api/backups/browse'),
  backupUpload: async (file: File) => {
    const res = await fetch('/api/backups/upload', { method: 'POST', headers: { Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/octet-stream' }, body: file });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, json.error || 'upload failed');
    return json as { name: string; at: string };
  },
  chatConversations: () => request<{ conversations: ChatConversation[] }>('GET', '/api/chat/conversations'),
  chatMessages: (withId: string) => request<{ messages: ChatMessage[] }>('GET', '/api/chat/messages?with=' + encodeURIComponent(withId)),
  chatSend: (to: string, text: string) => request<ChatMessage>('POST', '/api/chat/messages', { to, text }),
  chatRead: (withId: string) => request<{ ok: true }>('POST', '/api/chat/read', { with: withId }),
  chatGroups: () => request<{ groups: ChatGroup[] }>('GET', '/api/chat/groups'),
  chatGroupsManage: () => request<{ groups: ChatGroup[] }>('GET', '/api/chat/groups-manage'),
  chatGroupSave: (id: string, name: string, memberIds: string[]) => request<{ ok: true }>('PUT', '/api/chat/groups/' + encodeURIComponent(id), { name, memberIds }),
  chatGroupDelete: (id: string) => request<{ ok: true }>('DELETE', '/api/chat/groups/' + encodeURIComponent(id)),
  chatGroupMessages: (id: string) => request<{ messages: { id: string; from: string; text: string; at: string; seen: number }[] }>('GET', '/api/chat/groups/' + encodeURIComponent(id) + '/messages'),
  chatGroupSend: (id: string, text: string) => request<{ id: string; from: string; text: string; at: string; seen: number }>('POST', '/api/chat/groups/' + encodeURIComponent(id) + '/messages', { text }),
  chatGroupRead: (id: string) => request<{ ok: true }>('POST', '/api/chat/groups/' + encodeURIComponent(id) + '/read', {}),
  version: async () => (await (await fetch('/api/version', { cache: 'no-store' })).json()) as { version: string; date?: string },
  licenseStatus: async () => (await (await fetch('/api/license/status')).json()) as LicenseStatus,
  licenseActivate: async (code: string) => {
    const res = await fetch('/api/license/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, json.error || 'activation failed');
    return json as LicenseStatus;
  },
  licenseRenew: (code: string) => request<LicenseStatus>('POST', '/api/license/renew', { code }),
  backupNow: () => request<{ ok: true }>('POST', '/api/backups'),
  backupDownload: async (name: string) => {
    const res = await fetch('/api/backups/' + encodeURIComponent(name), { headers: { Authorization: `Bearer ${getToken() || ''}` } });
    if (!res.ok) throw new ApiError(res.status, 'download failed');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  },
  voipStats: () => request<{ byDay: VoipStatRow[]; byExt: VoipStatRow[] }>('GET', '/api/voip/stats'),
  voipLog: () => request<{ enabled: boolean; connected: boolean; lastError?: string; eventCount: number; lastEvent: string | null; entries: { at: string; text: string }[]; capture?: { running: boolean; secondsLeft: number; lines: string[] } }>('GET', '/api/voip/log'),
  voipCapture: () => request<{ ok: true }>('POST', '/api/voip/capture'),
  voipTestPopup: () => request<{ ok: true }>('POST', '/api/voip/test-popup'),
  voipCallCustomer: (customerId: string) => request<{ ok: true }>('POST', '/api/voip/call-customer', { customerId }),
  voipCall: (to: string, from?: string) => request<{ ok: true }>('POST', '/api/voip/call', from ? { to, from } : { to }),
  notifications: () => request<{ notifications: AppNotification[] }>('GET', '/api/notifications'),
  markNotificationsRead: (ids?: string[]) => request<{ ok: true }>('POST', '/api/notifications/read', { ids }),
  reminders: () => request<{ reminders: Reminder[]; now: string }>('GET', '/api/reminders'),
  deadlines: () => request<{ deadlines: Deadline[] }>('GET', '/api/deadlines'),
  deadlineSave: (d: { id: string; title: string; category: string; date: string; time: string; warnDays: number[]; note: string }) => request<Deadline>('PUT', `/api/deadlines/${encodeURIComponent(d.id)}`, d),
  deadlineFileAdd: async (id: string, file0: File) => {
    const file = await toWebpIfImage(file0);
    const res = await fetch(`/api/deadlines/${encodeURIComponent(id)}/files?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/octet-stream' }, body: file });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, (j as { error?: string }).error || 'upload failed');
    return j as { id: string; name: string; mime: string; size: number };
  },
  deadlineFileBlob: async (id: string, fid: string) => {
    const res = await fetch(`/api/deadlines/${encodeURIComponent(id)}/files/${encodeURIComponent(fid)}`, { headers: { Authorization: `Bearer ${getToken() || ''}` } });
    if (!res.ok) throw new ApiError(res.status, 'download failed');
    return res.blob();
  },
  deadlineFileDelete: (id: string, fid: string) => request<{ ok: true }>('DELETE', `/api/deadlines/${encodeURIComponent(id)}/files/${encodeURIComponent(fid)}`),
  deadlineDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/deadlines/${encodeURIComponent(id)}`),
  reminderCreate: (b: Record<string, unknown>) => request<Reminder>('POST', '/api/reminders', b),
  reminderUpdate: (id: string, b: Record<string, unknown>) => request<{ ok: true }>('PUT', `/api/reminders/${encodeURIComponent(id)}`, b),
  reminderDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/reminders/${encodeURIComponent(id)}`),
  reminderDone: (id: string) => request<{ ok: true }>('POST', `/api/reminders/${encodeURIComponent(id)}/done`, {}),
  reminderSnooze: (id: string, minutes: number) => request<{ ok: true }>('POST', `/api/reminders/${encodeURIComponent(id)}/snooze`, { minutes }),
  sepidar: () => tagged<Record<string, unknown>>('/api/sepidar'),
  sepidarFinance: (customerId: string, forCall = false) =>
    request<{
      linked: boolean;
      sepidarId?: number;
      title?: string;
      remainder?: number;
      creditRemainder?: number;
      /** what Sepidar still wants for invoices (the sum, and which) */
      unpaidSum?: number;
      unpaidInvoices?: { number: number; date: string; remaining: number }[];
      balanceAt?: string;
      invoices?: { number: number; date: string; net: number }[];
      invoiceCount?: number;
      invoiceTotal?: number;
      invoicesAt?: string;
      currencyTitle?: string;
    }>('GET', `/api/sepidar/finance/${encodeURIComponent(customerId)}${forCall ? '?for=call' : ''}`),
  /** Every customer of this person that owes money in Sepidar: {customerId: amount}. */
  sepidarDebtors: () => request<{ items: Record<string, number>; currencyTitle?: string }>('GET', '/api/sepidar/debtors'),
  /** Balances (positive = debtor) of the customers on a page of cards: {customerId: balance} for the ones tied to Sepidar. */
  sepidarFinanceBrief: (ids: string[]) => request<{ items: Record<string, number>; currencyTitle?: string }>('POST', '/api/sepidar/finance-brief', { ids }),
  /** The files of the Sepidar program as a zip (managers), to copy onto the accounting computer by hand. */
  sepidarToolFiles: async (): Promise<Blob> => {
    const res = await fetch('/api/sepidar/tool-files', { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) throw new Error('فایل‌ها دریافت نشد.');
    return res.blob();
  },
  sepidarCodeCheck: (code: string) => request<{ known: boolean; exists?: boolean; name?: string; count?: number }>('GET', `/api/sepidar/code-check?code=${encodeURIComponent(code)}`),
  /** The call report as a spreadsheet file (top administrator and managing director only). */
  voipExport: async (from: string, to: string): Promise<Blob> => {
    const res = await fetch(`/api/voip/export?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'گزارش دریافت نشد.');
    return res.blob();
  },
  serverTime: () => request<{ iso: string; zone: string; local: string }>('GET', '/api/server-time'),
  sepidarExplain: (customerId: string) => request<{ lines: string[]; verdict: string }>('GET', `/api/sepidar/explain/${encodeURIComponent(customerId)}`),
  sepidarConnected: () => request<{ connected: boolean; choice: 'yes' | 'no' | 'auto'; seen: boolean; alive?: boolean; seenAt?: string; since?: string; toolVersion?: string; toolLatest?: string }>('GET', '/api/sepidar/connected'),
  sepidarSetSwitch: (value: 'yes' | 'no') => request<{ ok: true }>('PUT', '/api/sepidar/switch', { value }),
  sepidarPair: () => request<{ code: string; expiresAt: string }>('POST', '/api/sepidar/pair', {}),
  sepidarJob: (b: Record<string, unknown>) => request<{ id: string }>('POST', '/api/sepidar/jobs', b),
  sepidarCancel: (id: string) => request<{ ok: true }>('POST', `/api/sepidar/jobs/${encodeURIComponent(id)}/cancel`, {}),
  crmProducts: () => request<{ mode?: string; products: { noStock?: boolean; imageAt?: number; imageCount?: number; id: string; code: string; title: string; unit: string; group?: string; kind?: string; warrantyMonths?: number; total: number; cost?: number; prices?: { title: string; amount: number }[] }[] }>('GET', '/api/crm/products'),
  warehouse: () => request<WhState>('GET', '/api/warehouse'),
  warehouseDocs: (q: Record<string, string>) => request<{ docs: WhDoc[] }>('GET', '/api/warehouse/docs?' + new URLSearchParams(q).toString()),
  warehouseCard: (product: string, warehouse = '') => request<WhCard>('GET', `/api/warehouse/card?product=${encodeURIComponent(product)}&warehouse=${encodeURIComponent(warehouse)}`),
  socialLogAdd: (b: { platform: string; platformName: string; account: string; text: string; customerId?: string; customerName?: string }) => request<{ ok: true }>('POST', '/api/social-log', b),
  socialLogList: () => request<{ log: { at: string; by: string; platform: string; platformName: string; account: string; text: string; customerId: string; customerName: string }[]; all: boolean }>('GET', '/api/social-log'),
  inboxList: (customerId = '') => request<{ messages: { id: string; at: string; channel: 'telegram' | 'bale'; customerId: string; customerName: string; direction: 'in' | 'out'; sender: string; text: string; read: boolean }[]; unread: number }>('GET', '/api/inbox' + (customerId ? '?customerId=' + encodeURIComponent(customerId) : '')),
  inboxReply: (b: { customerId: string; channel: string; text: string }) => request<{ ok: true }>('POST', '/api/inbox/reply', b),
  inboxRead: (customerId: string) => request<{ ok: true }>('POST', '/api/inbox/read', { customerId }),
  warehouseWeekly: (offset: number) => request<{ rows: Record<string, unknown>[]; from: string; to: string; money: boolean; crm: boolean }>('GET', `/api/warehouse/weekly-report?offset=${offset}`),
  warehouseWeeklyAi: (offset: number) => request<{ analysis: Record<string, unknown> }>('POST', `/api/warehouse/weekly-ai?offset=${offset}`, {}),
  productCustomers: (code: string) => request<{ priced: Record<string, unknown>[]; sold: Record<string, unknown>[] }>('GET', `/api/warehouse/product-customers?code=${encodeURIComponent(code)}`),
  productAiRun: (code: string, stock: number) => request<{ analysis: Record<string, unknown>; createdAt: string }>('POST', `/api/warehouse/product-ai?code=${encodeURIComponent(code)}&stock=${stock}`, {}),
  aiFunnelStart: () => request<{ id: string; total: number }>('POST', '/api/crm/ai-funnel/start', {}),
  aiFunnelLast: () => request<{ items: Record<string, unknown>[]; at: string; by?: string; total?: number }>('GET', '/api/crm/ai-funnel-last'),
  aiFunnelGet: (id: string) => request<{ status: 'running' | 'done' | 'error'; total: number; done: number; error: string; items: Record<string, unknown>[] }>('GET', `/api/crm/ai-funnel/${encodeURIComponent(id)}`),
  orderCreate: (b: { subject: string; body: string; recipientIds: string[]; copyIds?: string[]; number?: string; kind?: string; ref?: Record<string, unknown> }) => request<{ ok: true; id: string }>('POST', '/api/orders', b),
  wfPackages: () => request<import('./workflow').WfPackageRow[]>('GET', '/api/workflow/packages'),
  wfUpload: (file: string) => request<{ ok: boolean; id: string; version: number; name: string; steps: number }>('POST', '/api/workflow/packages', { file }),
  wfEnable: (id: string, version: number, enabled: boolean) => request<{ ok: boolean }>('POST', `/api/workflow/packages/${encodeURIComponent(id)}/${version}/enable`, { enabled }),
  wfRemove: (id: string, version: number) => request<{ ok: boolean }>('DELETE', `/api/workflow/packages/${encodeURIComponent(id)}/${version}`),
  wfStudio: () => request<{ canSign: boolean }>('GET', '/api/workflow/studio'),
  wfCheck: (pkg: unknown) => request<{ ok: boolean; error?: string; steps?: number }>('POST', '/api/workflow/check', { package: pkg }),
  wfLocalSave: (pkg: unknown, enable: boolean) => request<{ ok: boolean; id: string; version: number; enabled: boolean }>('POST', '/api/workflow/local', { package: pkg, enable }),
  wfSign: (pkg: unknown) => request<{ ok: boolean; file: string }>('POST', '/api/workflow/sign', { package: pkg }),
  invoiceNumberingInfo: () => request<Record<'OFFICIAL' | 'UNOFFICIAL', { mode: 'counter' | 'sepidar' | 'year'; next: string }>>('GET', '/api/invoice-numbering/info'),
  invoiceNumbering: () => request<InvoiceNumberingState>('GET', '/api/invoice-numbering'),
  invoiceNumberingSave: (b: unknown) => request<{ ok: boolean }>('PUT', '/api/invoice-numbering', b),
  taskPrefs: () => request<{ columns: import('./taskKit').TaskColumn[]; stars: string[]; templates: import('./taskKit').TaskTemplate[]; mayShare: boolean }>('GET', '/api/task-prefs'),
  taskColumnsSave: (columns: import('./taskKit').TaskColumn[]) => request<{ ok: boolean; columns: import('./taskKit').TaskColumn[] }>('PUT', '/api/task-columns', { columns }),
  taskForms: () => request<{ forms: TaskForm[]; canSetup: boolean }>('GET', '/api/task-forms'),
  taskFormsSave: (forms: TaskForm[]) => request<{ ok: boolean; forms: TaskForm[] }>('PUT', '/api/task-forms', { forms }),
  taskFormSubmit: (id: string, answers: Record<string, string>) => request<{ ok: boolean; id: string }>('POST', '/api/task-forms/' + encodeURIComponent(id) + '/submit', { answers }),
  taskAuto: () => request<{ events: Record<string, TaskAutoEvent> }>('GET', '/api/task-auto'),
  taskAutoSave: (events: Record<string, TaskAutoEvent>) => request<{ ok: boolean }>('PUT', '/api/task-auto', { events }),
  taskPrefsSave: (stars: string[], templates: import('./taskKit').TaskTemplate[]) => request<unknown>('PUT', '/api/task-prefs', { stars, templates }),
  standaloneInvoices: () => request<import('../types').Deal[]>('GET', '/api/invoice/standalone'),
  invoiceStandalone: (b: unknown) => request<{ ok: boolean; id: string; number: string }>('POST', '/api/invoice/standalone', b),
  invoiceDecide: (dealId: string, decision: 'approve' | 'reject', note = '') => request<{ ok: boolean }>('POST', '/api/invoice/decide', { dealId, decision, note }),
  invoiceReturn: (dealId: string, lines: { i: number; qty: number }[], reason: string, toClub: boolean) => request<{ number: string; amount: number }>('POST', '/api/invoice/return', { dealId, lines, reason, toClub }),
  clubCredit: () => request<{ balances: Record<string, number> }>('GET', '/api/crm/club-credit'),
  clubCreditOf: (customerId: string) => request<{ balance: number; entries: { id: string; at: string; amount: number; kind: string; note: string; byName?: string }[] }>('GET', '/api/crm/club-credit?customerId=' + encodeURIComponent(customerId)),
  clubCreditUse: (customerId: string, amount: number, note: string) => request<{ ok: boolean }>('POST', '/api/crm/club-credit/use', { customerId, amount, note }),
  invoiceCancel: (dealId: string, reason: string) => request<{ ok: boolean }>('POST', '/api/invoice/cancel', { dealId, reason }),
  invoiceIssue: (dealId: string, kind: 'OFFICIAL' | 'UNOFFICIAL', paid = false, extra: { settlement?: string; dueDate?: string; stockCode?: string } = {}) => request<{ ok: boolean }>('POST', '/api/invoice/issue', { dealId, kind, paid, ...extra }),
  wfStartable: () => request<import('./workflow').WfStartable[]>('GET', '/api/workflow/startable'),
  wfStart: (id: string, values: Record<string, unknown>, dealId?: string) => request<{ ok: boolean; id: string }>('POST', '/api/workflow/start', { id, values, dealId }),
  wfByDeal: (dealId: string) => request<import('./workflow').WfInstance[]>('GET', `/api/workflow/by-deal/${encodeURIComponent(dealId)}`),
  wfInbox: () => request<import('./workflow').WfInstance[]>('GET', '/api/workflow/inbox'),
  wfMine: () => request<import('./workflow').WfInstance[]>('GET', '/api/workflow/mine'),
  wfAll: () => request<import('./workflow').WfInstance[]>('GET', '/api/workflow/all'),
  wfAct: (id: string, action: string, comment: string) => request<import('./workflow').WfInstance>('POST', `/api/workflow/instances/${encodeURIComponent(id)}/act`, { action, comment }),
  wfCancel: (id: string, reason: string) => request<{ ok: boolean }>('POST', `/api/workflow/instances/${encodeURIComponent(id)}/cancel`, { reason }),
  orderList: (box: 'inbox' | 'sent') => request<{ orders: AdminOrder[] }>('GET', '/api/orders?box=' + box),
  icList: (box: 'mine' | 'inbox' | 'sent' | 'referred' | 'archive' | 'involved' | 'all') => request<{ letters: InternalLetter[] }>('GET', '/api/icorr?box=' + box),
  icOptions: (id?: string) => request<{ targets?: ChainPerson[]; firstHop?: string[]; isCeo?: boolean; forward?: ChainPerson[]; refer?: ChainPerson[]; numbers?: string[] }>('GET', '/api/icorr/options' + (id ? '?id=' + encodeURIComponent(id) : '')),
  icCreate: (b: { incomingId?: string; subject: string; body?: string; html?: string; layout?: Record<string, unknown>; toId: string; number?: string; counter?: number }) => request<{ ok: true; id: string }>('POST', '/api/icorr', b),
  icForward: (id: string, b: { toId: string; note?: string }) => request<{ ok: true }>('POST', `/api/icorr/${encodeURIComponent(id)}/forward`, b),
  icReturn: (id: string, b: { note: string }) => request<{ ok: true }>('POST', `/api/icorr/${encodeURIComponent(id)}/return`, b),
  icResend: (id: string, b: { subject: string; body?: string; html?: string; layout?: Record<string, unknown>; toId?: string }) => request<{ ok: true }>('POST', `/api/icorr/${encodeURIComponent(id)}/resend`, b),
  icNote: (id: string, b: { note: string }) => request<{ ok: true }>('POST', `/api/icorr/${encodeURIComponent(id)}/note`, b),
  icRefer: (id: string, b: { toIds: string[]; note?: string; paraph?: string; items?: { toId: string; note?: string; paraph?: string }[] }) => request<{ ok: true }>('POST', `/api/icorr/${encodeURIComponent(id)}/refer`, b),
  icActed: (id: string, b: { note?: string }) => request<{ ok: true }>('POST', `/api/icorr/${encodeURIComponent(id)}/acted`, b),
  icAiParaph: (id: string) => request<{ paraphs: string[] }>('POST', `/api/icorr/${encodeURIComponent(id)}/ai-paraph`, {}),
  icArchive: (id: string, on: boolean) => request<{ ok: true }>('POST', `/api/icorr/${encodeURIComponent(id)}/archive`, { on }),
  inList: () => request<{ letters: IncomingLetter[]; registrar: boolean; categories: string[]; canDelete: boolean }>('GET', '/api/inletters'),
  inCreate: (b: { number?: string; subject: string; senderName: string; senderLetterNo?: string; letterDate?: string; receivedDate?: string; summary?: string; category?: string }) => request<{ ok: true; id: string; number: string }>('POST', '/api/inletters', b),
  arList: () => request<{ folders: ArchiveFolder[]; items: ArchiveItem[]; keeper: boolean; canDelete: boolean }>('GET', '/api/archive'),
  arFolderAdd: (name: string, parentId = '') => request<{ ok: true; id: string }>('POST', '/api/archive/folders', { name, parentId }),
  arFolderRename: (id: string, name: string) => request<{ ok: true }>('POST', `/api/archive/folders/${encodeURIComponent(id)}/rename`, { name }),
  arFolderDel: (id: string, dest: { moveTo?: string; none?: boolean }) => request<{ ok: true; moved: number }>('DELETE', `/api/archive/folders/${encodeURIComponent(id)}?` + (dest.moveTo ? 'moveTo=' + encodeURIComponent(dest.moveTo) : '') + (dest.none ? 'none=1' : '')),
  arItemAdd: (b: { kind: string; refId: string; folderId: string; note?: string }) => request<{ ok: true }>('POST', '/api/archive/items', b),
  arItemMove: (id: string, folderId: string) => request<{ ok: true }>('POST', `/api/archive/items/${encodeURIComponent(id)}/move`, { folderId }),
  arItemDel: (id: string) => request<{ ok: true }>('DELETE', `/api/archive/items/${encodeURIComponent(id)}`),
  inAiFill: (b: { text?: string; image?: string; categories: string[] }) => request<{ senderName: string; subject: string; senderLetterNo: string; letterDate: string; summary: string; category: string; urgent: boolean }>('POST', '/api/inletters/ai-fill', b),
  inEdit: (id: string, b: { number?: string; subject: string; senderName: string; senderLetterNo?: string; letterDate?: string; receivedDate?: string; summary?: string; category?: string }) => request<{ ok: true }>('PUT', `/api/inletters/${encodeURIComponent(id)}`, b),
  inDelFile: (id: string, fid: string) => request<{ ok: true }>('DELETE', `/api/inletters/${encodeURIComponent(id)}/file?fid=${encodeURIComponent(fid)}`),
  inCatAdd: (name: string) => request<{ ok: true; name: string }>('POST', '/api/inletters/categories', { name }),
  inCatDel: (name: string, dest: { moveTo?: string; none?: boolean }) => request<{ ok: true; moved: number }>('DELETE', '/api/inletters/categories?name=' + encodeURIComponent(name) + (dest.moveTo ? '&moveTo=' + encodeURIComponent(dest.moveTo) : '') + (dest.none ? '&none=1' : '')),
  inCatRename: (name: string, to: string) => request<{ ok: true }>('POST', '/api/inletters/categories/rename', { name, to }),
  inSetCat: (id: string, category: string) => request<{ ok: true }>('POST', `/api/inletters/${encodeURIComponent(id)}/category`, { category }),
  inDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/inletters/${encodeURIComponent(id)}`),
  inRefer: (id: string, b: { toIds: string[]; note?: string }) => request<{ ok: true }>('POST', `/api/inletters/${encodeURIComponent(id)}/refer`, b),
  inActed: (id: string, b: { note?: string }) => request<{ ok: true }>('POST', `/api/inletters/${encodeURIComponent(id)}/acted`, b),
  icRead: (id: string) => request<{ ok: true }>('POST', `/api/icorr/${encodeURIComponent(id)}/read`, {}),
  orderRead: (id: string) => request<{ ok: true }>('POST', `/api/orders/${encodeURIComponent(id)}/read`, {}),
  commissionGet: () => request<{ rules: Record<string, unknown>; payments: Record<string, unknown>[]; manager: boolean; eligible: boolean }>('GET', '/api/crm/commission'),
  commissionSaveRules: (b: unknown) => request<{ ok: true }>('PUT', '/api/crm/commission/rules', b),
  commissionPay: (b: { userId: string; period: string; amount: number; note?: string }) => request<{ ok: true; item: Record<string, unknown> }>('POST', '/api/crm/commission/payments', b),
  commissionDeal: (dealId: string, type: '' | 'percent' | 'amount', value = 0, note = '') => request<{ ok: true }>('POST', '/api/crm/commission/deal', { dealId, type, value, note }),
  commissionPayDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/crm/commission/payments/${encodeURIComponent(id)}`),
  campaignList: () => request<{ campaigns: import('../types').Campaign[] }>('GET', '/api/campaigns'),
  campaignSave: (c: import('../types').Campaign) => request<{ ok: true }>('PUT', `/api/campaigns/${encodeURIComponent(c.id)}`, c),
  campaignJoin: (id: string, b: { customerId: string; percent: number; months?: number; from: string; fromTime: string; to: string; toTime: string }) => request<{ ok: true; kept: boolean }>('POST', `/api/campaigns/${encodeURIComponent(id)}/join`, b),
  myPhrases: () => request<{ phrases: string[]; hidden: string[] }>('GET', '/api/my/phrases'),
  saveMyPhrases: (phrases: string[], hidden: string[] = []) => request<{ ok: true; phrases: string[]; hidden: string[] }>('PUT', '/api/my/phrases', { phrases, hidden }),
  campaignDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/campaigns/${encodeURIComponent(id)}`),
  contractsList: () => request<{ contracts: import('../types').Contract[]; rights: { secretariat: boolean; seeAll: boolean } }>('GET', '/api/contracts'),
  contractSave: (c: import('../types').Contract) => request<{ ok: true }>('PUT', `/api/contracts/${encodeURIComponent(c.id)}`, c),
  contractRegister: (id: string) => request<{ ok: true; number: string }>('POST', `/api/contracts/${encodeURIComponent(id)}/register`),
  contractStatus: (id: string, action: 'request' | 'approve' | 'cancel', note: string) => request<{ ok: true }>('POST', `/api/contracts/${encodeURIComponent(id)}/status`, { action, note }),
  contractCirculate: (id: string) => request<{ ok: true }>('POST', `/api/contracts/${encodeURIComponent(id)}/circulate`, {}),
  contractStep: (id: string, decision: 'approve' | 'return', note: string) => request<{ ok: true }>('POST', `/api/contracts/${encodeURIComponent(id)}/step`, { decision, note }),
  contractReassign: (id: string, personId: string) => request<{ ok: true }>('POST', `/api/contracts/${encodeURIComponent(id)}/reassign`, { personId }),
  contractPayment: (id: string, action: 'add' | 'paid' | 'unpaid' | 'remove', itemId?: string, item?: { title: string; amount: number; date: string; time?: string }) => request<{ ok: true }>('POST', `/api/contracts/${encodeURIComponent(id)}/payments`, { action, itemId, item }),
  contractComment: (id: string, text: string, quote?: string) => request<{ ok: true }>('POST', `/api/contracts/${encodeURIComponent(id)}/comment`, { text, quote }),
  contractTemplates: () => request<{ templates: import('../types').ContractTemplate[] }>('GET', '/api/contract-templates'),
  contractTemplateSave: (t: { id: string; title: string; kind: string; body: string; byAi?: boolean }) => request<{ ok: true }>('PUT', `/api/contract-templates/${encodeURIComponent(t.id)}`, t),
  contractTemplateDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/contract-templates/${encodeURIComponent(id)}`),
  contractDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/contracts/${encodeURIComponent(id)}`),
  contractsAi: (b: Record<string, unknown>) => request<{ draft?: { title?: string; body?: string; check?: string[] }; review?: { summary?: string; risks?: { level?: string; where?: string; text?: string; suggestion?: string }[]; missing?: string[] }; text?: string }>('POST', '/api/contracts/ai', b),
  minutesScanAdd: async (id: string, file0: File) => {
    const file = await toWebpIfImage(file0);
    const res = await fetch(`/api/minutes/${encodeURIComponent(id)}/scans?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/octet-stream' }, body: file });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, (j as { error?: string }).error || 'upload failed');
    return j as { id: string; name: string; mime: string; size: number; at: string; by: string };
  },
  minutesScanBlob: async (id: string, sid: string) => {
    const res = await fetch(`/api/minutes/${encodeURIComponent(id)}/scans/${encodeURIComponent(sid)}`, { headers: { Authorization: `Bearer ${getToken() || ''}` } });
    if (!res.ok) throw new ApiError(res.status, 'download failed');
    return res.blob();
  },
  minutesScanDelete: (id: string, sid: string) => request<{ ok: true }>('DELETE', `/api/minutes/${encodeURIComponent(id)}/scans/${encodeURIComponent(sid)}`),
  examPending: () => request<{ exam: { id: string; title: string; intro?: string } | null; questions?: import('../types').ExamQuestion[] }>('GET', '/api/exams/pending'),
  examSubmit: (id: string, answers: Record<string, unknown>) => request<{ ok: true }>('POST', `/api/exams/${encodeURIComponent(id)}/submit`, { answers }),
  examQuestions: () => request<{ questions: import('../types').ExamQuestion[] }>('GET', '/api/exams/questions'),
  examQuestionSave: (q: import('../types').ExamQuestion) => request<{ ok: true }>('PUT', `/api/exams/questions/${encodeURIComponent(q.id)}`, q),
  recruitAiJob: (b: { title: string; department?: string; type?: string; location?: string; note?: string }) => request<{ description: string; requirements: string; benefits: string }>('POST', '/api/recruit/ai-job', b),
  examAiQuestions: (b: { topic: string; count: number; audience: string; kinds?: string; level?: string; note?: string }) => request<{ questions: Pick<import('../types').ExamQuestion, 'text' | 'type' | 'options' | 'points' | 'category' | 'sensitive'>[] }>('POST', '/api/exams/ai-questions', b),
  recruitJobs: () => request<{ jobs: import('../types').RecruitJob[] }>('GET', '/api/recruit/jobs'),
  recruitJobSave: (j: import('../types').RecruitJob) => request<import('../types').RecruitJob>('PUT', `/api/recruit/jobs/${encodeURIComponent(j.id)}`, j),
  recruitJobDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/recruit/jobs/${encodeURIComponent(id)}`),
  recruitCandidates: () => request<{ candidates: import('../types').RecruitCandidate[] }>('GET', '/api/recruit/candidates'),
  recruitCandidate: (id: string) => request<import('../types').RecruitCandidate>('GET', `/api/recruit/candidates/${encodeURIComponent(id)}`),
  recruitUpdate: (id: string, b: { status?: string; statusNote?: string; rating?: number; interview?: { at: string; place: string; note: string }; note?: string }) => request<import('../types').RecruitCandidate>('POST', `/api/recruit/candidates/${encodeURIComponent(id)}/update`, b),
  recruitGrade: (id: string, manual: Record<string, number | null>) => request<import('../types').RecruitCandidate>('POST', `/api/recruit/candidates/${encodeURIComponent(id)}/grade`, { manual }),
  recruitDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/recruit/candidates/${encodeURIComponent(id)}`),
  recruitResumeBlob: async (id: string) => {
    const res = await fetch(`/api/recruit/candidates/${encodeURIComponent(id)}/resume`, { headers: { Authorization: `Bearer ${getToken() || ''}` } });
    if (!res.ok) throw new ApiError(res.status, 'رزومه‌ای پیوست نشده است.');
    return res.blob();
  },
  examQuestionDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/exams/questions/${encodeURIComponent(id)}`),
  examList: () => request<{ exams: import('../types').Exam[] }>('GET', '/api/exams'),
  examSave: (e: import('../types').Exam) => request<{ ok: true }>('PUT', `/api/exams/${encodeURIComponent(e.id)}`, e),
  examDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/exams/${encodeURIComponent(id)}`),
  examResults: (id: string) => request<{ exam: import('../types').Exam; attempts: import('../types').ExamAttempt[]; waiting: { userId: string; userName: string }[] }>('GET', `/api/exams/${encodeURIComponent(id)}/results`),
  examGrade: (id: string, userId: string, manual: Record<string, number | null>, managerNote?: string) => request<import('../types').ExamAttempt>('POST', `/api/exams/${encodeURIComponent(id)}/grade`, { userId, manual, managerNote }),
  contractScanAdd: async (id: string, file0: File) => {
    const file = await toWebpIfImage(file0);
    const res = await fetch(`/api/contracts/${encodeURIComponent(id)}/scans?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { Authorization: `Bearer ${getToken() || ''}`, 'Content-Type': 'application/octet-stream' }, body: file });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, (j as { error?: string }).error || 'upload failed');
    return j as { id: string; name: string; mime: string; size: number; at: string; by: string; byId?: string };
  },
  contractScanBlob: async (id: string, sid: string) => {
    const res = await fetch(`/api/contracts/${encodeURIComponent(id)}/scans/${encodeURIComponent(sid)}`, { headers: { Authorization: `Bearer ${getToken() || ''}` } });
    if (!res.ok) throw new ApiError(res.status, 'download failed');
    return res.blob();
  },
  contractScanDelete: (id: string, sid: string) => request<{ ok: true }>('DELETE', `/api/contracts/${encodeURIComponent(id)}/scans/${encodeURIComponent(sid)}`),
  minutesList: () => request<{ minutes: import('../types').Minutes[] }>('GET', '/api/minutes'),
  minutesSave: (m: import('../types').Minutes) => request<{ ok: true }>('PUT', `/api/minutes/${encodeURIComponent(m.id)}`, m),
  minutesDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/minutes/${encodeURIComponent(id)}`),
  whProductSave: (id: string, b: Record<string, unknown>) => request<{ ok: true }>('PUT', `/api/warehouse/products/${encodeURIComponent(id)}`, b),
  whProductDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/warehouse/products/${encodeURIComponent(id)}`),
  whWarehouseSave: (id: string, b: Record<string, unknown>) => request<{ ok: true }>('PUT', `/api/warehouse/warehouses/${encodeURIComponent(id)}`, b),
  whWarehouseDelete: (id: string) => request<{ ok: true }>('DELETE', `/api/warehouse/warehouses/${encodeURIComponent(id)}`),
  viewVisit: (kind: 'task' | 'letter', id: string, sid: string, seconds: number) => request<{ ok: true }>('POST', `/api/${kind}-views/${encodeURIComponent(id)}`, { sid, seconds }),
  viewVisits: (kind: 'task' | 'letter', id: string) => request<{ sessions: { sid: string; userId: string; userName: string; at: string; last: string; seconds: number }[]; all: boolean }>('GET', `/api/${kind}-views/${encodeURIComponent(id)}`),
  whPricesFromSepidar: (b: { apply: boolean; mode: 'add' | 'replace'; divisor?: number }) => request<{ applied: boolean; mode: string; divisor: number; matched: number; updated: number; added: number; notFound: number; notFoundCodes: string[]; examples: { code: string; title: string; before: number; after: number; prices: { title: string; amount: number }[] }[] }>('POST', '/api/warehouse/prices-from-sepidar', b),
  whProductImagePut: async (id: string, blob: Blob, n = 0) => {
    const res = await fetch(`/api/warehouse/products/${encodeURIComponent(id)}/image?n=${n}`, { method: 'PUT', headers: { 'Content-Type': blob.type || 'image/jpeg', Authorization: `Bearer ${getToken() || ''}` }, body: blob });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'عکس گذاشته نشد.');
  },
  whProductImageDelete: (id: string, n = 0) => request<{ ok: true }>('DELETE', `/api/warehouse/products/${encodeURIComponent(id)}/image?n=${n}`),
  sepidarInvoicesImport: (rows: Record<string, string | number>[]) => request<{ added: number; updated: number }>('POST', '/api/sepidar/invoices-import', { rows }),
  whSepidarDocsImport: (type: 'issue' | 'issueReturn', rows: Record<string, string>[]) => request<{ added: number; updated: number; total: number }>('POST', '/api/warehouse/sepidar-docs', { type, rows }),
  whDocCreate: (b: Record<string, unknown>) => request<WhDoc>('POST', '/api/warehouse/docs', b),
  whDocVoid: (id: string, reason: string) => request<{ ok: true }>('POST', `/api/warehouse/docs/${encodeURIComponent(id)}/void`, { reason }),
  whSetMode: (mode: 'standalone' | 'sepidar') => request<{ ok: true }>('PUT', '/api/warehouse/mode', { mode }),
  clearNotifications: () => request<{ ok: true }>('DELETE', '/api/notifications'),
  remove: (collection: CollectionName, id: string) =>
    request<{ ok: true }>('DELETE', `/api/${collection}/${encodeURIComponent(id)}`),

};

export interface InvoiceCounter { prefix: string; set: boolean; last?: number; next?: string; usedMax: number }
export interface InvoiceNumberingState { mode: 'default' | 'counter' | 'sepidar' | 'year'; sepidarKinds: string; connected: boolean; sepidarLast: number; ALL: InvoiceCounter }
