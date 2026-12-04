import React, { useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, ChoiceRow, Text, useConfirm } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { buildTranscript, fetchTranscript, shareText } from '@/lib/graduation';
import { t } from '@/lib/i18n';

type Scope = 'mine' | 'both';

/**
 * Keepsake export. Runs entirely on the device from messages the user can already
 * read (RLS). The partner is labelled generically unless they've been revealed
 * (then by the first name they chose to share). Always confirmed first.
 */
export function GraduationExport({ pairId, partnerName }: { pairId: string; partnerName?: string | null }) {
  const { userId } = useAuth();
  const confirm = useConfirm();
  const [scope, setScope] = useState<Scope>('mine');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger' | 'info'; text: string } | null>(null);

  async function run() {
    if (!userId) return;
    const yes = await confirm({
      title: t('graduation.keepsake.confirm.title'),
      message: t(`graduation.keepsake.confirm.${scope}`),
      confirmLabel: t('graduation.keepsake.confirm.confirm'),
      cancelLabel: t('graduation.keepsake.confirm.cancel'),
    });
    if (!yes) return;
    setBusy(true);
    setNotice(null);
    try {
      const msgs = await fetchTranscript(pairId);
      const now = new Date();
      const date = now.toISOString().slice(0, 10);
      const text = buildTranscript(msgs, {
        userId,
        scope,
        youLabel: t('graduation.keepsake.you'),
        partnerLabel: partnerName || t('graduation.keepsake.partner'),
        title: t('graduation.keepsake.fileTitle'),
        exportedLine: t('graduation.keepsake.exported', { date }),
        now,
      });
      if (text.split('\n').filter(Boolean).length <= 2) {
        setNotice({ tone: 'info', text: t('graduation.keepsake.empty') });
      } else {
        await shareText(t('graduation.keepsake.filename', { date }), text);
        setNotice({ tone: 'success', text: t('graduation.keepsake.done') });
      }
    } catch {
      setNotice({ tone: 'danger', text: t('graduation.keepsake.error') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View testID="graduation-export">
      <Text variant="title" className="mb-1" accessibilityRole="header">{t('graduation.keepsake.title')}</Text>
      <Text variant="body" tone="secondary" className="mb-3">{t('graduation.keepsake.body')}</Text>
      <ChoiceRow
        label={t('graduation.keepsake.scopeLabel')}
        value={scope}
        onChange={setScope}
        items={[
          { key: 'mine', label: t('graduation.keepsake.mine') },
          { key: 'both', label: t('graduation.keepsake.both') },
        ]}
      />
      {scope === 'both' ? <Text variant="caption" tone="secondary" className="mt-2">{t('graduation.keepsake.bothNote')}</Text> : null}
      {notice ? <View className="mt-3"><Banner tone={notice.tone} message={notice.text} onDismiss={() => setNotice(null)} /></View> : null}
      <View className="mt-3">
        <Button label={t('graduation.keepsake.button')} variant="secondary" loading={busy} onPress={run} />
      </View>
    </View>
  );
}
