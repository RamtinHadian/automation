import { managedStaffIds } from '../../lib/unit';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { askConfirm } from '../../lib/confirmDialog';
import { canSub } from '../../lib/permissions';
import {
  Plus,
  Search,
  LayoutGrid,
  List,
  CalendarDays,
  CheckSquare,
  MessageSquare,
  AlertTriangle,
  Clock,
  CheckCircle2,
  ListChecks,
  FileText,
  Inbox,
  UserCheck,
  Filter,
  Printer,
  Star,
  Repeat,
  ArrowDownUp,
  LayoutDashboard,
  BarChart3,
  CheckCheck,
  Columns3,
  Trash2,
  ArrowUp,
  ArrowDown,
  GanttChart,
  ClipboardList,
  FileSpreadsheet,
} from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { DailyReportsView } from './DailyReportsView';
import { TaskModal } from './TaskModal';
import { TaskCalendar } from './TaskCalendar';
import { TaskDashboard } from './TaskDashboard';
import { TaskDoneTimeline } from './TaskDoneTimeline';
import { TaskMonitor } from './TaskMonitor';
import { TaskGantt } from './TaskGantt';
import { TaskForms } from './TaskForms';
import { TaskImportModal } from './TaskImportModal';
import { Task, TaskPriority, TaskStatus, User } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { dragStartCard, droppedCard, moveAllowed } from '../../lib/dragGuard';
import { matchesAll } from '../../lib/searchAll';
import { SubTabs } from '../common/SubTabs';
import { JalaliDateField } from './JalaliDateField';
import { formatTaskDate, isOverdue, todayIso } from '../../lib/taskDates';
import {
  CARTABLE,
  CartableKey,
  DONE_COLUMN,
  PRIORITY_LABEL,
  STATUS_LABEL,
  TaskColumn,
  TaskTemplate,
  approvesIt,
  cartableGroup,
  copyOfTask,
  isOpen,
  loadSeen,
  markSeen,
  printTaskList,
  recurrenceText,
  taskProgress,
  whenText,
} from '../../lib/taskKit';

export { JalaliDateField } from './JalaliDateField';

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
  REVIEW: 'کار انجام شده و منتظر بررسی و تأیید سازندهٔ وظیفه (یا تأییدکنندهٔ نهایی) است.',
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

type Mode = 'tasks' | 'cartable' | 'follow' | 'calendar' | 'dashboard' | 'done' | 'monitor' | 'gantt' | 'requests';
type SortKey = 'updated' | 'created' | 'due';
interface Filters {
  status: 'ALL' | 'OPEN' | 'LATE' | TaskStatus;
  assignee: string;
  creator: string;
  tag: string;
  project: string;
  customer: string;
  from?: string;
  to?: string;
}
const NO_FILTERS: Filters = { status: 'ALL', assignee: '', creator: '', tag: '', project: '', customer: '' };

const TITLES: Record<Mode, [string, string]> = {
  tasks: ['مدیریت وظایف', 'تعریف وظیفه، واگذاری به همکاران و پیگیری وضعیت انجام کار'],
  cartable: ['کارتابل من', 'کارهای شما، خودکار گروه‌بندی‌شده: چه چیزی تازه است، چه چیزی منتظر شماست و چه چیزی دیر شده.'],
  follow: ['پیگیری از دیگران', 'کارهایی که شما سپرده‌اید یا باید تأیید کنید، به تفکیک هر همکار.'],
  calendar: ['تقویم وظایف', 'وظایف هر روز در تقویم شمسی؛ روی یک روز بزنید تا برایش وظیفه بسازید.'],
  dashboard: ['داشبورد', 'کارهای امروز، تأخیردار و قابل پیگیری و پرکارترین همکاران.'],
  done: ['انجام‌شده‌های روزانه', 'چه کسی، چه ساعتی، چه کاری را تمام کرد.'],
  monitor: ['مانیتورینگ مدیر', 'ایجادشده و انجام‌شده، تأخیر و عملکرد هر نفر و هر پروژه.'],
  gantt: ['گانت', 'زمان‌بندی وظیفه‌ها روی تقویم، با پیکان پیش‌نیازها.'],
  requests: ['درخواست‌ها', 'درخواست از همکاران با فرم آماده؛ خودش به وظیفه برای فرد درست تبدیل می‌شود.'],
};

