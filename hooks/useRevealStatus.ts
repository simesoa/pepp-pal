import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface RevealStatus {
  available: boolean;
  available_on: string;
  my_opted_in: boolean;
  my_first_name: string | null;
  my_contact: string | null;
  /** true only after the caller opted in and the partner has not (yet). */
  waiting_for_partner: boolean | null;
  revealed: boolean;
  confirmed: boolean;
  partner_first_name: string | null;
  partner_contact: string | null;
  /** true when both opted in: identity filter may be skipped for this pair. */
  filter_relaxed: boolean;
}

export function useRevealStatus(pairId: string | null, pollMs = 20000) {
  const [status, setStatus] = useState<RevealStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!pairId) return;
    const { data, error: err } = await supabase.rpc('get_reveal_status', {
      p_pair_id: pairId,
    });
    if (err) {
      // Migration 008 missing or transient failure: hide the feature quietly.
      setError(err.message);
      return;
    }
    setError(null);
    setStatus(data as RevealStatus);
  }, [pairId]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, pollMs);
    return () => clearInterval(t);
  }, [refresh, pollMs]);

  return { status, error, refresh, setStatus };
}
