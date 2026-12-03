import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ChatMessage, EDIT_WINDOW_MS } from '@/types/chat';
import { Button, Sheet, Text, MessageBubble as Bubble } from '@/components/ui';
import type { BubbleStatus } from '@/components/ui';
import { t } from '@/lib/i18n';

interface MessageBubbleProps {
  message: ChatMessage;
  isSelf: boolean;
  /** Show "Seen" under this (own) message. */
  showSeen?: boolean;
  onEdit?: (message: ChatMessage) => void;
  onDelete?: (message: ChatMessage) => void;
  /** Wired by the chat screen / moderation flow. Receives the message id. */
  onReportMessage?: (messageId: string) => void;
  onRetry?: (clientId: string) => void;
  onDiscard?: (clientId: string) => void;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function isEditable(message: ChatMessage, now: number = Date.now()): boolean {
  return (
    !message.status &&
    !message.deleted_at &&
    now - new Date(message.created_at).getTime() <= EDIT_WINDOW_MS
  );
}

function MessageBubbleBase({
  message,
  isSelf,
  showSeen,
  onEdit,
  onDelete,
  onReportMessage,
  onRetry,
  onDiscard,
}: MessageBubbleProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const deleted = !!message.deleted_at;
  const pending = !!message.status;
  const failed = message.status === 'failed';
  const canEdit = isSelf && !!onEdit && isEditable(message);
  const canDelete = isSelf && !!onDelete && !deleted && !pending;
  const canReport = !isSelf && !!onReportMessage && !deleted;
  const hasMenu = canEdit || canDelete || canReport;

  const status: BubbleStatus = deleted
    ? 'deleted'
    : failed
      ? 'failed'
      : message.status === 'queued'
        ? 'pending'
        : 'sent';

  function closeMenu() {
    setMenuOpen(false);
    setConfirmDelete(false);
  }

  const who = isSelf ? t('chat.message.you') : t('chat.message.them');
  const time = formatTime(message.created_at);
  const spoken = deleted
    ? `${who}: ${t('chat.message.deleted')}`
    : `${who}: ${message.content}${message.edited_at ? `, ${t('chat.message.edited')}` : ''}, ${time}${
        isSelf && showSeen ? `, ${t('chat.message.seen')}` : ''
      }`;

  const actions = [
    canEdit ? { name: 'edit', label: t('chat.message.menu.edit') } : null,
    canDelete ? { name: 'delete', label: t('chat.message.menu.delete') } : null,
    canReport ? { name: 'report', label: t('chat.message.menu.report') } : null,
  ].filter((a): a is { name: string; label: string } => !!a);

  const bubble = (
    <Bubble
      text={message.content}
      isSelf={isSelf}
      status={status}
      time={time}
      edited={!deleted && !!message.edited_at}
      onRetry={() => message.client_id && onRetry?.(message.client_id)}
      onLongPress={hasMenu ? () => setMenuOpen(true) : undefined}
    />
  );

  return (
    <View className={isSelf ? 'items-end' : 'items-start'}>
      {hasMenu && !failed ? (
        // One focusable node for screen readers, with the long-press menu exposed as custom actions.
        <View
          accessible
          accessibilityLabel={spoken}
          accessibilityHint={t('chat.message.actionsHint')}
          accessibilityActions={actions}
          onAccessibilityAction={(e) => {
            const n = e.nativeEvent.actionName;
            if (n === 'edit') onEdit?.(message);
            else if (n === 'delete') {
              setMenuOpen(true);
              setConfirmDelete(true);
            }
            else if (n === 'report') onReportMessage?.(message.id);
          }}
          className={isSelf ? 'self-end' : 'self-start'}
        >
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            {bubble}
          </View>
        </View>
      ) : (
        bubble
      )}

      {failed ? (
        <View className="flex-row items-center -mt-1 mb-3 px-1">
          {message.failReason ? (
            <Text variant="caption" tone="danger" className="flex-shrink mr-2">
              {t('chat.message.notSentReason', { reason: message.failReason })}
            </Text>
          ) : null}
          <Pressable
            onPress={() => message.client_id && onDiscard?.(message.client_id)}
            accessibilityRole="button"
            accessibilityLabel={t('chat.message.discardA11y')}
            className="min-h-touch min-w-touch items-center justify-center px-2"
          >
            <Text variant="footnote" tone="secondary">{t('chat.message.discard')}</Text>
          </Pressable>
        </View>
      ) : null}

      {isSelf && showSeen && !pending && !deleted ? (
        <Text variant="caption" tone="secondary" className="-mt-2 mb-3 px-1">
          {t('chat.message.seen')}
        </Text>
      ) : null}

      <Sheet visible={menuOpen} onClose={closeMenu} title={t('chat.message.menu.title')}>
        {confirmDelete ? (
          <View style={{ gap: 12 }}>
            <Text variant="body">{t('chat.message.menu.confirmDelete')}</Text>
            <Button
              label={t('chat.message.menu.delete')}
              variant="danger"
              onPress={() => {
                closeMenu();
                onDelete?.(message);
              }}
            />
            <Button label={t('chat.message.menu.cancel')} variant="secondary" onPress={closeMenu} />
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {canEdit ? (
              <Button
                label={t('chat.message.menu.edit')}
                variant="secondary"
                onPress={() => {
                  closeMenu();
                  onEdit?.(message);
                }}
              />
            ) : null}
            {canDelete ? (
              <Button
                label={t('chat.message.menu.delete')}
                variant="danger"
                onPress={() => setConfirmDelete(true)}
              />
            ) : null}
            {canReport ? (
              <Button
                label={t('chat.message.menu.report')}
                variant="secondary"
                onPress={() => {
                  closeMenu();
                  onReportMessage?.(message.id);
                }}
              />
            ) : null}
            <Button label={t('chat.message.menu.cancel')} variant="ghost" onPress={closeMenu} />
          </View>
        )}
      </Sheet>
    </View>
  );
}

export const MessageBubble = React.memo(MessageBubbleBase);
