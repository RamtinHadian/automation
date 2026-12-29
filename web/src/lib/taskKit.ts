import vazirUrl from 'vazirmatn/fonts/webfonts/Vazirmatn[wght].woff2?url';
import lalezarUrl from '../fonts/Lalezar-arabic.woff2?url';
import { Task, TaskRecurrence, TaskStatus, TaskPriority } from '../types';
import { toPersianDigits } from './jalali';
import { JALALI_MONTHS, formatTaskDate, isoToJalaliParts, jalaliPartsToIso, todayIso } from './taskDates';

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

export interface PrintRow { title: string; assignees: string; creator: string; status: string; priority: string; due: string; project: string; customer: string; /** the day the date filter looks at (yyyy-mm-dd) */ date?: string }

/**
 * A printable list of tasks in a new window: a date filter (from / to, Jalali) and quick buttons, a summary with charts, then the table
 * (A4 landscape). Everything is drawn inside that window, so changing the dates redraws the numbers, the charts and the table at once.
 */
export function printTaskList(title: string, rows: PrintRow[], note = '', dateLabel = 'مهلت'): void {
  const w = window.open('', '_blank');
  if (!w) return;
  const key = (iso?: string) => {
    const p = iso ? isoToJalaliParts(iso.slice(0, 10)) : null;
    return p ? p[0] * 10000 + p[1] * 100 + p[2] : 0;
  };
  const today = todayIso();
  const tp = isoToJalaliParts(today) || [1405, 1, 1];
  const weekStart = addDays(today, -((new Date(today + 'T00:00:00Z').getUTCDay() + 1) % 7));
  const presets = {
    today: [key(today), key(today)],
    week: [key(weekStart), key(addDays(weekStart, 6))],
    month: [tp[0] * 10000 + tp[1] * 100 + 1, tp[0] * 10000 + tp[1] * 100 + 31],
  };
  const data = rows.map((r) => ({ ...r, k: key(r.date) }));
  const years = data.map((r) => Math.floor(r.k / 10000)).filter(Boolean);
  const y0 = Math.min(tp[0], ...(years.length ? years : [tp[0]])) - 1;
  const y1 = Math.max(tp[0], ...(years.length ? years : [tp[0]])) + 1;
  const origin = location.origin;
  w.document.write(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@font-face{font-family:'Vazirmatn';src:url('${origin}${vazirUrl}') format('woff2');font-weight:100 900}
@font-face{font-family:'Lalezar';src:url('${origin}${lalezarUrl}') format('woff2')}
@page{size:A4 landscape;margin:10mm}
*{box-sizing:border-box}
body{font-family:'Vazirmatn',Tahoma,sans-serif;margin:0;padding:18px;color:#1e293b;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-size:11px;line-height:1.8}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:3px solid #6E1B1B;padding-bottom:10px;margin-bottom:12px}
h1{font-family:'Lalezar','Vazirmatn',sans-serif;font-weight:400;font-size:28px;margin:0;color:#6E1B1B;line-height:1.3}
.note{color:#64748b;font-size:11px;margin:2px 0 0}
.brand{font-family:'Lalezar','Vazirmatn',sans-serif;font-size:18px;color:#6E1B1B;opacity:.85}
.filter{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;border:1px solid #e2e8f0;background:#f8fafc;border-radius:12px;padding:8px 12px;margin-bottom:10px}
.filter label{font-weight:700;color:#334155;font-size:11px}
.filter select{font-family:inherit;font-size:11px;padding:4px 6px;border:1px solid #cbd5e1;border-radius:8px;background:#fff}
.filter .g{display:flex;align-items:center;gap:5px}
.filter button{font-family:inherit;font-size:11px;font-weight:700;border:1px solid #cbd5e1;background:#fff;color:#334155;border-radius:99px;padding:3px 12px;cursor:pointer}
.filter button:hover{background:#6E1B1B;color:#fff;border-color:#6E1B1B}
.range{margin-right:auto;font-weight:700;color:#6E1B1B}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px}
.kpi{border:1px solid #e2e8f0;border-radius:12px;padding:8px 12px;background:#f8fafc}
.kpi b{display:block;font-size:20px;color:#0f172a;line-height:1.3}.kpi span{color:#64748b;font-size:10.5px}
.charts{display:grid;grid-template-columns:1.2fr 1fr 1.2fr;gap:8px;margin-bottom:12px}
.card{border:1px solid #e2e8f0;border-radius:12px;padding:9px 12px;break-inside:avoid}
.card h3{margin:0 0 6px;font-size:11.5px;color:#334155}
.stack{display:flex;height:14px;border-radius:7px;overflow:hidden;background:#e2e8f0;margin:4px 0 8px}.stack i{display:block;height:100%}
.legend{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:10px;color:#475569}.legend span{display:inline-flex;align-items:center;gap:4px}.legend em{width:8px;height:8px;border-radius:2px;display:inline-block}
.bar{display:grid;grid-template-columns:70px 1fr 22px;align-items:center;gap:6px;margin:3px 0;font-size:10.5px}
.bt{height:8px;border-radius:4px;background:#f1f5f9;overflow:hidden}.bt i{display:block;height:100%;border-radius:4px}
.bar b{text-align:left;color:#0f172a}
table{width:100%;border-collapse:separate;border-spacing:0;font-size:10.5px;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden}
th{background:#6E1B1B;color:#fff;font-weight:700;padding:7px 8px;text-align:right}
td{padding:6px 8px;border-top:1px solid #eef2f7;vertical-align:top}
tr:nth-child(even) td{background:#f8fafc}
tr{break-inside:avoid}
.t{font-weight:700;color:#0f172a}
.pill{display:inline-block;padding:0 8px;border-radius:99px;background:color-mix(in srgb,var(--c) 15%,#fff);color:var(--c);border:1px solid color-mix(in srgb,var(--c) 45%,#fff);font-weight:700;font-size:10px;white-space:nowrap}
.empty{text-align:center;color:#94a3b8;padding:24px}
.foot{margin-top:10px;color:#94a3b8;font-size:9.5px;text-align:center}
.pbtn{position:fixed;left:14px;bottom:14px;background:#6E1B1B;color:#fff;border:0;border-radius:12px;padding:10px 18px;font-family:inherit;font-weight:700;cursor:pointer}
@media print{.pbtn,.filter button,.filter select{display:none}.filter{border:0;background:none;padding:0}.filter label{display:none}.filter .g{display:none}body{padding:0}}
</style></head><body>
<div class="top"><div><h1 id="ttl"></h1><p class="note" id="nt"></p></div><div class="brand">هورمند</div></div>
<div class="filter" id="flt"></div>
<div id="out"></div>
<div class="foot">هورمند — سامانهٔ اتوماسیون اداری و مدیریت ارتباط با مشتری</div>
<button class="pbtn" id="pbtn">چاپ</button>
</body></html>`);
  w.document.close();
  initPrintPage(w, { rows: data, presets, months: JALALI_MONTHS, title, note, dateLabel, hasDates: years.length > 0, y0, y1 });
  w.document.getElementById('pbtn')?.addEventListener('click', () => w.print());

}

interface PrintData { rows: (PrintRow & { k: number })[]; presets: Record<string, number[]>; months: string[]; title: string; note: string; dateLabel: string; hasDates: boolean; y0: number; y1: number }

/** draws the print window (the app does not allow scripts inside that window, so all of it runs here and works on its document) */
function initPrintPage(w: Window, D: PrintData): void {
  const doc = w.document;
  const fa = (n: number | string) => toPersianDigits(n);
  const SC: Record<string, string> = { 'انجام شده': '#10b981', 'در حال انجام': '#0ea5e9', 'در انتظار بررسی': '#f59e0b', 'انجام نشده': '#94a3b8' };
  const PC: Record<string, string> = { فوری: '#e11d48', بالا: '#f59e0b', متوسط: '#0ea5e9', کم: '#94a3b8' };
  let from = 0;
  let to = 0;
  const $ = (id: string) => doc.getElementById(id) as HTMLElement;
  $('ttl').textContent = D.title;
  const opts = (max: number, min: number, label?: (i: number) => string) => {
    let h = '<option value="0">—</option>';
    for (let i = min; i <= max; i++) h += `<option value="${i}">${esc(label ? label(i) : String(fa(i)))}</option>`;
    return h;
  };
  const group = (p: string, lbl: string) => `<div class="g"><label>${lbl}</label><select id="${p}d">${opts(31, 1)}</select><select id="${p}m">${opts(12, 1, (i) => D.months[i - 1])}</select><select id="${p}y">${opts(D.y1, D.y0)}</select></div>`;
  const f = $('flt');
  if (D.hasDates) f.innerHTML = group('f', 'از تاریخ') + group('t', 'تا تاریخ') + '<button data-p="all">همه</button><button data-p="today">امروز</button><button data-p="week">این هفته</button><button data-p="month">این ماه</button><span class="range" id="rg"></span>';
  else f.style.display = 'none';
  const val = (id: string) => Number((doc.getElementById(id) as HTMLSelectElement).value) || 0;
  const setVal = (id: string, v: number) => { (doc.getElementById(id) as HTMLSelectElement).value = String(v); };
  const setSel = (p: string, k: number) => { setVal(p + 'd', k ? k % 100 : 0); setVal(p + 'm', k ? Math.floor(k / 100) % 100 : 0); setVal(p + 'y', k ? Math.floor(k / 10000) : 0); };
  const readFrom = (p: string) => (val(p + 'y') ? val(p + 'y') * 10000 + (val(p + 'm') || 1) * 100 + (val(p + 'd') || 1) : 0);
  const readTo = (p: string) => (val(p + 'y') ? val(p + 'y') * 10000 + (val(p + 'm') || 12) * 100 + (val(p + 'd') || 31) : 0);
  const txt = (k: number) => `${fa(k % 100)} ${D.months[(Math.floor(k / 100) % 100) - 1]} ${fa(Math.floor(k / 10000))}`;
  const pill = (t: string, c: string) => `<span class="pill" style="--c:${c}">${esc(t)}</span>`;
  const count = (rows: PrintRow[], pick: (r: PrintRow) => string[]) => {
    const m = new Map<string, number>();
    rows.forEach((r) => pick(r).forEach((k) => k && m.set(k, (m.get(k) || 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const bars = (l: [string, number][], cols: Record<string, string>, fb: string) => {
    const mx = l[0]?.[1] || 1;
    return l.map(([k, n]) => `<div class="bar"><span>${esc(k)}</span><span class="bt"><i style="width:${Math.round((n / mx) * 100)}%;background:${cols[k] || fb}"></i></span><b>${fa(n)}</b></div>`).join('');
  };
  const draw = () => {
    const rows = D.rows.filter((r) => (!from && !to) || (r.k && (!from || r.k >= from) && (!to || r.k <= to)));
    let nt = D.note;
    const rg = doc.getElementById('rg');
    if (from || to) {
      const rt = `${from ? 'از ' + txt(from) : ''}${from && to ? ' ' : ''}${to ? 'تا ' + txt(to) : ''}`;
      if (rg) rg.textContent = `${D.dateLabel}: ${rt}`;
      nt = `${fa(rows.length)} وظیفه، ${D.dateLabel} ${rt} — ${D.note.replace(/^[۰-۹0-9]+ وظیفه\s*[—-]\s*/, '')}`;
    } else if (rg) rg.textContent = 'همهٔ تاریخ‌ها';
    $('nt').textContent = nt;
    const byS = count(rows, (r) => [r.status]);
    const byP = count(rows, (r) => [r.priority]);
    const byW = count(rows, (r) => r.assignees.split('،').map((x) => x.trim())).slice(0, 6);
    const tot = Math.max(1, rows.length);
    const c = (st: string) => rows.filter((r) => r.status === st).length;
    let h = `<div class="kpis"><div class="kpi"><b>${fa(rows.length)}</b><span>وظیفه در این فهرست</span></div><div class="kpi"><b style="color:#059669">${fa(c('انجام شده'))}</b><span>انجام‌شده</span></div><div class="kpi"><b style="color:#0284c7">${fa(c('در حال انجام'))}</b><span>در حال انجام</span></div><div class="kpi"><b style="color:#d97706">${fa(c('در انتظار بررسی'))}</b><span>در انتظار بررسی</span></div></div>`;
    if (rows.length) {
      h += `<div class="charts"><div class="card"><h3>وضعیت وظایف</h3><div class="stack">${byS.map(([k, n]) => `<i style="width:${(n / tot) * 100}%;background:${SC[k] || '#94a3b8'}"></i>`).join('')}</div><div class="legend">${byS.map(([k, n]) => `<span><em style="background:${SC[k] || '#94a3b8'}"></em>${esc(k)} (${fa(n)})</span>`).join('')}</div></div><div class="card"><h3>اولویت</h3>${bars(byP, PC, '#94a3b8')}</div><div class="card"><h3>بار کاری هر نفر</h3>${bars(byW, {}, '#6E1B1B') || '—'}</div></div>`;
    }
    h += `<table><thead><tr>${['#', 'عنوان', 'مسئول', 'سازنده', 'وضعیت', 'اولویت', D.dateLabel, 'پروژه', 'مشتری'].map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>`;
    h += rows.length
      ? rows.map((r, i) => `<tr><td>${fa(i + 1)}</td><td class="t">${esc(r.title)}</td><td>${esc(r.assignees)}</td><td>${esc(r.creator)}</td><td>${pill(r.status, SC[r.status] || '#94a3b8')}</td><td>${pill(r.priority, PC[r.priority] || '#94a3b8')}</td><td>${esc(r.due)}</td><td>${esc(r.project)}</td><td>${esc(r.customer)}</td></tr>`).join('')
      : '<tr><td colspan="9" class="empty">وظیفه‌ای در این بازه نیست.</td></tr>';
    $('out').innerHTML = h + '</tbody></table>';
  };
  if (D.hasDates) {
    f.addEventListener('change', () => { from = readFrom('f'); to = readTo('t'); draw(); });
    f.addEventListener('click', (e) => {
      const p = (e.target as HTMLElement).getAttribute?.('data-p');
      if (!p) return;
      if (p === 'all') { from = 0; to = 0; } else { [from, to] = D.presets[p]; }
      setSel('f', from);
      setSel('t', to);
      draw();
    });
  }
  draw();
  void doc.fonts?.ready.then(() => w.print());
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
  if (typeof t.progress === 'number') return t.progress;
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

/** the progress of a group of tasks: each task counts as much as its weight */
export function weightedProgress(list: Task[], columns: TaskColumn[] = []): number {
  const total = list.reduce((s, t) => s + (t.weight || 1), 0);
  if (!total) return 0;
  return Math.round(list.reduce((s, t) => s + (t.weight || 1) * taskProgress(t, columns), 0) / total);
}
