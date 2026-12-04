import { useCallback, useEffect, useState } from 'react';
import {
  dismissWelcomeBack, getPartnerPauseState, getPauseState, pauseMe, PartnerPauseState, PauseState, resumeMe,
} from '@/lib/pause';

/** The signed-in user's own pause state + actions. */
export function usePause() {
  const [state, setState] = useState<PauseState | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => { setState(await getPauseState()); }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const pause = useCallback(async (weeks: number | null, share: boolean) => {
    setBusy(true);
    const s = await pauseMe(weeks, share);
    setBusy(false);
    if (s) setState(s);
    return !!s;
  }, []);
  const resume = useCallback(async () => {
    setBusy(true);
    const s = await resumeMe();
    setBusy(false);
    if (s) setState(s);
    return !!s;
  }, []);
  const dismissWelcome = useCallback(async () => {
    setState((s) => (s ? { ...s, welcome_back: false } : s));
    await dismissWelcomeBack();
  }, []);

  return { state, busy, refresh, pause, resume, dismissWelcome };
}

/** What the partner may see: paused yes/no (+ optional return date). Polled gently. */
export function usePartnerPause(pairId: string | null, intervalMs = 60_000) {
  const [state, setState] = useState<PartnerPauseState | null>(null);
  useEffect(() => {
    if (!pairId) return;
    let cancelled = false;
    const load = async () => { const s = await getPartnerPauseState(); if (!cancelled) setState(s); };
    load();
    const id = setInterval(load, intervalMs);
    return () => { cancelled = true; clearInterval(id); };
  }, [pairId, intervalMs]);
  return state;
}
