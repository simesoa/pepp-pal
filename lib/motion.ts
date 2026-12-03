import { Easing } from 'react-native';

/** Sunroom motion: springy and bouncy, but every consumer must honour useReducedMotion(). */
export const dur = { fast: 150, base: 250, slow: 450, loop: 1600 } as const;
export const ease = {
  out: Easing.out(Easing.cubic),
  inOut: Easing.inOut(Easing.quad),
  /** Overshoot for scale-pops (send, press release). */
  pop: Easing.out(Easing.back(1.6)),
} as const;
export const spring = { pop: { friction: 5, tension: 160 }, soft: { friction: 8, tension: 90 } } as const;
