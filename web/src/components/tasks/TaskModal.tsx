import React, { useMemo, useState } from 'react';
import {
  X, Trash2, Archive, Star, Link2, MoreVertical, Copy, Users, BookmarkPlus, AtSign, History, ShieldCheck, RotateCcw, Send, User as UserIcon, Repeat,
} from 'lucide-react';
import { PersonPicker, PersonPickerMulti, staffItems } from '../common/PersonPicker';
import { CustomerSelect } from '../common/CustomerSelect';
import { CustomerFiles } from '../crm/CustomerFiles';
import { ViewHistory, useViewTracker } from '../common/ViewHistory';
import { useAppContext } from '../../context/AppContext';
import { CustomerFile, Task, TaskPriority, TaskStatus, User } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { formatTaskDate } from '../../lib/taskDates';
import { STATUS_LABEL, PRIORITY_LABEL, TaskTemplate, applyTemplate, recurrenceText, whenText } from '../../lib/taskKit';
import { DateTimeField } from './TaskTimeFields';
import { RecurrenceEditor } from './RecurrenceEditor';

const STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE'];
const PRIORITIES: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const uid = (p: string) => p + '-' + Math.random().toString(36).substring(2, 10);
const nowIso = () => new Date().toISOString();
const stamp = (iso: string) => `${formatTaskDate(iso.slice(0, 10))} – ${toPersianDigits(new Date(iso).toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }))}`;

