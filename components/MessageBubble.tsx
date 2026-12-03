import React, { useState } from 'react';
import { View, Text, Pressable, Modal, TouchableOpacity } from 'react-native';
import { ChatMessage, EDIT_WINDOW_MS } from '@/types/chat';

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
  const canEdit = isSelf && !!onEdit && isEditable(message);
  const canDelete = isSelf && !!onDelete && !deleted && !pending;
  const canReport = !isSelf && !!onReportMessage && !deleted;
  const hasMenu = canEdit || canDelete || canReport;

  function closeMenu() {
    setMenuOpen(false);
    setConfirmDelete(false);
  }

  return (
    <View
      className={`mb-3 max-w-[78%] ${isSelf ? 'self-end items-end' : 'self-start items-start'}`}
    >
      <Text className="text-xs text-penn-muted mb-1 px-1">
        {isSelf ? 'You' : 'Your Penn Pal'}
      </Text>

      <Pressable
        onLongPress={hasMenu ? () => setMenuOpen(true) : undefined}
        delayLongPress={350}
        accessibilityHint={hasMenu ? 'Long press for message actions' : undefined}
      >
        <View
          className={`rounded-2xl px-4 py-3 ${
            isSelf ? 'bg-penn-accent rounded-br-sm' : 'bg-penn-card rounded-bl-sm'
          } ${pending ? 'opacity-60' : ''}`}
        >
          <Text
            className={`text-penn-text text-[15px] leading-[22px] ${
              deleted ? 'italic opacity-70' : ''
            }`}
          >
            {deleted ? 'Message deleted' : message.content}
          </Text>
        </View>
      </Pressable>

      <View className="flex-row items-center mt-1 px-1 gap-x-2">
        {message.status === 'failed' ? (
          <>
            <Text className="text-[11px] text-red-400 flex-shrink">
              {message.failReason ? `Not sent — ${message.failReason}` : 'Not sent'}
            </Text>
            <TouchableOpacity onPress={() => message.client_id && onRetry?.(message.client_id)}>
              <Text className="text-[11px] text-penn-accent font-semibold">Retry</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => message.client_id && onDiscard?.(message.client_id)}>
              <Text className="text-[11px] text-penn-muted">Delete</Text>
            </TouchableOpacity>
          </>
        ) : message.status === 'queued' ? (
          <Text className="text-[11px] text-penn-muted">Sending…</Text>
        ) : (
          <>
            <Text className="text-[11px] text-penn-muted">{formatTime(message.created_at)}</Text>
            {!deleted && message.edited_at ? (
              <Text className="text-[11px] text-penn-muted">· edited</Text>
            ) : null}
            {isSelf && showSeen ? (
              <Text className="text-[11px] text-penn-muted">· Seen</Text>
            ) : null}
          </>
        )}
      </View>

      {menuOpen && (
        <Modal transparent animationType="fade" visible onRequestClose={closeMenu}>
          <Pressable
            className="flex-1 bg-black/60 items-center justify-center px-8"
            onPress={closeMenu}
          >
            <Pressable className="w-full max-w-[320px] bg-penn-surface border border-penn-border rounded-2xl overflow-hidden">
              {confirmDelete ? (
                <>
                  <Text className="text-penn-text text-[15px] px-5 pt-5 pb-3">
                    Delete this message for both of you?
                  </Text>
                  <TouchableOpacity
                    className="px-5 py-4 border-t border-penn-border"
                    onPress={() => {
                      closeMenu();
                      onDelete?.(message);
                    }}
                  >
                    <Text className="text-red-400 text-[15px] font-semibold">Delete</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  {canEdit && (
                    <TouchableOpacity
                      className="px-5 py-4"
                      onPress={() => {
                        closeMenu();
                        onEdit?.(message);
                      }}
                    >
                      <Text className="text-penn-text text-[15px]">Edit</Text>
                    </TouchableOpacity>
                  )}
                  {canDelete && (
                    <TouchableOpacity
                      className="px-5 py-4 border-t border-penn-border"
                      onPress={() => setConfirmDelete(true)}
                    >
                      <Text className="text-red-400 text-[15px]">Delete</Text>
                    </TouchableOpacity>
                  )}
                  {canReport && (
                    <TouchableOpacity
                      className="px-5 py-4"
                      onPress={() => {
                        closeMenu();
                        onReportMessage?.(message.id);
                      }}
                    >
                      <Text className="text-penn-text text-[15px]">Report message</Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
              <TouchableOpacity className="px-5 py-4 border-t border-penn-border" onPress={closeMenu}>
                <Text className="text-penn-muted text-[15px]">Cancel</Text>
              </TouchableOpacity>
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </View>
  );
}

export const MessageBubble = React.memo(MessageBubbleBase);
