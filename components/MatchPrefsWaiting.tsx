import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Card, ListRow, Text, useToast } from '@/components/ui';
import { getMyWaitInfo, humanizeHours, setRematchWaitlist, WaitInfo } from '@/lib/matchPrefs';
import { t } from '@/lib/i18n';

/** Waiting screen add-on: honest wait info + opt-in "keep me first in line" waitlist. */
export function MatchPrefsWaiting() {
  const toast = useToast();
  const [info, setInfo] = useState<WaitInfo | null>(null);

  const load = useCallback(async () => { setInfo(await getMyWaitInfo()); }, []);
  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [load]);
  if (!info) return null;

  const waited = humanizeHours(info.hoursWaiting);
  const median = info.medianWaitHours !== null ? humanizeHours(info.medianWaitHours) : null;

  async function toggle(on: boolean) {
    setInfo((i) => (i ? { ...i, waitlisted: on } : i));
    if (!(await setRematchWaitlist(on))) {
      toast({ tone: 'danger', message: t('matchPrefs.wait.waitlistFailed') });
      load();
    }
  }

  return (
    <View className="mt-4 w-full" style={{ gap: 12 }}>
      <Card variant="flat" className="px-4 py-3">
        <Text variant="bodyBold">{t('matchPrefs.wait.title')}</Text>
        <Text variant="footnote" tone="secondary" className="mt-1">
          {info.hoursWaiting >= 1
            ? t(waited.unit === 'hours' ? (waited.count === 1 ? 'matchPrefs.wait.hoursOne' : 'matchPrefs.wait.hoursOther') : (waited.count === 1 ? 'matchPrefs.wait.daysOne' : 'matchPrefs.wait.daysOther'), { count: waited.count })
            : null}
        </Text>
        <Text variant="footnote" tone="secondary" className="mt-1">
          {median
            ? t('matchPrefs.wait.median', { time: t(median.unit === 'hours' ? (median.count === 1 ? 'matchPrefs.wait.timeHoursOne' : 'matchPrefs.wait.timeHoursOther') : (median.count === 1 ? 'matchPrefs.wait.timeDaysOne' : 'matchPrefs.wait.timeDaysOther'), { count: median.count }) })
            : t('matchPrefs.wait.noData')}
        </Text>
        <Text variant="footnote" tone="secondary" className="mt-1">{t('matchPrefs.wait.odd')}</Text>
      </Card>
      <Card variant="flat">
        <ListRow last title={t('matchPrefs.wait.waitlist')} subtitle={t('matchPrefs.wait.waitlistSub')}
          switchValue={info.waitlisted} onSwitchChange={toggle} />
      </Card>
    </View>
  );
}
