import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Text';
import { Icon } from './Icon';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { t } from '@/lib/i18n';

export type ToastTone = 'info' | 'success' | 'danger';
export interface ToastOptions { message: string; tone?: ToastTone; durationMs?: number; actionLabel?: string; onAction?: () => void }
interface ToastItem extends ToastOptions { id: number }
type ShowFn = (o: ToastOptions | string) => void;

const ToastContext = createContext<ShowFn | null>(null);
const bg = { info: 'bg-accent-soft', success: 'bg-success-soft', danger: 'bg-danger-soft' } as const;

/** Queue of transient messages. Announced politely; toasts with an action stay until dismissed. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [queue, setQueue] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const show = useCallback<ShowFn>((o) => {
    const opts = typeof o === 'string' ? { message: o } : o;
    setQueue((q) => [...q, { ...opts, id: nextId.current++ }]);
  }, []);
  const current = queue[0];
  const dismiss = useCallback(() => setQueue((q) => q.slice(1)), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {current ? <ToastView key={current.id} item={current} onDone={dismiss} /> : null}
    </ToastContext.Provider>
  );
}

function ToastView({ item, onDone }: { item: ToastItem; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const a = useRef(new Animated.Value(0)).current;
  const tone = item.tone ?? 'info';

  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: reduced ? 0 : 220, useNativeDriver: true }).start();
    AccessibilityInfo.announceForAccessibility?.(item.message);
    // Toasts carrying an action must not auto-dismiss.
    if (item.actionLabel) return;
    const id = setTimeout(onDone, item.durationMs ?? 4000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Animated.View
      pointerEvents="box-none"
      accessibilityLiveRegion="polite"
      style={{
        position: 'absolute', left: 16, right: 16, bottom: insets.bottom + 16, opacity: a,
        transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [reduced ? 0 : 16, 0] }) }],
        maxWidth: 480, alignSelf: 'center', width: '100%',
      }}
    >
      <View className={`${bg[tone]} border-[2.5px] border-line rounded-[20px] flex-row items-center pl-4 pr-1 min-h-[52px]`}>
        <View className="flex-1 py-3"><Text variant="footnote" tone="inherit" className="text-primary">{item.message}</Text></View>
        {item.actionLabel ? (
          <Pressable onPress={() => { item.onAction?.(); onDone(); }} accessibilityRole="button" accessibilityLabel={item.actionLabel} className="min-h-touch px-3 justify-center">
            <Text variant="footnote" tone="accent" className="underline">{item.actionLabel}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={onDone} accessibilityRole="button" accessibilityLabel={t('ui.toast.dismiss')} className="min-w-touch min-h-touch items-center justify-center">
          <Icon name="close" size={18} />
        </Pressable>
      </View>
    </Animated.View>
  );
}

export function useToast(): ShowFn {
  const fn = useContext(ToastContext);
  if (!fn) throw new Error('useToast must be used inside <ToastProvider>');
  return fn;
}
