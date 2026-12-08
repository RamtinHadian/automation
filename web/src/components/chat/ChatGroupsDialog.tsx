import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Users } from 'lucide-react';
import { api, ChatGroup } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { askConfirm } from '../../lib/confirmDialog';
import { toPersianDigits } from '../../lib/jalali';
import { Modal, field, label } from '../crm/crmUi';

/** Manager only: make groups and choose who is inside. A person who is not a member never sees the group anywhere. */
export const ChatGroupsDialog: React.FC<{ onClose: () => void; onChanged: () => void }> = ({ onClose, onChanged }) => {
  const { staffList, currentUser, showToast } = useAppContext();
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [edit, setEdit] = useState<{ id: string; name: string; memberIds: string[]; isNew: boolean } | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const people = useMemo(() => (staffList || []).filter((u) => u.isActive !== false), [staffList]);
  const nameOf = (id: string) => people.find((u) => u.id === id)?.fullName || 'کاربر';
  const load = () => api.chatGroupsManage().then((r) => setGroups(r.groups)).catch(() => {});
  useEffect(() => { void load(); }, []);

  const save = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      await api.chatGroupSave(edit.id, edit.name.trim(), edit.memberIds);
      showToast('گروه ذخیره شد.');
      setEdit(null);
      void load();
      onChanged();
    } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(false); }
  };
  const del = async () => {
    if (!edit || !(await askConfirm(`گروه «${edit.name}» با همهٔ پیام‌هایش حذف شود؟`))) return;
    try { await api.chatGroupDelete(edit.id); setEdit(null); void load(); onChanged(); } catch (e) { showToast(e instanceof Error ? e.message : 'حذف نشد.'); }
  };
  const toggle = (id: string) => setEdit((c) => (c ? { ...c, memberIds: c.memberIds.includes(id) ? c.memberIds.filter((x) => x !== id) : [...c.memberIds, id] } : c));

  if (edit) {
    const shown = people.filter((u) => !q || u.fullName.includes(q));
    return (
      <Modal wide title={edit.isNew ? 'گروه تازه' : 'ویرایش گروه'} onClose={() => setEdit(null)} footer={<>
        {edit.isNew ? <span /> : <button type="button" onClick={() => void del()} className="px-4 py-2.5 rounded-xl border border-rose-200 text-rose-700 text-xs font-black cursor-pointer">حذف گروه</button>}
        <div className="flex gap-2"><button type="button" onClick={() => setEdit(null)} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بازگشت</button><button type="button" disabled={busy || !edit.name.trim() || edit.memberIds.length === 0} onClick={() => void save()} data-chat-group-save className="px-5 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer disabled:opacity-50">ذخیره</button></div></>}>
        <div><label className={label}>نام گروه *</label><input className={field} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="مثلاً تیم فروش" maxLength={80} /></div>
        <div className="space-y-2">
          <div className="flex items-center justify-between"><label className={label}>اعضا ({toPersianDigits(edit.memberIds.length)})</label>
            <button type="button" onClick={() => setEdit({ ...edit, memberIds: edit.memberIds.length === people.length ? [] : people.map((u) => u.id) })} className="text-[11px] font-black text-[#6E1B1B] cursor-pointer">{edit.memberIds.length === people.length ? 'برداشتن همه' : 'انتخاب همه'}</button></div>
          <input className={field} placeholder="جستجو…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="max-h-64 overflow-y-auto border border-[#EBDBCE] rounded-xl divide-y divide-[#EBDBCE]/60">
            {shown.map((u) => <label key={u.id} className="flex items-center gap-2 px-3 py-2 text-xs font-bold cursor-pointer hover:bg-[#FAF5F1]"><input type="checkbox" checked={edit.memberIds.includes(u.id)} onChange={() => toggle(u.id)} /><span className="truncate">{u.fullName}</span>{u.id === currentUser.id && <span className="text-[10px] text-[#8C6F66]">(شما)</span>}<span className="mr-auto text-[10px] text-[#8C6F66] truncate">{u.departmentName}</span></label>)}
          </div>
          <p className="text-[10.5px] font-bold text-[#8C6F66] leading-5">فقط اعضا این گروه را در فهرست گفتگو می‌بینند؛ برای بقیه اصلاً نمایش داده نمی‌شود (مثل تلگرام). اگر خودتان عضو نباشید پیام‌های گروه را نمی‌بینید.</p>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title="گروه‌های گفتگو" onClose={onClose} footer={<><button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-[#EBDBCE] text-xs font-black cursor-pointer">بستن</button></>}>
      <button type="button" onClick={() => setEdit({ id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: '', memberIds: [currentUser.id], isNew: true })} data-chat-group-new className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer"><Plus className="w-4 h-4" />گروه تازه</button>
      {groups.length === 0 && <div className="text-center text-[11px] font-bold text-gray-400 py-8 border border-dashed border-[#EBDBCE] rounded-2xl">هنوز گروهی نساخته‌اید.</div>}
      <div className="space-y-2">
        {groups.map((g) => (
          <button key={g.id} type="button" onClick={() => setEdit({ id: g.id, name: g.name, memberIds: g.memberIds, isNew: false })} className="w-full flex items-center gap-3 text-right bg-white border border-[#EBDBCE] rounded-2xl px-3.5 py-3 cursor-pointer hover:border-[#6E1B1B]/40">
            <Users className="w-4 h-4 text-[#6E1B1B] shrink-0" />
            <span className="flex-1 min-w-0"><span className="block text-[12.5px] font-black text-[#3A241F] truncate">{g.name}</span><span className="block text-[10.5px] font-bold text-[#8C6F66] truncate">{toPersianDigits(g.memberIds.length)} عضو: {g.memberIds.map(nameOf).join('، ')}</span></span>
            <Pencil className="w-3.5 h-3.5 text-[#8C6F66] shrink-0" />
          </button>
        ))}
      </div>
    </Modal>
  );
};
