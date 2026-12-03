import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useChat } from '@/hooks/useChat';
import { usePairInfo } from '@/hooks/usePairInfo';
import { MessageBubble } from '@/components/MessageBubble';
import { SafetyModal } from '@/components/SafetyModal';
import { IdentityWarningBanner } from '@/components/IdentityWarningBanner';
import { ChatMenuModal } from '@/components/ChatMenuModal';
import { ReportMessageModal } from '@/components/ReportMessageModal';
import { ReadReceiptsModal } from '@/components/ReadReceiptsModal';
import { RevealBanner } from '@/components/RevealBanner';
import { StarterPrompts } from '@/components/StarterPrompts';
import { ErrorState } from '@/components/ErrorState';
import { filterMessage, FilterResult } from '@/lib/identityFilter';
import { SILENCE_NUDGE_MINUTES } from '@/lib/starterPrompts';
import { track } from '@/lib/analytics';
import { ChatMessage } from '@/types/chat';

const INACTIVE_DAYS = 14;

export default function ChatScreen() {
  const { pairId } = useLocalSearchParams<{ pairId: string }>();
  const router = useRouter();
  const { userId } = useAuth();
  const {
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
    retry,
  } = useChat(pairId ?? null, userId);
  const { pair } = usePairInfo(pairId ?? null);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [safetyVisible, setSafetyVisible] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [warningVisible, setWarningVisible] = useState(false);
  const [warningText, setWarningText] = useState('');
  const [showSilenceNudge, setShowSilenceNudge] = useState(false);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [reportMessageId, setReportMessageId] = useState<string | null>(null);
  const [receiptsVisible, setReceiptsVisible] = useState(false);
  const [filterRelaxed, setFilterRelaxed] = useState(false); // graduation reveal: both opted in
  const hasTrackedConversation = useRef(false);
  const hasTrackedFirstMessage = useRef(false);

  const flatListRef = useRef<FlatList<ChatMessage>>(null);
  const warningTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Track conversation_started once per mount when chat is empty
  useEffect(() => {
    if (!isLoading && messages.length === 0 && !hasTrackedConversation.current) {
      hasTrackedConversation.current = true;
      track('conversation_started');
    }
  }, [isLoading, messages.length]);

  // Auto-scroll only when the newest message changes (not when older pages load)
  const lastMessageId = messages.length ? messages[messages.length - 1].id : null;
  const initialScrolled = useRef(false);
  useEffect(() => {
    if (lastMessageId && initialScrolled.current) {
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [lastMessageId]);

  // "Seen" goes under my latest confirmed message the partner has read
  const seenMessageId = (() => {
    if (!partnerReadAt) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.sender_id === userId && !m.status && !m.deleted_at) {
        return m.created_at <= partnerReadAt ? m.id : null;
      }
    }
    return null;
  })();

  useEffect(() => {
    return () => {
      if (warningTimeout.current) clearTimeout(warningTimeout.current);
      if (typingTimeout.current) clearTimeout(typingTimeout.current);
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
    };
  }, []);

  // Silence nudge: after SILENCE_NUDGE_MINUTES of no new messages
  useEffect(() => {
    if (isLoading || messages.length === 0) return;
    setShowSilenceNudge(false);
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    silenceTimer.current = setTimeout(
      () => setShowSilenceNudge(true),
      SILENCE_NUDGE_MINUTES * 60 * 1000,
    );
  }, [messages, isLoading]);

  // Inactive pair: no messages for ≥ 14 days
  const isInactive = (() => {
    if (!pair) return false;
    const ref = pair.last_message_at ?? pair.created_at;
    const days = (Date.now() - new Date(ref).getTime()) / (1000 * 60 * 60 * 24);
    return days >= INACTIVE_DAYS;
  })();

  const showWarning = useCallback((msg: string) => {
    setWarningText(msg);
    setWarningVisible(true);
    if (warningTimeout.current) clearTimeout(warningTimeout.current);
    warningTimeout.current = setTimeout(() => setWarningVisible(false), 4000);
  }, []);

  const handleSend = useCallback(async () => {
    const content = input.trim();
    if (!content || sending) return;

    const filterResult: FilterResult = filterRelaxed ? { blocked: false } : filterMessage(content);
    if (filterResult.blocked) {
      showWarning(filterResult.reason ?? 'Identity sharing is not allowed until graduation.');
      return;
    }

    setSending(true);
    setInput('');
    setShowSilenceNudge(false);

    if (editing) {
      const target = editing;
      setEditing(null);
      if (content !== target.content) {
        const { error: editError } = await editMessage(target.id, content);
        if (editError) {
          showWarning(editError);
          setInput(content);
        }
      }
      setSending(false);
      return;
    }

    // Queued + persisted; delivery/failure is shown on the bubble with Retry.
    const { error } = await sendMessage(content);

    if (error) {
      showWarning(error);
      setInput(content);
    } else {
      // Track first message sent per session
      if (!hasTrackedFirstMessage.current) {
        hasTrackedFirstMessage.current = true;
        track('first_message_sent');
      }
    }

    setSending(false);
  }, [input, sending, sendMessage, editing, editMessage, showWarning, filterRelaxed]);

  const handleInputChange = useCallback((text: string) => {
    setInput(text);
    if (typingTimeout.current) return;
    sendTyping();
    typingTimeout.current = setTimeout(() => { typingTimeout.current = null; }, 2000);
  }, [sendTyping]);

  const handlePromptSelect = useCallback((text: string) => {
    setInput(text);
    setShowSilenceNudge(false);
    track('starter_prompt_used');
  }, []);

  function handlePairDeactivated() {
    router.replace('/(app)/status');
  }

  function handleSupportOpen() {
    setSafetyVisible(true);
    track('safety_modal_opened');
  }

  const handleEditStart = useCallback((m: ChatMessage) => {
    setEditing(m);
    setInput(m.content);
  }, []);

  const handleDelete = useCallback(
    async (m: ChatMessage) => {
      const { error } = await deleteMessage(m.id);
      if (error) showWarning(error);
    },
    [deleteMessage, showWarning],
  );

  const cancelEdit = useCallback(() => {
    setEditing(null);
    setInput('');
  }, []);

  // Default report flow; moderation can swap this handler.
  const handleReportMessage = useCallback((messageId: string) => setReportMessageId(messageId), []);

  const handleScroll = useCallback(
    (e: { nativeEvent: { contentOffset: { y: number } } }) => {
      if (e.nativeEvent.contentOffset.y < 80 && hasMore && !loadingOlder) loadOlder();
    },
    [hasMore, loadingOlder, loadOlder],
  );

  const renderMessage = useCallback(
    ({ item }: { item: ChatMessage }) => (
      <MessageBubble
        message={item}
        isSelf={item.sender_id === userId}
        showSeen={item.id === seenMessageId}
        onEdit={handleEditStart}
        onDelete={handleDelete}
        onReportMessage={handleReportMessage}
        onRetry={retrySend}
        onDiscard={discardPending}
      />
    ),
    [userId, seenMessageId, handleEditStart, handleDelete, handleReportMessage, retrySend, discardPending],
  );

  const keyExtractor = useCallback((item: ChatMessage) => item.id, []);

  return (
    <SafeAreaView className="flex-1 bg-penn-bg">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <View className="flex-row items-center justify-between px-5 py-3 border-b border-penn-border">
        <View>
          <Text className="text-penn-text text-base font-semibold">Your Penn Pal</Text>
          <Text className="text-penn-muted text-xs">Anonymous until graduation</Text>
        </View>
        <View className="flex-row items-center gap-x-5">
          <TouchableOpacity
            onPress={handleSupportOpen}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text className="text-penn-muted text-sm">Support</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setReceiptsVisible(true)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text className="text-penn-muted text-sm">Seen</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => router.push('/(app)/settings')}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text className="text-penn-muted text-sm">Settings</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setMenuVisible(true)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            className="w-8 h-8 items-center justify-center"
          >
            <Text className="text-penn-muted text-xl leading-none">⋯</Text>
          </TouchableOpacity>
        </View>
      </View>

      {connection === 'reconnecting' && (
        <View className="px-5 py-1.5 bg-penn-surface border-b border-penn-border flex-row items-center gap-x-2">
          <ActivityIndicator size="small" color="#6b6880" />
          <Text className="text-penn-muted text-[12px]">Reconnecting…</Text>
        </View>
      )}
      {pairId && <RevealBanner pairId={pairId} onRelaxedChange={setFilterRelaxed} />}

      {/* ── Inactive pair banner ─────────────────────────────────────────── */}
      {isInactive && (
        <View className="mx-4 mt-3 bg-penn-surface border border-penn-border rounded-2xl px-4 py-3 flex-row items-center justify-between">
          <Text className="text-penn-muted text-[13px] flex-1 leading-5">
            No messages in {INACTIVE_DAYS} days. Looking for a fresh start?
          </Text>
          <TouchableOpacity
            className="ml-3 bg-penn-accent rounded-xl px-3 py-2"
            onPress={() => setMenuVisible(true)}
          >
            <Text className="text-white text-[12px] font-semibold">Rematch</Text>
          </TouchableOpacity>
        </View>
      )}

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        {/* ── Message list / states ────────────────────────────────────── */}
        {isLoading ? (
          <View className="flex-1 items-center justify-center gap-y-3">
            <ActivityIndicator color="#7c6af7" />
            <Text className="text-penn-muted text-[13px]">Loading conversation…</Text>
          </View>
        ) : fetchError ? (
          <ErrorState
            title="Could not load messages"
            message={fetchError}
            retryLabel="Reload"
            onRetry={retry}
          />
        ) : messages.length === 0 ? (
          <StarterPrompts seed={pairId ?? 'default'} onSelect={handlePromptSelect} />
        ) : (
          <FlatList
            ref={flatListRef}
            data={messages}
            renderItem={renderMessage}
            keyExtractor={keyExtractor}
            className="flex-1 px-4"
            contentContainerStyle={{ paddingTop: 16, paddingBottom: 8 }}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => {
              if (!initialScrolled.current) {
                initialScrolled.current = true;
                flatListRef.current?.scrollToEnd({ animated: false });
              }
            }}
            onScroll={handleScroll}
            scrollEventThrottle={100}
            maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
            ListHeaderComponent={
              loadingOlder ? (
                <View className="py-2">
                  <ActivityIndicator size="small" color="#6b6880" />
                </View>
              ) : null
            }
          />
        )}

        {partnerTyping && (
          <View className="px-5 pb-2">
            <Text className="text-penn-muted text-[13px] italic">Penn Pal is typing…</Text>
          </View>
        )}

        {/* ── Silence nudge ─────────────────────────────────────────────── */}
        {showSilenceNudge && messages.length > 0 && (
          <StarterPrompts seed={pairId ?? 'default'} onSelect={handlePromptSelect} nudge />
        )}

        <IdentityWarningBanner visible={warningVisible} message={warningText} />

        {editing && (
          <View className="flex-row items-center justify-between px-5 py-2 border-t border-penn-border">
            <Text className="text-penn-muted text-[12px]">Editing message</Text>
            <TouchableOpacity onPress={cancelEdit}>
              <Text className="text-penn-accent text-[12px] font-semibold">Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ── Input bar ────────────────────────────────────────────────── */}
        <View className="flex-row items-end px-4 py-3 border-t border-penn-border gap-x-3">
          <TextInput
            className="flex-1 bg-penn-surface rounded-2xl px-4 py-3 text-penn-text text-[15px] border border-penn-border"
            style={{ maxHeight: 120 }}
            placeholder="Message your Penn Pal…"
            placeholderTextColor="#6b6880"
            value={input}
            onChangeText={handleInputChange}
            multiline
            returnKeyType="default"
            onSubmitEditing={handleSend}
            blurOnSubmit={false}
          />
          <TouchableOpacity
            onPress={handleSend}
            disabled={!input.trim() || sending}
            className={`w-11 h-11 rounded-2xl items-center justify-center ${
              input.trim() && !sending ? 'bg-penn-accent' : 'bg-penn-border'
            }`}
          >
            {sending ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text className="text-white text-base font-bold">↑</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      <ReadReceiptsModal
        visible={receiptsVisible}
        enabled={receiptsEnabled}
        onChange={setReadReceipts}
        onClose={() => setReceiptsVisible(false)}
      />

      {pairId && (
        <ReportMessageModal
          messageId={reportMessageId}
          pairId={pairId}
          onClose={() => setReportMessageId(null)}
        />
      )}

      <SafetyModal visible={safetyVisible} onClose={() => setSafetyVisible(false)} />

      {pairId && (
        <ChatMenuModal
          visible={menuVisible}
          pairId={pairId}
          onClose={() => setMenuVisible(false)}
          onPairDeactivated={handlePairDeactivated}
        />
      )}
    </SafeAreaView>
  );
}
