import { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { AppState, Platform } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { ChatMessage, ConnectionState } from '@/types/chat';
import { OutboxItem, loadOutbox, saveOutbox, newClientId } from '@/lib/chatOutbox';
import { mapModerationError } from '@/lib/moderation';
import { notifyUnreadChanged } from '@/hooks/useUnread';

export const PAGE_SIZE = 30;

interface UseChatResult {
  messages: ChatMessage[];
  isLoading: boolean;
  fetchError: string | null;
  partnerTyping: boolean;
  connection: ConnectionState;
  hasMore: boolean;
  loadingOlder: boolean;
  /** Partner's last-read time; non-null only if BOTH users enabled receipts. */
  partnerReadAt: string | null;
  receiptsEnabled: boolean;
  loadOlder: () => Promise<void>;
  sendMessage: (content: string) => Promise<{ error: string | null }>;
  retrySend: (clientId: string) => void;
  discardPending: (clientId: string) => void;
  editMessage: (id: string, content: string) => Promise<{ error: string | null }>;
  deleteMessage: (id: string) => Promise<{ error: string | null }>;
  setReadReceipts: (enabled: boolean) => Promise<void>;
  sendTyping: () => void;
  retry: () => void;
}

function upsertMessages(prev: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const map = new Map(prev.map((m) => [m.id, m]));
  for (const m of incoming) map.set(m.id, { ...map.get(m.id), ...m });
  return Array.from(map.values()).sort((a, b) =>
    a.created_at === b.created_at ? (a.id < b.id ? -1 : 1) : a.created_at < b.created_at ? -1 : 1,
  );
}

function isNetworkError(error: { code?: string } | null): boolean {
  return !!error && !error.code;
}

export function useChat(pairId: string | null, userId: string | null): UseChatResult {
  const [serverMsgs, setServerMsgs] = useState<ChatMessage[]>([]);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>('connected');
  const [attempt, setAttempt] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [partnerReadAt, setPartnerReadAt] = useState<string | null>(null);
  const [receiptsEnabled, setReceiptsEnabled] = useState(false);

  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const serverRef = useRef<ChatMessage[]>([]);
  const outboxRef = useRef<OutboxItem[]>([]);
  const flushing = useRef(false);
  const lastMarked = useRef<string | null>(null);
  const attemptRef = useRef(0);

  useEffect(() => {
    serverRef.current = serverMsgs;
  }, [serverMsgs]);

  // ── Outbox helpers ───────────────────────────────────────────────────────
  const updateOutbox = useCallback(
    (fn: (prev: OutboxItem[]) => OutboxItem[]) => {
      outboxRef.current = fn(outboxRef.current);
      setOutbox(outboxRef.current);
      if (pairId && userId) saveOutbox(pairId, userId, outboxRef.current);
    },
    [pairId, userId],
  );

  const flush = useCallback(async () => {
    if (flushing.current || !pairId || !userId) return;
    flushing.current = true;
    try {
      for (const item of outboxRef.current.filter((i) => i.status === 'queued')) {
        const { data, error } = await supabase
          .from('messages')
          .insert({
            pair_id: pairId,
            sender_id: userId,
            content: item.content,
            client_id: item.clientId,
          })
          .select()
          .single();

        if (!error && data) {
          setServerMsgs((prev) => upsertMessages(prev, [data as ChatMessage]));
          updateOutbox((p) => p.filter((i) => i.clientId !== item.clientId));
        } else if (error?.code === '23505') {
          // Already stored by an earlier attempt (dedupe by client_id).
          const { data: existing } = await supabase
            .from('messages')
            .select('*')
            .eq('pair_id', pairId)
            .eq('sender_id', userId)
            .eq('client_id', item.clientId)
            .maybeSingle();
          if (existing) setServerMsgs((prev) => upsertMessages(prev, [existing as ChatMessage]));
          updateOutbox((p) => p.filter((i) => i.clientId !== item.clientId));
        } else if (isNetworkError(error)) {
          break; // offline: keep queued, retry on reconnect
        } else {
          // Any server-side rejection (muted PP403, rate limited PP429, RLS, ...)
          // is permanent for this attempt: mark failed (never auto-retried);
          // the user can tap Retry once the limit/mute has passed.
          const mod = mapModerationError(error);
          const failReason = mod.kind === 'unknown' ? undefined : mod.message;
          updateOutbox((p) =>
            p.map((i) => (i.clientId === item.clientId ? { ...i, status: 'failed', failReason } : i)),
          );
        }
      }
    } finally {
      flushing.current = false;
    }
  }, [pairId, userId, updateOutbox]);

  // ── Fetch latest page (initial load + backfill after reconnect) ─────────
  const fetchLatest = useCallback(
    async (initial: boolean) => {
      if (!pairId) return;
      if (initial) {
        setIsLoading(true);
        setFetchError(null);
      }
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('pair_id', pairId)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE);

      if (error) {
        if (initial) setFetchError('Could not load messages. Check your connection.');
      } else if (data) {
        const page = (data as ChatMessage[]).slice().reverse();
        if (initial) {
          setServerMsgs(page);
          setHasMore(data.length === PAGE_SIZE);
        } else {
          setServerMsgs((prev) => {
            const newest = prev.length ? prev[prev.length - 1].created_at : null;
            // Gap larger than a page: drop older history, user can page back.
            if (page.length === PAGE_SIZE && newest && page[0].created_at > newest) {
              setHasMore(true);
              return page;
            }
            return upsertMessages(prev, page);
          });
        }
      }
      if (initial) setIsLoading(false);
    },
    [pairId],
  );

  const initialLoad = useCallback(() => fetchLatest(true), [fetchLatest]);

  useEffect(() => {
    initialLoad();
  }, [initialLoad]);

  // Load persisted outbox for this pair
  useEffect(() => {
    if (!pairId || !userId) return;
    let cancelled = false;
    loadOutbox(pairId, userId).then((items) => {
      if (cancelled) return;
      // keep anything queued while loading
      const known = new Set(outboxRef.current.map((i) => i.clientId));
      outboxRef.current = [...items.filter((i) => !known.has(i.clientId)), ...outboxRef.current];
      setOutbox(outboxRef.current);
      flush();
    });
    return () => {
      cancelled = true;
    };
  }, [pairId, userId, flush]);

  // ── Pagination ──────────────────────────────────────────────────────────
  const loadOlder = useCallback(async () => {
    if (!pairId || loadingOlder || !hasMore) return;
    const oldest = serverRef.current[0];
    if (!oldest) return;
    setLoadingOlder(true);
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('pair_id', pairId)
      .lt('created_at', oldest.created_at)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    if (!error && data) {
      setServerMsgs((prev) => upsertMessages(prev, data as ChatMessage[]));
      setHasMore(data.length === PAGE_SIZE);
    }
    setLoadingOlder(false);
  }, [pairId, loadingOlder, hasMore]);

  // ── Realtime subscription with reconnect ────────────────────────────────
  useEffect(() => {
    if (!pairId) return;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleRetry = () => {
      if (retryTimer || cancelled) return;
      const delay = Math.min(1000 * 2 ** Math.min(attemptRef.current, 4), 15000);
      attemptRef.current += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (!cancelled) setAttempt((a) => a + 1);
      }, delay);
    };

    const onRow = (payload: { new: unknown }) => {
      const row = payload.new as ChatMessage;
      setServerMsgs((prev) => upsertMessages(prev, [row]));
      if (row.client_id) {
        updateOutbox((p) => p.filter((i) => i.clientId !== row.client_id));
      }
    };

    const channel = supabase
      .channel(`chat:${pairId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `pair_id=eq.${pairId}` },
        onRow,
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `pair_id=eq.${pairId}` },
        onRow,
      )
      .on('broadcast', { event: 'typing' }, (payload) => {
        if (payload.payload?.sender_id !== userId) {
          setPartnerTyping(true);
          if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = setTimeout(() => setPartnerTyping(false), 3000);
        }
      })
      .subscribe((status) => {
        if (cancelled) return;
        if (status === 'SUBSCRIBED') {
          attemptRef.current = 0;
          setConnection('connected');
          fetchLatest(false); // backfill anything missed while disconnected
          flush();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setConnection('reconnecting');
          scheduleRetry();
        }
      });
    channelRef.current = channel;

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [pairId, userId, attempt, fetchLatest, flush, updateOutbox]);


  // Network / foreground triggers: resubscribe if needed, backfill, flush
  const connectionRef = useRef<ConnectionState>('connected');
  useEffect(() => {
    connectionRef.current = connection;
  }, [connection]);

  useEffect(() => {
    if (!pairId) return;
    const wake = () => {
      if (connectionRef.current === 'reconnecting') setAttempt((a) => a + 1);
      fetchLatest(false);
      flush();
    };
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') wake();
    });
    let removeWeb: (() => void) | null = null;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('online', wake);
      removeWeb = () => window.removeEventListener('online', wake);
    }
    // Periodic retry for queued sends while the channel looks healthy
    const interval = setInterval(() => {
      if (outboxRef.current.some((i) => i.status === 'queued')) flush();
    }, 10000);
    return () => {
      sub.remove();
      removeWeb?.();
      clearInterval(interval);
    };
  }, [pairId, fetchLatest, flush]);

  // ── Read tracking & receipts ────────────────────────────────────────────
  const latestPartnerId = useMemo(() => {
    for (let i = serverMsgs.length - 1; i >= 0; i--) {
      if (serverMsgs[i].sender_id !== userId) return serverMsgs[i].id;
    }
    return null;
  }, [serverMsgs, userId]);

  useEffect(() => {
    if (!pairId || isLoading) return;
    const mark = `${pairId}:${latestPartnerId}`;
    if (lastMarked.current === mark) return;
    lastMarked.current = mark;
    supabase.rpc('mark_read', { p_pair_id: pairId }).then(({ error }) => {
      if (error) lastMarked.current = null;
      else notifyUnreadChanged();
    });
  }, [pairId, isLoading, latestPartnerId]);

  const fetchReadState = useCallback(async () => {
    if (!pairId) return;
    const { data, error } = await supabase.rpc('get_read_state', { p_pair_id: pairId });
    const row = Array.isArray(data) ? data[0] : data;
    if (!error && row) {
      setReceiptsEnabled(!!row.enabled);
      setPartnerReadAt(row.partner_last_read_at ?? null);
    }
  }, [pairId]);

  useEffect(() => {
    fetchReadState();
    const t = setInterval(fetchReadState, 10000);
    return () => clearInterval(t);
  }, [fetchReadState]);

  const setReadReceipts = useCallback(
    async (enabled: boolean) => {
      setReceiptsEnabled(enabled);
      await supabase.rpc('set_read_receipts', { p_enabled: enabled });
      fetchReadState();
    },
    [fetchReadState],
  );

  // ── Send / retry / discard ──────────────────────────────────────────────
  const sendMessage = useCallback(
    async (content: string): Promise<{ error: string | null }> => {
      if (!pairId || !userId) return { error: 'Not connected' };
      updateOutbox((p) => [
        ...p,
        { clientId: newClientId(), content, createdAt: new Date().toISOString(), status: 'queued' },
      ]);
      flush();
      return { error: null };
    },
    [pairId, userId, updateOutbox, flush],
  );

  const retrySend = useCallback(
    (clientId: string) => {
      updateOutbox((p) => p.map((i) => (i.clientId === clientId ? { ...i, status: 'queued' } : i)));
      flush();
    },
    [updateOutbox, flush],
  );

  const discardPending = useCallback(
    (clientId: string) => updateOutbox((p) => p.filter((i) => i.clientId !== clientId)),
    [updateOutbox],
  );

  // ── Edit / delete (server-enforced RPCs) ────────────────────────────────
  const editMessage = useCallback(
    async (id: string, content: string): Promise<{ error: string | null }> => {
      const { data, error } = await supabase.rpc('edit_message', {
        p_message_id: id,
        p_content: content,
      });
      if (error) {
        const msg = error.message ?? '';
        if (msg.includes('identity_filter')) {
          return { error: 'Identity sharing is not allowed until graduation.' };
        }
        const mod = mapModerationError(error); // muted (PP403) / rate limited (PP429)
        if (mod.kind === 'muted' || mod.kind === 'rate_limited' || mod.kind === 'content_blocked') return { error: mod.message };
        if (msg.includes('edit window')) return { error: 'You can only edit a message for 5 minutes.' };
        if (msg.includes('deleted')) return { error: 'This message was deleted.' };
        return { error: 'Could not edit message. Check your connection.' };
      }
      if (data) setServerMsgs((prev) => upsertMessages(prev, [data as ChatMessage]));
      return { error: null };
    },
    [],
  );

  const deleteMessage = useCallback(async (id: string): Promise<{ error: string | null }> => {
    const { error } = await supabase.rpc('delete_message', { p_message_id: id });
    if (error) return { error: 'Could not delete message. Check your connection.' };
    setServerMsgs((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, content: 'Message deleted', deleted_at: new Date().toISOString() } : m,
      ),
    );
    return { error: null };
  }, []);

  // ── Typing ──────────────────────────────────────────────────────────────
  const sendTyping = useCallback(() => {
    if (!userId) return;
    channelRef.current?.send({
      type: 'broadcast',
      event: 'typing',
      payload: { sender_id: userId },
    });
  }, [userId]);

  // ── Combined list: confirmed + pending ──────────────────────────────────
  const messages = useMemo<ChatMessage[]>(() => {
    const confirmed = new Set(serverMsgs.map((m) => m.client_id).filter(Boolean));
    const pending: ChatMessage[] = outbox
      .filter((i) => !confirmed.has(i.clientId))
      .map((i) => ({
        id: `pending-${i.clientId}`,
        pair_id: pairId ?? '',
        sender_id: userId ?? '',
        content: i.content,
        created_at: i.createdAt,
        client_id: i.clientId,
        status: i.status,
        failReason: i.failReason,
      }));
    return [...serverMsgs, ...pending];
  }, [serverMsgs, outbox, pairId, userId]);

  return {
    messages,
    isLoading,
    fetchError,
    partnerTyping,
    connection,
    hasMore,
    loadingOlder,
    partnerReadAt,
    receiptsEnabled,
    loadOlder,
    sendMessage,
    retrySend,
    discardPending,
    editMessage,
    deleteMessage,
    setReadReceipts,
    sendTyping,
    retry: initialLoad,
  };
}
