import React, { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';
import { Icon } from '@/components/ui';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { spring } from '@/lib/motion';

export type RevealHeroState = 'locked' | 'open' | 'waiting' | 'revealed';

// 0 = fully overlapped (revealed), 1 = far apart (locked).
const SEPARATION: Record<RevealHeroState, number> = { locked: 1, open: 0.62, waiting: 0.62, revealed: 0 };
const D = 96;

/**
 * The emotional centrepiece of the reveal screen: two anonymous blobs that drift
 * toward each other as the reveal progresses and meet when both have opted in.
 * Decorative only (hidden from the a11y tree; the screen heading carries meaning).
 * Reduced motion: the blobs snap to their final position, no spring, no pulse.
 */
export function RevealHero({ state }: { state: RevealHeroState }) {
  const reduced = useReducedMotion();
  // Revealed mounts apart so the first paint of the moment is the coming-together.
  const sep = useRef(new Animated.Value(state === 'revealed' && !reduced ? 0.62 : SEPARATION[state])).current;
  const pop = useRef(new Animated.Value(state === 'revealed' ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) {
      sep.setValue(SEPARATION[state]);
      pop.setValue(state === 'revealed' ? 1 : 0);
      return;
    }
    const anim = Animated.parallel([
      Animated.spring(sep, { toValue: SEPARATION[state], useNativeDriver: true, ...spring.soft }),
      Animated.sequence([
        Animated.delay(state === 'revealed' ? 350 : 0),
        Animated.spring(pop, { toValue: state === 'revealed' ? 1 : 0, useNativeDriver: true, ...spring.pop }),
      ]),
    ]);
    anim.start();
    return () => anim.stop();
  }, [state, reduced, sep, pop]);

  const shift = D * 0.55;
  const leftX = sep.interpolate({ inputRange: [0, 1], outputRange: [shift * 0.55 - D * 0.45, -shift * 0.15 - D * 0.45] });
  const rightX = sep.interpolate({ inputRange: [0, 1], outputRange: [-shift * 0.55 + D * 0.45, shift * 0.15 + D * 0.45] });
  const hollow = state === 'locked' || state === 'waiting';

  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      className="items-center justify-center self-center"
      style={{ width: D * 2.1, height: D * 1.15 }}
    >
      <Animated.View style={{ position: 'absolute', transform: [{ translateX: leftX }] }}>
        <View
          className="bg-butter border-[2.5px] border-line"
          style={{ width: D, height: D, borderTopLeftRadius: D * 0.6, borderTopRightRadius: D * 0.4, borderBottomRightRadius: D * 0.55, borderBottomLeftRadius: D * 0.45 }}
        />
      </Animated.View>
      <Animated.View style={{ position: 'absolute', transform: [{ translateX: rightX }] }}>
        <View
          className={`border-[2.5px] ${hollow ? 'bg-transparent border-dashed border-field-border' : 'bg-mint border-line'}`}
          style={{ width: D, height: D, borderTopLeftRadius: D * 0.45, borderTopRightRadius: D * 0.55, borderBottomRightRadius: D * 0.4, borderBottomLeftRadius: D * 0.6 }}
        />
      </Animated.View>
      <Animated.View
        style={{
          position: 'absolute',
          opacity: pop,
          transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
        }}
      >
        <View className="bg-accent border-[2.5px] border-line rounded-full items-center justify-center" style={{ width: 44, height: 44 }}>
          <Icon name="sparkle" size={22} color="on-accent" />
        </View>
      </Animated.View>
      {state === 'locked' ? (
        <View className="absolute bottom-0 bg-surface border-[2.5px] border-line rounded-full items-center justify-center" style={{ width: 36, height: 36 }}>
          <Icon name="lock" size={18} />
        </View>
      ) : null}
    </View>
  );
}
