import React, { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';
import { Banner } from '@/components/ui';
import { useReducedMotion } from '@/hooks/useReducedMotion';

interface IdentityWarningBannerProps {
  visible: boolean;
  message: string;
}

/** Transient inline error above the composer. Announced assertively (Banner tone="danger" is an alert). */
export function IdentityWarningBanner({ visible, message }: IdentityWarningBannerProps) {
  const reduced = useReducedMotion();
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(-10)).current;

  useEffect(() => {
    const to = visible ? 1 : 0;
    const dur = reduced ? 0 : visible ? 200 : 150;
    Animated.parallel([
      Animated.timing(opacity, { toValue: to, duration: dur, useNativeDriver: true }),
      Animated.timing(translateY, { toValue: visible ? 0 : -10, duration: dur, useNativeDriver: true }),
    ]).start();
  }, [visible, reduced, opacity, translateY]);

  if (!visible) return null;

  return (
    <View className="mx-4 mb-2">
      <Animated.View style={{ opacity, transform: [{ translateY }] }}>
        <Banner tone="danger" message={message} />
      </Animated.View>
    </View>
  );
}
