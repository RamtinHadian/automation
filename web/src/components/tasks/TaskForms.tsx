import React, { useEffect, useState } from 'react';
import { ClipboardList, Plus, Settings2, Trash2, X } from 'lucide-react';
import { api, TaskAutoEvent, TaskForm, TaskFormField } from '../../lib/api';
import { askConfirm } from '../../lib/confirmDialog';
import { useAppContext } from '../../context/AppContext';
import { Task, User } from '../../types';
import { toPersianDigits } from '../../lib/jalali';
import { formatTaskDate } from '../../lib/taskDates';
import { STATUS_LABEL } from '../../lib/taskKit';
import { JalaliDateField } from './JalaliDateField';

const field = 'w-full px-3 py-2.5 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] outline-hidden';
const lab = 'block text-[10px] font-black text-[#8C6F66] mb-1';
const TYPES: [TaskFormField['type'], string][] = [['text', 'متن کوتاه'], ['longtext', 'متن بلند'], ['number', 'عدد'], ['date', 'تاریخ'], ['select', 'انتخابی']];
const AUTO: [string, string, string][] = [
  ['warranty.new', 'ثبت درخواست گارانتی', 'وقتی درخواست گارانتی تازه‌ای ثبت شود'],
  ['deal.stage', 'تغییر مرحلهٔ معامله', 'وقتی مرحلهٔ یک معامله عوض شود'],
  ['proforma.issue', 'صدور پیش‌فاکتور', 'وقتی برای معامله پیش‌فاکتور صادر شود'],
];
const fid = () => 'f' + Math.random().toString(36).slice(2, 8);

