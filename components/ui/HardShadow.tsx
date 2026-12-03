import React from 'react';
import { View, ViewProps } from 'react-native';

/**
 * Sunroom's signature hard offset shadow, done with a backing layer so it looks
 * identical on iOS, Android and web (RN `shadow*` cannot do a hard shadow on Android).
 * `pressed` collapses the shadow and nudges the content, like a physical button.
 */
export function HardShadow({
  children, radius = 22, offset = 3, pressed = false, flat = false, className = '', style, ...rest
}: ViewProps & { radius?: number; offset?: number; pressed?: boolean; flat?: boolean; className?: string }) {
  if (flat) return <View style={style} {...rest}>{children}</View>;
  return (
    <View style={[{ paddingRight: offset, paddingBottom: offset }, style]} {...rest}>
      <View
        pointerEvents="none"
        className="bg-line"
        style={{ position: 'absolute', left: offset, top: offset, right: 0, bottom: 0, borderRadius: radius, opacity: pressed ? 0 : 1 }}
      />
      <View style={{ transform: [{ translateX: pressed ? offset : 0 }, { translateY: pressed ? offset : 0 }] }} className={className}>
        {children}
      </View>
    </View>
  );
}
