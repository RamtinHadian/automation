import React, { useCallback, useEffect, useState } from 'react';
import { Play, Workflow } from 'lucide-react';
import { api } from '../../lib/api';
import { WfInstance, WfStartable } from '../../lib/workflow';
import { Card, StartDialog } from '../workflow/WorkflowView';

/** The workflows (گردشکار) tied to one opportunity: the ones already started for it, and a button to start another one from here. */
export const DealWorkflows: React.FC<{ dealId: string }> = ({ dealId }) => {
  const [list, setList] = useState<WfInstance[]>([]);
  const [startable, setStartable] = useState<WfStartable[]>([]);
  const [pick, setPick] = useState<WfStartable | null>(null);
  const [menu, setMenu] = useState(false);
  const load = useCallback(() => {
    api.wfByDeal(dealId).then(setList).catch(() => setList([]));
  }, [dealId]);
  useEffect(() => {
    load();
    api.wfStartable().then(setStartable).catch(() => setStartable([]));
  }, [load]);
  if (!list.length && !startable.length) return null;
  return (
    <div className="rounded-2xl border border-[#EBDBCE] bg-white p-3 space-y-2" data-deal-workflows>
      <div className="flex items-center gap-2">
        <Workflow className="w-4 h-4 text-violet-700" />
        <span className="text-[11px] font-black text-[#3A241F]">گردشکارهای این فرصت</span>
        {startable.length > 0 && (
          <div className="relative mr-auto">
            <button type="button" onClick={() => setMenu((v) => !v)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-violet-50 text-violet-700 text-[11px] font-black cursor-pointer hover:bg-violet-100" data-deal-wf-start><Play className="w-3 h-3" />شروع گردشکار</button>
            {menu && (
              <div className="absolute left-0 top-full mt-1 z-20 w-64 max-h-60 overflow-y-auto bg-white border border-[#EBDBCE] rounded-2xl shadow-lg p-1">
                {startable.map((p) => (
                  <button key={p.id} type="button" onClick={() => { setPick(p); setMenu(false); }} className="w-full text-right px-3 py-2 rounded-xl hover:bg-[#FAF5F1] cursor-pointer">
                    <span className="block text-[11.5px] font-black text-[#3A241F]">{p.name}</span>
                    {p.description && <span className="block text-[10px] font-bold text-[#8C6F66] truncate">{p.description}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {list.length === 0 ? <div className="text-[10.5px] font-bold text-[#8C6F66]">هنوز گردشکاری برای این فرصت شروع نشده.</div> : <div className="space-y-2">{list.map((it) => <Card key={it.id} it={it} onChanged={load} />)}</div>}
      {pick && <StartDialog pkg={pick} dealId={dealId} onClose={() => setPick(null)} onStarted={() => { setPick(null); load(); }} />}
    </div>
  );
};
