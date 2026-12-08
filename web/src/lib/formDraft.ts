import { useSyncExternalStore } from 'react';
import type { FormCfg } from './formConfig';

/**
 * The tuning of the forms is a DRAFT until the administrator presses «ذخیره»: ticks change this draft only (the form being tuned shows it),
 * and nothing else in the program changes. null = no unsaved change.
 */
let draft: Record<string, FormCfg> | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const getFormDraft = () => draft;
export const setFormDraft = (d: Record<string, FormCfg> | null) => { draft = d; emit(); };
/** change the cfg of one form in the draft (the draft starts from what is saved) */
export const updateFormDraft = (saved: Record<string, FormCfg> | undefined, formId: string, f: (c: FormCfg) => FormCfg) => {
  const base = draft ?? { ...(saved || {}) };
  draft = { ...base, [formId]: f(base[formId] || {}) };
  emit();
};
export const removeFromFormDraft = (saved: Record<string, FormCfg> | undefined, formId: string) => {
  const base = { ...(draft ?? saved ?? {}) };
  delete base[formId];
  draft = base;
  emit();
};
export const useFormDraft = () => useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, getFormDraft);
