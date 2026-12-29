import { Task, TaskRecurrence, TaskStatus, TaskPriority } from '../types';
import { toPersianDigits } from './jalali';
import { formatTaskDate, isoToJalaliParts, jalaliPartsToIso, todayIso } from './taskDates';

/** Helpers of the task menu: dates, the groups of the cartable, the words of a repeat, the printed list. */

export const STATUS_LABEL: Record<TaskStatus, string> = { TODO: 'انجام نشده', IN_PROGRESS: 'در حال انجام', REVIEW: 'در انتظار بررسی', DONE: 'انجام شده' };
export const PRIORITY_LABEL: Record<TaskPriority, string> = { LOW: 'کم', MEDIUM: 'متوسط', HIGH: 'بالا', URGENT: 'فوری' };
/** the Persian week starts on Saturday: index 0 = Saturday … 6 = Friday */
export const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];

export const addDays = (iso: string, n: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
};

/** «۱۴:۳۰» → the time as typed in the input; the hour of «now» rounded up to the next half hour */
export const nextHalfHour = (): string => {
  const d = new Date();
  let h = d.getHours();
  let m = d.getMinutes() < 30 ? 30 : 0;
  if (m === 0) h = (h + 1) % 24;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

export const whenText = (date?: string, time?: string): string => (date ? formatTaskDate(date) + (time ? ` – ${toPersianDigits(time)}` : '') : '');

export const isOpen = (t: Task): boolean => t.status !== 'DONE' && !t.archived;

/** who must approve a task that waits for approval: the chosen final approver, or (when none was chosen) its maker and the people chosen for the review */
export const approvesIt = (t: Task, uid: string): boolean => (t.approverId ? t.approverId === uid : t.creatorId === uid || (t.reviewerIds || []).includes(uid));

export type CartableKey = 'new' | 'waitMe' | 'late' | 'today' | 'current' | 'noTime' | 'waitOthers' | 'future';

export const CARTABLE: { id: CartableKey; label: string; hint: string; tone: string }[] = [
  { id: 'new', label: 'جدید', hint: 'به شما واگذار شده و هنوز بازش نکرده‌اید (تا هفت روز پس از ساخت).', tone: 'text-violet-700 bg-violet-50 border-violet-200' },
  { id: 'waitMe', label: 'منتظر تأیید من', hint: 'کار انجام شده و شما باید تأیید کنید یا با دلیل برگردانید.', tone: 'text-amber-800 bg-amber-50 border-amber-300' },
  { id: 'late', label: 'تأخیردار', hint: 'مهلتشان گذشته و تمام نشده‌اند.', tone: 'text-rose-700 bg-rose-50 border-rose-200' },
  { id: 'today', label: 'امروز', hint: 'مهلتشان امروز است.', tone: 'text-sky-700 bg-sky-50 border-sky-200' },
  { id: 'current', label: 'جاری', hint: 'شروع شده‌اند و مهلتشان بعد از امروز است.', tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  { id: 'noTime', label: 'بدون زمان', hint: 'مهلت ندارند.', tone: 'text-slate-700 bg-slate-50 border-slate-200' },
  { id: 'waitOthers', label: 'منتظر تأیید دیگران', hint: 'کار را انجام داده‌اید و تأییدکننده هنوز نظر نداده است.', tone: 'text-orange-700 bg-orange-50 border-orange-200' },
  { id: 'future', label: 'آینده', hint: 'تاریخ شروعشان هنوز نرسیده است.', tone: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
];

/** which group of the cartable a task is in for this person (every task is in one group only); null = not in the person's cartable */
export function cartableGroup(t: Task, uid: string, seen: Set<string>, today = todayIso()): CartableKey | null {
  if (t.archived) return null;
  const mine = t.assigneeIds.includes(uid);
  if (t.status === 'REVIEW' && approvesIt(t, uid)) return 'waitMe';
  if (!mine || t.status === 'DONE') return null;
  if (t.status === 'REVIEW') return 'waitOthers';
  const started = !t.startDate || t.startDate <= today;
  if (!started) return 'future';
  const ageDays = (Date.now() - new Date(t.createdAt).getTime()) / 86400000;
  if (t.status === 'TODO' && !seen.has(t.id) && ageDays <= 7) return 'new';
  if (t.dueDate && t.dueDate < today) return 'late';
  if (t.dueDate === today) return 'today';
  if (t.dueDate || t.status === 'IN_PROGRESS') return 'current';
  return 'noTime';
}

// ---- «seen» tasks of this device (a task leaves «جدید» when it was opened) ----
const seenKey = (uid: string) => 'task_seen_' + uid;
export function loadSeen(uid: string): Set<string> {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(seenKey(uid)) || '[]'));
  } catch {
    return new Set();
  }
}
export function markSeen(uid: string, id: string): void {
  try {
    const s = loadSeen(uid);
    if (s.has(id)) return;
    s.add(id);
    localStorage.setItem(seenKey(uid), JSON.stringify([...s].slice(-800)));
  } catch {
    /* storage unavailable */
  }
}