const TasksBoard: React.FC<{ mode: Mode; goTab: (t: string) => void }> = ({ mode, goTab }) => {
  const { tasks, setTasks, staffList, currentUser, showToast, departments, customers } = useAppContext();
  const isAdmin = currentUser.role === 'SUPER_ADMIN';
  // a unit manager manages the tasks of the unit's people like their creator
  const unitStaff = managedStaffIds(departments, staffList, currentUser.id);
  const isSuper = currentUser.role === 'SUPER_ADMIN'; // only the top admin deletes a task

  const [view, setView] = useState<'board' | 'list'>('board');
  const [scope, setScope] = useState<'ALL' | 'MINE' | 'CREATED' | 'STAR' | 'ARCHIVE'>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | TaskPriority>('ALL');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<SortKey>('updated');
  const [desc, setDesc] = useState(true);
  const [editing, setEditing] = useState<{ task: Task; isNew: boolean } | null>(null);
  const [seenTick, setSeenTick] = useState(0);
  const [followFilter, setFollowFilter] = useState<'all' | 'late' | 'waitMe'>('all');

  // the stars and the templates of this person (kept on the server, apart from the tasks)
  const [stars, setStars] = useState<string[]>([]);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [mayShare, setMayShare] = useState(false);
  const [columns, setColumns] = useState<TaskColumn[]>([]);
  const [editColumns, setEditColumns] = useState<TaskColumn[] | null>(null);
  useEffect(() => {
    let alive = true;
    api.taskPrefs().then((p) => { if (alive) { setStars(p.stars || []); setTemplates(p.templates || []); setMayShare(!!p.mayShare); setColumns(p.columns || []); } }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const savePrefs = (nextStars: string[], nextTemplates: TaskTemplate[]) => {
    setStars(nextStars);
    setTemplates(nextTemplates);
    api.taskPrefsSave(nextStars, nextTemplates.filter((x) => !x.ownerId || x.ownerId === currentUser.id)).catch(() => showToast('ذخیره نشد؛ دوباره امتحان کنید.'));
  };
  const toggleStar = (id: string) => savePrefs(stars.includes(id) ? stars.filter((x) => x !== id) : [...stars, id], templates);

  const openTask = (t: Task) => {
    markSeen(currentUser.id, t.id);
    setSeenTick((n) => n + 1);
    setEditing({ task: t, isNew: false });
  };

  // a notification (or a direct link) about a task opens that task (the menu may just have been opened, so look at once and again when told)
  useEffect(() => {
    const go = () => {
      let id = '';
      try {
        id = sessionStorage.getItem('task_open') || '';
      } catch {
        /* storage unavailable */
      }
      const t = id ? tasks.find((x) => x.id === id) : undefined;
      if (t) {
        try {
          sessionStorage.removeItem('task_open');
        } catch {
          /* storage unavailable */
        }
        markSeen(currentUser.id, t.id);
        setEditing({ task: t, isNew: false });
      }
    };
    go();
    window.addEventListener('open-task-item', go);
    return () => window.removeEventListener('open-task-item', go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [mobileCol, setMobileCol] = useState<string>('TODO');
  const custom = columns.length > 0;
  /** the columns of the board: the ones the administrator made (plus a fixed «done» one) or the four ready-made ones */
  const cols = useMemo(
    () =>
      custom
        ? [
            ...columns.map((c) => ({ id: c.id, label: c.name, dot: 'bg-sky-500', head: 'text-sky-700', hint: 'کارت‌هایی که در این مرحله‌اند؛ جابه‌جایی کارت وضعیت وظیفه را عوض نمی‌کند.', percent: c.percent as number | undefined })),
            { id: DONE_COLUMN, label: 'انجام شده', dot: 'bg-emerald-500', head: 'text-emerald-700', hint: STATUS_HINT.DONE, percent: 100 as number | undefined },
          ]
        : STATUSES.map((c) => ({ ...c, hint: STATUS_HINT[c.id], percent: undefined as number | undefined })),
    [columns, custom]
  );
  const columnOf = (t: Task): string => (custom ? (t.status === 'DONE' ? DONE_COLUMN : columns.some((c) => c.id === t.columnId) ? (t.columnId as string) : columns[0].id) : t.status);
  const activeMobile = cols.some((c) => c.id === mobileCol) ? mobileCol : cols[0].id;

  const userById = useMemo(() => new Map(staffList.map((u) => [u.id, u])), [staffList]);
  const nameOf = (id: string) => userById.get(id)?.fullName || '';

  const isCreatorOrAdmin = (t: Task) => isAdmin || t.creatorId === currentUser.id || unitStaff.includes(t.creatorId) || t.assigneeIds.some((a) => unitStaff.includes(a));
  const isAssignee = (t: Task) => t.assigneeIds.includes(currentUser.id);
  const isApproverOf = (t: Task) => !!t.approverId && t.approverId === currentUser.id;
  const canMove = (t: Task) => isCreatorOrAdmin(t) || isAssignee(t) || isApproverOf(t);

  // what the filters can offer: the tags, projects and customers that exist on the tasks
  const known = useMemo(() => {
    const tags = new Set<string>();
    const projects = new Set<string>();
    const custs = new Map<string, string>();
    tasks.forEach((t) => {
      (t.tags || []).forEach((g) => tags.add(g));
      if (t.project) projects.add(t.project);
      if (t.customerId) custs.set(t.customerId, t.customerName || customers.find((c) => c.id === t.customerId)?.name || '');
    });
    return { tags: [...tags].sort(), projects: [...projects].sort(), customers: [...custs.entries()].sort((a, b) => a[1].localeCompare(b[1], 'fa')) };
  }, [tasks, customers]);

  const activeFilterCount = (filters.status !== 'ALL' ? 1 : 0) + (filters.assignee ? 1 : 0) + (filters.creator ? 1 : 0) + (filters.tag ? 1 : 0) + (filters.project ? 1 : 0) + (filters.customer ? 1 : 0) + (filters.from ? 1 : 0) + (filters.to ? 1 : 0) + (priorityFilter !== 'ALL' ? 1 : 0);

  const visible = useMemo(() => {
    const q = search.trim();
    const list = tasks.filter((t) => {
      if (scope === 'ARCHIVE' ? !t.archived : t.archived) return false;
      if (scope === 'MINE' && !t.assigneeIds.includes(currentUser.id)) return false;
      if (scope === 'CREATED' && t.creatorId !== currentUser.id) return false;
      if (scope === 'STAR' && !stars.includes(t.id)) return false;
      if (priorityFilter !== 'ALL' && t.priority !== priorityFilter) return false;
      if (filters.status === 'OPEN' && t.status === 'DONE') return false;
      if (filters.status === 'LATE' && !isOverdue(t.dueDate, t.status === 'DONE')) return false;
      if (filters.status !== 'ALL' && filters.status !== 'OPEN' && filters.status !== 'LATE' && t.status !== filters.status) return false;
      if (filters.assignee && !t.assigneeIds.includes(filters.assignee)) return false;
      if (filters.creator && t.creatorId !== filters.creator) return false;
      if (filters.tag && !(t.tags || []).includes(filters.tag)) return false;
      if (filters.project && t.project !== filters.project) return false;
      if (filters.customer && t.customerId !== filters.customer) return false;
      if (filters.from && (!t.dueDate || t.dueDate < filters.from)) return false;
      if (filters.to && (!t.dueDate || t.dueDate > filters.to)) return false;
      if (q) {
        const names = t.assigneeIds.map((id) => userById.get(id)?.fullName || '').join(' ');
        if (!matchesAll(t, q, names, t.project || '', (t.tags || []).join(' '), t.customerName || '')) return false;
      }
      return true;
    });
    const sign = desc ? -1 : 1;
    return [...list].sort((a, b) => {
      if (sort === 'due') {
        // a task without a deadline goes last whichever way the list runs
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return sign * (a.dueDate + (a.dueTime || '')).localeCompare(b.dueDate + (b.dueTime || ''));
      }
      const k = sort === 'created' ? 'createdAt' : 'updatedAt';
      return sign * String(a[k]).localeCompare(String(b[k]));
    });
  }, [tasks, scope, priorityFilter, search, filters, sort, desc, stars, currentUser.id, userById]);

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
    if (status === 'DONE' && t.approverId && !isApproverOf(t) && !isAdmin) {
      // with a final approver the others can only send it for approval
      saveTask({ ...t, status: 'REVIEW' });
      showToast('این وظیفه تأییدکنندهٔ نهایی دارد؛ برای تأیید فرستاده شد.');
      return;
    }
    if (t.status === 'REVIEW' && t.approverId && (status === 'TODO' || status === 'IN_PROGRESS') && (isApproverOf(t) || isAdmin)) {
      showToast('برای برگرداندن، وظیفه را باز کنید و «برگرداندن با دلیل» را بزنید.');
      return;
    }
    saveTask({ ...t, status });
  };

  /** a card dropped on a column: it never finishes the task by itself (finishing is asked) */
  const dropOn = async (id: string, colId: string) => {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    if (!canMove(t)) {
      showToast('فقط سازندهٔ وظیفه یا مسئول انجام آن می‌تواند وضعیت را تغییر دهد.');
      return;
    }
    if (colId === 'DONE' || colId === DONE_COLUMN) {
      if (t.status === 'DONE') return;
      if (!(await askConfirm(`وظیفهٔ «${t.title}» تمام شده است؟`))) return;
      moveTask(id, 'DONE');
      return;
    }
    if (!custom) {
      moveTask(id, colId as TaskStatus);
      return;
    }
    if (t.status === 'DONE') {
      if (!(await askConfirm(`وظیفهٔ «${t.title}» دوباره باز شود؟`))) return;
      saveTask({ ...t, status: 'TODO', columnId: colId });
      return;
    }
    if (t.columnId === colId || (!t.columnId && columns[0]?.id === colId)) return;
    saveTask({ ...t, columnId: colId });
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

  // ---- quick actions ----
  const copyTask = (t: Task) => setEditing({ task: copyOfTask(t, currentUser), isNew: true });
  const copyForPeople = (t: Task, ids: string[]) => {
    const made = ids.map((id) => copyOfTask(t, currentUser, [id]));
    setTasks((prev) => [...made, ...prev]);
    setEditing(null);
    showToast(`${toPersianDigits(made.length)} وظیفهٔ جدا ساخته شد (یکی برای هر نفر).`);
  };
  const saveTemplate = (name: string, shared: boolean, t: Task) => {
    const tpl: TaskTemplate = {
      id: uid('tpl'),
      name,
      ownerId: currentUser.id,
      shared,
      task: {
        title: t.title,
        description: t.description,
        priority: t.priority,
        tags: t.tags,
        project: t.project,
        assigneeIds: t.assigneeIds,
        approverId: t.approverId,
        recurrence: t.recurrence,
        checklist: t.checklist.map((c) => c.text),
        dueInDays: t.dueDate ? Math.max(1, Math.round((new Date(t.dueDate).getTime() - new Date(todayIso()).getTime()) / 86400000)) : undefined,
      },
    };
    savePrefs(stars, [...templates, tpl]);
    showToast('الگو ذخیره شد؛ هنگام ساخت وظیفهٔ تازه از «شروع از الگو» انتخابش کنید.');
  };

  const createdStamp = (iso: string) => `${formatTaskDate(iso.slice(0, 10))} – ${toPersianDigits(new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }))}`;

  const doPrint = () => {
    const note = `${toPersianDigits(visible.length)} وظیفه — چاپ شده در ${formatTaskDate(todayIso())} توسط ${currentUser.fullName}${activeFilterCount ? ' (با فیلتر)' : ''}`;
    printTaskList(
      'فهرست وظایف',
      visible.map((t) => ({
        title: t.title,
        assignees: t.assigneeIds.map(nameOf).filter(Boolean).join('، '),
        creator: t.creatorName,
        status: STATUS_LABEL[t.status],
        priority: PRIORITY_LABEL[t.priority],
        date: t.dueDate,
        due: whenText(t.dueDate, t.dueTime),
        project: t.project || '',
        customer: t.customerName || '',
      })),
      note
    );
  };

  const chips = (t: Task) => (
    <>
      {t.project && <span className="px-1.5 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-black">{t.project}</span>}
      {(t.tags || []).slice(0, 3).map((g) => (
        <span key={g} className="px-1.5 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 text-[10px] font-black">{g}</span>
      ))}
      {(t.tags || []).length > 3 && <span className="text-[10px] font-bold text-[#8C6F66]">+{toPersianDigits((t.tags || []).length - 3)}</span>}
      {t.customerName && <span className="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-black">{t.customerName}</span>}
    </>
  );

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
        onClick={() => openTask(t)}
        className={`bg-white rounded-2xl border p-3.5 space-y-2.5 text-right shadow-2xs hover:shadow-md transition-all cursor-pointer ${
          dragId === t.id ? 'opacity-40' : ''
        } ${overdue ? 'border-rose-300' : 'border-[#EBDBCE]'}`}
      >
        <div className="flex items-start justify-between gap-2">
          <h4 className="font-black text-[13px] text-[#3A241F] leading-6">
            {stars.includes(t.id) && <Star className="w-3 h-3 inline ml-1 text-amber-500" fill="currentColor" />}
            {t.title}
          </h4>
          <span className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border ${p.cls}`}>{p.label}</span>
        </div>
        {t.description && <p className="text-[11px] text-[#8C6F66] leading-5 line-clamp-2">{t.description}</p>}
        <div className="flex items-center flex-wrap gap-1.5">
          {custom && <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-black ${t.status === 'DONE' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : t.status === 'REVIEW' ? 'bg-amber-50 text-amber-800 border-amber-200' : t.status === 'IN_PROGRESS' ? 'bg-sky-50 text-sky-700 border-sky-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>{STATUS_LABEL[t.status]}</span>}
          {chips(t)}
        </div>
        <div className="flex items-center flex-wrap gap-2 text-[10px] font-bold text-[#8C6F66]">
          {t.dueDate && (
            <span className={`inline-flex items-center gap-1 ${overdue ? 'text-rose-600' : ''}`}>
              <CalendarDays className="w-3 h-3" />
              {whenText(t.dueDate, t.dueTime)}
              {overdue && ' (گذشته)'}
            </span>
          )}
          {t.startDate && t.startDate > todayIso() && <span className="text-indigo-700">شروع: {formatTaskDate(t.startDate)}</span>}
          {t.recurrence && (
            <span className="inline-flex items-center gap-1 text-sky-700" title={recurrenceText(t.recurrence)}>
              <Repeat className="w-3 h-3" /> تکراری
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
          {t.status === 'REVIEW' && t.approverId && <span className="text-amber-700">منتظر تأیید {nameOf(t.approverId)}</span>}
        </div>
        <div className="flex items-center justify-between">
          <div className="min-w-0 text-[10px] font-bold text-[#503730] leading-5">
            {t.assigneeIds.length === 0 ? (
              <span className="text-gray-400">بدون مسئول</span>
            ) : (
              <span title={t.assigneeIds.map(nameOf).join('، ')}>
                مسئول: {t.assigneeIds.slice(0, 3).map(nameOf).filter(Boolean).join('، ')}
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

  /** a compact row (cartable, follow-up) */
  const renderRow = (t: Task, extra?: React.ReactNode) => {
    const overdue = isOverdue(t.dueDate, t.status === 'DONE');
    const st = STATUSES.find((s) => s.id === t.status)!;
    return (
      <button key={t.id} type="button" onClick={() => openTask(t)} className="w-full text-right flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 hover:bg-[#FAF5F1]/70 cursor-pointer" data-task-row>
        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${st.dot}`} title={st.label} />
        <span className="flex-1 min-w-[150px]">
          <span className="block font-black text-[12.5px] text-[#3A241F]">{stars.includes(t.id) && <Star className="w-3 h-3 inline ml-1 text-amber-500" fill="currentColor" />}{t.title}</span>
          <span className="flex flex-wrap items-center gap-1 mt-0.5">{chips(t)}</span>
        </span>
        <span className={`text-[11px] font-bold ${overdue ? 'text-rose-600' : 'text-[#8C6F66]'}`}>{t.dueDate ? whenText(t.dueDate, t.dueTime) : 'بدون مهلت'}</span>
        <span className={`text-[11px] font-bold ${st.head}`}>{st.label}</span>
        {extra}
      </button>
    );
  };

  // ---- the three pages ----
  const seen = useMemo(() => loadSeen(currentUser.id), [currentUser.id, seenTick, tasks]);
  const cartable = useMemo(() => {
    const groups: Record<CartableKey, Task[]> = { new: [], waitMe: [], late: [], today: [], current: [], noTime: [], waitOthers: [], future: [] };
    const q = search.trim();
    tasks.forEach((t) => {
      const g = cartableGroup(t, currentUser.id, seen);
      if (!g) return;
      if (q && !matchesAll(t, q, t.assigneeIds.map(nameOf).join(' '), t.project || '', (t.tags || []).join(' '), t.customerName || '')) return;
      groups[g].push(t);
    });
    (Object.keys(groups) as CartableKey[]).forEach((k) => groups[k].sort((a, b) => (a.dueDate || '9').localeCompare(b.dueDate || '9') || b.createdAt.localeCompare(a.createdAt)));
    return groups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, seen, search, currentUser.id, userById]);

  const follow = useMemo(() => {
    const q = search.trim();
    const mineAway = tasks.filter(
      (t) => isOpen(t) && (t.creatorId === currentUser.id || t.approverId === currentUser.id) && t.assigneeIds.some((a) => a !== currentUser.id)
    );
    const byPerson = new Map<string, Task[]>();
    mineAway.forEach((t) => {
      if (q && !matchesAll(t, q, t.assigneeIds.map(nameOf).join(' '), t.project || '', (t.tags || []).join(' '), t.customerName || '')) return;
      if (followFilter === 'late' && !isOverdue(t.dueDate, false)) return;
      if (followFilter === 'waitMe' && !(t.status === 'REVIEW' && approvesIt(t, currentUser.id))) return;
      t.assigneeIds.filter((a) => a !== currentUser.id).forEach((a) => byPerson.set(a, [...(byPerson.get(a) || []), t]));
    });
    const people = [...byPerson.entries()].map(([id, list]) => ({
      id,
      name: nameOf(id) || 'نامشخص',
      list: list.sort((a, b) => (a.dueDate || '9').localeCompare(b.dueDate || '9')),
      late: list.filter((t) => isOverdue(t.dueDate, false)).length,
      wait: list.filter((t) => t.status === 'REVIEW' && approvesIt(t, currentUser.id)).length,
    }));
    people.sort((a, b) => b.late - a.late || b.list.length - a.list.length);
    return {
      people,
      total: mineAway.length,
      late: mineAway.filter((t) => isOverdue(t.dueDate, false)).length,
      waitMe: mineAway.filter((t) => t.status === 'REVIEW' && approvesIt(t, currentUser.id)).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, search, followFilter, currentUser.id, userById]);

  const sel = 'px-3 py-2 bg-white border border-[#EBDBCE] rounded-xl text-[11px] font-black text-[#3A241F] outline-hidden cursor-pointer min-w-0';
  const lab = 'block text-[10px] font-black text-[#8C6F66] mb-1';
  const [importing, setImporting] = useState(false);
  const newButton = (
    <div className="flex items-center gap-2">
    {mode === 'tasks' && (
      <button type="button" onClick={() => setImporting(true)} className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-2xl border border-[#EBDBCE] bg-white text-[#3A241F] text-xs font-black hover:bg-[#FAF5F1] cursor-pointer" data-task-import-open>
        <FileSpreadsheet className="w-4 h-4" />
        <span>از اکسل</span>
      </button>
    )}
    <button
      onClick={() => setEditing({ task: emptyTask(currentUser), isNew: true })}
      className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black shadow-md shadow-sky-600/25 transition-all active:scale-95 cursor-pointer"
      data-task-new
    >
      <Plus className="w-4 h-4" />
      <span>وظیفه جدید</span>
    </button>
    </div>
  );

  return (
    <div className="flex-1 px-3.5 pt-3 sm:px-8 sm:pt-4 space-y-4 sm:space-y-5 pb-32 sm:pb-24 select-none overflow-x-clip">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-black text-lg text-[#3A241F]">{TITLES[mode][0]}</h2>
          <p className="text-xs text-[#8C6F66] mt-0.5">
            {TITLES[mode][1]}
          </p>
        </div>
        {newButton}
      </div>

      {mode === 'tasks' && (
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
      )}

      {/* Toolbar */}
      {(mode === 'tasks' || mode === 'cartable' || mode === 'follow') && (
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#8C6F66] absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجو در همهٔ اطلاعات وظیفه: عنوان، توضیحات، سازنده، مسئول، برچسب، مشتری…"
            className="w-full pr-10 pl-4 py-2.5 bg-white border border-[#EBDBCE] rounded-2xl text-xs font-medium text-[#3A241F] outline-hidden focus:ring-2 focus:ring-sky-500/20"
          />
        </div>
        {mode === 'tasks' && (
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex flex-wrap bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl p-1 w-full sm:w-auto">
              {([
                ['ALL', isAdmin ? 'همه' : 'همهٔ من'],
                ['MINE', 'واگذار شده به من'],
                ['CREATED', 'ساخته‌ام'],
                ['STAR', 'نشان‌شده'],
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
            <button type="button" onClick={() => setShowFilters((v) => !v)} className={`${sel} inline-flex items-center gap-1.5 ${showFilters || activeFilterCount ? 'border-sky-300 text-sky-700' : ''}`} data-filter-toggle>
              <Filter className="w-3.5 h-3.5" /> فیلتر{activeFilterCount ? ` (${toPersianDigits(activeFilterCount)})` : ''}
            </button>
            <div className="flex bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl p-1">
              <button onClick={() => setView('board')} title="نمای کانبان" className={`p-1.5 rounded-xl cursor-pointer ${view === 'board' ? 'bg-white text-sky-700 shadow-2xs' : 'text-[#8C6F66]'}`}>
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button onClick={() => setView('list')} title="نمای لیست" className={`p-1.5 rounded-xl cursor-pointer ${view === 'list' ? 'bg-white text-sky-700 shadow-2xs' : 'text-[#8C6F66]'}`}>
                <List className="w-4 h-4" />
              </button>
            </div>
            <button type="button" onClick={doPrint} title="چاپ فهرست (با همین فیلترها)" className={`${sel} inline-flex items-center gap-1.5`} data-task-print>
              <Printer className="w-3.5 h-3.5" /> چاپ
            </button>
            {mayShare && (
              <button type="button" onClick={() => setEditColumns(columns.length ? columns.map((c) => ({ ...c })) : [])} title="ستون‌های تابلو" className={`${sel} inline-flex items-center gap-1.5`} data-columns-edit>
                <Columns3 className="w-3.5 h-3.5" /> ستون‌ها
              </button>
            )}
          </div>
        )}
      </div>
      )}

      {mode === 'tasks' && showFilters && (
        <div className="bg-white border border-[#EBDBCE] rounded-3xl p-3.5 sm:p-4 space-y-3" data-filter-panel>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className={lab}>وضعیت</label>
              <select className={sel + ' w-full'} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value as Filters['status'] })}>
                <option value="ALL">همه</option>
                <option value="OPEN">باز (تمام‌نشده)</option>
                <option value="LATE">تأخیردار</option>
                {STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={lab}>اولویت</label>
              <select className={sel + ' w-full'} value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | TaskPriority)}>
                <option value="ALL">همه</option>
                {PRIORITIES.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={lab}>مسئول</label>
              <select className={sel + ' w-full'} value={filters.assignee} onChange={(e) => setFilters({ ...filters, assignee: e.target.value })}>
                <option value="">همه</option>
                {staffList.filter((u) => u.isActive).map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={lab}>ایجادکننده</label>
              <select className={sel + ' w-full'} value={filters.creator} onChange={(e) => setFilters({ ...filters, creator: e.target.value })}>
                <option value="">همه</option>
                {staffList.map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={lab}>برچسب</label>
              <select className={sel + ' w-full'} value={filters.tag} onChange={(e) => setFilters({ ...filters, tag: e.target.value })}>
                <option value="">همه</option>
                {known.tags.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={lab}>دسته / پروژه</label>
              <select className={sel + ' w-full'} value={filters.project} onChange={(e) => setFilters({ ...filters, project: e.target.value })}>
                <option value="">همه</option>
                {known.projects.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label className={lab}>مشتری</label>
              <select className={sel + ' w-full'} value={filters.customer} onChange={(e) => setFilters({ ...filters, customer: e.target.value })}>
                <option value="">همه</option>
                {known.customers.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={lab}>مهلت از تاریخ</label>
              <JalaliDateField value={filters.from} onChange={(from) => setFilters({ ...filters, from })} />
            </div>
            <div>
              <label className={lab}>مهلت تا تاریخ</label>
              <JalaliDateField value={filters.to} onChange={(to) => setFilters({ ...filters, to })} />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#EBDBCE]/60">
            <ArrowDownUp className="w-3.5 h-3.5 text-[#8C6F66]" />
            <span className="text-[11px] font-black text-[#3A241F]">مرتب‌سازی:</span>
            <select className={sel} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} data-task-sort>
              <option value="updated">آخرین تغییر</option>
              <option value="created">زمان ایجاد</option>
              <option value="due">مهلت انجام</option>
            </select>
            <button type="button" onClick={() => setDesc((v) => !v)} className={sel}>{desc ? (sort === 'due' ? 'دورترین اول' : 'جدیدترین اول') : sort === 'due' ? 'نزدیک‌ترین اول' : 'قدیمی‌ترین اول'}</button>
            <button type="button" onClick={() => { setFilters(NO_FILTERS); setPriorityFilter('ALL'); }} className="mr-auto text-[11px] font-black text-rose-600 hover:underline cursor-pointer">پاک‌کردن فیلترها</button>
          </div>
        </div>
      )}

      {importing && <TaskImportModal onClose={() => setImporting(false)} />}
      {/* ---------- phase 2 pages ---------- */}
      {mode === 'calendar' && <TaskCalendar tasks={tasks} staff={staffList.filter((u) => u.isActive)} me={currentUser} onOpen={openTask} onNew={(iso) => setEditing({ task: { ...emptyTask(currentUser), dueDate: iso }, isNew: true })} />}
      {mode === 'dashboard' && <TaskDashboard tasks={tasks} staff={staffList} me={currentUser} onOpen={openTask} goTab={goTab} />}
      {mode === 'done' && <TaskDoneTimeline tasks={tasks} staff={staffList} me={currentUser} onOpen={openTask} />}
      {mode === 'gantt' && <TaskGantt tasks={tasks} staff={staffList} columns={columns} onOpen={openTask} />}
      {mode === 'requests' && <TaskForms tasks={tasks} staff={staffList} me={currentUser} onOpen={openTask} />}
      {mode === 'monitor' && <TaskMonitor tasks={tasks} staff={staffList} columns={columns} onOpen={openTask} />}

      {/* ---------- the cartable ---------- */}
      {mode === 'cartable' && (
        <div className="space-y-4" data-cartable>
          <div className="flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
            {CARTABLE.map((g) => (
              <a key={g.id} href={`#cart-${g.id}`} onClick={(e) => { e.preventDefault(); document.getElementById('cart-' + g.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border text-[11px] font-black ${g.tone}`}>
                {g.label}
                <span className="bg-white/70 rounded-full px-1.5 text-[10px]">{toPersianDigits(cartable[g.id].length)}</span>
              </a>
            ))}
          </div>
          {CARTABLE.every((g) => cartable[g.id].length === 0) && (
            <div className="text-center text-xs text-gray-400 font-bold py-12 bg-white border border-dashed border-[#EBDBCE] rounded-3xl">کارتابل شما خالی است؛ کاری به شما واگذار نشده یا همه‌چیز تمام شده است.</div>
          )}
          {CARTABLE.filter((g) => cartable[g.id].length > 0).map((g) => (
            <section key={g.id} id={'cart-' + g.id} className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden" data-cartable-group={g.id}>
              <div className={`flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[#EBDBCE]/70 ${g.tone}`}>
                <div className="font-black text-xs">{g.label} <span className="opacity-70">({toPersianDigits(cartable[g.id].length)})</span></div>
                <div className="text-[10px] font-bold opacity-80 hidden sm:block">{g.hint}</div>
              </div>
              <div className="divide-y divide-[#EBDBCE]/60">{cartable[g.id].map((t) => renderRow(t, <span className="text-[10px] font-bold text-[#8C6F66]">از: {t.creatorName}</span>))}</div>
            </section>
          ))}
        </div>
      )}

      {/* ---------- follow-up of other people ---------- */}
      {mode === 'follow' && (
        <div className="space-y-4" data-follow>
          <div className="flex flex-wrap gap-1.5">
            {([['all', `همه (${toPersianDigits(follow.total)})`], ['late', `تأخیردار (${toPersianDigits(follow.late)})`], ['waitMe', `منتظر تأیید من (${toPersianDigits(follow.waitMe)})`]] as const).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setFollowFilter(id)} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${followFilter === id ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-[#8C6F66] border-[#EBDBCE]'}`}>{label}</button>
            ))}
          </div>
          {follow.people.length === 0 && (
            <div className="text-center text-xs text-gray-400 font-bold py-12 bg-white border border-dashed border-[#EBDBCE] rounded-3xl">کار بازی نزد دیگران ندارید.</div>
          )}
          {follow.people.map((p) => (
            <section key={p.id} className="bg-white border border-[#EBDBCE] rounded-3xl overflow-hidden" data-follow-person={p.id}>
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-[#FAF5F1] border-b border-[#EBDBCE]/70">
                <div className="font-black text-xs text-[#3A241F]">{p.name} <span className="text-[#8C6F66]">— {toPersianDigits(p.list.length)} کار باز</span></div>
                <div className="flex items-center gap-1.5 text-[10px] font-black">
                  {p.late > 0 && <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">{toPersianDigits(p.late)} تأخیر</span>}
                  {p.wait > 0 && <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300">{toPersianDigits(p.wait)} منتظر تأیید من</span>}
                </div>
              </div>
              <div className="divide-y divide-[#EBDBCE]/60">{p.list.map((t) => renderRow(t))}</div>
            </section>
          ))}
        </div>
      )}

      {/* ---------- board / list ---------- */}
      {mode === 'tasks' && view === 'board' && (
        <div className="md:hidden flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-1">
          {cols.map((c) => {
            const n = visible.filter((t) => columnOf(t) === c.id).length;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setMobileCol(c.id)}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-2xl text-[11px] font-black border transition-all cursor-pointer ${
                  activeMobile === c.id ? 'bg-white border-sky-300 text-sky-700 shadow-2xs' : 'bg-[#FAF5F1] border-[#EBDBCE] text-[#8C6F66]'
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

      {mode === 'tasks' && view === 'board' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch" data-kanban>
          {cols.map((col) => {
            const items = visible.filter((t) => columnOf(t) === col.id);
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
                  if (id && moveAllowed(id)) void dropOn(id, col.id);
                  setDragId(null);
                  setDragOver(null);
                }}
                className={`${col.id === activeMobile ? '' : 'hidden'} md:block rounded-3xl p-3 space-y-3 border transition-colors min-h-[120px] ${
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
                {col.percent !== undefined && (
                  <div className="px-1" data-col-progress={col.id}>
                    <div className="flex items-center justify-between text-[10px] font-black text-[#8C6F66] mb-1"><span>پیشرفت این مرحله</span><span>{toPersianDigits(col.percent)}٪</span></div>
                    <div className="h-1.5 rounded-full bg-white border border-[#EBDBCE] overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${col.percent}%` }} /></div>
                  </div>
                )}
                {items.map((t) => (
                  <React.Fragment key={t.id}>{renderCard(t)}</React.Fragment>
                ))}
                {items.length === 0 && (
                  <div className="text-center py-6 px-3 border border-dashed border-[#EBDBCE] rounded-2xl space-y-1" data-empty-column={col.id}>
                    <div className="text-[11px] text-gray-500 font-black">{col.label}: وظیفه‌ای وجود ندارد</div>
                    <div className="text-[10px] text-gray-400 font-bold leading-5">{col.hint}</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {mode === 'tasks' && view === 'list' && (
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
                  <div key={t.id} onClick={() => openTask(t)} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-[#FAF5F1]/60 cursor-pointer">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${st.dot}`} title={st.label} />
                    <div className="flex-1 min-w-[160px]">
                      <div className="font-black text-[13px] text-[#3A241F]">{stars.includes(t.id) && <Star className="w-3 h-3 inline ml-1 text-amber-500" fill="currentColor" />}{t.title}</div>
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">{chips(t)}</div>
                      <div className="text-[10px] text-[#8C6F66] mt-0.5">سازنده: {t.creatorName} · ثبت: {createdStamp(t.createdAt)}</div>
                    </div>
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${p.cls}`}>{p.label}</span>
                    <span className={`text-[11px] font-bold ${st.head}`}>{st.label}</span>
                    <span className={`text-[11px] font-bold w-32 ${overdue ? 'text-rose-600' : 'text-[#8C6F66]'}`}>{t.dueDate ? whenText(t.dueDate, t.dueTime) : '—'}</span>
                    <div className="min-w-[110px] max-w-[220px] text-[11px] font-bold text-[#503730] leading-5">
                      {t.assigneeIds.length === 0 ? '—' : t.assigneeIds.map(nameOf).filter(Boolean).join('، ')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {editColumns && (
        <div className="fixed inset-0 z-[80] bg-black/40 flex items-center justify-center p-3" onClick={() => setEditColumns(null)} data-columns-modal>
          <div className="bg-white rounded-3xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="font-black text-sm text-[#3A241F]">ستون‌های تابلو</div>
            <p className="text-[11px] font-bold text-[#8C6F66] leading-6">ستون‌ها فقط کارت‌ها را دسته می‌کنند؛ جابه‌جایی کارت هیچ‌وقت وظیفه را «تمام‌شده» نمی‌کند. ستون «انجام شده» همیشه آخر است. «پیشرفت» یعنی وظیفه‌ای که در این ستون است چند درصد پیش رفته. اگر هیچ ستونی نسازید، چهار ستون آمادهٔ وضعیت‌ها نشان داده می‌شود.</p>
            {editColumns.map((c, i) => (
              <div key={c.id} className="flex items-center gap-2" data-column-row>
                <input value={c.name} maxLength={40} onChange={(e) => setEditColumns(editColumns.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="نام ستون" className="flex-1 min-w-0 px-3 py-2 border border-[#EBDBCE] rounded-xl text-xs font-bold" />
                <input type="number" min={0} max={100} value={c.percent} onChange={(e) => setEditColumns(editColumns.map((x, j) => (j === i ? { ...x, percent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) } : x)))} className="w-16 px-2 py-2 border border-[#EBDBCE] rounded-xl text-xs font-bold text-center" title="درصد پیشرفت" />
                <span className="text-[11px] font-black text-[#8C6F66]">٪</span>
                <button type="button" disabled={i === 0} onClick={() => { const a = [...editColumns]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setEditColumns(a); }} className="p-1.5 rounded-lg border border-[#EBDBCE] disabled:opacity-30 cursor-pointer"><ArrowUp className="w-3.5 h-3.5" /></button>
                <button type="button" disabled={i === editColumns.length - 1} onClick={() => { const a = [...editColumns]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; setEditColumns(a); }} className="p-1.5 rounded-lg border border-[#EBDBCE] disabled:opacity-30 cursor-pointer"><ArrowDown className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={async () => { if (await askConfirm(`ستون «${c.name || 'بدون نام'}» حذف شود؟ کارت‌هایش به ستون اول می‌روند.`)) setEditColumns(editColumns.filter((_, j) => j !== i)); }} className="p-1.5 rounded-lg border border-rose-200 text-rose-600 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
            <button type="button" disabled={editColumns.length >= 12} onClick={() => setEditColumns([...editColumns, { id: uid('col'), name: '', percent: Math.min(90, editColumns.length * 25) }])} className="w-full py-2 rounded-xl border border-dashed border-sky-300 text-sky-700 text-xs font-black cursor-pointer disabled:opacity-40">+ ستون تازه</button>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button type="button" onClick={() => setEditColumns(null)} className="px-4 py-2 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
              <button
                type="button"
                onClick={async () => {
                  const list = editColumns.filter((c) => c.name.trim()).map((c) => ({ ...c, name: c.name.trim() }));
                  try {
                    const r = await api.taskColumnsSave(list);
                    setColumns(r.columns || []);
                    setEditColumns(null);
                    showToast(list.length ? 'ستون‌های تابلو ذخیره شد.' : 'ستون‌های آماده برگشت.');
                  } catch {
                    showToast('ذخیره نشد؛ دوباره امتحان کنید.');
                  }
                }}
                className="px-5 py-2 rounded-xl bg-sky-600 text-white text-xs font-black cursor-pointer"
              >ذخیره</button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <TaskModal
          key={editing.task.id}
          initial={editing.task}
          isNew={editing.isNew}
          staff={staffList.filter((u) => u.isActive)}
          me={currentUser}
          fullEdit={editing.isNew || isCreatorOrAdmin(editing.task)}
          canMove={editing.isNew || canMove(editing.task)}
          canDelete={!editing.isNew && isSuper}
          canArchive={!editing.isNew && editing.task.status === 'DONE' && canMove(editing.task)}
          starred={stars.includes(editing.task.id)}
          templates={templates}
          mayShareTemplate={mayShare}
          knownTags={known.tags}
          knownProjects={known.projects}
          onStar={() => toggleStar(editing.task.id)}
          onCopy={() => copyTask(editing.task)}
          onCopyForPeople={(ids) => copyForPeople(editing.task, ids)}
          onSaveTemplate={(name, shared, t) => saveTemplate(name, shared, t)}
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

type TabId = 'dashboard' | 'tasks' | 'cartable' | 'follow' | 'calendar' | 'gantt' | 'requests' | 'done' | 'monitor' | 'reports';

/** Tasks area: the task board, the cartable, the follow-up page and the daily report system, switched by tabs. */
export const TasksView: React.FC = () => {
  const { currentUser: me, departments } = useAppContext();
  const [tab, setTab] = useState<TabId>(() => {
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

  // a notification about a task goes to the board (the task opens there)
  useEffect(() => {
    const go = () => setTab((cur) => (cur === 'reports' ? 'tasks' : cur));
    window.addEventListener('open-task-item', go);
    return () => window.removeEventListener('open-task-item', go);
  }, []);

  const ALL: [TabId, string, React.ElementType, string][] = [
    ['dashboard', 'داشبورد', LayoutDashboard, 'tasks.dashboard'],
    ['tasks', 'وظایف', ListChecks, 'tasks.list'],
    ['cartable', 'کارتابل', Inbox, 'tasks.cartable'],
    ['follow', 'پیگیری', UserCheck, 'tasks.follow'],
    ['calendar', 'تقویم', CalendarDays, 'tasks.calendar'],
    ['gantt', 'گانت', GanttChart, 'tasks.gantt'],
    ['requests', 'درخواست‌ها', ClipboardList, 'tasks.requests'],
    ['done', 'انجام‌شده‌ها', CheckCheck, 'tasks.done'],
    ['monitor', 'مانیتورینگ', BarChart3, 'tasks.monitor'],
    ['reports', 'گزارش روزانه', FileText, 'tasks.reports'],
  ];
  // the manager's page is for administrators, the CEO and unit managers (and whoever the console gives the right to)
  const isBoss = me.role === 'SUPER_ADMIN' || me.canSignOfficialLetters === true || departments.some((d) => d.managerId === me.id);
  const allowed = ALL.filter(([id, , , perm]) => canSub(me, perm) && (id !== 'monitor' || isBoss));
  const current: TabId = allowed.some(([id]) => id === tab) ? tab : allowed[0]?.[0] ?? 'tasks';

  return (
    <div className="flex-1 flex flex-col min-w-0">
      <div className="px-3.5 sm:px-8 pt-4 sm:pt-6">
        <SubTabs menu="tasks" tone="sky" value={current} onChange={(k) => setTab(k as TabId)} tabs={allowed.map(([id, label, Icon]) => ({ id, label, Icon }))} />
      </div>
      {allowed.length === 0 ? (
        <div className="p-10 text-center text-xs font-bold text-[#8C6F66]">دسترسی شما به زیرمنوهای این بخش بسته است؛ از مدیر بخواهید در «جدول مجوزها» باز کند.</div>
      ) : current === 'reports' ? (
        <DailyReportsView />
      ) : (
        <TasksBoard key={current} mode={current} goTab={(t) => setTab(t as TabId)} />
      )}
    </div>
  );
};
