import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, ChoiceRow, PairMark, Section, Text, useConfirm, useToast } from '@/components/ui';
import {
  fetchMyIdentity, markSeed, MyIdentity, regenerateAlias, setShowSchool, ShowSchoolMode,
} from '@/lib/alias';
import { t } from '@/lib/i18n';

/**
 * Settings section "Your Penn Pal identity": shows the alias your partner sees,
 * lets you regenerate it (monthly limit enforced + audited server-side) and
 * choose when your school may be shown (default: never).
 */
export default function IdentitySettings() {
  const [me, setMe] = useState<MyIdentity | null>(null);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const toast = useToast();

  const load = useCallback(() => { fetchMyIdentity().then((m) => { if (m) setMe(m); }); }, []);
  useEffect(load, [load]);

  if (!me) return null;

  async function handleRegenerate() {
    const ok = await confirm({
      title: t('identity.settings.regenConfirmTitle'),
      message: t('identity.settings.regenConfirmBody'),
      confirmLabel: t('identity.settings.regenConfirmAction'),
    });
    if (!ok) return;
    setBusy(true);
    const res = await regenerateAlias();
    setBusy(false);
    if (res === 'limit') { toast({ tone: 'danger', message: t('identity.settings.regenLimit') }); load(); return; }
    if (!res) { toast({ tone: 'danger', message: t('identity.settings.regenFailed') }); return; }
    setMe(res);
    toast({ tone: 'success', message: t('identity.settings.regenDone', { alias: res.alias ?? '' }) });
  }

  async function handleMode(mode: ShowSchoolMode) {
    const prev = me;
    if (!prev || mode === prev.show_school) return;
    setMe({ ...prev, show_school: mode });
    if (!(await setShowSchool(mode))) {
      setMe(prev);
      toast({ tone: 'danger', message: t('identity.settings.schoolFailed') });
    }
  }

  const modes: { key: ShowSchoolMode; label: string }[] = [
    { key: 'off', label: t('identity.settings.modeOff') },
    { key: 'mutual', label: t('identity.settings.modeMutual') },
    { key: 'reveal', label: t('identity.settings.modeReveal') },
  ];
  const hint = me.show_school === 'off'
    ? t('identity.settings.schoolHintOff')
    : me.show_school === 'mutual'
      ? t('identity.settings.schoolHintMutual', { count: me.min_school_users })
      : t('identity.settings.schoolHintReveal', { count: me.min_school_users });

  return (
    <Section title={t('identity.settings.title')}>
      <Card>
        <View className="px-4 py-4" style={{ gap: 12 }}>
          <View className="flex-row items-center" style={{ gap: 12 }}>
            <PairMark seed={markSeed(me.mark, 'me')} size={48} label={t('identity.settings.markLabel')} />
            <View className="flex-1">
              <Text variant="bodyBold">{me.alias ?? ''}</Text>
              <Text variant="caption" tone="secondary">{t('identity.settings.aliasHint')}</Text>
            </View>
          </View>
          <Button
            label={t('identity.settings.regen')}
            variant="secondary"
            loading={busy}
            disabled={me.regens_left <= 0}
            onPress={handleRegenerate}
            accessibilityHint={t('identity.settings.regenLeft', { left: me.regens_left, limit: me.regens_limit })}
          />
          <Text variant="caption" tone="secondary">
            {t('identity.settings.regenLeft', { left: me.regens_left, limit: me.regens_limit })}
          </Text>
        </View>
        <View className="px-4 pb-4 border-t-2 border-line pt-4" style={{ gap: 8 }}>
          <Text variant="bodyBold">{t('identity.settings.schoolTitle')}</Text>
          <ChoiceRow items={modes} value={me.show_school} onChange={handleMode} label={t('identity.settings.schoolTitle')} />
          <Text variant="caption" tone="secondary">{hint}</Text>
        </View>
      </Card>
    </Section>
  );
}
