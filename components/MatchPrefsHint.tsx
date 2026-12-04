import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Banner } from '@/components/ui';
import { CommStyle, getPartnerCommStyle } from '@/lib/matchPrefs';
import { t } from '@/lib/i18n';

const KEY = 'pp.commHint.dismissed';

/** Soft prompt: shown only when the partner chose a chat style (they were told it is shared). */
export function MatchPrefsHint({ pairId }: { pairId: string | null }) {
  const [theirs, setTheirs] = useState<CommStyle | null>(null);
  const [same, setSame] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (!pairId) return;
    let cancelled = false;
    (async () => {
      const [s, d] = await Promise.all([getPartnerCommStyle(), AsyncStorage.getItem(`${KEY}.${pairId}`)]);
      if (cancelled) return;
      setTheirs(s?.theirs ?? null);
      setSame(!!s?.theirs && s.theirs === s.mine);
      setDismissed(d === '1');
    })();
    return () => { cancelled = true; };
  }, [pairId]);

  if (!pairId || !theirs || dismissed) return null;
  const message = same ? t('matchPrefs.hint.same') : theirs === 'chatty' ? t('matchPrefs.hint.chatty') : t('matchPrefs.hint.steady');
  return (
    <View className="mx-4 mt-3">
      <Banner tone="info" message={message}
        onDismiss={() => { setDismissed(true); AsyncStorage.setItem(`${KEY}.${pairId}`, '1'); }} />
    </View>
  );
}
