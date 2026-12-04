import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  TextInput,
  Pressable,
  FlatList,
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
import { PartnerHeader } from '@/components/PartnerHeader';
import { PausePartnerBanner } from '@/components/PausePartnerBanner';
import { GraduationBanner } from '@/components/GraduationBanner';
import { CheckinCard } from '@/components/CheckinCard';
import { StarterPrompts } from '@/components/StarterPrompts';
import { ErrorState } from '@/components/ErrorState';
import { filterMessage, FilterResult } from '@/lib/identityFilter';
import { matchesCrisisLanguage } from '@/lib/crisisDetect';
import { nudgeForMessage, SafetyCategory } from '@/lib/contentSafety';
import { SenderNudge } from '@/components/SenderNudge';
import { SILENCE_NUDGE_MINUTES } from '@/lib/starterPrompts';
import { track } from '@/lib/analytics';
import { ChatMessage } from '@/types/chat';
import { Banner, Icon, Screen, Skeleton, Text } from '@/components/ui';
import { TypingIndicator } from '@/components/ui/MessageBubble';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';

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
  const { pair, card } = usePairInfo(pairId ?? null);
  const { colors } = useTheme();

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [safetyVisible, setSafetyVisible] = useState(false);
  const [crisisCardVisible, setCrisisCardVisible] = useState(false);
  const [nudgeCategory, setNudgeCategory] = useState<SafetyCategory | null>(null);
  const nudgeAcked = useRef<string | null>(null); // text the sender chose to "Send anyway"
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

  const [inactiveGrace, setInactiveGrace] = useState(false); // partner paused / just back (migration 020)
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
      showWarning(filterResult.reason ?? t('chat.identityBlocked'));
      return;
    }

    // Gentle pre-send nudge (sender-only, optional; severe content is handled by the server).
    if (nudgeAcked.current !== content) {
      const nudge = nudgeForMessage(content);
      if (nudge) { setNudgeCategory(nudge.category); return; }
    }
    nudgeAcked.current = null;
    setNudgeCategory(null);

    // Gently offer support to the SENDER only. Never blocks the send, is never
    // shown to the partner and nothing is logged/tracked client-side.
    if (matchesCrisisLanguage(content)) setCrisisCardVisible(true);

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
    setNudgeCategory(null);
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

  const canSend = !!input.trim() && !sending;

  return (
    <Screen padded={false} testID="chat-screen">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <View className="flex-row items-center pl-4 pr-2 py-2 border-b-2 border-line bg-surface">
        <PartnerHeader pairId={pairId ?? null} card={card} />
        <Pressable
          onPress={handleSupportOpen}
          accessibilityRole="button"
          accessibilityLabel={t('chat.header.support')}
          accessibilityHint={t('chat.header.supportHint')}
          className="min-h-touch min-w-touch items-center justify-center px-1"
        >
          <Icon name="shield" />
          <Text variant="caption" tone="secondary" maxFontSizeMultiplier={1.3}>{t('chat.header.support')}</Text>
        </Pressable>
        <Pressable
          onPress={() => setReceiptsVisible(true)}
          accessibilityRole="button"
          accessibilityLabel={t('chat.header.seen')}
          accessibilityHint={t('chat.header.seenHint')}
          className="min-h-touch min-w-touch items-center justify-center"
        >
          <Icon name="eye" />
        </Pressable>
        <Pressable
          onPress={() => router.push('/(app)/settings')}
          accessibilityRole="button"
          accessibilityLabel={t('chat.header.settings')}
          className="min-h-touch min-w-touch items-center justify-center"
        >
          <Icon name="user" />
        </Pressable>
        <Pressable
          onPress={() => setMenuVisible(true)}
          accessibilityRole="button"
          accessibilityLabel={t('chat.header.more')}
          accessibilityHint={t('chat.header.moreHint')}
          className="min-h-touch min-w-touch items-center justify-center"
        >
          <Icon name="more" />
        </Pressable>
      </View>

      {connection === 'reconnecting' && (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          className="px-5 py-2 bg-warning-soft border-b-2 border-line flex-row items-center"
          style={{ gap: 8 }}
        >
          <ActivityIndicator size="small" color={colors.ink} />
          <Text variant="caption" tone="inherit" className="text-ink">{t('chat.reconnecting')}</Text>
        </View>
      )}
      {/* Banner order = priority: partner state first, then the graduation moment (reveal OR countdown),
          then the inactive-pair prompt; the optional research check-in card is always last. */}
      <PausePartnerBanner pairId={pairId} onInactiveGraceChange={setInactiveGrace} />
      {pairId && <RevealBanner pairId={pairId} onRelaxedChange={setFilterRelaxed} />}
      {pairId && <GraduationBanner pairId={pairId} />}

      {/* ── Inactive pair banner ─────────────────────────────────────────── */}
      {isInactive && !inactiveGrace && (
        <View className="mx-4 mt-3">
          <Banner
            tone="info"
            message={t('chat.inactive.text', { days: INACTIVE_DAYS })}
            actionLabel={t('chat.inactive.rematch')}
            onAction={() => setMenuVisible(true)}
          />
        </View>
      )}
      <CheckinCard />

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        {/* ── Message list / states ────────────────────────────────────── */}
        {isLoading ? (
          <View
            className="flex-1 px-4 pt-4 justify-end"
            style={{ gap: 12 }}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('chat.loading')}
          >
            <View className="self-start w-[60%]"><Skeleton variant="block" height={52} /></View>
            <View className="self-end w-[45%]"><Skeleton variant="block" height={44} /></View>
            <View className="self-start w-[70%]"><Skeleton variant="block" height={64} /></View>
            <View className="self-end w-[55%]"><Skeleton variant="block" height={44} /></View>
            <Text variant="caption" tone="secondary" className="text-center pb-3">{t('chat.loading')}</Text>
          </View>
        ) : fetchError ? (
          <ErrorState
            title={t('chat.error.title')}
            message={fetchError}
            retryLabel={t('chat.error.reload')}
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
                <View
                  className="py-2 items-center"
                  accessible
                  accessibilityLabel={t('chat.loadingOlder')}
                  accessibilityLiveRegion="polite"
                >
                  <ActivityIndicator size="small" color={colors['text-2']} />
                </View>
              ) : undefined
            }
          />
        )}

        {partnerTyping && (
          <View className="px-5">
            <TypingIndicator />
          </View>
        )}

        {/* ── Silence nudge ─────────────────────────────────────────────── */}
        {showSilenceNudge && messages.length > 0 && (
          <StarterPrompts seed={pairId ?? 'default'} onSelect={handlePromptSelect} nudge />
        )}

        <IdentityWarningBanner visible={warningVisible} message={warningText} />

        {crisisCardVisible && (
          <View className="mx-4 mb-2">
            <Banner
              tone="info"
              title={t('safety.crisis.title')}
              message={t('safety.crisis.body')}
              actionLabel={t('safety.crisis.action')}
              onAction={() => setSafetyVisible(true)}
              onDismiss={() => setCrisisCardVisible(false)}
              testID="crisis-support-card"
            />
          </View>
        )}

        {nudgeCategory && (
          <SenderNudge
            category={nudgeCategory}
            onEdit={() => setNudgeCategory(null)}
            onSendAnyway={() => { nudgeAcked.current = input.trim(); setNudgeCategory(null); handleSend(); }}
          />
        )}

        {editing && (
          <View className="flex-row items-center justify-between pl-5 pr-2 border-t-2 border-line bg-accent-soft">
            <Text variant="footnote" tone="inherit" className="text-ink">{t('chat.editing.label')}</Text>
            <Pressable
              onPress={cancelEdit}
              accessibilityRole="button"
              accessibilityLabel={t('chat.editing.cancel')}
              accessibilityHint={t('chat.editing.cancelHint')}
              className="min-h-touch min-w-touch items-center justify-center px-3"
            >
              <Text variant="footnote" tone="inherit" className="text-ink underline">{t('chat.editing.cancel')}</Text>
            </Pressable>
          </View>
        )}

        {/* ── Input bar ────────────────────────────────────────────────── */}
        <View className="flex-row items-end px-4 py-3 border-t-2 border-line bg-surface" style={{ gap: 12 }}>
          <TextInput
            className="flex-1 bg-bg rounded-field px-4 py-3 text-primary font-body-bold text-body border-[2.5px] border-field-border min-h-[48px]"
            style={{ maxHeight: 120 }}
            placeholder={t('chat.input.placeholder')}
            placeholderTextColor={colors['text-2']}
            selectionColor={colors.accent}
            accessibilityLabel={t('chat.input.label')}
            maxFontSizeMultiplier={2}
            value={input}
            onChangeText={handleInputChange}
            multiline
            returnKeyType="default"
            onSubmitEditing={handleSend}
            blurOnSubmit={false}
          />
          <Pressable
            onPress={handleSend}
            disabled={!canSend}
            accessibilityRole="button"
            accessibilityLabel={editing ? t('chat.input.sendEdit') : t('chat.input.send')}
            accessibilityState={{ disabled: !canSend, busy: sending }}
            className={`w-12 h-12 rounded-2xl border-[2.5px] border-line items-center justify-center ${
              canSend ? 'bg-accent' : 'bg-surface-2'
            }`}
            style={{ opacity: canSend ? 1 : 0.6 }}
          >
            {sending ? (
              <ActivityIndicator size="small" color={colors['on-accent']} />
            ) : (
              <Icon name={editing ? 'check' : 'send'} color={canSend ? 'on-accent' : 'text-2'} />
            )}
          </Pressable>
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
    </Screen>
  );
}
