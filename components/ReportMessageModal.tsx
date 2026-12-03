import React, { useState } from 'react';
import { Modal, View, Text, TouchableOpacity, Pressable, ActivityIndicator } from 'react-native';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/analytics';

const REASONS = [
  'Harassment or bullying',
  'Inappropriate or sexual content',
  'Threats or violent language',
  'Spam',
  'Other',
];

interface Props {
  /** Message being reported; null = hidden. */
  messageId: string | null;
  pairId: string;
  onClose: () => void;
}

/**
 * Default per-message report flow. Submits through the existing
 * `report_conversation` RPC, tagging the reason with the message id
 * (`[msg:<uuid>] <reason>`). The moderation worker may replace this by
 * passing a different `onReportMessage` to MessageBubble in chat.tsx.
 */
export function ReportMessageModal({ messageId, pairId, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<'done' | 'error' | null>(null);

  function close() {
    setResult(null);
    onClose();
  }

  async function submit(reason: string) {
    if (!messageId) return;
    setLoading(true);
    const { error } = await supabase.rpc('report_conversation', {
      p_pair_id: pairId,
      p_reason: `[msg:${messageId}] ${reason}`,
    });
    setLoading(false);
    if (error) {
      setResult('error');
    } else {
      track('report_submitted');
      setResult('done');
    }
  }

  return (
    <Modal transparent animationType="fade" visible={!!messageId} onRequestClose={close}>
      <Pressable className="flex-1 bg-black/60 items-center justify-center px-8" onPress={close}>
        <Pressable className="w-full max-w-[340px] bg-penn-surface border border-penn-border rounded-2xl overflow-hidden">
          {result === 'done' ? (
            <Text className="text-penn-text text-[15px] p-5">
              Thank you. Our team will review this message within 24 hours.
            </Text>
          ) : (
            <>
              <Text className="text-penn-text text-[15px] font-semibold px-5 pt-5 pb-2">
                Report this message
              </Text>
              {result === 'error' && (
                <Text className="text-red-400 text-[13px] px-5 pb-2">
                  Could not submit right now. Please try again.
                </Text>
              )}
              {loading ? (
                <View className="py-6">
                  <ActivityIndicator color="#7c6af7" />
                </View>
              ) : (
                REASONS.map((r) => (
                  <TouchableOpacity
                    key={r}
                    className="px-5 py-3 border-t border-penn-border"
                    onPress={() => submit(r)}
                  >
                    <Text className="text-penn-text text-[14px]">{r}</Text>
                  </TouchableOpacity>
                ))
              )}
            </>
          )}
          <TouchableOpacity className="px-5 py-4 border-t border-penn-border" onPress={close}>
            <Text className="text-penn-muted text-[15px]">{result === 'done' ? 'Close' : 'Cancel'}</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