export interface TaskModalProps {
  initial: Task;
  isNew: boolean;
  staff: User[];
  me: User;
  /** Creator/admin: may edit every field. Otherwise only status, checklist ticks and comments. */
  fullEdit: boolean;
  canMove: boolean;
  canDelete: boolean;
  canArchive: boolean;
  starred: boolean;
  templates: TaskTemplate[];
  mayShareTemplate: boolean;
  knownTags: string[];
  knownProjects: string[];
  onStar: () => void;
  onCopy: () => void;
  onCopyForPeople: (ids: string[]) => void;
  onSaveTemplate: (name: string, shared: boolean, t: Task) => void;
  onArchive: (archived: boolean) => void;
  onClose: () => void;
  onSave: (t: Task) => void;
  onDelete: () => void;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  initial, isNew, staff, me, fullEdit, canMove, canDelete, canArchive, starred, templates, mayShareTemplate, knownTags, knownProjects,
  onStar, onCopy, onCopyForPeople, onSaveTemplate, onArchive, onClose, onSave, onDelete,
}) => {
  const { customers, showToast, tasks: allTasks } = useAppContext();
  const [t, setT] = useState<Task>(initial);
  const [newItem, setNewItem] = useState('');
  const [tagText, setTagText] = useState('');
  const patch = (u: Partial<Task>) => setT((prev) => ({ ...prev, ...u }));
  // the description is written once, when the task is made; afterwards nobody changes it (only the system administrator), not the receiver and not even the maker
  const canEditDesc = isNew || me.role === 'SUPER_ADMIN';
  // a task needs someone responsible: without one the person is asked, in a window, who it should be
  const [askWho, setAskWho] = useState(false);
  const [whoQ, setWhoQ] = useState('');
  const [askFinish, setAskFinish] = useState(false);
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState<'' | 'people' | 'template'>('');
  const [copyIds, setCopyIds] = useState<string[]>([]);
  const [tplName, setTplName] = useState('');
  const [tplShared, setTplShared] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  // the comment being written: its text, the people named with @ and the files on it
  const [cText, setCText] = useState('');
  const [cMentions, setCMentions] = useState<{ id: string; name: string }[]>([]);
  const [cFiles, setCFiles] = useState<CustomerFile[]>([]);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mQ, setMQ] = useState('');
  const [cFilesOpen, setCFilesOpen] = useState(false);

  useViewTracker('task', initial.id, !isNew);

  const field =
    'w-full px-3.5 py-2.5 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-medium text-[#3A241F] outline-hidden focus:ring-2 focus:ring-sky-500/20 disabled:opacity-70';
  const label = 'block text-[11px] font-black text-[#3A241F] mb-1.5';
  const box = 'rounded-2xl border border-[#EBDBCE] p-3.5 space-y-3';
  const userName = (id?: string) => staff.find((u) => u.id === id)?.fullName || '';

  const hasApprover = !!initial.approverId;
  const isApprover = hasApprover && (initial.approverId === me.id || me.role === 'SUPER_ADMIN');
  const waitingForMe = !isNew && initial.status === 'REVIEW' && isApprover;
  const mayAnnounce = !isNew && canMove && hasApprover && !isApprover && initial.status !== 'REVIEW' && initial.status !== 'DONE';

  const commit = (next: Task) => {
    setT(next);
    onSave(next);
  };

  const addItem = () => {
    const text = newItem.trim();
    if (!text) return;
    patch({ checklist: [...t.checklist, { id: uid('ci'), text, done: false }] });
    setNewItem('');
  };
  const tick = (id: string, done: boolean) => {
    const list = t.checklist.map((x) => (x.id === id ? { ...x, done } : x));
    patch({ checklist: list });
    if (done && list.length > 0 && list.every((x) => x.done) && t.status !== 'DONE' && t.status !== 'REVIEW') setAskFinish(true);
  };
  const finishNow = () => {
    setAskFinish(false);
    const goReview = hasApprover && !isApprover;
    commit({ ...t, status: goReview ? 'REVIEW' : 'DONE' });
    showToast(goReview ? 'برای تأیید فرستاده شد.' : 'وظیفه تمام شد.');
  };

  const addTag = (raw: string) => {
    const v = raw.trim().replace(/^#/, '');
    if (!v) return;
    if (!(t.tags || []).includes(v)) patch({ tags: [...(t.tags || []), v].slice(0, 12) });
    setTagText('');
  };

  const addComment = () => {
    const text = cText.trim();
    if (!text && cFiles.length === 0) return;
    const ids = cMentions.filter((m) => text.includes('@' + m.name)).map((m) => m.id);
    patch({
      comments: [...t.comments, { id: uid('cm'), userId: me.id, userName: me.fullName, text, createdAt: nowIso(), mentions: ids.length ? ids : undefined, attachments: cFiles.length ? cFiles : undefined }],
    });
    setCText('');
    setCMentions([]);
    setCFiles([]);
    setCFilesOpen(false);
  };
  const mention = (u: User) => {
    setCText((s) => `${s.replace(/@$/, '')}${s && !/\s$/.test(s.replace(/@$/, '')) ? ' ' : ''}@${u.fullName} `);
    setCMentions((m) => (m.some((x) => x.id === u.id) ? m : [...m, { id: u.id, name: u.fullName }]));
    setMentionOpen(false);
    setMQ('');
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

  const people = useMemo(() => staffItems(staff), [staff]);
  const customerName = (id: string) => customers.find((c) => c.id === id)?.name || '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-2 sm:p-4" onMouseDown={onClose}>
      <form
        onSubmit={submit}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[94dvh] flex flex-col border border-[#EBDBCE] text-right"
        data-task-modal
      >
        {askWho && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-3" onMouseDown={() => setAskWho(false)} data-ask-assignee>
            <div dir="rtl" onMouseDown={(e) => e.stopPropagation()} className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[80dvh] flex flex-col border border-rose-200">
              <div className="px-5 py-4 border-b border-rose-100">
                <div className="text-xs font-black text-rose-700">برای این وظیفه مسئولی انتخاب نشده است.</div>
                <div className="text-[12px] font-black text-[#3A241F] mt-1">چه کسی را مسئول انجام کنیم؟ روی نام او کلیک کنید.</div>
                <button type="button" onClick={() => { const next = { ...t, assigneeIds: [me.id] }; setAskWho(false); commit(next); }} className="mt-2.5 w-full px-3 py-2 rounded-xl text-xs font-black bg-sky-600 text-white cursor-pointer" data-assign-me>
                  فقط برای خودم (بدون واگذاری)
                </button>
                <input autoFocus value={whoQ} onChange={(e) => setWhoQ(e.target.value)} placeholder="جستجوی نام…" className="mt-2.5 w-full px-3 py-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-bold outline-hidden" />
              </div>
              <div className="overflow-y-auto p-2 space-y-1">
                {staff.filter((u) => !whoQ.trim() || `${u.fullName} ${u.departmentName || ''}`.includes(whoQ.trim())).map((u) => (
                  <button key={u.id} type="button" onClick={() => { const next = { ...t, assigneeIds: [u.id] }; setAskWho(false); commit(next); }} className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#EBDBCE] hover:bg-sky-50 hover:border-sky-300 text-right cursor-pointer" data-assignee-option>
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

        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-[#EBDBCE]">
          <h3 className="font-black text-sm text-[#3A241F] truncate">{isNew ? 'تعریف وظیفه جدید' : 'جزئیات وظیفه'}</h3>
          <div className="flex items-center gap-0.5 relative">
            {!isNew && (
              <>
                <button type="button" onClick={onStar} title={starred ? 'برداشتن نشان' : 'نشان‌کردن'} className={`p-2 rounded-xl cursor-pointer ${starred ? 'text-amber-500' : 'text-[#8C6F66] hover:text-amber-500'}`} data-task-star>
                  <Star className="w-4 h-4" fill={starred ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  title="کپی پیوند مستقیم وظیفه"
                  onClick={() => {
                    const url = `${window.location.origin}/?task=${encodeURIComponent(initial.id)}`;
                    void navigator.clipboard?.writeText(url).then(() => showToast('پیوند وظیفه کپی شد؛ هر همکاری که به وظیفه دسترسی دارد با آن مستقیم وظیفه را باز می‌کند.'), () => showToast(url));
                  }}
                  className="p-2 rounded-xl text-[#8C6F66] hover:text-sky-700 cursor-pointer"
                  data-task-link
                >
                  <Link2 className="w-4 h-4" />
                </button>
              </>
            )}
            <button type="button" onClick={() => setMenu((v) => !v)} title="کارهای سریع" className="p-2 rounded-xl text-[#8C6F66] hover:text-[#3A241F] cursor-pointer" data-task-menu>
              <MoreVertical className="w-4 h-4" />
            </button>
            {menu && (
              <div className="absolute left-0 top-full mt-1 z-20 w-56 bg-white border border-[#EBDBCE] rounded-2xl shadow-xl py-1 text-right">
                {!isNew && (
                  <>
                    <button type="button" onClick={() => { setMenu(false); onCopy(); }} className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold hover:bg-[#FAF5F1] cursor-pointer" data-task-copy><Copy className="w-3.5 h-3.5" /> کپی وظیفه</button>
                    <button type="button" onClick={() => { setMenu(false); setPanel('people'); }} className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold hover:bg-[#FAF5F1] cursor-pointer" data-task-copy-people><Users className="w-3.5 h-3.5" /> کپی جدا برای چند نفر</button>
                  </>
                )}
                <button type="button" onClick={() => { setMenu(false); setPanel('template'); setTplName(t.title.slice(0, 60)); }} className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold hover:bg-[#FAF5F1] cursor-pointer" data-task-save-template><BookmarkPlus className="w-3.5 h-3.5" /> ذخیره به‌عنوان الگو</button>
              </div>
            )}
            <button type="button" onClick={onClose} className="p-2 text-[#8C6F66] hover:text-[#3A241F] rounded-xl cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          {!fullEdit && (
            <div className="text-[11px] font-bold text-sky-800 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2">
              این وظیفه به شما واگذار شده است؛ می‌توانید وضعیت را تغییر دهید، موارد چک‌لیست را تیک بزنید و نظر بنویسید.
            </div>
          )}

          {panel === 'people' && (
            <div className={box + ' bg-sky-50/40 border-sky-200'} data-copy-people>
              <div className="text-[11px] font-black text-[#3A241F]">برای هر نفر یک وظیفهٔ جدا (کپی همین وظیفه) ساخته شود:</div>
              <PersonPickerMulti title="کپی برای" placeholder="انتخاب همکاران…" items={people} values={copyIds} onChange={setCopyIds} />
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setPanel('')} className="px-3 py-1.5 rounded-xl text-xs font-black bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer">انصراف</button>
                <button type="button" disabled={copyIds.length === 0} onClick={() => { onCopyForPeople(copyIds); setPanel(''); }} className="px-3 py-1.5 rounded-xl text-xs font-black bg-sky-600 text-white disabled:opacity-50 cursor-pointer">
                  ساخت {toPersianDigits(copyIds.length)} وظیفه
                </button>
              </div>
            </div>
          )}
          {panel === 'template' && (
            <div className={box + ' bg-violet-50/40 border-violet-200'} data-save-template>
              <div className="text-[11px] font-black text-[#3A241F]">این وظیفه (عنوان، توضیح، چک‌لیست، برچسب، مسئول، تکرار…) به‌عنوان الگو بماند:</div>
              <input className={field} value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="نام الگو" />
              {mayShareTemplate && (
                <label className="flex items-center gap-2 text-[11px] font-bold cursor-pointer"><input type="checkbox" checked={tplShared} onChange={(e) => setTplShared(e.target.checked)} /> برای همهٔ همکاران هم دیده شود</label>
              )}
              <div className="flex gap-2 justify-end">
                <button type="button" onClick={() => setPanel('')} className="px-3 py-1.5 rounded-xl text-xs font-black bg-[#FAF5F1] border border-[#EBDBCE] cursor-pointer">انصراف</button>
                <button type="button" disabled={!tplName.trim()} onClick={() => { onSaveTemplate(tplName.trim(), tplShared, t); setPanel(''); }} className="px-3 py-1.5 rounded-xl text-xs font-black bg-violet-600 text-white disabled:opacity-50 cursor-pointer">ذخیرهٔ الگو</button>
              </div>
            </div>
          )}

          {isNew && templates.length > 0 && (
            <div>
              <label className={label}>شروع از الگو</label>
              <select className={field} value="" onChange={(e) => { const tpl = templates.find((x) => x.id === e.target.value); if (tpl) setT((prev) => applyTemplate(prev, tpl)); }} data-template-select>
                <option value="">بدون الگو (از صفر)</option>
                {templates.map((x) => (
                  <option key={x.id} value={x.id}>{x.name}{x.shared ? ' (همگانی)' : ''}</option>
                ))}
              </select>
            </div>
          )}

          {/* waiting for approval: the approver decides */}
          {waitingForMe && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 space-y-2.5" data-approve-box>
              <div className="flex items-center gap-2 text-xs font-black text-amber-900"><ShieldCheck className="w-4 h-4" /> این وظیفه منتظر تأیید شماست.</div>
              {!returning ? (
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => { commit({ ...t, status: 'DONE' }); showToast('وظیفه تأیید نهایی شد.'); }} className="px-4 py-2 rounded-xl text-xs font-black bg-emerald-600 text-white cursor-pointer" data-approve>تأیید و تمام‌شدن</button>
                  <button type="button" onClick={() => setReturning(true)} className="px-4 py-2 rounded-xl text-xs font-black bg-white border border-amber-400 text-amber-900 cursor-pointer inline-flex items-center gap-1.5" data-return><RotateCcw className="w-3.5 h-3.5" /> برگرداندن با دلیل</button>
                </div>
              ) : (
                <div className="space-y-2">
                  <textarea className={field + ' min-h-[70px]'} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="دلیل برگرداندن را بنویسید؛ مسئول آن را می‌بیند…" />
                  <div className="flex gap-2">
                    <button type="button" disabled={!reason.trim()} onClick={() => { commit({ ...t, status: 'IN_PROGRESS', approval: { state: 'returned', reason: reason.trim(), at: nowIso(), byId: me.id, byName: me.fullName } }); showToast('وظیفه برگردانده شد.'); }} className="px-4 py-2 rounded-xl text-xs font-black bg-rose-600 text-white disabled:opacity-50 cursor-pointer" data-return-confirm>برگردان</button>
                    <button type="button" onClick={() => { setReturning(false); setReason(''); }} className="px-3 py-2 rounded-xl text-xs font-black bg-white border border-[#EBDBCE] cursor-pointer">انصراف</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {initial.approval?.state === 'returned' && initial.status !== 'DONE' && !isNew && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[11px] font-bold text-rose-900 leading-6" data-returned-note>
              برگردانده شد توسط {initial.approval.byName} ({stamp(initial.approval.at)}): {initial.approval.reason}
            </div>
          )}
          {initial.approval?.state === 'approved' && !isNew && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-[11px] font-bold text-emerald-900">تأیید نهایی شد توسط {initial.approval.byName} ({stamp(initial.approval.at)}).</div>
          )}
          {mayAnnounce && (
            <button type="button" onClick={() => { commit({ ...t, status: 'REVIEW' }); showToast('برای تأیید فرستاده شد.'); }} className="w-full px-4 py-2.5 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-600 text-white cursor-pointer inline-flex items-center justify-center gap-2" data-announce>
              <Send className="w-4 h-4" /> کار انجام شد؛ برای تأیید ({userName(initial.approverId) || 'تأییدکننده'}) بفرست
            </button>
          )}

          <div>
            <label className={label}>عنوان وظیفه <span className="text-rose-600">*</span></label>
            <input className={field} value={t.title} disabled={!fullEdit} onChange={(e) => patch({ title: e.target.value })} placeholder="مثلاً: تهیه گزارش عملکرد ماهانه" autoFocus={isNew} data-task-title />
            {isNew && <div className="text-[10px] font-bold text-[#8C6F66] mt-1">فقط عنوان کافی است؛ بقیهٔ بخش‌ها اختیاری‌اند.</div>}
          </div>

          <div>
            <label className={label}>توضیحات</label>
            <textarea className={`${field} min-h-[80px] leading-6`} value={t.description} disabled={!canEditDesc} title={canEditDesc ? undefined : 'توضیحات بعد از ساخته‌شدن وظیفه قابل ویرایش نیست (فقط مدیر کل سیستم). برای نکتهٔ تازه از «گفت‌وگو و گزارش پیشرفت» استفاده کنید.'} onChange={(e) => patch({ description: e.target.value })} placeholder="جزئیات کار، انتظارات و نکات مهم..." />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={label}>وضعیت</label>
              <select className={field} value={t.status} disabled={!canMove} onChange={(e) => patch({ status: e.target.value as TaskStatus })}>
                {STATUSES.map((s) => (
                  <option key={s} value={s} disabled={s === 'DONE' && hasApprover && !isApprover}>{STATUS_LABEL[s]}{s === 'DONE' && hasApprover && !isApprover ? ' (فقط تأییدکننده)' : ''}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label}>اولویت</label>
              <select className={field} value={t.priority} disabled={!fullEdit} onChange={(e) => patch({ priority: e.target.value as TaskPriority })}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>
                ))}
              </select>
            </div>
          </div>

          <div className={box} data-task-times>
            <div className="text-xs font-black text-[#3A241F]">زمان‌بندی</div>
            <div>
              <label className={label}>مهلت انجام</label>
              <DateTimeField date={t.dueDate} time={t.dueTime} disabled={!fullEdit} onChange={(dueDate, dueTime) => patch({ dueDate, dueTime })} />
            </div>
            <div>
              <label className={label}>تاریخ شروع <span className="font-medium text-[#8C6F66]">(اختیاری؛ تا آن روز در «آینده» می‌ماند)</span></label>
              <DateTimeField date={t.startDate} time={t.startTime} disabled={!fullEdit} onChange={(startDate, startTime) => patch({ startDate, startTime })} />
            </div>
            <div>
              <label className={label}>یادآوری به مسئول <span className="font-medium text-[#8C6F66]">(جدا از مهلت؛ در «یادآور» پیام می‌دهد)</span></label>
              <DateTimeField date={t.remindDate} time={t.remindTime} disabled={!fullEdit} extra={t.dueDate ? { label: 'روز مهلت', date: t.dueDate, time: t.dueTime } : undefined} onChange={(remindDate, remindTime) => patch({ remindDate, remindTime })} />
            </div>
          </div>

          <div className={box} data-task-repeat>
            <div className="text-xs font-black text-[#3A241F] inline-flex items-center gap-1.5"><Repeat className="w-3.5 h-3.5" /> تکرار</div>
            <RecurrenceEditor value={t.recurrence} disabled={!fullEdit} onChange={(recurrence) => patch({ recurrence })} />
            {!isNew && t.recurrence && (t.recurrence.n || 1) > 1 && <div className="text-[10px] font-bold text-[#8C6F66]">این نوبت {toPersianDigits(t.recurrence.n || 1)}ام است.</div>}
          </div>

          <div className={box}>
            <div className="text-xs font-black text-[#3A241F]">افراد</div>
            <div>
              <label className={label}>مسئول(ان) انجام</label>
              <PersonPickerMulti title="مسئول(ان) انجام" placeholder="انتخاب مسئول انجام…" items={people} values={t.assigneeIds} disabled={!fullEdit} onChange={(ids) => patch({ assigneeIds: ids })} />
            </div>
            <div>
              <label className={label}>تأییدکنندهٔ نهایی <span className="font-medium text-[#8C6F66]">(اختیاری)</span></label>
              <PersonPicker title="تأییدکنندهٔ نهایی" placeholder="بدون تأییدکننده" emptyLabel="بدون تأییدکننده" items={people} value={t.approverId || ''} disabled={!fullEdit} onChange={(id) => patch({ approverId: id || undefined })} />
              <div className="text-[10px] font-bold text-[#8C6F66] mt-1">اگر کسی انتخاب شود، مسئول فقط می‌تواند «انجام شد» را برای او بفرستد و فقط خود او (یا مدیر کل) می‌تواند تأیید کند یا با دلیل برگرداند.</div>
            </div>
            <div>
              <PersonPickerMulti title="اطلاع‌رسانی هنگام بررسی" placeholder="افراد دیگری که با «در انتظار بررسی» شدن خبردار شوند…" items={people} values={t.reviewerIds || []} disabled={!(fullEdit || canMove)} onChange={(ids) => patch({ reviewerIds: ids })} />
              <div className="text-[10px] font-bold text-[#8C6F66] mt-1">وقتی وظیفه به «در انتظار بررسی» برود، سازندهٔ آن و این افراد اعلان می‌گیرند.</div>
            </div>
          </div>

          <div className={box} data-task-class>
            <div className="text-xs font-black text-[#3A241F]">دسته‌بندی و اتصال</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={label}>دسته یا پروژه</label>
                <input className={field} list="task-projects" disabled={!fullEdit} value={t.project || ''} onChange={(e) => patch({ project: e.target.value || undefined })} placeholder="مثلاً: نمایشگاه ۱۴۰۵" />
                <datalist id="task-projects">{knownProjects.map((p) => <option key={p} value={p} />)}</datalist>
              </div>
              <div>
                <label className={label}>پروندهٔ مشتری</label>
                <CustomerSelect title="مشتری مرتبط" emptyLabel="بدون مشتری" placeholder="بدون مشتری" disabled={!fullEdit} value={t.customerId || ''} onChange={(id) => patch({ customerId: id || undefined, customerName: id ? customerName(id) : undefined })} />
              </div>
            </div>
            <div>
              <label className={label}>برچسب‌ها</label>
              <div className="flex flex-wrap gap-1.5 mb-1.5">
                {(t.tags || []).map((g) => (
                  <span key={g} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black bg-violet-50 text-violet-700 border border-violet-200">
                    {g}
                    {fullEdit && <button type="button" onClick={() => patch({ tags: (t.tags || []).filter((x) => x !== g) })} className="cursor-pointer" aria-label="حذف برچسب"><X className="w-3 h-3" /></button>}
                  </span>
                ))}
              </div>
              {fullEdit && (
                <input
                  className={field}
                  list="task-tags"
                  value={tagText}
                  onChange={(e) => (/[,،]$/.test(e.target.value) ? addTag(e.target.value.slice(0, -1)) : setTagText(e.target.value))}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(tagText); } }}
                  onBlur={() => addTag(tagText)}
                  placeholder="برچسب را بنویسید و Enter بزنید"
                />
              )}
              <datalist id="task-tags">{knownTags.map((g) => <option key={g} value={g} />)}</datalist>
            </div>
          </div>

          <div className={box} data-task-progress>
            <div className="text-xs font-black text-[#3A241F]">پیشرفت، وزن و پیش‌نیاز</div>
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
              <div>
                <label className={label}>درصد پیشرفت: {toPersianDigits(t.status === 'DONE' ? 100 : t.progress ?? 0)}٪</label>
                <input type="range" min={0} max={100} step={5} disabled={!canMove || t.status === 'DONE'} value={t.status === 'DONE' ? 100 : t.progress ?? 0} onChange={(e) => patch({ progress: Number(e.target.value) })} className="w-full accent-sky-600" />
              </div>
              <div className="w-full sm:w-32">
                <label className={label}>وزن (۱ تا ۱۰)</label>
                <input type="number" min={1} max={10} className={field} disabled={!fullEdit} value={t.weight ?? 1} onChange={(e) => patch({ weight: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })} />
              </div>
            </div>
            <div>
              <label className={label}>پیش‌نیازها (باید اول تمام شوند)</label>
              <div className="flex flex-wrap gap-1.5 mb-1.5">
                {(t.dependsOn || []).map((d) => {
                  const dt = allTasks.find((x) => x.id === d);
                  return (
                    <span key={d} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black border ${dt?.status === 'DONE' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-800 border-amber-200'}`}>
                      {dt ? dt.title : 'وظیفهٔ حذف‌شده'}{dt?.status === 'DONE' ? ' ✓' : ''}
                      {fullEdit && <button type="button" onClick={() => patch({ dependsOn: (t.dependsOn || []).filter((x) => x !== d) })} className="cursor-pointer" aria-label="حذف پیش‌نیاز"><X className="w-3 h-3" /></button>}
                    </span>
                  );
                })}
                {(t.dependsOn || []).length === 0 && <span className="text-[11px] font-bold text-gray-400">بدون پیش‌نیاز</span>}
              </div>
              {fullEdit && (
                <select className={field} value="" onChange={(e) => e.target.value && patch({ dependsOn: [...(t.dependsOn || []), e.target.value].slice(0, 10) })}>
                  <option value="">افزودن پیش‌نیاز…</option>
                  {allTasks.filter((x) => x.id !== t.id && !x.archived && x.status !== 'DONE' && !(t.dependsOn || []).includes(x.id)).slice(0, 200).map((x) => (
                    <option key={x.id} value={x.id}>{x.title}</option>
                  ))}
                </select>
              )}
            </div>
            {t.source && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EBDBCE]/60" data-task-source>
                <span className="text-[11px] font-black text-[#8C6F66]">ساخته‌شده از:</span>
                <span className="text-[11px] font-black text-[#3A241F]">{t.source.title}</span>
                <button type="button" onClick={() => { window.dispatchEvent(new CustomEvent('open-ref', { detail: { type: t.source!.kind, id: t.source!.id } })); onClose(); }} className="px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-black cursor-pointer">باز کردن مبدأ</button>
              </div>
            )}
          </div>

          {t.form && (
            <div className={box} data-task-form-answers>
              <div className="text-xs font-black text-[#3A241F]">پاسخ‌های فرم «{t.form.name}»</div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
                {t.form.answers.map((a, i) => (
                  <div key={i}><dt className="text-[10px] font-black text-[#8C6F66]">{a.label}</dt><dd className="font-bold text-[#3A241F] whitespace-pre-wrap">{a.value}</dd></div>
                ))}
              </dl>
            </div>
          )}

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
                  <input type="checkbox" checked={c.done} disabled={!canMove} onChange={(e) => tick(c.id, e.target.checked)} className="w-4 h-4 accent-sky-600 cursor-pointer" />
                  <span className={`flex-1 text-xs font-medium ${c.done ? 'line-through text-gray-400' : 'text-[#3A241F]'}`}>{c.text}</span>
                  {fullEdit && (
                    <button type="button" onClick={() => patch({ checklist: t.checklist.filter((x) => x.id !== c.id) })} className="text-rose-500 hover:text-rose-700 cursor-pointer">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              {askFinish && (
                <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-3 space-y-2" data-ask-finish>
                  <div className="text-xs font-black text-emerald-900">همهٔ موردهای چک‌لیست انجام شد. این وظیفه تمام شده است؟</div>
                  {hasApprover && !isApprover && <div className="text-[10px] font-bold text-emerald-800">برای تأیید به {userName(initial.approverId) || 'تأییدکننده'} فرستاده می‌شود.</div>}
                  <div className="flex gap-2">
                    <button type="button" onClick={finishNow} className="px-4 py-1.5 rounded-xl text-xs font-black bg-emerald-600 text-white cursor-pointer" data-finish-yes>بله، تمام شد</button>
                    <button type="button" onClick={() => setAskFinish(false)} className="px-4 py-1.5 rounded-xl text-xs font-black bg-white border border-[#EBDBCE] cursor-pointer">هنوز نه</button>
                  </div>
                </div>
              )}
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
            <label className={label}>گفت‌وگو و گزارش پیشرفت <span className="font-medium text-[#8C6F66]">(نوشته‌ها بعد از ثبت قابل حذف یا ویرایش نیستند)</span></label>
            <div className="space-y-2">
              {t.comments.map((c) => (
                <div key={c.id} className="bg-[#FAF5F1] border border-[#EBDBCE] rounded-2xl px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-[10px] font-bold text-[#8C6F66] mb-1">
                    <span className="inline-flex items-center gap-1 text-[#3A241F]"><UserIcon className="w-3 h-3" />{c.userName}</span>
                    <span>{stamp(c.createdAt)}</span>
                  </div>
                  {c.text && <p className="text-xs leading-6 text-[#3A241F] whitespace-pre-wrap">{c.text}</p>}
                  {(c.attachments || []).length > 0 && (
                    <div className="mt-1.5"><CustomerFiles base="tasks" customerId={t.id} files={c.attachments || []} me={me.id} isAdmin={false} canAdd={false} onChange={() => {}} /></div>
                  )}
                </div>
              ))}
              <div className="relative">
                <textarea
                  className={field + ' min-h-[64px] leading-6'}
                  value={cText}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.endsWith('@')) setMentionOpen(true);
                    setCText(v);
                  }}
                  placeholder="نظر یا گزارش خود را بنویسید… (با @ یک همکار را نام ببرید تا خبردار شود)"
                />
                {mentionOpen && (
                  <div className="absolute z-20 right-0 left-0 mt-1 bg-white border border-[#EBDBCE] rounded-2xl shadow-xl p-2 space-y-1" data-mention-box>
                    <input autoFocus value={mQ} onChange={(e) => setMQ(e.target.value)} placeholder="جستجوی نام همکار…" className="w-full px-3 py-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-bold outline-hidden" />
                    <div className="max-h-44 overflow-y-auto space-y-1">
                      {staff.filter((u) => u.id !== me.id && (!mQ.trim() || `${u.fullName} ${u.departmentName || ''}`.includes(mQ.trim()))).slice(0, 40).map((u) => (
                        <button key={u.id} type="button" onClick={() => mention(u)} className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl hover:bg-sky-50 text-right cursor-pointer">
                          <span className="text-xs font-black">{u.fullName}</span>
                          <span className="text-[10px] font-bold text-[#8C6F66]">{u.departmentName || ''}</span>
                        </button>
                      ))}
                    </div>
                    <button type="button" onClick={() => { setMentionOpen(false); setMQ(''); }} className="text-[11px] font-bold text-rose-600 cursor-pointer">بستن</button>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setMentionOpen((v) => !v)} className="px-3 py-1.5 rounded-xl text-[11px] font-black bg-white border border-[#EBDBCE] cursor-pointer inline-flex items-center gap-1" data-mention-btn><AtSign className="w-3.5 h-3.5" /> نام بردن همکار</button>
                <button type="button" onClick={() => setCFilesOpen((v) => !v)} className="px-3 py-1.5 rounded-xl text-[11px] font-black bg-white border border-[#EBDBCE] cursor-pointer">پیوست به این گزارش{cFiles.length ? ` (${toPersianDigits(cFiles.length)})` : ''}</button>
                <button type="button" onClick={addComment} disabled={!cText.trim() && cFiles.length === 0} className="px-4 py-1.5 rounded-xl bg-sky-600 text-white text-xs font-black cursor-pointer disabled:opacity-50 mr-auto" data-comment-send>
                  ثبت در گفت‌وگو
                </button>
              </div>
              {cMentions.length > 0 && <div className="text-[10px] font-bold text-[#8C6F66]">خبردار می‌شوند: {cMentions.map((m) => m.name).join('، ')}</div>}
              {cFilesOpen && <CustomerFiles base="tasks" customerId={t.id} files={cFiles} me={me.id} isAdmin canAdd onChange={setCFiles} hint="فایل این گزارش را اینجا بگذارید." />}
              <div className="text-[10px] font-bold text-[#8C6F66]">بعد از «ثبت در گفت‌وگو»، با دکمهٔ «ذخیره» پایین پنجره برای همه ثبت می‌شود.</div>
            </div>
          </div>

          <CustomerFiles base="tasks" customerId={t.id} files={t.attachments || []} me={me.id} isAdmin={fullEdit} canAdd pasteAnywhere hint="فایلی روی این وظیفه نیست. هر فایلی (PDF، عکس، Word، Excel، فشرده، صوت، ویدیو و…) تا ۲۵ مگابایت را اینجا بگذارید؛ عکس یا اسکرین‌شات کپی‌شده را هم همین‌جا با Ctrl+V بچسبانید." onChange={(attachments) => patch({ attachments })} />

          {!isNew && (
            <div className="rounded-2xl border border-[#EBDBCE]" data-task-history>
              <button type="button" onClick={() => setShowHistory((v) => !v)} className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-black text-[#3A241F] cursor-pointer">
                <span className="inline-flex items-center gap-1.5"><History className="w-4 h-4" /> تاریخچهٔ تغییرات ({toPersianDigits((initial.history || []).length)}) <span className="font-bold text-[#8C6F66]">· قابل حذف نیست</span></span>
                <span className="text-[#8C6F66]">{showHistory ? 'بستن' : 'نمایش'}</span>
              </button>
              {showHistory && (
                <div className="px-3.5 pb-3 space-y-1.5 max-h-64 overflow-y-auto">
                  {(initial.history || []).length === 0 && <div className="text-[11px] font-bold text-[#8C6F66]">برای این وظیفه تغییری ثبت نشده است (وظیفه‌های قدیمی از اولین تغییر تاریخچه می‌گیرند).</div>}
                  {[...(initial.history || [])].reverse().map((h) => (
                    <div key={h.id} className="text-[11px] leading-5 border-r-2 border-sky-300 pr-2.5">
                      <span className="font-black text-[#3A241F]">{h.userName}</span> — {h.text}
                      <div className="text-[10px] font-bold text-[#8C6F66]">{stamp(h.at)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {!isNew && <ViewHistory kind="task" id={t.id} />}

          {!isNew && (
            <div className="text-[10px] font-bold text-[#8C6F66] flex flex-wrap gap-x-4 gap-y-1">
              <span>سازنده: {t.creatorName}</span>
              <span>ایجاد: {stamp(t.createdAt)}</span>
              {t.completedAt && <span>تکمیل: {stamp(t.completedAt)}</span>}
              {t.recurrence && <span>تکرار: {recurrenceText(t.recurrence)}</span>}
              {(t.dueDate || t.startDate) && <span>{t.startDate ? `شروع: ${whenText(t.startDate, t.startTime)} · ` : ''}{t.dueDate ? `مهلت: ${whenText(t.dueDate, t.dueTime)}` : ''}</span>}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-t border-[#EBDBCE]">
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
            <button type="submit" disabled={!t.title.trim()} className="px-5 py-2 rounded-xl text-xs font-black text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 cursor-pointer" data-task-save>
              {isNew ? 'ثبت وظیفه' : 'ذخیره'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
