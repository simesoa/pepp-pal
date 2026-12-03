/**
 * Shows an admin warning once, as a dismissible notice. Mounted in
 * app/(app)/_layout.tsx. Dismissing acknowledges it server-side.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity } from 'react-native';
import {
  acknowledgeWarning,
  getPendingWarnings,
  PendingWarning,
} from '@/lib/moderation';

export function WarningNotice() {
  const [queue, setQueue] = useState<PendingWarning[]>([]);

  useEffect(() => {
    let cancelled = false;
    getPendingWarnings().then((w) => { if (!cancelled) setQueue(w); });
    return () => { cancelled = true; };
  }, []);

  const dismiss = useCallback(() => {
    const [current, ...rest] = queue;
    if (!current) return;
    setQueue(rest);
    acknowledgeWarning(current.id);
  }, [queue]);

  const current = queue[0];

  return (
    <Modal visible={!!current} transparent animationType="fade" onRequestClose={dismiss}>
      <View className="flex-1 bg-black/70 items-center justify-center px-6">
        <View className="bg-penn-surface rounded-2xl p-6 w-full max-w-md">
          <Text className="text-penn-text text-lg font-semibold mb-2">
            A note from the Penn Pal team
          </Text>
          <Text className="text-penn-muted text-[15px] leading-6 mb-5">{current?.message}</Text>
          <Text className="text-penn-muted text-xs mb-5">
            Please keep conversations respectful and follow the community guidelines.
          </Text>
          <TouchableOpacity className="bg-penn-accent rounded-xl py-3 items-center" onPress={dismiss}>
            <Text className="text-white font-semibold text-base">I understand</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