const FillModal: React.FC<{ form: TaskForm; onClose: () => void; onDone: () => void }> = ({ form, onClose, onDone }) => {
  const { showToast, reloadState } = useAppContext();
  const [ans, setAns] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const send = async () => {
    for (const f of form.fields) {
      if (f.required && !(ans[f.id] || '').trim()) {
        showToast(`«${f.label}» را پر کنید.`);
        return;
      }
    }
    setBusy(true);
    try {
      await api.taskFormSubmit(form.id, ans);
      showToast('درخواست ثبت شد و برای مسئول رفت.');
      reloadState();
      onDone();
    } catch (e) {
      showToast((e as Error).message || 'ثبت نشد.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[120] bg-black/40 flex items-center justify-center p-3" onClick={onClose} data-form-fill>
      <div className="bg-white rounded-3xl w-full max-w-md max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-3" dir="rtl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="font-black text-sm text-[#3A241F]">{form.name}</div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-xl hover:bg-[#FAF5F1] flex items-center justify-center cursor-pointer" aria-label="بستن"><X className="w-4 h-4" /></button>
        </div>
        {form.description && <p className="text-[11px] font-bold text-[#8C6F66] leading-6">{form.description}</p>}
        {form.fields.map((f) => (
          <div key={f.id}>
            <label className={lab}>{f.label}{f.required && <span className="text-rose-600"> *</span>}</label>
            {f.type === 'longtext' ? (
              <textarea className={field + ' min-h-[80px]'} value={ans[f.id] || ''} maxLength={2000} onChange={(e) => setAns({ ...ans, [f.id]: e.target.value })} />
            ) : f.type === 'select' ? (
              <select className={field} value={ans[f.id] || ''} onChange={(e) => setAns({ ...ans, [f.id]: e.target.value })}>
                <option value="">انتخاب کنید</option>
                {(f.options || []).map((o) => (<option key={o} value={o}>{o}</option>))}
              </select>
            ) : f.type === 'date' ? (
              <JalaliDateField value={ans[f.id] || undefined} onChange={(v) => setAns({ ...ans, [f.id]: v || '' })} />
            ) : (
              <input className={field} inputMode={f.type === 'number' ? 'decimal' : undefined} value={ans[f.id] || ''} maxLength={300} onChange={(e) => setAns({ ...ans, [f.id]: e.target.value })} />
            )}
          </div>
        ))}
        <button type="button" onClick={send} disabled={busy} className="w-full py-2.5 rounded-xl bg-sky-600 text-white text-xs font-black cursor-pointer disabled:opacity-50" data-form-send>ثبت درخواست</button>
      </div>
    </div>
  );
};

const FormEditor: React.FC<{ forms: TaskForm[]; staff: User[]; onSaved: (f: TaskForm[]) => void; onClose: () => void }> = ({ forms, staff, onSaved, onClose }) => {
  const { showToast } = useAppContext();
  const [list, setList] = useState<TaskForm[]>(forms);
  const [sel, setSel] = useState(0);
  const f = list[sel];
  const patch = (p: Partial<TaskForm>) => setList(list.map((x, i) => (i === sel ? { ...x, ...p } : x)));
  const patchField = (i: number, p: Partial<TaskFormField>) => patch({ fields: f.fields.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const add = () => {
    setList([...list, { id: 'form-' + fid(), name: 'فرم تازه', priority: 'MEDIUM', dueDays: 3, fields: [{ id: fid(), label: 'شرح درخواست', type: 'longtext', required: true }] }]);
    setSel(list.length);
  };
  const del = async () => {
    if (!(await askConfirm(`فرم «${f.name}» حذف شود؟`))) return;
    const n = list.filter((_, i) => i !== sel);
    setList(n);
    setSel(0);
  };
  const save = async () => {
    try {
      const r = await api.taskFormsSave(list);
      onSaved(r.forms);
      showToast('فرم‌ها ذخیره شد.');
      onClose();
    } catch (e) {
      showToast((e as Error).message || 'ذخیره نشد.');
    }
  };
  const act = staff.filter((u) => u.isActive);
  return (
    <div className="fixed inset-0 z-[120] bg-black/40 flex items-center justify-center p-3" onClick={onClose} data-form-editor>
      <div className="bg-white rounded-3xl w-full max-w-2xl max-h-[92vh] overflow-y-auto p-4 sm:p-5 space-y-3" dir="rtl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="font-black text-sm text-[#3A241F]">طراحی فرم‌های درخواست</div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-xl hover:bg-[#FAF5F1] flex items-center justify-center cursor-pointer" aria-label="بستن"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {list.map((x, i) => (<button key={x.id} type="button" onClick={() => setSel(i)} className={`px-3 py-1.5 rounded-xl text-[11px] font-black border cursor-pointer ${i === sel ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-[#3A241F] border-[#EBDBCE]'}`}>{x.name || 'بدون نام'}</button>))}
          <button type="button" onClick={add} className="px-3 py-1.5 rounded-xl text-[11px] font-black border border-dashed border-sky-400 text-sky-700 cursor-pointer inline-flex items-center gap-1"><Plus className="w-3 h-3" /> فرم تازه</button>
        </div>
        {f ? (
          <div className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-2">
              <div><label className={lab}>نام فرم</label><input className={field} value={f.name} maxLength={80} onChange={(e) => patch({ name: e.target.value })} /></div>
              <div><label className={lab}>مهلت (روز پس از ثبت)</label><input className={field} inputMode="numeric" value={f.dueDays} onChange={(e) => patch({ dueDays: Math.max(0, Math.min(365, Number(e.target.value.replace(/\D/g, '')) || 0)) })} /></div>
              <div className="sm:col-span-2"><label className={lab}>توضیح برای درخواست‌دهنده</label><input className={field} value={f.description || ''} maxLength={300} onChange={(e) => patch({ description: e.target.value })} /></div>
              <div>
                <label className={lab}>مسئول انجام</label>
                <select className={field} value={f.assigneeId || ''} onChange={(e) => patch({ assigneeId: e.target.value || undefined })}>
                  <option value="">مدیر واحد درخواست‌دهنده</option>
                  {act.map((u) => (<option key={u.id} value={u.id}>{u.fullName}</option>))}
                </select>
              </div>
              <div>
                <label className={lab}>تأییدکننده</label>
                <select className={field} value={f.approverId || ''} onChange={(e) => patch({ approverId: e.target.value || undefined })}>
                  <option value="">درخواست‌دهنده</option>
                  {act.map((u) => (<option key={u.id} value={u.id}>{u.fullName}</option>))}
                </select>
              </div>
              <div>
                <label className={lab}>اولویت</label>
                <select className={field} value={f.priority} onChange={(e) => patch({ priority: e.target.value as TaskForm['priority'] })}>
                  <option value="LOW">کم</option><option value="MEDIUM">متوسط</option><option value="HIGH">بالا</option><option value="URGENT">فوری</option>
                </select>
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-[11px] font-black text-[#3A241F]">پرسش‌های فرم</div>
              {f.fields.map((x, i) => (
                <div key={x.id} className="border border-[#EBDBCE] rounded-2xl p-2.5 space-y-2 bg-[#FAF5F1]/40">
                  <div className="flex gap-2">
                    <input className={field} placeholder="عنوان پرسش" value={x.label} maxLength={80} onChange={(e) => patchField(i, { label: e.target.value })} />
                    <select className={field + ' !w-32 shrink-0'} value={x.type} onChange={(e) => patchField(i, { type: e.target.value as TaskFormField['type'] })}>
                      {TYPES.map(([k, l]) => (<option key={k} value={k}>{l}</option>))}
                    </select>
                    <button type="button" onClick={() => patch({ fields: f.fields.filter((_, j) => j !== i) })} className="w-9 shrink-0 rounded-xl text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer" aria-label="حذف پرسش"><Trash2 className="w-4 h-4" /></button>
                  </div>
                  {x.type === 'select' && <input className={field} placeholder="گزینه‌ها را با ، از هم جدا کنید" value={(x.options || []).join('، ')} onChange={(e) => patchField(i, { options: e.target.value.split(/[،,]/).map((s) => s.trim()).filter(Boolean) })} />}
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#503730] cursor-pointer"><input type="checkbox" checked={!!x.required} onChange={(e) => patchField(i, { required: e.target.checked })} /> الزامی</label>
                </div>
              ))}
              {f.fields.length < 20 && <button type="button" onClick={() => patch({ fields: [...f.fields, { id: fid(), label: '', type: 'text' }] })} className="text-[11px] font-black text-sky-700 cursor-pointer inline-flex items-center gap-1"><Plus className="w-3 h-3" /> پرسش تازه</button>}
            </div>
            <button type="button" onClick={del} className="text-[11px] font-black text-rose-600 cursor-pointer inline-flex items-center gap-1"><Trash2 className="w-3 h-3" /> حذف این فرم</button>
          </div>
        ) : (
          <p className="text-[11px] font-bold text-[#8C6F66]">هنوز فرمی نیست؛ «فرم تازه» را بزنید.</p>
        )}
        <button type="button" onClick={save} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black cursor-pointer" data-form-save>ذخیره</button>
      </div>
    </div>
  );
};

const AutoCard: React.FC<{ staff: User[] }> = ({ staff }) => {
  const { showToast } = useAppContext();
  const [ev, setEv] = useState<Record<string, TaskAutoEvent> | null>(null);
  useEffect(() => {
    api.taskAuto().then((r) => setEv(r.events || {})).catch(() => setEv({}));
  }, []);
  if (!ev) return null;
  const get = (k: string): TaskAutoEvent => ev[k] || { on: false, dueDays: 2 };
  const set = (k: string, p: Partial<TaskAutoEvent>) => setEv({ ...ev, [k]: { ...get(k), ...p } });
  const save = async () => {
    try {
      await api.taskAutoSave(ev);
      showToast('تنظیم وظیفهٔ خودکار ذخیره شد.');
    } catch (e) {
      showToast((e as Error).message || 'ذخیره نشد.');
    }
  };
  return (
    <div className="bg-white border border-[#EBDBCE] rounded-3xl p-4 space-y-3" data-task-auto>
      <div className="font-black text-sm text-[#3A241F]">وظیفهٔ خودکار</div>
      <p className="text-[11px] font-bold text-[#8C6F66] leading-6">هر رویداد زیر که روشن باشد، خودش یک وظیفه می‌سازد و به مسئول خبر می‌دهد. اگر مسئول را خالی بگذارید، به مدیر واحد (یا مدیرکل) می‌رسد.</p>
      {AUTO.map(([k, name, hint]) => {
        const e = get(k);
        return (
          <div key={k} className="border border-[#EBDBCE] rounded-2xl p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs font-black text-[#3A241F] cursor-pointer"><input type="checkbox" checked={e.on} onChange={(x) => set(k, { on: x.target.checked })} /> {name}<span className="text-[10px] font-bold text-[#8C6F66]">— {hint}</span></label>
            {e.on && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={lab}>مسئول</label>
                  <select className={field} value={e.assigneeId || ''} onChange={(x) => set(k, { assigneeId: x.target.value || undefined })}>
                    <option value="">مدیر واحد</option>
                    {staff.filter((u) => u.isActive).map((u) => (<option key={u.id} value={u.id}>{u.fullName}</option>))}
                  </select>
                </div>
                <div>
                  <label className={lab}>مهلت (روز)</label>
                  <input className={field} inputMode="numeric" value={e.dueDays} onChange={(x) => set(k, { dueDays: Math.max(0, Math.min(365, Number(x.target.value.replace(/\D/g, '')) || 0)) })} />
                </div>
              </div>
            )}
          </div>
        );
      })}
      <button type="button" onClick={save} className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black cursor-pointer" data-task-auto-save>ذخیره</button>
    </div>
  );
};

/** The requests page: fill a ready form (it becomes a task for the right person), see your own requests, and (for the top managers) design the forms and the automatic tasks. */
export const TaskForms: React.FC<{ tasks: Task[]; staff: User[]; me: User; onOpen: (t: Task) => void }> = ({ tasks, staff, me, onOpen }) => {
  const [forms, setForms] = useState<TaskForm[] | null>(null);
  const [canSetup, setCanSetup] = useState(false);
  const [fill, setFill] = useState<TaskForm | null>(null);
  const [edit, setEdit] = useState(false);
  const load = () => api.taskForms().then((r) => { setForms(r.forms || []); setCanSetup(!!r.canSetup); }).catch(() => setForms([]));
  useEffect(() => { load(); }, []);
  const mine = tasks.filter((t) => t.form && t.creatorId === me.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const nameOf = (id?: string) => staff.find((u) => u.id === id)?.fullName || '';
  return (
    <div className="space-y-4" data-task-forms>
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-black text-[#3A241F]">فرم‌های درخواست</div>
        {canSetup && <button type="button" onClick={() => setEdit(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] bg-white text-[11px] font-black text-[#3A241F] cursor-pointer hover:bg-[#FAF5F1]" data-form-design><Settings2 className="w-3.5 h-3.5" /> طراحی فرم‌ها</button>}
      </div>
      {forms && forms.length === 0 ? (
        <div className="text-center text-xs text-gray-400 font-bold py-10 bg-white border border-dashed border-[#EBDBCE] rounded-3xl">هنوز فرم درخواستی تعریف نشده{canSetup ? '؛ با «طراحی فرم‌ها» بسازید.' : '.'}</div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(forms || []).map((f) => (
            <button key={f.id} type="button" onClick={() => setFill(f)} className="text-right bg-white border border-[#EBDBCE] rounded-2xl p-3.5 hover:border-sky-400 cursor-pointer" data-form-card>
              <span className="flex items-center gap-2 font-black text-sm text-[#3A241F]"><ClipboardList className="w-4 h-4 text-sky-600" />{f.name}</span>
              {f.description && <span className="block text-[11px] font-bold text-[#8C6F66] mt-1 leading-5">{f.description}</span>}
              <span className="block text-[10px] font-bold text-[#8C6F66] mt-1.5">مسئول: {f.assigneeId ? nameOf(f.assigneeId) : 'مدیر واحد شما'}</span>
            </button>
          ))}
        </div>
      )}
      <div className="space-y-2">
        <div className="text-xs font-black text-[#3A241F]">درخواست‌های من</div>
        {mine.length === 0 ? (
          <div className="text-[11px] font-bold text-[#8C6F66]">هنوز درخواستی ثبت نکرده‌اید.</div>
        ) : (
          mine.map((t) => (
            <button key={t.id} type="button" onClick={() => onOpen(t)} className="w-full text-right bg-white border border-[#EBDBCE] rounded-2xl px-3.5 py-2.5 flex items-center gap-2 cursor-pointer hover:border-sky-300">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-black text-[#3A241F]">{t.title}</span>
                <span className="block truncate text-[10px] font-bold text-[#8C6F66]">{t.assigneeIds.map(nameOf).filter(Boolean).join('، ')} · {formatTaskDate(t.createdAt.slice(0, 10))}</span>
              </span>
              <span className="shrink-0 px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 text-[10px] font-black">{STATUS_LABEL[t.status]}</span>
            </button>
          ))
        )}
        {mine.length > 0 && <div className="text-[10px] text-[#8C6F66] font-bold">{toPersianDigits(mine.length)} درخواست</div>}
      </div>
      {canSetup && <AutoCard staff={staff} />}
      {fill && <FillModal form={fill} onClose={() => setFill(null)} onDone={() => setFill(null)} />}
      {edit && forms && <FormEditor forms={forms} staff={staff} onSaved={setForms} onClose={() => setEdit(false)} />}
    </div>
  );
};
