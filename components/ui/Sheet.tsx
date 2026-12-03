import React, { useEffect } from 'react';
import { Modal, Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from './Text';
import { Icon } from './Icon';
import { t } from '@/lib/i18n';

export interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  /** Calm styling for safety / crisis content: flat, no hard shadow. */
  calm?: boolean;
  /** Disable scrim-tap / Escape dismissal (e.g. mid-submit). */
  dismissable?: boolean;
  testID?: string;
}

/**
 * Bottom sheet on phones, centred dialog on wide web (>= 768). Scrim tap, Android
 * back and Escape (web) dismiss. Scrollable body, safe-area aware.
 */
export function Sheet({ visible, onClose, title, children, dismissable = true, testID }: SheetProps) {
  const { width } = useWindowDimensions();
  const centered = Platform.OS === 'web' && width >= 768;

  useEffect(() => {
    if (!(visible && Platform.OS === 'web' && dismissable)) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, dismissable, onClose]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType={centered ? 'fade' : 'slide'}
      onRequestClose={dismissable ? onClose : undefined}
      statusBarTranslucent
    >
      <View className={`flex-1 ${centered ? 'items-center justify-center' : 'justify-end'}`} testID={testID}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('ui.sheet.close')}
          onPress={dismissable ? onClose : undefined}
          className="absolute inset-0 bg-overlay/60"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        />
        <SafeAreaView edges={['bottom']} style={centered ? { width: 480, maxWidth: '92%' } : undefined}>
          <View
            accessibilityViewIsModal
            className={`bg-surface border-[2.5px] border-line ${centered ? 'rounded-sheet' : 'rounded-t-sheet border-b-0'} px-5 pt-3 pb-5 max-h-[85%]`}
          >
            {!centered ? <View className="self-center w-12 h-1.5 rounded-full bg-border mb-3" /> : null}
            <View className="flex-row items-center mb-3">
              <View className="flex-1">{title ? <Text variant="title">{title}</Text> : null}</View>
              {dismissable ? (
                <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} className="min-w-touch min-h-touch items-center justify-center -mr-2">
                  <Icon name="close" />
                </Pressable>
              ) : null}
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>{children}</ScrollView>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
