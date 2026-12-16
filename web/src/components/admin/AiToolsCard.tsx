import React, { useEffect, useState } from 'react';
import { Loader2, Plus, Route, Save, Trash2, Zap } from 'lucide-react';
import { api } from '../../lib/api';
import { useAppContext } from '../../context/AppContext';
import { SupportSettings } from '../../types';
import { askConfirm } from '../../lib/confirmDialog';

const field = 'w-full p-2 bg-[#FAF5F1] border border-[#EBDBCE] rounded-xl text-xs font-bold text-[#3A241F] focus:border-[#6E1B1B] focus:outline-none';

/** Every place where the AI is used: the id is the one the server knows (aiPlaces in ai_tools.go). A new AI feature must be added here too. */
export const AI_ROUTE_PLACES: [string, string][] = [
  ['paraph', 'مکاتبات داخلی (پیشنهاد پاراف)'],
  ['letters', 'نامه‌نگاری (نوشتن و کامل‌کردن نامه)'],
  ['minutes', 'صورتجلسه (نوشتن و خلاصه)'],
  ['contracts', 'قراردادها (پیش‌نویس، بررسی ریسک، بازنویسی)'],
  ['calls', 'تماس‌ها (خلاصهٔ مکالمه)'],
  ['customer', 'مشتریان (تحلیل سطح مشتری)'],
  ['product', 'انبار (تحلیل کالا و گزارش هفتگی)'],
  ['funnel', 'قیف فروش (تحلیل هوش مصنوعی)'],
  ['reports', 'گزارشات آماری مدیریتی (گزارش هوشمند فروش)'],
  ['daily', 'گزارش روزانه (تحلیل)'],
  ['support', 'پشتیبانی (پاسخ هوشمند اولیه)'],
  ['incoming', 'نامه‌های وارده (خواندن نامه و پر کردن فیلدها)'],
];

const PRESETS: [string, string, string][] = [
  ['togpt', 'https://togpt.ir/api/v1', 'gpt-4o-mini'],
  ['OpenAI', 'https://api.openai.com/v1', 'gpt-4o-mini'],
  ['OpenRouter', 'https://openrouter.ai/api/v1', 'anthropic/claude-sonnet-4.5'],
  ['Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-2.0-flash'],
  ['DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat'],
  ['Anthropic Claude', 'https://api.anthropic.com/v1', 'claude-sonnet-4-5'],
];

type Tool = { id: string; name: string; baseUrl: string; model: string; keySet: boolean; key?: string };

/**
 * «هر بخش با کدام ابزار هوش مصنوعی»: define several AI tools (service address, model, key) and choose, for each place where the AI is used,
 * which tool answers it. A place with no choice uses the main connection above. Speech to text and text to speech stay on the main one.
 */
