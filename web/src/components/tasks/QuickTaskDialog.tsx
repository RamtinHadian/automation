import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { Task } from '../../types';
import { todayIso } from '../../lib/taskDates';
import { JalaliDateField } from './JalaliDateField';

/** «Make a task from this»: a small window used on a letter or a chat message; the task keeps a link back to where it came from. */
export const QuickTaskDialog: React.FC<{
  source: { kind: string; id: string; title: string };
  defaultTitle: string;
  defaultBody?: string;
  onClose: () => void;
}> = ({ source, defaultTitle, defaultBody = '', onClose }) => {
  const { staffList, currentUser, setTasks, showToast } = useAppContext();
  const [title, setTitle] = useState(defaultTitle.slice(0, 150));
  const [who, setWho] = useState(currentUser.id);
  const [due, setDue] = useState<string | undefined>(undefined);
  const field = 'w-full px-3 py-2.5 bg-white border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] outline-hidden';
  const label = 'block text-[10px] font-black text-[#8C6F66] mb-1';
  const make = () => {
    if (!title.trim()) {
      showToast('عنوان وظیفه را بنویسید.');
      return;
    }
    const now = new Date().toISOString();
    const t: Task = {
      id: 'task-' + Math.random().toString(36).substring(2, 10),
      title: title.trim(),
      description: defaultBody.slice(0, 1500),
      status: 'TODO',
      priority: 'MEDIUM',
      creatorId: currentUser.id,
      creatorName: currentUser.fullName,
      assigneeIds: [who],
      checklist: [],
      comments: [],
      createdAt: now,
      updatedAt: now,
      dueDate: due,
      source,
    };
    setTasks((prev) => [t, ...prev]);
    showToast('وظیفه ساخته شد؛ در منوی وظایف می‌بینید.');
    onClose();
  };
  return (
    <div className="fixed inset-0 z-[120] bg-black/40 flex items-center justify-center p-3" onClick={onClose} data-quick-task>
      <div className="bg-white rounded-3xl w-full max-w-md p-4 sm:p-5 space-y-3" dir="rtl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="font-black text-sm text-[#3A241F]">ساخت وظیفه از اینجا</div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-xl hover:bg-[#FAF5F1] flex items-center justify-center cursor-pointer" aria-label="بستن"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-[11px] font-bold text-[#8C6F66] leading-6">وظیفه به «{source.title}» پیوند می‌خورد و از داخلش می‌توانید به آن برگردید.</p>
        <div>
          <label className={label}>عنوان</label>
          <input className={field} value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </div>
        <div>
          <label className={label}>مسئول</label>
          <select className={field} value={who} onChange={(e) => setWho(e.target.value)}>
            {staffList.filter((u) => u.isActive).map((u) => (
              <option key={u.id} value={u.id}>{u.id === currentUser.id ? 'خودم' : u.fullName}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>مهلت (اختیاری)</label>
          <JalaliDateField value={due} onChange={(d) => setDue(d && d >= todayIso() ? d : d)} />
        </div>
        <div className="flex justify-between gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">انصراف</button>
          <button type="button" onClick={make} className="px-5 py-2 rounded-xl bg-sky-600 text-white text-xs font-black cursor-pointer" data-quick-task-make>ساخت وظیفه</button>
        </div>
      </div>
    </div>
  );
};
