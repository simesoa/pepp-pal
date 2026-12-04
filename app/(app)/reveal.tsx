import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/analytics';
import { useRevealStatus, RevealStatus } from '@/hooks/useRevealStatus';
import { Banner, Button, Card, Icon, Input, Screen, Skeleton, Text, useConfirm } from '@/components/ui';
import { RevealHero, RevealHeroState } from '@/components/RevealHero';
import { RevealMoment } from '@/components/RevealMoment';
import { RevealExplainer, RevealPreview } from '@/components/RevealExplainer';
import { t } from '@/lib/i18n';

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** Hero + overline + title + body, announced as one heading block. */
function Intro({ hero, overline, title, body }: { hero: RevealHeroState; overline: string; title: string; body?: string }) {
  return (
    <View className="items-center mb-6 mt-2">
      <View className="mb-5"><RevealHero state={hero} /></View>
      <Text variant="overline" tone="accent" className="mb-1">{overline}</Text>
      <Text variant="display" className="text-center">{title}</Text>
      {body ? <Text variant="body" tone="secondary" className="text-center mt-3">{body}</Text> : null}
    </View>
  );
}

export default function RevealScreen() {
  const { pairId } = useLocalSearchParams<{ pairId: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { status, error, refresh, setStatus } = useRevealStatus(pairId ?? null, 10000);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [withdrawn, setWithdrawn] = useState(false);

  useEffect(() => {
    if (status?.my_opted_in) {
      setName(status.my_first_name ?? '');
      setContact(status.my_contact ?? '');
    }
    // Only seed the inputs when opt-in state changes, not on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.my_opted_in]);

  async function call(
    fn: 'request_reveal' | 'withdraw_reveal' | 'confirm_reveal',
    args: Record<string, unknown>,
    action: string,
  ) {
    setBusy(true);
    setActionError(null);
    const { data, error: err } = await supabase.rpc(fn, args);
    setBusy(false);
    if (err) {
      setActionError(err.message);
      refresh();
      return false;
    }
    setStatus(data as RevealStatus);
    track('reveal', { action });
    return true;
  }

  async function handleOptIn() {
    if (!pairId || !name.trim()) return;
    const ok = await call(
      'request_reveal',
      { p_pair_id: pairId, p_first_name: name.trim(), p_contact: contact.trim() || null },
      'opt_in',
    );
    if (ok) {
      setEditing(false);
      setWithdrawn(false);
    }
  }

  async function handleWithdraw() {
    if (!pairId) return;
    const yes = await confirm({
      title: t('reveal.withdrawConfirm.title'),
      message: t('reveal.withdrawConfirm.message'),
      confirmLabel: t('reveal.withdrawConfirm.confirm'),
      cancelLabel: t('reveal.withdrawConfirm.cancel'),
      destructive: true,
    });
    if (!yes) return;
    const ok = await call('withdraw_reveal', { p_pair_id: pairId }, 'withdraw');
    if (ok) setWithdrawn(true);
  }

  const errorBanner = actionError ? (
    <View className="mb-4">
      <Banner tone="danger" title={t('reveal.error.title')} message={actionError} onDismiss={() => setActionError(null)} />
    </View>
  ) : null;

  let body: React.ReactNode;

  if (!status) {
    body = error ? (
      <View className="mt-6">
        <Banner tone="danger" title={t('reveal.loadError.title')} message={t('reveal.loadError.body')} actionLabel={t('common.retry')} onAction={refresh} />
      </View>
    ) : (
      <View className="items-center mt-6" accessible accessibilityLabel={t('reveal.loading')} accessibilityState={{ busy: true }}>
        <Skeleton height={96} width={200} />
        <View className="mt-6 self-stretch"><Skeleton height={32} /></View>
        <View className="mt-3 self-stretch"><Skeleton height={80} /></View>
      </View>
    );
  } else if (status.revealed) {
    body = (
      <>
        <Intro hero="revealed" overline={t('reveal.revealed.overline')} title={t('reveal.revealed.title')} body={t('reveal.revealed.body')} />
        {errorBanner}
        <RevealMoment>
        <Card tone="butter" className="mb-4">
          <View className="p-5" accessible accessibilityLabel={`${t('reveal.revealed.firstName')}: ${status.partner_first_name}. ${t('reveal.revealed.contact')}: ${status.partner_contact || t('reveal.revealed.noContact')}`}>
            <Text variant="overline" tone="inherit" className="text-ink mb-1">{t('reveal.revealed.firstName')}</Text>
            <Text variant="title" tone="inherit" className="text-ink mb-4">{status.partner_first_name}</Text>
            <Text variant="overline" tone="inherit" className="text-ink mb-1">{t('reveal.revealed.contact')}</Text>
            <Text variant="bodyBold" tone="inherit" className="text-ink" selectable>
              {status.partner_contact || t('reveal.revealed.noContact')}
            </Text>
          </View>
        </Card>
        </RevealMoment>
        <Text variant="footnote" tone="secondary" className="mb-6">{t('reveal.revealed.note')}</Text>
        <Card variant="flat" tone="mint" className="mb-6">
          <View className="p-4">
            <Text variant="bodyBold" tone="inherit" className="text-ink mb-1">{t('graduation.alumni.title')}</Text>
            <Text variant="footnote" tone="inherit" className="text-ink font-body">{t('graduation.alumni.body')}</Text>
          </View>
        </Card>
        <View style={{ gap: 12 }}>
          {!status.confirmed && (
            <Button
              label={t('reveal.revealed.gotIt')}
              size="lg"
              loading={busy}
              onPress={() => pairId && call('confirm_reveal', { p_pair_id: pairId }, 'confirm')}
            />
          )}
          <Button
            label={t('graduation.alumni.cta')}
            variant="secondary"
            onPress={() => router.push({ pathname: '/(app)/graduation', params: { pairId: pairId ?? '' } })}
          />
        </View>
      </>
    );
  } else if (!status.available) {
    body = (
      <>
        <Intro hero="locked" overline={t('reveal.locked.overline')} title={t('reveal.locked.title')} />
        <Card variant="flat" tone="accentSoft" className="mb-4">
          <View className="p-4 flex-row items-center" accessible accessibilityLabel={t('reveal.locked.dateLabel', { date: formatDate(status.available_on) })}>
            <View className="mr-3"><Icon name="lock" size={20} /></View>
            <Text variant="bodyBold" className="flex-1">{t('reveal.locked.dateLabel', { date: formatDate(status.available_on) })}</Text>
          </View>
        </Card>
        <Text variant="body" tone="secondary" className="mb-3">
          {t('reveal.locked.body', { date: formatDate(status.available_on) })}
        </Text>
        <Text variant="footnote" tone="secondary">{t('reveal.locked.note')}</Text>
      </>
    );
  } else if (status.my_opted_in && !editing) {
    body = (
      <>
        <Intro hero="waiting" overline={t('reveal.waiting.overline')} title={t('reveal.waiting.title')} body={t('reveal.waiting.body')} />
        {errorBanner}
        <Card className="mb-6">
          <View
            className="p-5"
            accessible
            accessibilityLabel={`${t('reveal.waiting.youShare')}: ${status.my_first_name}${status.my_contact ? `, ${status.my_contact}` : ''}`}
          >
            <Text variant="overline" tone="secondary" className="mb-1">{t('reveal.waiting.youShare')}</Text>
            <Text variant="title">{status.my_first_name}</Text>
            {!!status.my_contact && <Text variant="bodyBold" tone="secondary" className="mt-1">{status.my_contact}</Text>}
          </View>
        </Card>
        <Card variant="flat" tone="accentSoft" className="mb-6">
          <View className="p-4">
            <Text variant="bodyBold" tone="inherit" className="text-ink mb-1">{t('graduation.oneSided.title')}</Text>
            <Text variant="footnote" tone="inherit" className="text-ink font-body">{t('graduation.oneSided.body')}</Text>
          </View>
        </Card>
        <View style={{ gap: 12 }}>
          <Button label={t('graduation.oneSided.cta')} variant="butter" onPress={() => router.back()} />
          <Button label={t('reveal.waiting.edit')} variant="secondary" onPress={() => setEditing(true)} disabled={busy} />
          <Button label={t('reveal.waiting.withdraw')} variant="ghost" loading={busy} onPress={handleWithdraw} />
        </View>
      </>
    );
  } else {
    const canSubmit = !!name.trim() && !busy;
    body = (
      <>
        <Intro hero="open" overline={t('reveal.form.overline')} title={t('reveal.form.title')} body={t('reveal.form.body')} />
        <RevealExplainer />
        {withdrawn && !editing ? (
          <View className="mb-4">
            <Banner tone="info" title={t('reveal.withdrawn.title')} message={t('reveal.withdrawn.body')} onDismiss={() => setWithdrawn(false)} />
          </View>
        ) : null}
        {errorBanner}
        <Input
          label={t('reveal.form.nameLabel')}
          placeholder={t('reveal.form.namePlaceholder')}
          value={name}
          onChangeText={setName}
          maxLength={40}
          autoCapitalize="words"
          className="mb-4"
        />
        <Input
          label={t('reveal.form.contactLabel')}
          placeholder={t('reveal.form.contactPlaceholder')}
          hint={t('reveal.form.contactHint')}
          value={contact}
          onChangeText={setContact}
          maxLength={100}
          autoCapitalize="none"
          autoCorrect={false}
          className="mb-4"
        />
        <RevealPreview name={name} contact={contact} />
        <Button
          label={status.my_opted_in ? t('reveal.form.save') : t('reveal.form.optIn')}
          size="lg"
          loading={busy}
          disabled={!canSubmit && !busy}
          onPress={handleOptIn}
        />
        {editing && (
          <View className="mt-3">
            <Button label={t('reveal.form.cancel')} variant="ghost" onPress={() => setEditing(false)} />
          </View>
        )}
      </>
    );
  }

  return (
    <Screen scroll keyboard>
      <View className="py-2">
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}
          className="min-w-touch min-h-touch items-start justify-center"
        >
          <Icon name="back" />
        </Pressable>
      </View>
      {body}
    </Screen>
  );
}
