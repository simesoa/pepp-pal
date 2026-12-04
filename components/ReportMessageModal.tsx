import React, { useState } from 'react';
import { View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/analytics';
import { Sheet, Text, Button, Banner } from '@/components/ui';
import { t } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';

// `value` is the English string sent to the backend (unchanged); `key` is the display label.
const REASONS: { value: string; key: TranslationKey }[] = [
  { value: 'Harassment or bullying', key: 'safety.reasons.harassment' },
  { value: 'Inappropriate or sexual content', key: 'safety.reasons.sexual' },
  { value: 'Threats or violent language', key: 'safety.reasons.threats' },
  { value: 'Spam', key: 'safety.reasons.spam' },
  { value: 'Other', key: 'safety.reasons.other' },
];

interface Props {
  /** Message being reported; null = hidden. */
  messageId: string | null;
  pairId: string;
  onClose: () => void;
}

/**
 * Default per-message report flow. Submits through the existing
 * `report_conversation` RPC, tagging the reason with the message id
 * (`[msg:<uuid>] <reason>`). The moderation worker may replace this by
 * passing a different `onReportMessage` to MessageBubble in chat.tsx.
 */
export function ReportMessageModal({ messageId, pairId, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<'done' | 'error' | null>(null);

  function close() {
    setResult(null);
    onClose();
  }

  async function submit(reason: string) {
    if (!messageId) return;
    setLoading(true);
    const { error } = await supabase.rpc('report_conversation', {
      p_pair_id: pairId,
      p_reason: `[msg:${messageId}] ${reason}`,
    });
    setLoading(false);
    if (error) {
      setResult('error');
    } else {
      track('report_submitted');
      setResult('done');
    }
  }

  return (
    <Sheet visible={!!messageId} onClose={close} title={t('safety.reportMessage.title')} dismissable={!loading} testID="report-message-modal">
      {result === 'done' ? (
        <View accessibilityLiveRegion="polite">
          <Text variant="body" className="mb-5">{t('safety.reportMessage.thanks')}</Text>
          <Button label={t('common.close')} variant="secondary" onPress={close} />
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {result === 'error' ? <Banner tone="danger" message={t('safety.reportMessage.error')} /> : null}
          {loading ? (
            <Button label={t('safety.reportMessage.submitting')} loading disabled variant="secondary" />
          ) : (
            REASONS.map((r) => (
              <Button key={r.value} label={t(r.key)} variant="secondary" onPress={() => submit(r.value)} />
            ))
          )}
          <Button label={t('common.cancel')} variant="ghost" onPress={close} disabled={loading} />
        </View>
      )}
    </Sheet>
  );
}
