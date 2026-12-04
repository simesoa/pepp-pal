import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { setAnalyticsEnabled } from '@/lib/analytics';
import { Answers, CONSENT_VERSIONS, ConsentKind, DueCheckin, ResearchConsent, cleanAnswers } from '@/lib/surveys';

/** Consent state + actions for the Research & data screen. */
export function useResearchConsent() {
  const [consent, setConsent] = useState<ResearchConsent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('get_my_research_consent');
    if (err) { setError(err.message); return; }
    setError(null);
    setConsent(data as ResearchConsent);
    setAnalyticsEnabled((data as ResearchConsent).analytics);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  /** Grant or revoke. On revoke, `deleteData` also deletes what that consent covered. */
  const setChoice = useCallback(async (kind: ConsentKind, granted: boolean, deleteData = false) => {
    setBusy(true);
    const { data, error: err } = await supabase.rpc('set_my_consent', {
      p_kind: kind, p_granted: granted, p_version: CONSENT_VERSIONS[kind], p_delete_data: deleteData,
    });
    setBusy(false);
    if (err) { setError(err.message); return false; }
    setError(null);
    setConsent(data as ResearchConsent);
    if (kind === 'analytics') setAnalyticsEnabled(granted);
    return true;
  }, []);

  const deleteResponses = useCallback(async () => {
    setBusy(true);
    const { error: err } = await supabase.rpc('delete_my_survey_responses');
    setBusy(false);
    if (err) { setError(err.message); return false; }
    await refresh();
    return true;
  }, [refresh]);

  return { consent, error, busy, refresh, setChoice, deleteResponses };
}

/** The check-in currently due (null if none or the user hasn't opted in to research). Fails quietly. */
export function useDueCheckin(enabled = true) {
  const [checkin, setCheckin] = useState<DueCheckin | null>(null);
  const [loading, setLoading] = useState(enabled);

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_my_due_checkin');
    setCheckin(!error && data ? (data as DueCheckin) : null);
    setLoading(false);
  }, []);

  useEffect(() => { if (enabled) refresh(); }, [enabled, refresh]);

  const submit = useCallback(async (answers: Answers) => {
    if (!checkin) return { ok: false as const, message: '' };
    const { error } = await supabase.rpc('submit_checkin', { p_survey_id: checkin.survey_id, p_answers: cleanAnswers(answers) });
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const };
  }, [checkin]);

  const dismiss = useCallback(async () => {
    if (!checkin) return;
    setCheckin(null);
    await supabase.rpc('dismiss_checkin', { p_survey_id: checkin.survey_id });
  }, [checkin]);

  const clear = useCallback(() => setCheckin(null), []);
  return { checkin, loading, refresh, submit, dismiss, clear };
}
