import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chip, ListRow, Section, Text, useToast } from '@/components/ui';
import {
  Chronotype, CommStyle, deviceTzOffsetMinutes, formatUtcOffset, getMySoftPrefs, INTEREST_TAGS, InterestTag,
  MAX_INTERESTS, saveSoftPrefs, toggleInterest,
} from '@/lib/matchPrefs';
import { t } from '@/lib/i18n';

const TAG_LABEL = {
  music: 'matchPrefs.tags.music', movies_tv: 'matchPrefs.tags.movies_tv', books: 'matchPrefs.tags.books',
  gaming: 'matchPrefs.tags.gaming', sports_fitness: 'matchPrefs.tags.sports_fitness', outdoors: 'matchPrefs.tags.outdoors',
  cooking_food: 'matchPrefs.tags.cooking_food', art_design: 'matchPrefs.tags.art_design', tech_coding: 'matchPrefs.tags.tech_coding',
  science: 'matchPrefs.tags.science', travel: 'matchPrefs.tags.travel', volunteering: 'matchPrefs.tags.volunteering',
  fashion: 'matchPrefs.tags.fashion', photography: 'matchPrefs.tags.photography', theater_dance: 'matchPrefs.tags.theater_dance',
  news_politics: 'matchPrefs.tags.news_politics', startups_business: 'matchPrefs.tags.startups_business',
  wellness: 'matchPrefs.tags.wellness', languages: 'matchPrefs.tags.languages', pets: 'matchPrefs.tags.pets',
} as const;

/** Settings section for optional soft matching preferences (+ chat style hint). */
export default function MatchPrefsSettings() {
  const toast = useToast();
  const [loaded, setLoaded] = useState(false);
  const [chrono, setChrono] = useState<Chronotype | null>(null);
  const [tz, setTz] = useState<number | null>(null);
  const [interests, setInterests] = useState<InterestTag[]>([]);
  const [style, setStyle] = useState<CommStyle | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getMySoftPrefs().then((p) => {
      if (!p) return;
      setChrono(p.chronotype); setTz(p.tzOffsetMinutes); setInterests(p.interests); setStyle(p.commStyle);
      setLoaded(true);
    });
  }, []);
  if (!loaded) return null;

  async function save() {
    setBusy(true);
    const ok = await saveSoftPrefs({ chronotype: chrono, tzOffsetMinutes: tz, interests, commStyle: style });
    setBusy(false);
    toast(ok ? { tone: 'success', message: t('matchPrefs.saved') } : { tone: 'danger', message: t('matchPrefs.failed') });
  }

  const device = deviceTzOffsetMinutes();
  return (
    <Section title={t('matchPrefs.title')}>
      <Card>
        <View className="px-4 py-4" style={{ gap: 16 }}>
          <Text variant="footnote" tone="secondary">{t('matchPrefs.intro')}</Text>

          <View style={{ gap: 8 }}>
            <Text variant="bodyBold">{t('matchPrefs.chronotype')}</Text>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              <Chip label={t('matchPrefs.early')} selected={chrono === 'early'} onPress={() => setChrono('early')} />
              <Chip label={t('matchPrefs.night')} selected={chrono === 'night'} onPress={() => setChrono('night')} />
              <Chip label={t('matchPrefs.none')} selected={chrono === null} onPress={() => setChrono(null)} />
            </View>
          </View>

          <Card variant="flat">
            <ListRow last title={t('matchPrefs.timezone')} subtitle={t('matchPrefs.timezoneSub', { offset: formatUtcOffset(device) })}
              switchValue={tz !== null} onSwitchChange={(on) => setTz(on ? device : null)} />
          </Card>

          <View style={{ gap: 8 }}>
            <Text variant="bodyBold">{t('matchPrefs.interests')}</Text>
            <Text variant="caption" tone="secondary">{t('matchPrefs.interestsHint')} {t('matchPrefs.interestsCount', { count: interests.length })}</Text>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {INTEREST_TAGS.map((tag) => (
                <Chip key={tag} label={t(TAG_LABEL[tag])} selected={interests.includes(tag)}
                  onPress={interests.length >= MAX_INTERESTS && !interests.includes(tag) ? undefined : () => setInterests((c) => toggleInterest(c, tag))} />
              ))}
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <Text variant="bodyBold">{t('matchPrefs.style')}</Text>
            <Text variant="caption" tone="secondary">{t('matchPrefs.styleShared')}</Text>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              <Chip label={t('matchPrefs.chatty')} selected={style === 'chatty'} onPress={() => setStyle('chatty')} />
              <Chip label={t('matchPrefs.steady')} selected={style === 'steady'} onPress={() => setStyle('steady')} />
              <Chip label={t('matchPrefs.none')} selected={style === null} onPress={() => setStyle(null)} />
            </View>
          </View>

          <Button label={busy ? t('matchPrefs.saving') : t('matchPrefs.save')} onPress={save} loading={busy} />
        </View>
      </Card>
    </Section>
  );
}
