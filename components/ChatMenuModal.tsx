import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/analytics';
import { SUPPORT_EMAIL } from '@/lib/config';
import { Sheet, Text, Button, Banner, Chip, Input, ListGroup, ListRow, useToast } from '@/components/ui';
import { WorriedAboutPal } from '@/components/WorriedAboutPal';
import { RESOURCES_ROUTE } from '@/lib/resources';
import { t } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';

type MenuView = 'menu' | 'report' | 'confirmBlock' | 'confirmRematch' | 'worried';

// `value` is the English string sent to the backend (unchanged); `key` is the display label.
const REPORT_REASONS: { value: string; key: TranslationKey }[] = [
  { value: 'Harassment or bullying', key: 'safety.reasons.harassment' },
  { value: 'Inappropriate or sexual content', key: 'safety.reasons.sexual' },
  { value: 'Threats or violent language', key: 'safety.reasons.threats' },
  { value: 'Spam', key: 'safety.reasons.spam' },
  { value: 'Other', key: 'safety.reasons.other' },
];

interface ChatMenuModalProps {
  visible: boolean;
  pairId: string;
  onClose: () => void;
  onPairDeactivated: () => void;
}

export function ChatMenuModal({
  visible,
  pairId,
  onClose,
  onPairDeactivated,
}: ChatMenuModalProps) {
  const router = useRouter();
  const toast = useToast();
  const [view, setView] = useState<MenuView>('menu');
  const [selectedReason, setSelectedReason] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function resetAndClose() {
    setView('menu');
    setSelectedReason('');
    setCustomReason('');
    setError(null);
    onClose();
  }

  function goTo(next: MenuView) {
    setError(null);
    setView(next);
  }

  async function handleReport() {
    const reason = selectedReason === 'Other' ? customReason.trim() : selectedReason;
    if (!reason) return;

    setError(null);
    setLoading(true);
    const { error: rpcError } = await supabase.rpc('report_conversation', {
      p_pair_id: pairId,
      p_reason: reason,
    });
    setLoading(false);

    if (rpcError) {
      setError(t('safety.menu.reportError', { email: SUPPORT_EMAIL }));
      return;
    }

    track('report_submitted');
    resetAndClose();
    toast({ message: t('safety.menu.reportReceived'), tone: 'success' });
  }

  async function handleBlock() {
    setError(null);
    setLoading(true);
    const { error: rpcError } = await supabase.rpc('deactivate_pair_and_rematch', {
      p_pair_id: pairId,
      p_both: true,
    });
    setLoading(false);

    if (rpcError) {
      setError(t('safety.menu.blockError'));
      return;
    }

    track('block_action');
    resetAndClose();
    onPairDeactivated();
  }

  async function handleRematch() {
    setError(null);
    setLoading(true);
    const { error: rpcError } = await supabase.rpc('deactivate_pair_and_rematch', {
      p_pair_id: pairId,
      p_both: false,
    });
    setLoading(false);

    if (rpcError) {
      setError(t('safety.menu.rematchError'));
      return;
    }

    track('rematch_requested');
    resetAndClose();
    onPairDeactivated();
  }

  const reportReady =
    selectedReason !== '' &&
    (selectedReason !== 'Other' || customReason.trim().length > 0);

  const title =
    view === 'menu'
      ? t('safety.menu.title')
      : view === 'worried'
        ? t('resources.worried.menuTitle')
      : view === 'report'
        ? t('safety.menu.report.title')
        : view === 'confirmBlock'
          ? t('safety.menu.blockConfirm.title')
          : t('safety.menu.rematchConfirm.title');

  const errorBanner = error ? (
    <View className="mb-4">
      <Banner tone="danger" message={error} />
    </View>
  ) : null;

  return (
    <Sheet visible={visible} onClose={resetAndClose} title={title} dismissable={!loading} testID="chat-menu-modal">
      {view === 'menu' ? (
        <>
          <ListGroup>
            <ListRow
              icon="sparkle"
              tile="butter"
              title={t('safety.menu.reveal.title')}
              subtitle={t('safety.menu.reveal.subtitle')}
              onPress={() => {
                if (loading) return;
                resetAndClose();
                router.push({ pathname: '/(app)/reveal', params: { pairId } });
              }}
            />
            <ListRow
              icon="heart"
              tile="mint"
              title={t('resources.worried.menuTitle')}
              subtitle={t('resources.worried.menuSubtitle')}
              onPress={() => !loading && goTo('worried')}
            />
            <ListRow
              icon="phone"
              tile="butter"
              title={t('resources.menu.title')}
              subtitle={t('resources.menu.subtitle')}
              onPress={() => {
                if (loading) return;
                resetAndClose();
                router.push(RESOURCES_ROUTE);
              }}
            />
            <ListRow
              icon="flag"
              tile="pink"
              title={t('safety.menu.report.title')}
              subtitle={t('safety.menu.report.subtitle')}
              onPress={() => !loading && goTo('report')}
            />
            <ListRow
              icon="shield"
              destructive
              title={t('safety.menu.block.title')}
              subtitle={t('safety.menu.block.subtitle')}
              onPress={() => !loading && goTo('confirmBlock')}
            />
            <ListRow
              icon="refresh"
              tile="mint"
              title={t('safety.menu.rematch.title')}
              subtitle={t('safety.menu.rematch.subtitle')}
              onPress={() => !loading && goTo('confirmRematch')}
            />
          </ListGroup>
          <Button label={t('common.cancel')} variant="ghost" onPress={resetAndClose} />
        </>
      ) : view === 'worried' ? (
        <WorriedAboutPal pairId={pairId} onBack={() => goTo('menu')} onClose={resetAndClose} />
      ) : view === 'report' ? (
        <>
          <Text variant="body" tone="secondary" className="mb-4">
            {t('safety.menu.reportIntro')}
          </Text>

          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={t('safety.menu.reasonsGroup')}
            className="flex-row flex-wrap mb-4"
            style={{ gap: 8 }}
          >
            {REPORT_REASONS.map((r) => (
              <Chip
                key={r.value}
                label={t(r.key)}
                selected={selectedReason === r.value}
                onPress={() => setSelectedReason(r.value)}
              />
            ))}
          </View>

          {selectedReason === 'Other' ? (
            <Input
              className="mb-4"
              label={t('safety.menu.otherLabel')}
              placeholder={t('safety.menu.otherPlaceholder')}
              value={customReason}
              onChangeText={setCustomReason}
              multiline
              numberOfLines={3}
              maxLength={500}
            />
          ) : null}

          {errorBanner}

          <View style={{ gap: 10 }}>
            <Button
              label={t('safety.menu.submit')}
              onPress={handleReport}
              disabled={!reportReady}
              loading={loading}
            />
            <Button label={t('common.back')} variant="ghost" onPress={() => goTo('menu')} disabled={loading} />
          </View>
        </>
      ) : (
        <>
          <Text variant="body" tone="secondary" className="mb-5">
            {view === 'confirmBlock'
              ? t('safety.menu.blockConfirm.message')
              : t('safety.menu.rematchConfirm.message')}
          </Text>
          {errorBanner}
          <View style={{ gap: 10 }}>
            <Button
              label={view === 'confirmBlock' ? t('safety.menu.blockConfirm.title') : t('safety.menu.rematchConfirm.title')}
              variant="danger"
              loading={loading}
              onPress={view === 'confirmBlock' ? handleBlock : handleRematch}
            />
            <Button label={t('common.cancel')} variant="secondary" onPress={() => goTo('menu')} disabled={loading} />
          </View>
        </>
      )}
    </Sheet>
  );
}
