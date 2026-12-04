import React, { useState } from 'react';
import { View } from 'react-native';
import { Banner, Button, Card, Chip, ListRow, Section, Text, useToast } from '@/components/ui';
import { usePause } from '@/hooks/usePause';
import { PAUSE_WEEK_OPTIONS } from '@/lib/pause';
import { formatDate } from '@/lib/format';
import { t } from '@/lib/i18n';

/** Settings section: take a break (1–8 weeks or until resumed) / resume now. */
export default function PauseSettings() {
  const toast = useToast();
  const { state, busy, pause, resume, dismissWelcome } = usePause();
  const [open, setOpen] = useState(false);
  const [weeks, setWeeks] = useState<number | null>(2);
  const [share, setShare] = useState(false);

  if (!state) return null;

  async function start() {
    const ok = await pause(weeks, weeks !== null && share);
    toast(ok ? { tone: 'success', message: t('pause.settings.started') } : { tone: 'danger', message: t('pause.settings.failed') });
    if (ok) setOpen(false);
  }
  async function stop() {
    const ok = await resume();
    toast(ok ? { tone: 'success', message: t('pause.settings.resumed') } : { tone: 'danger', message: t('pause.settings.failed') });
  }

  return (
    <Section title={t('pause.settings.title')}>
      <Card>
        {state.paused ? (
          <View className="px-4 py-4" style={{ gap: 12 }}>
            <Text variant="bodyBold">{t('pause.settings.active')}</Text>
            <Text variant="footnote" tone="secondary">
              {state.resume_at ? t('pause.settings.activeUntil', { date: formatDate(state.resume_at) }) : t('pause.settings.activeOpen')}
            </Text>
            <Button label={busy ? t('pause.settings.resuming') : t('pause.settings.resume')} onPress={stop} loading={busy} />
          </View>
        ) : (
          <>
            {state.welcome_back ? (
              <View className="px-4 pt-4">
                <Banner tone="success" title={t('pause.welcome.title')} message={t('pause.welcome.body')}
                  actionLabel={t('pause.welcome.dismiss')} onAction={dismissWelcome} />
              </View>
            ) : null}
            <ListRow
              icon="moon"
              tile="accentSoft"
              title={t('pause.settings.start')}
              subtitle={t('pause.settings.intro')}
              onPress={() => setOpen((o) => !o)}
              last={!open}
            />
            {open ? (
              <View className="px-4 pb-4 pt-2" style={{ gap: 12 }}>
                <Text variant="bodyBold">{t('pause.settings.howLong')}</Text>
                <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                  {PAUSE_WEEK_OPTIONS.map((w) => (
                    <Chip key={w} label={t(w === 1 ? 'pause.settings.weeksOne' : 'pause.settings.weeksOther', { count: w })} selected={weeks === w} onPress={() => setWeeks(w)} />
                  ))}
                  <Chip label={t('pause.settings.untilResumed')} selected={weeks === null} onPress={() => setWeeks(null)} />
                </View>
                {weeks !== null ? (
                  <ListRow last title={t('pause.settings.shareReturn')} subtitle={t('pause.settings.shareReturnSub')}
                    switchValue={share} onSwitchChange={setShare} />
                ) : null}
                <Button label={busy ? t('pause.settings.confirming') : t('pause.settings.confirm')} onPress={start} loading={busy} />
              </View>
            ) : null}
          </>
        )}
      </Card>
    </Section>
  );
}
