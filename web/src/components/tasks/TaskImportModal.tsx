import React, { useRef, useState } from 'react';
import { Download, FileSpreadsheet, X } from 'lucide-react';
import { useAppContext } from '../../context/AppContext';
import { Task, TaskPriority } from '../../types';
import { readTable } from '../../lib/customerImport';
import { jalaliPartsToIso } from '../../lib/taskDates';
import { toPersianDigits } from '../../lib/jalali';

const HEAD = ['عنوان', 'توضیح', 'مسئول (نام کامل)', 'مهلت (۱۴۰۵/۰۳/۲۰)', 'اولویت (کم/متوسط/بالا/فوری)', 'برچسب‌ها (با ، جدا کنید)', 'پروژه', 'مشتری'];
const PRIO: Record<string, TaskPriority> = { کم: 'LOW', متوسط: 'MEDIUM', بالا: 'HIGH', فوری: 'URGENT', low: 'LOW', medium: 'MEDIUM', high: 'HIGH', urgent: 'URGENT' };
const DIGITS = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const norm = (s: string) => s.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim();

interface Row { line: number; task?: Task; errors: string[] }

/** Import many tasks from an Excel / CSV file: a sample sheet to fill, checks on every row, and only the valid rows are added. */
export const TaskImportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { staffList, customers, currentUser, setTasks, showToast } = useAppContext();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const pick = useRef<HTMLInputElement>(null);

  const sample = async () => {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet([HEAD, ['ارسال پیش‌فاکتور', 'برای مشتری نمونه', staffList.find((u) => u.isActive)?.fullName || '', '1405/03/20', 'بالا', 'فروش، فوری', 'پروژهٔ نمونه', '']]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'وظایف');
    XLSX.writeFile(wb, 'وظایف-نمونه-هورمند.xlsx');
  };

  const parseDate = (raw: string): string | null => {
    const s = DIGITS(raw).trim().replace(/[\/.]/g, '-');
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    if (y < 1700) return jalaliPartsToIso(y, mo, d); // Jalali year
    return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };

  const onFile = async (f: File) => {
    setBusy(true);
    try {
      const table = await readTable(f);
      const body = table.slice(table.length && /عنوان|title/i.test(table[0][0] || '') ? 1 : 0);
      const now = new Date().toISOString();
      const out: Row[] = body.slice(0, 500).map((r, i) => {
        const errors: string[] = [];
        const title = (r[0] || '').trim();
        if (!title) errors.push('عنوان خالی است');
        if (title.length > 150) errors.push('عنوان بیش از ۱۵۰ نویسه است');
        const who = norm(r[2] || '');
        const assignees: string[] = [];
        if (who) {
          for (const nm of who.split(/[،,;]/).map((x) => x.trim()).filter(Boolean)) {
            const u = staffList.find((s) => s.isActive && norm(s.fullName) === nm);
            if (u) assignees.push(u.id);
            else errors.push(`همکار «${nm}» پیدا نشد`);
          }
        }
        let due: string | undefined;
        if (r[3]) {
          const d = parseDate(r[3]);
          if (d) due = d;
          else errors.push('مهلت را به شکل ۱۴۰۵/۰۳/۲۰ بنویسید');
        }
        let priority: TaskPriority = 'MEDIUM';
        if (r[4]) {
          const p = PRIO[norm(r[4]).toLowerCase()];
          if (p) priority = p;
          else errors.push('اولویت باید کم، متوسط، بالا یا فوری باشد');
        }
        const tags = (r[5] || '').split(/[،,]/).map((x) => x.trim()).filter(Boolean).slice(0, 8);
        const cust = r[7] ? customers.find((c) => norm(c.name) === norm(r[7])) : undefined;
        if (r[7] && !cust) errors.push(`مشتری «${r[7]}» پیدا نشد`);
        const task: Task = {
          id: 'task-' + Math.random().toString(36).substring(2, 10),
          title,
          description: (r[1] || '').slice(0, 3000),
          status: 'TODO',
          priority,
          creatorId: currentUser.id,
          creatorName: currentUser.fullName,
          assigneeIds: assignees.length ? assignees : [currentUser.id],
          checklist: [],
          comments: [],
          createdAt: now,
          updatedAt: now,
          dueDate: due,
          tags,
          project: (r[6] || '').trim().slice(0, 80) || undefined,
          customerId: cust?.id,
          customerName: cust?.name,
        };
        return { line: i + 2, task, errors };
      });
      setRows(out);
    } catch {
      showToast('فایل خوانده نشد؛ یک فایل اکسل یا CSV بدهید.');
    } finally {
      setBusy(false);
    }
  };

  const good = (rows || []).filter((r) => r.errors.length === 0 && r.task);
  const bad = (rows || []).filter((r) => r.errors.length > 0);
  const run = () => {
    if (!good.length) return;
    setTasks((prev) => [...good.map((r) => r.task as Task), ...prev]);
    showToast(`${toPersianDigits(good.length)} وظیفه اضافه شد.`);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/40 flex items-center justify-center p-3" onClick={onClose} data-task-import>
      <div className="bg-white rounded-3xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-3" dir="rtl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="font-black text-sm text-[#3A241F]">افزودن وظیفه‌ها از اکسل</div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-xl hover:bg-[#FAF5F1] flex items-center justify-center cursor-pointer" aria-label="بستن"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-[11px] font-bold text-[#8C6F66] leading-6">اول فایل نمونه را بگیرید و پر کنید؛ ستون‌ها به همان ترتیب باشند. فقط ردیف‌های درست اضافه می‌شوند و ردیف‌های ایراددار با دلیل نشان داده می‌شوند. حداکثر ۵۰۰ ردیف.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={sample} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#EBDBCE] text-[11px] font-black text-[#3A241F] hover:bg-[#FAF5F1] cursor-pointer"><Download className="w-3.5 h-3.5" /> فایل نمونه</button>
          <button type="button" onClick={() => pick.current?.click()} disabled={busy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"><FileSpreadsheet className="w-3.5 h-3.5" /> انتخاب فایل</button>
          <input ref={pick} type="file" accept=".xlsx,.xls,.csv,.txt" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
        </div>
        {rows && (
          <div className="space-y-2">
            <div className="flex gap-2 text-[11px] font-black">
              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">{toPersianDigits(good.length)} ردیف درست</span>
              <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700">{toPersianDigits(bad.length)} ردیف ایراددار</span>
            </div>
            {bad.length > 0 && (
              <div className="max-h-48 overflow-y-auto space-y-1 border border-rose-100 rounded-xl p-2 bg-rose-50/40">
                {bad.map((r) => (
                  <div key={r.line} className="text-[11px] font-bold text-rose-800 leading-5">ردیف {toPersianDigits(r.line)}: {r.errors.join('، ')}</div>
                ))}
              </div>
            )}
            <button type="button" onClick={run} disabled={!good.length} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-black cursor-pointer disabled:opacity-40" data-task-import-run>
              افزودن {toPersianDigits(good.length)} وظیفه
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
