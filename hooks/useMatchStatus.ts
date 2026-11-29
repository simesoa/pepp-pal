import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { UserStatus } from '@/types';
import { classifyError, logSupabaseError, ErrorKind } from '@/lib/registration';

interface MatchStatus {
  status: UserStatus | null;
  pairId: string | null;
  isLoading: boolean;
  error: string | null;
  errorTitle: string | null;
  /** 'missing' = authenticated but no public.users row yet */
  errorKind: ErrorKind | 'missing' | null;
  refresh: () => Promise<void>;
}

/**
 * Polls the user's match status every 5 seconds while status = 'waiting'.
 * Stops polling once matched.
 */
export function useMatchStatus(userId: string | null): MatchStatus {
  const [status, setStatus] = useState<UserStatus | null>(null);
  const [pairId, setPairId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorTitle, setErrorTitle] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<ErrorKind | 'missing' | null>(null);

  const fetchStatus = useCallback(async () => {
    if (!userId) return;

    const { data, error: fetchError } = await supabase
      .from('users')
      .select('status, pair_id')
      .eq('id', userId)
      .maybeSingle();

    if (fetchError) {
      logSupabaseError('select from users (useMatchStatus)', fetchError);
      const c = classifyError(fetchError);
      setErrorKind(c.kind);
      setErrorTitle(c.title);
      setError(c.message);
    } else if (!data) {
      // Authenticated but no profile row – needs the status screen's recovery.
      console.warn('[pennpal] useMatchStatus: no public.users row for', userId);
      setErrorKind('missing');
      setErrorTitle('Finish setting up');
      setError("Your account setup isn't finished yet.");
    } else {
      setError(null);
      setErrorTitle(null);
      setErrorKind(null);
      setStatus(data.status as UserStatus);
      setPairId(data.pair_id);
    }
    setIsLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;

    fetchStatus();

    const interval = setInterval(() => {
      if (status !== 'matched') fetchStatus();
    }, 5000);

    return () => clearInterval(interval);
  }, [userId, status, fetchStatus]);

  return { status, pairId, isLoading, error, errorTitle, errorKind, refresh: fetchStatus };
}
