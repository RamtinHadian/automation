import React from 'react';
import { ListChecks } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { formatTaskDate } from '../../lib/taskDates';
import { STATUS_LABEL, isOpen } from '../../lib/taskKit';
import { toPersianDigits } from '../../lib/jalali';

/** The tasks that belong to this customer (made by hand or by the automatic rules), shown in the customer's file; a tap opens the task. */
export const CustomerTasks: React.FC<{ customerId: string }> = ({ customerId }) => {
  const { tasks, staffList } = useAppContext();
  const list = tasks.filter((t) => t.customerId === customerId && !t.archived).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || (a.dueDate || '9').localeCompare(b.dueDate || '9'));
  if (!list.length) return null;
  const open = (id: string) => {
    window.dispatchEvent(new CustomEvent('open-ref', { detail: { type: 'task', id } }));
  };
  return (
    <div className="rounded-2xl border border-sky-200 bg-sky-50/40 p-3 space-y-2" data-customer-tasks>
      <div className="flex items-center gap-1.5 text-[11px] font-black text-[#3A241F]"><ListChecks className="w-3.5 h-3.5 text-sky-600" /> وظایف این مشتری <span className="text-[#8C6F66]">({toPersianDigits(list.length)})</span></div>
      {list.slice(0, 8).map((t) => (
        <button key={t.id} type="button" onClick={() => open(t.id)} className="w-full text-right bg-white border border-[#EBDBCE] rounded-xl px-3 py-2 flex items-center gap-2 cursor-pointer hover:border-sky-300">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-black text-[#3A241F]">{t.title}</span>
            <span className="block truncate text-[10px] font-bold text-[#8C6F66]">{t.assigneeIds.map((id) => staffList.find((u) => u.id === id)?.fullName).filter(Boolean).join('، ')}{t.dueDate ? ' · مهلت ' + formatTaskDate(t.dueDate) : ''}</span>
          </span>
          <span className="shrink-0 px-2 py-0.5 rounded-lg bg-sky-50 text-sky-700 text-[10px] font-black">{STATUS_LABEL[t.status]}</span>
        </button>
      ))}
    </div>
  );
};