/** the repeat in words («هر ۲ هفته، شنبه و سه‌شنبه، ۵ بار») */
export function recurrenceText(r?: TaskRecurrence): string {
  if (!r) return 'بدون تکرار';
  const n = Math.max(1, r.interval || 1);
  const every = (unit: string) => (n === 1 ? `هر ${unit}` : `هر ${toPersianDigits(n)} ${unit}`);
  let s = '';
  if (r.freq === 'daily') s = every('روز');
  if (r.freq === 'weekly') {
    s = every('هفته');
    if (r.weekdays?.length) s += '، ' + [...r.weekdays].sort((a, b) => a - b).map((d) => WEEKDAYS[d]).join(' و ');
  }
  if (r.freq === 'monthly') {
    s = every('ماه');
    if (r.monthMode === 'nth') s += `، ${({ 1: 'اول', 2: 'دوم', 3: 'سوم', 4: 'چهارم', [-1]: 'آخر' } as Record<number, string>)[r.nth || 1]} ${WEEKDAYS[r.nthWeekday || 0]}`;
    else if (r.monthDay) s += `، روز ${toPersianDigits(r.monthDay)}`;
  }
  if (r.freq === 'yearly') s = every('سال');
  if (r.endType === 'count') s += `، ${toPersianDigits(r.count || 1)} بار`;
  if (r.endType === 'until' && r.until) s += `، تا ${formatTaskDate(r.until)}`;
  return s;
}

