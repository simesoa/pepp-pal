import React, { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { spring } from '@/lib/motion';
import { t } from '@/lib/i18n';

/**
 * The reveal moment: the partner's shared details fade and pop in after the two
 * blobs meet (RevealHero). Reduced motion: shown immediately, no movement.
 * Announced to screen readers as a polite live region.
 */
export function RevealMoment({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { v.setValue(1); return; }
    const a = Animated.sequence([Animated.delay(500), Animated.spring(v, { toValue: 1, useNativeDriver: true, ...spring.pop })]);
    a.start();
    return () => a.stop();
  }, [reduced, v]);
  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      accessibilityLabel={t('graduation.moment.a11y')}
      style={{ opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }}
    >
      {children}
    </Animated.View>
  );
}
