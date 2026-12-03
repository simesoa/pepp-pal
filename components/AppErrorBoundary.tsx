import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { captureError } from '@/lib/monitoring';

interface State {
  hasError: boolean;
}

/** Top-level error boundary: reports the crash and offers a retry. */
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
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: '#0e0e12',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
        }}
      >
        <Text style={{ color: '#e8e6f0', fontSize: 20, fontWeight: '700', marginBottom: 8 }}>
          Something went wrong
        </Text>
        <Text style={{ color: '#6b6880', fontSize: 15, textAlign: 'center', marginBottom: 24 }}>
          Sorry about that. Your messages are safe. Please try again.
        </Text>
        <TouchableOpacity
          onPress={this.reset}
          style={{ backgroundColor: '#7c6af7', borderRadius: 12, paddingHorizontal: 24, paddingVertical: 12 }}
        >
          <Text style={{ color: '#fff', fontWeight: '600' }}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }
}
