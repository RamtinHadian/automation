import { useSyncExternalStore } from 'react';

/** What the sign-in is doing right now, for the on-screen progress: 'auth' (checking the password), 'data' (loading the company's data), null (nothing). */
export type LoginPhase = 'auth' | 'data' | null;
let phase: LoginPhase = null;
const subs = new Set<() => void>();
export const setLoginPhase = (p: LoginPhase) => { phase = p; subs.forEach((f) => f()); };
export const useLoginPhase = () => useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb); }; }, () => phase);
