import React, { useEffect } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useRevealStatus } from '@/hooks/useRevealStatus';

interface RevealBannerProps {
  pairId: string;
  /** Reports whether the identity filter is relaxed for this pair. */
  onRelaxedChange?: (relaxed: boolean) => void;
}

/** Shown in chat once the graduation reveal is available for the pair. */
export function RevealBanner({ pairId, onRelaxedChange }: RevealBannerProps) {
  const router = useRouter();
  const { status } = useRevealStatus(pairId);
  const relaxed = status?.filter_relaxed ?? false;

  useEffect(() => {
    onRelaxedChange?.(relaxed);
  }, [relaxed, onRelaxedChange]);

  if (!status || !status.available) return null;
  if (status.revealed && status.confirmed) return null;

  let text = 'Graduation reveal is open. Want to know who your Penn Pal is?';
  let cta = 'Learn more';
  if (status.revealed) {
    text = "You've both opted in. Your Penn Pal's details are ready.";
    cta = 'View';
  } else if (status.my_opted_in) {
    text = "You've opted in. Waiting for your Penn Pal.";
    cta = 'Review';
  }

  return (
    <View className="mx-4 mt-3 bg-penn-accent/10 border border-penn-accent rounded-2xl px-4 py-3 flex-row items-center justify-between">
      <Text className="text-penn-text text-[13px] flex-1 leading-5">{text}</Text>
      <TouchableOpacity
        className="ml-3 bg-penn-accent rounded-xl px-3 py-2"
        onPress={() => router.push({ pathname: '/(app)/reveal', params: { pairId } })}
      >
        <Text className="text-white text-[12px] font-semibold">{cta}</Text>
      </TouchableOpacity>
    </View>
  );
}
