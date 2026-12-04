import React from 'react';
import { Appearance, Pressable, Text, View } from 'react-native';
import { captureError } from '@/lib/monitoring';
import { t } from '@/lib/i18n';
import { palettes } from '@/lib/theme/theme';

interface State {
  hasError: boolean;
}

/**
 * Top-level error boundary: reports the crash and offers a retry.
 *
 * It wraps ThemeProvider, so it cannot use useTheme() or NativeWind variables; it
 * reads the OS scheme directly and styles from the shared token palettes (no hex).
 */
export default class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    captureError(error, 'react.boundary', {
      componentStack: (info.componentStack ?? '').slice(0, 1000),
    });
  }

  private reset = () => this.setState({ hasError: false });

  render() {
    if (!this.state.hasError) return this.props.children;
    const c = palettes[Appearance.getColorScheme() === 'light' ? 'light' : 'dark'];
    return (
      <View style={{ flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={2}
          style={{ color: c.text, fontSize: 22, fontWeight: '800', marginBottom: 8, textAlign: 'center' }}
        >
          {t('appError.title')}
        </Text>
        <Text maxFontSizeMultiplier={2} style={{ color: c['text-2'], fontSize: 16, textAlign: 'center', marginBottom: 24 }}>
          {t('appError.body')}
        </Text>
        <Pressable
          onPress={this.reset}
          accessibilityRole="button"
          accessibilityLabel={t('appError.retry')}
          style={{
            backgroundColor: c.accent, borderColor: c.line, borderWidth: 2.5, borderRadius: 20,
            minHeight: 44, paddingHorizontal: 24, paddingVertical: 12, justifyContent: 'center',
          }}
        >
          <Text maxFontSizeMultiplier={2} style={{ color: c['on-accent'], fontWeight: '800', fontSize: 16 }}>{t('appError.retry')}</Text>
        </Pressable>
      </View>
    );
  }
}
