import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { Banner, Button, Card, Chip, Input, ListRow, Text } from '@/components/ui';
import { matchesCrisisLanguage } from '@/lib/crisisDetect';
import {
  SUPPORT_CATEGORIES, SUPPORT_MAX_LENGTH, SupportCategory, submitSupportRequest,
} from '@/lib/support';
import { t } from '@/lib/i18n';

export const CATEGORY_LABEL = {
  question: 'support.contact.categories.question',
  account: 'support.contact.categories.account',
  safety: 'support.contact.categories.safety',
  bug: 'support.contact.categories.bug',
  feedback: 'support.contact.categories.feedback',
  other: 'support.contact.categories.other',
} as const;
const ERRORS = {
  rate_limited: 'support.contact.errors.rate_limited',
  too_many_open: 'support.contact.errors.too_many_open',
  closed: 'support.contact.errors.closed',
  invalid: 'support.contact.errors.invalid',
  generic: 'support.contact.errors.generic',
} as const;

/** Contact / bug / feedback form. Replies come back in-app; email reply is opt-in. */
export function SupportContactForm({
  initialCategory = 'question', onSubmitted,
}: { initialCategory?: SupportCategory; onSubmitted: (id: string) => void }) {
  const [category, setCategory] = useState<SupportCategory>(initialCategory);
  const [message, setMessage] = useState('');
  const [allowEmail, setAllowEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const crisis = matchesCrisisLanguage(message);
  const attachesDevice = category === 'bug' || category === 'feedback';

  async function submit() {
    setBusy(true);
    setError(null);
    const res = await submitSupportRequest(category, message, allowEmail);
    setBusy(false);
    if ('error' in res) return setError(t(ERRORS[res.error]));
    onSubmitted(res.id);
  }

  return (
    <View style={{ gap: 14 }}>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('support.contact.category')}>
        <Text variant="bodyBold" className="mb-2">{t('support.contact.category')}</Text>
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          {SUPPORT_CATEGORIES.map((c) => (
            <Chip key={c} label={t(CATEGORY_LABEL[c])} selected={c === category} onPress={() => setCategory(c)} />
          ))}
        </View>
      </View>

      <Input
        label={t('support.contact.message')}
        hint={t('support.contact.messageHint')}
        value={message}
        onChangeText={(v) => setMessage(v.slice(0, SUPPORT_MAX_LENGTH))}
        multiline
        numberOfLines={5}
        textAlignVertical="top"
        maxLength={SUPPORT_MAX_LENGTH}
      />

      {crisis ? (
        <Banner
          tone="warning"
          title={t('support.contact.crisisTitle')}
          message={t('support.contact.crisisBody')}
          actionLabel={t('support.contact.crisisCall')}
          onAction={() => Linking.openURL('tel:988')}
        />
      ) : null}

      <Card variant="flat">
        <ListRow
          last
          title={t('support.contact.allowEmail')}
          subtitle={t('support.contact.allowEmailSub')}
          switchValue={allowEmail}
          onSwitchChange={setAllowEmail}
        />
      </Card>
      {attachesDevice ? <Text variant="caption" tone="secondary">{t('support.contact.deviceNote')}</Text> : null}
      <Text variant="caption" tone="secondary">{t('support.contact.notEmergency')}</Text>
      {error ? <Banner tone="danger" message={error} /> : null}
      <Button
        label={busy ? t('support.contact.sending') : t('support.contact.send')}
        onPress={submit}
        loading={busy}
        disabled={busy || message.trim().length < 3}
      />
    </View>
  );
}
