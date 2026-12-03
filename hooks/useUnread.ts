import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';

type Listener = () => void;
const listeners = new Set<Listener>();

/** Call after mark_read so every mounted useUnread() refreshes. */
export function notifyUnreadChanged(): void {
  listeners.forEach((l) => l());
}

/**
 * Unread message count for the caller's current pair, for badges on other
 * screens. Refreshes on new messages (realtime; RLS limits events to own
 * pair), app foreground, mark_read, and a 30s fallback poll.
 */
export function useUnread(enabled: boolean = true): { count: number; refresh: () => void } {
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_unread_count', { p_pair_id: null });
    if (!error && typeof data === 'number') setCount(data);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    refresh();
    listeners.add(refresh);
    const channel = supabase
      .channel(`unread:${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, refresh)
      .subscribe();
    const interval = setInterval(refresh, 30000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => {
      listeners.delete(refresh);
      clearInterval(interval);
      sub.remove();
      supabase.removeChannel(channel);
    };
  }, [enabled, refresh]);

  return { count, refresh };
}
