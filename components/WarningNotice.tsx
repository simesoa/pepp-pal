/**
 * Shows an admin warning once, as a dismissible notice. Mounted in
 * app/(app)/_layout.tsx. Dismissing acknowledges it server-side.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  acknowledgeWarning,
  getPendingWarnings,
  PendingWarning,
} from '@/lib/moderation';
import { Button, Sheet, Text } from '@/components/ui';
import { t } from '@/lib/i18n';

export function WarningNotice() {
  const [queue, setQueue] = useState<PendingWarning[]>([]);

  useEffect(() => {
    let cancelled = false;
    getPendingWarnings().then((w) => { if (!cancelled) setQueue(w); });
    return () => { cancelled = true; };
  }, []);

  const dismiss = useCallback(() => {
    const [current, ...rest] = queue;
    if (!current) return;
    setQueue(rest);
    acknowledgeWarning(current.id);
  }, [queue]);

  const current = queue[0];

  return (
    <Sheet visible={!!current} onClose={dismiss} title={t('chat.warning.title')} calm>
      <View accessibilityLiveRegion="polite">
        <Text variant="body" className="mb-4">{current?.message}</Text>
        <Text variant="footnote" tone="secondary" className="mb-5">{t('chat.warning.footer')}</Text>
      </View>
      <Button label={t('chat.warning.ack')} accessibilityHint={t('chat.warning.ackHint')} onPress={dismiss} />
    </Sheet>
  );
}
