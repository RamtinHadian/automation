import { managedStaffIds } from '../../lib/unit';
import { PersonPickerMulti, staffItems } from '../common/PersonPicker';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { askConfirm } from '../../lib/confirmDialog';
import { canSub } from '../../lib/permissions';
import {
  Plus,
  Search,
  LayoutGrid,
  List,
  X,
  Trash2,
  CalendarDays,
  CheckSquare,
  MessageSquare,
  AlertTriangle,
  Clock,
  CheckCircle2,
  ListChecks,
  User as UserIcon,
  FileText,
  Archive,
} from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { DailyReportsView } from './DailyReportsView';
import { CustomerFiles } from '../crm/CustomerFiles';
import { Task, TaskPriority, TaskStatus, User } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { dragStartCard, droppedCard, moveAllowed } from '../../lib/dragGuard';
import { matchesAll } from '../../lib/searchAll';
import { SubTabs } from '../common/SubTabs';
import { CalendarButton } from '../common/JalaliCalendar';
import {
  JALALI_MONTHS,
  formatTaskDate,
  isOverdue,
  isoToJalaliParts,
  jalaliPartsToIso,
  todayIso,
} from '../../lib/taskDates';

const STATUSES: { id: TaskStatus; label: string; dot: string; head: string }[] = [
  { id: 'TODO', label: 'انجام نشده', dot: 'bg-slate-400', head: 'text-slate-700' },
  { id: 'IN_PROGRESS', label: 'در حال انجام', dot: 'bg-sky-500', head: 'text-sky-700' },
  { id: 'REVIEW', label: 'در انتظار بررسی', dot: 'bg-amber-500', head: 'text-amber-700' },
  { id: 'DONE', label: 'انجام شده', dot: 'bg-emerald-500', head: 'text-emerald-700' },
];

/** What each column means, written in the column while it is empty. */
const STATUS_HINT: Record<TaskStatus, string> = {
  TODO: 'کارهایی که هنوز شروع نشده‌اند؛ تازه تعریف یا واگذار شده‌اند و منتظر شروع‌اند.',
  IN_PROGRESS: 'کارهایی که مسئول انجامشان همین حالا رویشان کار می‌کند.',
  REVIEW: 'کار انجام شده و منتظر بررسی و تأیید سازندهٔ وظیفه (یا افراد انتخاب‌شده) است.',
  DONE: 'کارهای تمام‌شده؛ بعد از تأیید می‌توانید بایگانی‌شان کنید.',
};

const PRIORITIES: { id: TaskPriority; label: string; cls: string }[] = [
  { id: 'LOW', label: 'کم', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  { id: 'MEDIUM', label: 'متوسط', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  { id: 'HIGH', label: 'بالا', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  { id: 'URGENT', label: 'فوری', cls: 'bg-rose-50 text-rose-700 border-rose-300' },
];

const prio = (p: TaskPriority) => PRIORITIES.find((x) => x.id === p) || PRIORITIES[1];
const uid = (p: string) => p + '-' + Math.random().toString(36).substring(2, 10);
const nowIso = () => new Date().toISOString();

/** No person has a picture anywhere in the system: names are always written in full. (Kept so the places that call it need no change.) */
export const Avatar: React.FC<{ user?: User; size?: number }> = () => null;

/** Jalali date picker (day / month / year selects) that stores a Gregorian yyyy-mm-dd string. */
export const JalaliDateField: React.FC<{ value?: string; onChange: (iso: string | undefined) => void; disabled?: boolean; minYear?: number; maxYear?: number }> = ({
  value,
  onChange,
  disabled,
  minYear,
  maxYear,
}) => {
  const parts = value ? isoToJalaliParts(value) : null;
  const today = isoToJalaliParts(todayIso())!;
  const [jy, jm, jd] = parts || [today[0], today[1], today[2]];
  const set = (y: number, m: number, d: number) => onChange(jalaliPartsToIso(y, m, Math.min(d, m <= 6 ? 31 : m <= 11 ? 30 : 29)));
  const sel = 'flex-1 min-w-[68px] px-2 py-2 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] outline-hidden focus:ring-2 focus:ring-[#6E1B1B]/20 disabled:opacity-60';
  // by default last year .. twelve years ahead (due dates); with minYear / maxYear (birth dates) the years run from the newest down to the oldest
  let years: number[];
  if (minYear !== undefined) {
    const hi = Math.max(maxYear ?? today[0] + 10, parts ? jy : 0);
    const lo = Math.min(minYear, parts ? jy : minYear);
    years = Array.from({ length: hi - lo + 1 }, (_, i) => hi - i);
  } else {
    years = Array.from({ length: 14 }, (_, i) => today[0] - 1 + i);
    if (parts && !years.includes(jy)) years = [...years, jy].sort((a, b) => a - b);
  }
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <select disabled={disabled} className={sel} value={parts ? jd : ''} onChange={(e) => set(jy, jm, +e.target.value)}>
        {!parts && <option value="">روز</option>}
        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
          <option key={d} value={d}>{toPersianDigits(d)}</option>
        ))}
      </select>
      <select disabled={disabled} className={sel} value={parts ? jm : ''} onChange={(e) => set(jy, +e.target.value, jd)}>
        {!parts && <option value="">ماه</option>}
        {JALALI_MONTHS.map((m, i) => (
          <option key={m} value={i + 1}>{m}</option>
        ))}
      </select>
      <select disabled={disabled} className={sel} value={parts ? jy : ''} onChange={(e) => set(+e.target.value, jm, jd)}>
        {!parts && <option value="">سال</option>}
        {years.map((y) => (
          <option key={y} value={y}>{toPersianDigits(y)}</option>
        ))}
      </select>
      <CalendarButton value={value} onPick={(iso) => onChange(iso)} disabled={disabled} />
      {parts && !disabled && (
        <button type="button" onClick={() => onChange(undefined)} className="basis-full sm:basis-auto text-right text-[11px] font-bold text-rose-600 hover:underline cursor-pointer">
          حذف تاریخ
        </button>
      )}
    </div>
  );
};