export const AiToolsCard: React.FC<{ sset: SupportSettings | null; onSaved: (s: SupportSettings) => void }> = ({ sset, onSaved }) => {
  const { showToast } = useAppContext();
  const [tools, setTools] = useState<Tool[]>([]);
  const [routes, setRoutes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  useEffect(() => {
    setTools((sset?.aiTools || []).map((t) => ({ ...t })));
    setRoutes({ ...(sset?.aiRoutes || {}) });
  }, [sset]);
  const patch = (id: string, p: Partial<Tool>) => setTools((l) => l.map((t) => (t.id === id ? { ...t, ...p } : t)));
  const add = (preset?: [string, string, string]) => setTools((l) => [...l, { id: 'ai' + Math.random().toString(36).slice(2, 7), name: preset?.[0] || 'ابزار تازه', baseUrl: preset?.[1] || '', model: preset?.[2] || '', keySet: false, key: '' }]);
  const save = async () => {
    setBusy('save');
    try {
      const saved = await api.supportSaveSettings({ aiTools: tools.map((t) => ({ id: t.id, name: t.name, baseUrl: t.baseUrl, model: t.model, key: t.key || '' })), aiRoutes: routes });
      onSaved(saved);
      showToast('ابزارها و انتخاب هر بخش ذخیره شد.');
    } catch (e) { showToast(e instanceof Error ? e.message : 'ذخیره نشد.'); } finally { setBusy(''); }
  };
  const test = async (t: Tool) => {
    setBusy('t' + t.id);
    try { const r = await api.supportAiTest(t.id); showToast('جواب ابزار: ' + r.reply); } catch (e) { showToast(e instanceof Error ? e.message : 'آزمایش نشد.'); } finally { setBusy(''); }
  };
  const remove = async (t: Tool) => {
    if (!(await askConfirm(`ابزار «${t.name}» حذف شود؟ بخش‌هایی که آن را انتخاب کرده‌اند به اتصال اصلی برمی‌گردند.`, { tone: 'danger', confirmText: 'حذف' }))) return;
    setTools((l) => l.filter((x) => x.id !== t.id));
    setRoutes((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== t.id)));
  };
  const usable = tools.filter((t) => t.keySet || t.key);
  return (
    <section className="bg-white border border-[#EBDBCE] rounded-3xl p-5 space-y-4" data-ai-tools>
      <h4 className="font-black text-sm flex items-center gap-2"><Route className="w-4 h-4 text-violet-600" />ابزارهای هوش مصنوعی و انتخاب برای هر بخش</h4>
      <p className="text-[11px] font-bold text-[#8C6F66] leading-6">اگر برای کارهای مختلف از چند سرویس هوش مصنوعی استفاده می‌کنید (مثلاً نوشتن نامه با یکی و تحلیل فروش با دیگری)، هر سرویس را اینجا اضافه کنید: نشانی سرویس (باید سازگار با OpenAI باشد)، نام مدل و کلید. بعد پایین‌تر برای هر بخش بگویید کدام ابزار جواب بدهد. بخشی که انتخاب نشود با «اتصال اصلی» (بالا) جواب می‌دهد. تبدیل صدا به متن و متن به صدا همیشه با اتصال اصلی است.</p>
      <div className="space-y-3">
        {tools.map((t) => (
          <div key={t.id} className="rounded-2xl border border-[#EBDBCE] p-3 space-y-2" data-ai-tool>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div><span className="block text-[11px] font-black mb-1">نام ابزار</span><input className={field} value={t.name} onChange={(e) => patch(t.id, { name: e.target.value })} /></div>
              <div><span className="block text-[11px] font-black mb-1">نشانی سرویس</span><input className={field} dir="ltr" value={t.baseUrl} onChange={(e) => patch(t.id, { baseUrl: e.target.value })} placeholder="https://api.openai.com/v1" list="ai-presets" /></div>
              <div><span className="block text-[11px] font-black mb-1">نام مدل</span><input className={field} dir="ltr" value={t.model} onChange={(e) => patch(t.id, { model: e.target.value })} placeholder="gpt-4o-mini" /></div>
              <div><span className="block text-[11px] font-black mb-1">کلید API {t.keySet ? '(ذخیره شده؛ برای تغییر کلید تازه بنویسید)' : ''}</span><input className={field} dir="ltr" type="password" autoComplete="new-password" value={t.key || ''} onChange={(e) => patch(t.id, { key: e.target.value })} placeholder={t.keySet ? '••••••••' : 'sk-…'} /></div>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => void test(t)} disabled={!!busy || (!t.keySet)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer disabled:opacity-50" title={t.keySet ? 'آزمایش با آخرین نسخهٔ ذخیره‌شده' : 'اول ذخیره کنید'}>{busy === 't' + t.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}آزمایش</button>
              <button type="button" onClick={() => void remove(t)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 text-rose-700 text-[11px] font-black cursor-pointer"><Trash2 className="w-3.5 h-3.5" />حذف</button>
            </div>
          </div>
        ))}
        <datalist id="ai-presets">{PRESETS.map(([n, u]) => <option key={n} value={u}>{n}</option>)}</datalist>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => add()} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-violet-300 text-violet-800 text-[11px] font-black cursor-pointer" data-ai-tool-add><Plus className="w-4 h-4" />ابزار تازه</button>
          {PRESETS.map((p) => <button key={p[0]} type="button" onClick={() => add(p)} className="px-3 py-2 rounded-xl border border-[#EBDBCE] text-[11px] font-black cursor-pointer hover:bg-[#FAF5F1]">+ {p[0]}</button>)}
        </div>
      </div>

      <div className="space-y-2 border-t border-[#EBDBCE] pt-3" data-ai-routes>
        <h5 className="font-black text-xs">هر بخش با کدام ابزار جواب بدهد؟</h5>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {AI_ROUTE_PLACES.map(([id, name]) => (
            <label key={id} className="flex items-center gap-2 rounded-xl border border-[#EBDBCE] px-3 py-2">
              <span className="flex-1 text-[11.5px] font-black text-[#3A241F]">{name}</span>
              <select className={`${field} w-auto min-w-[9rem]`} value={routes[id] && usable.some((t) => t.id === routes[id]) ? routes[id] : ''} onChange={(e) => setRoutes((r) => ({ ...r, [id]: e.target.value }))} data-ai-route={id}>
                <option value="">اتصال اصلی</option>
                {usable.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          ))}
        </div>
        {tools.some((t) => !t.keySet && !t.key) && <p className="text-[10.5px] font-bold text-amber-700">ابزاری که هنوز کلید ندارد در فهرست انتخاب نمی‌آید.</p>}
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={() => void save()} disabled={!!busy} className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#6E1B1B] text-white text-xs font-black cursor-pointer disabled:opacity-60" data-ai-tools-save>{busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}ذخیرهٔ ابزارها و انتخاب‌ها</button>
      </div>
    </section>
  );
};
