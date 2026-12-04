import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { JourneySummary } from '@/lib/graduation';

/** Server-computed "Your Penn Pal journey" (migration 018). Counts and dates only. */
export function useGraduation(pairId?: string | null) {
  const [summary, setSummary] = useState<JourneySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await supabase.rpc('get_journey_summary', pairId ? { p_pair_id: pairId } : {});
    setLoading(false);
    if (err) { setError(err.message); return; }
    setError(null);
    setSummary(data as JourneySummary);
  }, [pairId]);

  useEffect(() => { refresh(); }, [refresh]);
  return { summary, error, loading, refresh };
}
