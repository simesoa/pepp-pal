import React from 'react';
import { Modal, View, Text, Switch, TouchableOpacity, Pressable } from 'react-native';

interface Props {
  visible: boolean;
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  onClose: () => void;
}

/** Opt-in "Seen" indicator. Receipts only appear when BOTH users enable them. */
export function ReadReceiptsModal({ visible, enabled, onChange, onClose }: Props) {
  return (
    <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose}>
      <Pressable className="flex-1 bg-black/60 items-center justify-center px-8" onPress={onClose}>
        <Pressable className="w-full max-w-[340px] bg-penn-surface border border-penn-border rounded-2xl p-5">
          <View className="flex-row items-center justify-between">
            <Text className="text-penn-text text-[15px] font-semibold flex-1 pr-3">
              Read receipts
            </Text>
            <Switch value={enabled} onValueChange={onChange} />
          </View>
          <Text className="text-penn-muted text-[13px] leading-5 mt-3">
            Off by default. When on, your Penn Pal can see when you've read their messages, and you
            can see when they've read yours — but only if they turn it on too.
          </Text>
          <TouchableOpacity className="mt-4" onPress={onClose}>
            <Text className="text-penn-accent text-[15px] font-semibold">Done</Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
