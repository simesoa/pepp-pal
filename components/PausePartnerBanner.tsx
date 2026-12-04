import React, { useEffect } from 'react';
import { View } from 'react-native';
import { Banner } from '@/components/ui';
import { MatchPrefsHint } from '@/components/MatchPrefsHint';
import { usePartnerPause, usePause } from '@/hooks/usePause';
import { formatDate } from '@/lib/format';
import { t } from '@/lib/i18n';

/**
 * Mounted once in chat. Shows (1) the generic "Your Pal is taking a break" notice
 * (no reason; a date only if the partner opted in), (2) the user's own
 * welcome-back card after their break, and (3) the optional chat-style hint.
 * onInactiveGraceChange lets chat hide the "silent for 14 days" nudge.
 */
export function PausePartnerBanner({
  pairId, onInactiveGraceChange,
}: { pairId: string | null; onInactiveGraceChange?: (grace: boolean) => void }) {
  const partner = usePartnerPause(pairId);
  const { state, dismissWelcome } = usePause();

  useEffect(() => { onInactiveGraceChange?.(!!partner?.inactive_grace); }, [partner?.inactive_grace, onInactiveGraceChange]);

  return (
    <>
      {partner?.paused ? (
        <View className="mx-4 mt-3">
          <Banner
            tone="info"
            title={t('pause.partner.title')}
            message={partner.return_date
              ? t('pause.partner.bodyDate', { date: formatDate(`${partner.return_date}T12:00:00Z`) })
              : t('pause.partner.body')}
          />
        </View>
      ) : null}
      {state?.welcome_back ? (
        <View className="mx-4 mt-3">
          <Banner tone="success" title={t('pause.welcome.title')} message={t('pause.welcome.body')}
            actionLabel={t('pause.welcome.dismiss')} onAction={dismissWelcome} />
        </View>
      ) : null}
      {!partner?.paused ? <MatchPrefsHint pairId={pairId} /> : null}
    </>
  );
}