const emptyTask = (me: User): Task => ({
  id: uid('task'),
  title: '',
  description: '',
  status: 'TODO',
  priority: 'MEDIUM',
  creatorId: me.id,
  creatorName: me.fullName,
  assigneeIds: [],
  checklist: [],
  comments: [],
  createdAt: nowIso(),
  updatedAt: nowIso(),
});

const TasksBoard: React.FC = () => {
  const { tasks, setTasks, staffList, currentUser, showToast, departments } = useAppContext();
  const isAdmin = currentUser.role === 'SUPER_ADMIN';
  // a unit manager manages the tasks of the unit's people like their creator
  const unitStaff = managedStaffIds(departments, staffList, currentUser.id);
  const isSuper = currentUser.role === 'SUPER_ADMIN'; // only the top admin deletes a task

  const [view, setView] = useState<'board' | 'list'>('board');
  const [scope, setScope] = useState<'ALL' | 'MINE' | 'CREATED' | 'ARCHIVE'>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TaskPriority>('ALL');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ task: Task; isNew: boolean } | null>(null);
  // a notification about a task opens that task (the menu may just have been opened, so look at once and again when told)
  useEffect(() => {
    const go = () => {
      let id = '';
      try {
        id = sessionStorage.getItem('task_open') || '';
        sessionStorage.removeItem('task_open');
      } catch {
        /* storage unavailable */
      }
      const t = id ? tasks.find((x) => x.id === id) : undefined;
      if (t) setEditing({ task: t, isNew: false });
    };
    go();
    window.addEventListener('open-task-item', go);
    return () => window.removeEventListener('open-task-item', go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<TaskStatus | null>(null);
  const [mobileCol, setMobileCol] = useState<TaskStatus>('TODO');

  const userById = useMemo(() => new Map(staffList.map((u) => [u.id, u])), [staffList]);

  const isCreatorOrAdmin = (t: Task) => isAdmin || t.creatorId === currentUser.id || unitStaff.includes(t.creatorId) || t.assigneeIds.some((a) => unitStaff.includes(a));
  const isAssignee = (t: Task) => t.assigneeIds.includes(currentUser.id);
  const canMove = (t: Task) => isCreatorOrAdmin(t) || isAssignee(t);

  const visible = useMemo(() => {
    const q = search.trim();
    return tasks.filter((t) => {
      if (scope === 'ARCHIVE' ? !t.archived : t.archived) return false;
      if (scope === 'MINE' && !t.assigneeIds.includes(currentUser.id)) return false;
      if (scope === 'CREATED' && t.creatorId !== currentUser.id) return false;
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      if (q) {
        const names = t.assigneeIds.map((id) => userById.get(id)?.fullName || '').join(' ');
        if (!matchesAll(t, q, names)) return false;
      }
      return true;
    });
  }, [tasks, scope, priorityFilter, search, currentUser.id, userById]);

  const stats = useMemo(() => {
    const live = tasks.filter((t) => !t.archived);
    return {
      total: live.length,
      active: live.filter((t) => t.status === 'IN_PROGRESS').length,
      overdue: live.filter((t) => isOverdue(t.dueDate, t.status === 'DONE')).length,
      done: live.filter((t) => t.status === 'DONE').length,
    };
  }, [tasks]);

  const saveTask = (t: Task) => {
    const next: Task = {
      ...t,
      title: t.title.trim(),
      updatedAt: nowIso(),
      completedAt: t.status === 'DONE' ? t.completedAt || nowIso() : undefined,
      archived: t.status === 'DONE' && t.archived ? true : undefined, // only finished work can be in the archive
    };
    setTasks((prev) => (prev.some((x) => x.id === next.id) ? prev.map((x) => (x.id === next.id ? next : x)) : [next, ...prev]));
  };

  // while a card is dragged: the page scrolls by itself near its top and bottom edge, so a column that is out of sight can be reached
  useEffect(() => {
    if (!dragId) return;
    let dir = 0;
    const onOver = (e: DragEvent) => {
      const edge = 90;
      dir = e.clientY < 150 ? -1 : e.clientY > window.innerHeight - edge ? 1 : 0; 
    };
    const timer = window.setInterval(() => {
      if (!dir) return;
      const box = document.querySelector('[data-app-scroll]') as HTMLElement | null;
      if (box && box.scrollHeight > box.clientHeight) box.scrollBy({ top: dir * 22 });
      else window.scrollBy({ top: dir * 22 });
    }, 16);
    document.addEventListener('dragover', onOver);
    return () => {
      document.removeEventListener('dragover', onOver);
      window.clearInterval(timer);
    };
  }, [dragId]);

  const moveTask = (id: string, status: TaskStatus) => {
    const t = tasks.find((x) => x.id === id);
    if (!t || t.status === status) return;
    if (!canMove(t)) {
      showToast('فقط سازندهٔ وظیفه یا مسئول انجام آن می‌تواند وضعیت را تغییر دهد.');
      return;
    }
    saveTask({ ...t, status });
  };

  const archiveTask = (t: Task, archived: boolean) => {
    saveTask({ ...t, archived });
    setEditing(null);
    showToast(archived ? 'وظیفه بایگانی شد.' : 'وظیفه از بایگانی بیرون آمد.');
  };

  const deleteTask = async (t: Task) => {
    if (!isSuper) return;
    if (!(await askConfirm(`وظیفهٔ «${t.title}» حذف شود؟`))) return;
    setTasks((prev) => prev.filter((x) => x.id !== t.id));
    setEditing(null);
    showToast('وظیفه حذف شد.');
  };

  const createdStamp = (iso: string) => `${formatTaskDate(iso.slice(0, 10))} – ${toPersianDigits(new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }))}`;

  const renderCard = (t: Task) => {
    const p = prio(t.priority);
    const done = t.checklist.filter((c) => c.done).length;
    const overdue = isOverdue(t.dueDate, t.status === 'DONE');
    return (
      <div
        draggable={canMove(t)}
        onDragStart={(e) => {
          dragStartCard(e, t.id);
          setDragId(t.id);
        }}
        onDragEnd={() => {
          setDragId(null);
          setDragOver(null);
        }}
        onClick={() => setEditing({ task: t, isNew: false })}
        className={`bg-white rounded-2xl border p-3.5 space-y-2.5 text-right shadow-2xs hover:shadow-md transition-all cursor-pointer ${
          dragId === t.id ? 'opacity-40' : ''
        } ${overdue ? 'border-rose-300' : 'border-[#EBDBCE]'}`}
      >
        <div className="flex items-start justify-between gap-2">
          <h4 className="font-black text-[13px] text-[#3A241F] leading-6">{t.title}</h4>
          <span className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border ${p.cls}`}>{p.label}</span>
        </div>
        {t.description && <p className="text-[11px] text-[#8C6F66] leading-5 line-clamp-2">{t.description}</p>}
        <div className="flex items-center flex-wrap gap-2 text-[10px] font-bold text-[#8C6F66]">
          {t.dueDate && (
            <span className={`inline-flex items-center gap-1 ${overdue ? 'text-rose-600' : ''}`}>
              <CalendarDays className="w-3 h-3" />
              {formatTaskDate(t.dueDate)}
              {overdue && ' (گذشته)'}
            </span>
          )}
          {t.checklist.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <CheckSquare className="w-3 h-3" />
              {toPersianDigits(done)}/{toPersianDigits(t.checklist.length)}
            </span>
          )}
          {t.comments.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <MessageSquare className="w-3 h-3" />
              {toPersianDigits(t.comments.length)}
            </span>
          )}
        </div>
        <div className="flex items-center justify-between">
          <div className="min-w-0 text-[10px] font-bold text-[#503730] leading-5">
            {t.assigneeIds.length === 0 ? (
              <span className="text-gray-400">بدون مسئول</span>
            ) : (
              <span title={t.assigneeIds.map((id) => userById.get(id)?.fullName || '').join('، ')}>
                مسئول: {t.assigneeIds.slice(0, 3).map((id) => userById.get(id)?.fullName || '').filter(Boolean).join('، ')}
                {t.assigneeIds.length > 3 && ` و ${toPersianDigits(t.assigneeIds.length - 3)} نفر دیگر`}
              </span>
            )}
          </div>
          <span className="text-[10px] text-[#8C6F66]">از: {t.creatorName}</span>
        </div>
        <div className="text-[10px] font-bold text-[#8C6F66] border-t border-[#EBDBCE]/60 pt-1.5" data-task-stamp>ثبت: {createdStamp(t.createdAt)}{t.completedAt ? ` · تکمیل: ${createdStamp(t.completedAt)}` : ''}</div>
      </div>
    );
  };

  return (
    <div className="flex-1 p-3.5 sm:p-8 space-y-4 sm:space-y-5 pb-32 sm:pb-8 select-none overflow-x-clip">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-black text-lg text-[#3A241F]">مدیریت وظایف</h2>
          <p className="text-xs text-[#8C6F66] mt-0.5">تعریف وظیفه، واگذاری به همکاران و پیگیری وضعیت انجام کار</p>
        </div>
        <button
          onClick={() => setEditing({ task: emptyTask(currentUser), isNew: true })}
          className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black shadow-md shadow-sky-600/25 transition-all active:scale-95 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>وظیفه جدید</span>
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        {[
          { label: 'کل', value: stats.total, icon: ListChecks, cls: 'text-[#6E1B1B] bg-[#F6D9CD]/50' },
          { label: 'در جریان', value: stats.active, icon: Clock, cls: 'text-sky-700 bg-sky-50' },
          { label: 'تأخیر', value: stats.overdue, icon: AlertTriangle, cls: 'text-rose-700 bg-rose-50' },
          { label: 'انجام‌شده', value: stats.done, icon: CheckCircle2, cls: 'text-emerald-700 bg-emerald-50' },
        ].map((s) => (
          <div key={s.label} className="bg-white border border-[#EBDBCE] rounded-2xl p-2 sm:p-3.5 flex flex-col sm:flex-row items-center gap-1 sm:gap-3 text-center sm:text-right min-w-0">
            <span className={`w-8 h-8 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${s.cls}`}>
              <s.icon className="w-4 h-4 sm:w-5 sm:h-5" />
            </span>
            <div className="min-w-0">
              <div className="text-base sm:text-lg font-black text-[#3A241F] leading-none">{toPersianDigits(s.value)}</div>
              <div className="text-[9px] sm:text-[11px] font-bold text-[#8C6F66] mt-1 truncate">{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجو در همهٔ اطلاعات وظیفه: عنوان، توضیحات، سازنده، مسئول، تاریخ، یادداشت…"
            className="w-full pr-10 pl-4 py-2.5 bg-white border border-[#EBDBCE] rounded-2xl text-xs font-medium text-[#3A241F] outline-hidden focus:ring-2 focus:ring-sky-500/20"
          />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex flex-wrap bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl p-1 w-full sm:w-auto">
            {([
              ['ALL', isAdmin ? 'همه' : 'همهٔ من'],
              ['MINE', 'واگذار شده به من'],
              ['CREATED', 'ساخته‌ام'],
              ['ARCHIVE', 'بایگانی'],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setScope(id)}
                className={`flex-1 sm:flex-initial whitespace-nowrap px-3 py-1.5 rounded-xl text-[11px] font-black transition-all cursor-pointer ${
                  scope === id ? 'bg-white text-sky-700 shadow-2xs' : 'text-[#8C6F66] hover:text-[#3A241F]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | TaskPriority)}
            className="flex-1 sm:flex-initial min-w-0 px-3 py-2 bg-white border border-[#EBDBCE] rounded-2xl text-[11px] font-black text-[#3A241F] outline-hidden cursor-pointer"
          >
            <option value="ALL">همهٔ اولویت‌ها</option>
            {PRIORITIES.map((p) => (
              <option key={p.id} value={p.id}>اولویت {p.label}</option>
            ))}
          </select>
          <div className="flex bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl p-1">
            <button
              onClick={() => setView('board')}
              title="نمای کانبان"
              className={`p-1.5 rounded-xl cursor-pointer ${view === 'board' ? 'bg-white text-sky-700 shadow-2xs' : 'text-[#8C6F66]'}`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              onClick={() => setView('list')}
              title="نمای لیست"
              className={`p-1.5 rounded-xl cursor-pointer ${view === 'list' ? 'bg-white text-sky-700 shadow-2xs' : 'text-[#8C6F66]'}`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Board */}
      {view === 'board' && (
        <div className="md:hidden flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
          {STATUSES.map((c) => {
            const n = visible.filter((t) => t.status === c.id).length;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setMobileCol(c.id)}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-2xl text-[11px] font-black border transition-all cursor-pointer ${
                  mobileCol === c.id ? 'bg-white border-sky-300 text-sky-700 shadow-2xs' : 'bg-[#FAF5F1] border-[#EBDBCE] text-[#8C6F66]'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${c.dot}`} />
                {c.label}
                <span className="bg-[#EBDBCE]/70 rounded-full px-1.5 text-[10px]">{toPersianDigits(n)}</span>
              </button>
            );
          })}
        </div>
      )}

      {view === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch" data-kanban>
          {STATUSES.map((col) => {
            const items = visible.filter((t) => t.status === col.id);
            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(col.id);
                }}
                onDragLeave={() => setDragOver((c) => (c === col.id ? null : c))}
                onDrop={(e) => {
                  const id = droppedCard(e, dragId);
                  if (id && moveAllowed(id)) moveTask(id, col.id);
                  setDragId(null);
                  setDragOver(null);
                }}
                className={`${col.id === mobileCol ? '' : 'hidden'} md:block rounded-3xl p-3 space-y-3 border transition-colors min-h-[120px] ${
                  dragOver === col.id ? 'bg-sky-50 border-sky-300' : 'bg-[#FAF5F1]/70 border-[#EBDBCE]/70'
                }`}
              >
                <div className="flex items-center justify-between px-1">
                  <div className={`flex items-center gap-2 font-black text-xs ${col.head}`}>
                    <span className={`w-2.5 h-2.5 rounded-full ${col.dot}`} />
                    {col.label}
                  </div>
                  <span className="text-[11px] font-black text-[#8C6F66] bg-white border border-[#EBDBCE] rounded-full px-2 py-0.5">
                    {toPersianDigits(items.length)}
                  </span>
                </div>
                {items.map((t) => (
                  <React.Fragment key={t.id}>{renderCard(t)}</React.Fragment>
                ))}
                {items.length === 0 && (
                  <div className="text-center py-6 px-3 border border-dashed border-[#EBDBCE] rounded-2xl space-y-1" data-empty-column={col.id}>
                    <div className="text-[11px] text-gray-500 font-black">{col.label}: وظیفه‌ای وجود ندارد</div>
                    <div className="text-[10px] text-gray-400 font-bold leading-5">{STATUS_HINT[col.id]}</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden">
          {visible.length === 0 ? (
            <div className="text-center text-xs text-gray-400 font-bold py-12">وظیفه‌ای برای نمایش وجود ندارد.</div>
          ) : (
            <div className="divide-y divide-[#EBDBCE]/60">
              {visible.map((t) => {
                const p = prio(t.priority);
                const st = STATUSES.find((s) => s.id === t.status)!;
                const overdue = isOverdue(t.dueDate, t.status === 'DONE');
                return (
                  <div
                    key={t.id}
                    onClick={() => setEditing({ task: t, isNew: false })}
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-[#FAF5F1]/60 cursor-pointer"
                  >
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${st.dot}`} title={st.label} />
                    <div className="flex-1 min-w-[160px]">
                      <div className="font-black text-[13px] text-[#3A241F]">{t.title}</div>
                      <div className="text-[10px] text-[#8C6F66]">سازنده: {t.creatorName} · ثبت: {createdStamp(t.createdAt)}</div>
                    </div>
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${p.cls}`}>{p.label}</span>
                    <span className={`text-[11px] font-bold ${st.head}`}>{st.label}</span>
                    <span className={`text-[11px] font-bold w-28 ${overdue ? 'text-rose-600' : 'text-[#8C6F66]'}`}>
                      {t.dueDate ? formatTaskDate(t.dueDate) : '—'}
                    </span>
                    <div className="min-w-[110px] max-w-[220px] text-[11px] font-bold text-[#503730] leading-5">
                      {t.assigneeIds.length === 0 ? '—' : t.assigneeIds.map((id) => userById.get(id)?.fullName || '').filter(Boolean).join('، ')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {editing && (
        <TaskModal
          initial={editing.task}
          isNew={editing.isNew}
          staff={staffList.filter((u) => u.isActive)}
          me={currentUser}
          fullEdit={editing.isNew || isCreatorOrAdmin(editing.task)}
          canMove={editing.isNew || canMove(editing.task)}
          canDelete={!editing.isNew && isSuper}
          canArchive={!editing.isNew && editing.task.status === 'DONE' && canMove(editing.task)}
          onArchive={(a) => archiveTask(editing.task, a)}
          onClose={() => setEditing(null)}
          onSave={(t) => {
            saveTask(t);
            setEditing(null);
            showToast(editing.isNew ? 'وظیفه ثبت شد.' : 'تغییرات وظیفه ذخیره شد.');
          }}
          onDelete={() => deleteTask(editing.task)}
        />
      )}
    </div>
  );
};

interface TaskModalProps {
  initial: Task;
  isNew: boolean;
  staff: User[];
  me: User;
  /** Creator/admin: may edit every field. Otherwise only status, checklist ticks and comments. */
  fullEdit: boolean;
  canMove: boolean;
  canDelete: boolean;
  canArchive: boolean;
  onArchive: (archived: boolean) => void;
  onClose: () => void;
  onSave: (t: Task) => void;
  onDelete: () => void;
}

/** Who opened the task, when, and for how long (collapsed until asked for). */
const TaskViewHistory: React.FC<{ taskId: string }> = ({ taskId }) => {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.taskVisits>> | null>(null);
  const [failed, setFailed] = useState(false);
  const [openPerson, setOpenPerson] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    api.taskVisits(taskId).then((d) => live && setData(d)).catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [open, taskId]);
  const mins = (s: number) => (s < 60 ? 'کمتر از ۱ دقیقه' : `${toPersianDigits(Math.round(s / 60))} دقیقه`);
  const people = useMemo(() => {
    const m = new Map<string, { id: string; name: string; count: number; secs: number; last: string; list: NonNullable<typeof data>['sessions'] }>();
    (data?.sessions || []).forEach((v) => {
      const x = m.get(v.userId) || { id: v.userId, name: v.userName, count: 0, secs: 0, last: '', list: [] };
      x.count += 1;
      x.secs += v.seconds;
      x.list.push(v);
      if (v.last > x.last) x.last = v.last;
      m.set(v.userId, x);
    });
    return [...m.values()].sort((a, b) => (a.last < b.last ? 1 : -1));
  }, [data]);
  const total = (data?.sessions || []).reduce((t, v) => t + v.seconds, 0);
  const stamp = (iso: string) => `${formatTaskDate(iso.slice(0, 10))} – ${toPersianDigits(new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }))}`;
  const Chip: React.FC<{ children: React.ReactNode; tone?: string }> = ({ children, tone = 'bg-[#FAF5F1] text-[#6B4F46]' }) => (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black ${tone}`}>{children}</span>
  );
  return (
    <div className="rounded-2xl border border-[#EBDBCE] bg-white overflow-hidden" data-task-views>
      <button type="button" onClick={() => setOpen((v) => !v)} className="w-full flex items-center justify-between gap-3 px-4 py-3 cursor-pointer text-right hover:bg-[#FAF5F1]/60">
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0"><Clock className="w-4 h-4" /></span>
          <span className="min-w-0">
            <span className="block text-xs font-black text-[#3A241F]">تاریخچهٔ مشاهده</span>
            <span className="block text-[10px] font-bold text-[#8C6F66] truncate">چه کسی، چه زمانی و چند دقیقه این وظیفه را باز کرده</span>
          </span>
        </span>
        <span className="text-[11px] font-black text-[#8C6F66] shrink-0">{open ? 'بستن' : 'باز کردن'}</span>
      </button>
      {open && (
        <div className="border-t border-[#EBDBCE] px-4 py-3 space-y-3 bg-[#FAF5F1]/40">
          {failed && <div className="text-[11px] font-bold text-rose-700">تاریخچه خوانده نشد.</div>}
          {!data && !failed && <div className="text-[11px] font-bold text-[#8C6F66]">در حال خواندن…</div>}
          {data && data.sessions.length === 0 && <div className="text-[11px] font-bold text-[#8C6F66] text-center py-3">هنوز کسی این وظیفه را باز نکرده است.</div>}
          {data && data.sessions.length > 0 && (
            <>
              <div className="flex flex-wrap gap-1.5">
                <Chip tone="bg-sky-50 text-sky-800">{toPersianDigits(people.length)} نفر</Chip>
                <Chip tone="bg-violet-50 text-violet-800">{toPersianDigits(data.sessions.length)} بار باز شده</Chip>
                <Chip tone="bg-emerald-50 text-emerald-800">جمعاً {mins(total)}</Chip>
                {!data.all && <Chip tone="bg-amber-50 text-amber-800">فقط بازدیدهای خودتان</Chip>}
              </div>
              <div className="space-y-2">
                {people.map((p) => (
                  <div key={p.id} className="rounded-xl border border-[#EBDBCE] bg-white">
                    <button type="button" onClick={() => setOpenPerson((x) => (x === p.id ? null : p.id))} className="w-full flex items-center gap-3 px-3 py-2.5 cursor-pointer text-right">
                      <span className="w-9 h-9 rounded-full bg-[#6E1B1B] text-white text-xs font-black flex items-center justify-center shrink-0">{(p.name || '؟').trim().charAt(0)}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-xs font-black text-[#3A241F] truncate">{p.name}</span>
                        <span className="block text-[10px] font-bold text-[#8C6F66]">آخرین بازدید: {stamp(p.last)}</span>
                      </span>
                      <span className="flex flex-col items-end gap-1 shrink-0">
                        <Chip tone="bg-emerald-50 text-emerald-800">{mins(p.secs)}</Chip>
                        <Chip>{toPersianDigits(p.count)} بار</Chip>
                      </span>
                    </button>
                    {openPerson === p.id && (
                      <div className="border-t border-[#EBDBCE] px-3 py-2 max-h-44 overflow-y-auto space-y-1.5">
                        {[...p.list].reverse().map((v) => (
                          <div key={v.sid} className="flex items-center justify-between gap-2 text-[10px] font-bold text-[#6B4F46]">
                            <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-sky-400" />{stamp(v.at)}</span>
                            <span className="text-[#8C6F66]">{mins(v.seconds)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};

const TaskModal: React.FC<TaskModalProps> = ({ initial, isNew, staff, me, fullEdit, canMove, canDelete, canArchive, onArchive, onClose, onSave, onDelete }) => {
  const [t, setT] = useState<Task>(initial);
  const [newItem, setNewItem] = useState('');
  const [newComment, setNewComment] = useState('');
  const patch = (u: Partial<Task>) => setT((prev) => ({ ...prev, ...u }));
  // the description is written once, when the task is made; afterwards nobody changes it (only the system administrator), not the receiver and not even the maker
  const canEditDesc = isNew || me.role === 'SUPER_ADMIN';
  // a task needs someone responsible: without one the person is asked, in a window, who it should be
  const [askWho, setAskWho] = useState(false);
  const [whoQ, setWhoQ] = useState('');

  // view history: the time this window stays open is reported every half minute and at close (only while the page is in front)
  useEffect(() => {
    if (isNew) return;
    const sid = uid('v');
    let secs = 0;
    const send = () => { void api.taskVisit(initial.id, sid, secs).catch(() => undefined); };
    send();
    const tick = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        secs += 15;
        if (secs % 30 === 0) send();
      }
    }, 15000);
    return () => {
      window.clearInterval(tick);
      if (secs > 0) send();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.id, isNew]);

  const field =
    'w-full px-3.5 py-2.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-medium text-[#3A241F] outline-hidden focus:ring-2 focus:ring-sky-500/20 disabled:opacity-70';
  const label = 'block text-[11px] font-black text-[#3A241F] mb-1.5';

  const addItem = () => {
    const text = newItem.trim();
    if (!text) return;
    patch({ checklist: [...t.checklist, { id: uid('ci'), text, done: false }] });
    setNewItem('');
  };
  const addComment = () => {
    const text = newComment.trim();
    if (!text) return;
    patch({ comments: [...t.comments, { id: uid('cm'), userId: me.id, userName: me.fullName, text, createdAt: nowIso() }] });
    setNewComment('');
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!t.title.trim()) return;
    if (fullEdit && t.assigneeIds.length === 0) {
      setAskWho(true);
      return;
    }
    onSave(t);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4" onMouseDown={onClose}>
      <form
        onSubmit={submit}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col border border-[#EBDBCE] text-right"
      >
        {askWho && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3" onMouseDown={() => setAskWho(false)} data-ask-assignee>
            <div dir="rtl" onMouseDown={(e) => e.stopPropagation()} className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[80dvh] flex flex-col border border-rose-200">
              <div className="px-5 py-4 border-b border-rose-100">
                <div className="text-xs font-black text-rose-700">برای این وظیفه مسئولی انتخاب نشده است.</div>
                <div className="text-[12px] font-black text-[#3A241F] mt-1">چه کسی را مسئول انجام کنیم؟ روی نام او کلیک کنید.</div>
                <input autoFocus value={whoQ} onChange={(e) => setWhoQ(e.target.value)} placeholder="جستجوی نام…" className="mt-2.5 w-full px-3 py-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-bold outline-hidden" />
              </div>
              <div className="overflow-y-auto p-2 space-y-1">
                {staff.filter((u) => !whoQ.trim() || `${u.fullName} ${u.departmentName || ''}`.includes(whoQ.trim())).map((u) => (
                  <button key={u.id} type="button" onClick={() => { const next = { ...t, assigneeIds: [u.id] }; setT(next); setAskWho(false); onSave(next); }} className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#EBDBCE] hover:bg-sky-50 hover:border-sky-300 text-right cursor-pointer" data-assignee-option>
                    <span className="text-[12px] font-black text-[#3A241F]">{u.fullName}</span>
                    <span className="text-[10px] font-bold text-[#8C6F66]">{u.departmentName || ''}</span>
                  </button>
                ))}
              </div>
              <div className="px-5 py-3 border-t border-[#EBDBCE] text-left">
                <button type="button" onClick={() => setAskWho(false)} className="px-4 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer">بازگشت</button>
              </div>
            </div>
          </div>
        )}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#EBDBCE]">
          <h3 className="font-black text-sm text-[#3A241F]">{isNew ? 'تعریف وظیفه جدید' : 'جزئیات وظیفه'}</h3>
          <button type="button" onClick={onClose} className="p-1.5 text-[#8C6F66] hover:text-[#3A241F] rounded-xl cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {!fullEdit && (
            <div className="text-[11px] font-bold text-sky-800 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2">
              این وظیفه به شما واگذار شده است؛ می‌توانید وضعیت را تغییر دهید، موارد چک‌لیست را تیک بزنید و نظر بنویسید.
            </div>
          )}

          <div>
            <label className={label}>عنوان وظیفه</label>
            <input className={field} value={t.title} disabled={!fullEdit} onChange={(e) => patch({ title: e.target.value })} placeholder="مثلاً: تهیه گزارش عملکرد ماهانه" autoFocus={isNew} />
          </div>

          <div>
            <label className={label}>توضیحات</label>
            <textarea className={`${field} min-h-[88px] leading-6`} value={t.description} disabled={!canEditDesc} title={canEditDesc ? undefined : 'توضیحات بعد از ساخته‌شدن وظیفه قابل ویرایش نیست (فقط مدیر کل سیستم). برای نکتهٔ تازه از «گفت‌وگو و گزارش پیشرفت» استفاده کنید.'} onChange={(e) => patch({ description: e.target.value })} placeholder="جزئیات کار، انتظارات و نکات مهم..." />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={label}>وضعیت</label>
              <select className={field} value={t.status} disabled={!canMove} onChange={(e) => patch({ status: e.target.value as TaskStatus })}>
                {STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>اولویت</label>
              <select className={field} value={t.priority} disabled={!fullEdit} onChange={(e) => patch({ priority: e.target.value as TaskPriority })}>
                {PRIORITIES.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={label}>مهلت انجام</label>
            <JalaliDateField value={t.dueDate} disabled={!fullEdit} onChange={(dueDate) => patch({ dueDate })} />
          </div>

          <div>
            <label className={label}>مسئول(ان) انجام</label>
            <PersonPickerMulti title="مسئول(ان) انجام" placeholder="انتخاب مسئول انجام…" items={staffItems(staff)} values={t.assigneeIds} disabled={!fullEdit} onChange={(ids) => patch({ assigneeIds: ids })} />
            <div className="mt-2">
              <PersonPickerMulti title="اطلاع‌رسانی هنگام بررسی" placeholder="افراد دیگری که با «در انتظار بررسی» شدن خبردار شوند…" items={staffItems(staff)} values={t.reviewerIds || []} disabled={!(fullEdit || canMove)} onChange={(ids) => patch({ reviewerIds: ids })} />
              <div className="text-[10px] font-bold text-[#8C6F66] mt-1">وقتی وظیفه به «در انتظار بررسی» برود، سازندهٔ آن و این افراد اعلان می‌گیرند.</div>
            </div>
          </div>

          <div>
            <label className={label}>
              چک‌لیست
              {t.checklist.length > 0 && (
                <span className="text-[#8C6F66] font-bold mr-2">
                  ({toPersianDigits(t.checklist.filter((c) => c.done).length)} از {toPersianDigits(t.checklist.length)})
                </span>
              )}
            </label>
            <div className="space-y-1.5">
              {t.checklist.map((c) => (
                <div key={c.id} className="flex items-center gap-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl px-3 py-2">
                  <input
                    type="checkbox"
                    checked={c.done}
                    disabled={!canMove}
                    onChange={(e) => patch({ checklist: t.checklist.map((x) => (x.id === c.id ? { ...x, done: e.target.checked } : x)) })}
                    className="w-4 h-4 accent-sky-600 cursor-pointer"
                  />
                  <span className={`flex-1 text-xs font-medium ${c.done ? 'line-through text-gray-400' : 'text-[#3A241F]'}`}>{c.text}</span>
                  {fullEdit && (
                    <button type="button" onClick={() => patch({ checklist: t.checklist.filter((x) => x.id !== c.id) })} className="text-rose-500 hover:text-rose-700 cursor-pointer">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              {fullEdit && (
                <div className="flex gap-2">
                  <input
                    className={field}
                    value={newItem}
                    onChange={(e) => setNewItem(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addItem();
                      }
                    }}
                    placeholder="افزودن مورد جدید و زدن Enter"
                  />
                  <button type="button" onClick={addItem} className="px-3 rounded-xl bg-[#3A241F] text-white text-xs font-black cursor-pointer shrink-0">
                    افزودن
                  </button>
                </div>
              )}
            </div>
          </div>

          <div>
            <label className={label}>گفت‌وگو و گزارش پیشرفت <span className="font-medium text-[#8C6F66]">(عکس یا اسکرین‌شات را در همین پنجره Ctrl+V کنید تا به پیوست‌ها برود)</span></label>
            <div className="space-y-2">
              {t.comments.map((c) => (
                <div key={c.id} className="bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-[10px] font-bold text-[#8C6F66] mb-1">
                    <span className="inline-flex items-center gap-1 text-[#3A241F]">
                      <UserIcon className="w-3 h-3" />
                      {c.userName}
                    </span>
                    <span>
                      {formatTaskDate(c.createdAt.slice(0, 10))} – {toPersianDigits(new Date(c.createdAt).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }))}
                    </span>
                  </div>
                  <p className="text-xs leading-6 text-[#3A241F] whitespace-pre-wrap">{c.text}</p>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  className={field}
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addComment();
                    }
                  }}
                  placeholder="نظر یا گزارش خود را بنویسید..."
                />
                <button type="button" onClick={addComment} className="px-3 rounded-xl bg-sky-600 text-white text-xs font-black cursor-pointer shrink-0">
                  ارسال
                </button>
              </div>
            </div>
          </div>

          <CustomerFiles base="tasks" customerId={t.id} files={t.attachments || []} me={me.id} isAdmin={fullEdit} canAdd pasteAnywhere hint="فایلی روی این وظیفه نیست. هر فایلی (PDF، عکس، Word، Excel، فشرده، صوت، ویدیو و…) تا ۲۵ مگابایت را اینجا بگذارید؛ عکس یا اسکرین‌شات کپی‌شده را هم همین‌جا با Ctrl+V بچسبانید." onChange={(attachments) => patch({ attachments })} />

          {!isNew && <TaskViewHistory taskId={t.id} />}

          {!isNew && (
            <div className="text-[10px] font-bold text-[#8C6F66] flex flex-wrap gap-x-4 gap-y-1">
              <span>سازنده: {t.creatorName}</span>
              <span>ایجاد: {formatTaskDate(t.createdAt.slice(0, 10))} – {toPersianDigits(new Date(t.createdAt).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }))}</span>
              {t.completedAt && <span>تکمیل: {formatTaskDate(t.completedAt.slice(0, 10))} – {toPersianDigits(new Date(t.completedAt).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }))}</span>}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-4 border-t border-[#EBDBCE]">
          <div className="flex items-center gap-1">
            {canArchive && (
              <button type="button" onClick={() => onArchive(!initial.archived)} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black text-violet-700 hover:bg-violet-50 cursor-pointer" data-task-archive>
                <Archive className="w-4 h-4" />
                {initial.archived ? 'خروج از بایگانی' : 'بایگانی'}
              </button>
            )}
            {canDelete && (
              <button type="button" onClick={onDelete} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black text-rose-600 hover:bg-rose-50 cursor-pointer">
                <Trash2 className="w-4 h-4" />
                <span className="max-sm:sr-only">حذف وظیفه</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-black text-[#3A241F] bg-[#FAF5F1] border border-[#EBDBCE] hover:bg-white cursor-pointer">
              انصراف
            </button>
            <button type="submit" disabled={!t.title.trim()} className="px-5 py-2 rounded-xl text-xs font-black text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 cursor-pointer">
              {isNew ? 'ثبت وظیفه' : 'ذخیره'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

/** Tasks area: the task board and the daily report system, switched by tabs. */
export const TasksView: React.FC = () => {
  const { currentUser: me } = useAppContext();
  const [tab, setTab] = useState<'tasks' | 'reports'>(() => {
    try {
      return sessionStorage.getItem('tasks_subtab') === 'reports' ? 'reports' : 'tasks';
    } catch {
      return 'tasks';
    }
  });

  useEffect(() => {
    const open = () => setTab('reports');
    window.addEventListener('open-reports-tab', open);
    return () => window.removeEventListener('open-reports-tab', open);
  }, []);
  useEffect(() => {
    try {
      sessionStorage.removeItem('tasks_subtab');
    } catch {
      /* storage unavailable */
    }
  }, [tab]);

  return (
    <div className="flex-1 flex flex-col min-w-0">
      <div className="px-3.5 sm:px-8 pt-4 sm:pt-6">
        <SubTabs
          menu="tasks"
          tone="sky"
          value={tab}
          onChange={(k) => setTab(k as 'tasks' | 'reports')}
          tabs={([['tasks', 'وظایف', ListChecks], ['reports', 'گزارش روزانه', FileText]] as const).filter(([id]) => canSub(me, id === 'tasks' ? 'tasks.list' : 'tasks.reports')).map(([id, label, Icon]) => ({ id, label, Icon }))}
        />
      </div>
      {tab === 'tasks' && canSub(me, 'tasks.list') ? <TasksBoard /> : tab === 'reports' && canSub(me, 'tasks.reports') ? <DailyReportsView /> : canSub(me, 'tasks.list') ? <TasksBoard /> : canSub(me, 'tasks.reports') ? <DailyReportsView /> : <div className="p-10 text-center text-xs font-bold text-[#8C6F66]">دسترسی شما به زیرمنوهای این بخش بسته است؛ از مدیر بخواهید در «جدول مجوزها» باز کند.</div>}
    </div>
  );
};