/** the Persian (Jalali) month of an ISO date, as «۱۴۰۵/۰۷» for grouping */
export const jalaliMonthOf = (iso: string): string => {
  const p = isoToJalaliParts(iso);
  return p ? jalaliPartsToIso(p[0], p[1], 1).slice(0, 7) : '';
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** a printable list of tasks in a new window (the person presses print there) */
export function printTaskList(title: string, rows: { title: string; assignees: string; creator: string; status: string; priority: string; due: string; project: string; customer: string }[], note = ''): void {
  const w = window.open('', '_blank');
  if (!w) return;
  const head = ['#', 'عنوان', 'مسئول', 'سازنده', 'وضعیت', 'اولویت', 'مهلت', 'پروژه', 'مشتری'];
  w.document.write(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>body{font-family:Vazirmatn,Tahoma,sans-serif;margin:18px;color:#222}h1{font-size:16px;margin:0 0 4px}p{font-size:11px;color:#666;margin:0 0 10px}
table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #bbb;padding:5px 6px;text-align:right;vertical-align:top}th{background:#eee}
tr{page-break-inside:avoid}</style></head><body><h1>${esc(title)}</h1><p>${esc(note)}</p>
<table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r, i) => `<tr><td>${toPersianDigits(i + 1)}</td><td>${esc(r.title)}</td><td>${esc(r.assignees)}</td><td>${esc(r.creator)}</td><td>${esc(r.status)}</td><td>${esc(r.priority)}</td><td>${esc(r.due)}</td><td>${esc(r.project)}</td><td>${esc(r.customer)}</td></tr>`)
    .join('')}</tbody></table><script>window.onload=function(){setTimeout(function(){window.print()},300)}</script></body></html>`);
  w.document.close();
}

/** a saved task shape: what a new task starts with */
export interface TaskTemplate {
  id: string;
  name: string;
  ownerId?: string;
  shared?: boolean;
  task: Partial<Pick<Task, 'title' | 'description' | 'priority' | 'tags' | 'project' | 'assigneeIds' | 'approverId' | 'recurrence'>> & { checklist?: string[]; dueInDays?: number };
}

/** a new task that starts from a template (the person changes whatever they want before saving) */
export function applyTemplate(base: Task, tpl: TaskTemplate): Task {
  const x = tpl.task;
  const uidOf = () => 'ci-' + Math.random().toString(36).substring(2, 10);
  return {
    ...base,
    title: x.title || base.title,
    description: x.description || '',
    priority: x.priority || base.priority,
    tags: x.tags && x.tags.length ? [...x.tags] : undefined,
    project: x.project || undefined,
    assigneeIds: x.assigneeIds && x.assigneeIds.length ? [...x.assigneeIds] : base.assigneeIds,
    approverId: x.approverId || undefined,
    recurrence: x.recurrence ? { ...x.recurrence } : undefined,
    checklist: (x.checklist || []).map((text) => ({ id: uidOf(), text, done: false })),
    dueDate: x.dueInDays ? addDays(todayIso(), x.dueInDays) : base.dueDate,
  };
}

/** a copy of a task for a new start: the same work, none of the history */
export function copyOfTask(src: Task, me: { id: string; fullName: string }, assigneeIds?: string[]): Task {
  const now = new Date().toISOString();
  return {
    id: 'task-' + Math.random().toString(36).substring(2, 10),
    title: src.title,
    description: src.description,
    status: 'TODO',
    priority: src.priority,
    creatorId: me.id,
    creatorName: me.fullName,
    assigneeIds: assigneeIds || [...src.assigneeIds],
    reviewerIds: src.reviewerIds ? [...src.reviewerIds] : undefined,
    dueDate: src.dueDate && src.dueDate >= todayIso() ? src.dueDate : undefined,
    dueTime: src.dueDate && src.dueDate >= todayIso() ? src.dueTime : undefined,
    checklist: src.checklist.map((c) => ({ ...c, id: 'ci-' + Math.random().toString(36).substring(2, 10), done: false })),
    comments: [],
    createdAt: now,
    updatedAt: now,
    tags: src.tags ? [...src.tags] : undefined,
    project: src.project,
    customerId: src.customerId,
    customerName: src.customerName,
    approverId: src.approverId,
    recurrence: src.recurrence ? { ...src.recurrence, n: undefined } : undefined,
  };
}

// ---------- phase 2: the board columns, the Jalali month, the progress of a task ----------

/** A column of the task board set by the administrator. It only sorts cards; moving a card into it never finishes the task. */
export interface TaskColumn {
  id: string;
  name: string;
  /** how far along a task in this column is, 0–100 */
  percent: number;
  color?: string;
}
export const DONE_COLUMN = '__done';

/** how far along a task is: finished = 100; otherwise what its board column says (if the board has columns), else the ticked part of its checklist */
export function taskProgress(t: Task, columns: TaskColumn[] = []): number {
  if (t.status === 'DONE') return 100;
  const col = columns.find((c) => c.id === t.columnId);
  if (col) return col.percent;
  if (t.checklist.length > 0) return Math.round((t.checklist.filter((c) => c.done).length / t.checklist.length) * 100);
  return 0;
}

/** the number of days of a Jalali month (the last month is 30 days in a leap year) */
export function jalaliMonthDays(jy: number, jm: number): number {
  const first = jalaliPartsToIso(jy, jm, 1);
  const next = jm === 12 ? jalaliPartsToIso(jy + 1, 1, 1) : jalaliPartsToIso(jy, jm + 1, 1);
  return Math.round((Date.parse(next) - Date.parse(first)) / 86400000);
}

/** the cells of a Jalali month, a week per row starting on Saturday; null = a day of the neighbouring month */
export function jalaliMonthGrid(jy: number, jm: number): (string | null)[][] {
  const days = jalaliMonthDays(jy, jm);
  const first = jalaliPartsToIso(jy, jm, 1);
  const lead = (new Date(first + 'T00:00:00Z').getUTCDay() + 1) % 7; // Saturday = 0
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(jalaliPartsToIso(jy, jm, d));
  while (cells.length % 7) cells.push(null);
  const rows: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

/** the local calendar day (yyyy-mm-dd) of a moment given as an ISO time */
export const localDayOf = (iso: string): string => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const localTimeOf = (iso: string): string => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
