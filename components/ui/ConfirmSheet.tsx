import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { View } from 'react-native';
import { Sheet } from './Sheet';
import { Text } from './Text';
import { Button } from './Button';
import { t } from '@/lib/i18n';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}
type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;
const ConfirmContext = createContext<ConfirmFn | null>(null);

/** Themed replacement for Alert.alert: `if (await confirm({ title, destructive: true })) …` */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((o) => new Promise<boolean>((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setOpts(o);
  }), []);

  const finish = (v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpts(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Sheet visible={!!opts} onClose={() => finish(false)} title={opts?.title}>
        {opts?.message ? <Text variant="body" tone="secondary" className="mb-5">{opts.message}</Text> : null}
        <View style={{ gap: 12 }}>
          <Button
            label={opts?.confirmLabel ?? t('common.confirm')}
            variant={opts?.destructive ? 'danger' : 'primary'}
            onPress={() => finish(true)}
          />
          <Button label={opts?.cancelLabel ?? t('common.cancel')} variant="secondary" onPress={() => finish(false)} />
        </View>
      </Sheet>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const fn = useContext(ConfirmContext);
  if (!fn) throw new Error('useConfirm must be used inside <ConfirmProvider>');
  return fn;
}
