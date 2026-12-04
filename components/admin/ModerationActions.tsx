/** Admin moderation buttons (warn / mute / close / delete conversation). */
import React from 'react';
import { View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { Text, useConfirm, useToast } from '@/components/ui';
import { t } from '@/lib/i18n';
import { ActionButton } from '@/components/ui';

type Action = { label: string; run: () => Promise<{ message: string } | null> };

async function call(fn: string, args: Record<string, unknown>): Promise<{ message: string } | null> {
  const { error } = await supabase.rpc(fn, args);
  return error ? { message: error.message } : null;
}

export function ModerationActions({
  userId,
  pairId,
  onDone,
}: {
  userId: string | null;
  pairId: string | null;
  onDone?: () => void;
}) {
  const confirm = useConfirm();
  const toast = useToast();

  const actions: (Action & { show: boolean; danger?: boolean })[] = [
    { show: !!userId, label: t('admin.moderation.warn'), run: () => call('admin_warn_user', { p_user_id: userId, p_message: t('admin.moderation.defaultWarning') }) },
    { show: !!userId, label: t('admin.moderation.mute24'), run: () => call('admin_mute_user', { p_user_id: userId, p_hours: 24 }) },
    { show: !!userId, label: t('admin.moderation.mute7'), run: () => call('admin_mute_user', { p_user_id: userId, p_hours: 168 }) },
    { show: !!userId, label: t('admin.moderation.unmute'), run: () => call('admin_mute_user', { p_user_id: userId, p_hours: 0 }) },
    { show: !!pairId, label: t('admin.moderation.close'), danger: true, run: () => call('admin_close_pair', { p_pair_id: pairId }) },
    { show: !!pairId, label: t('admin.moderation.delete'), danger: true, run: () => call('admin_delete_pair', { p_pair_id: pairId }) },
  ];

  async function exec(a: Action) {
    const ok = await confirm({
      title: a.label,
      message: t('admin.moderation.confirmBody', { label: a.label }),
      confirmLabel: t('admin.common.confirm'),
      destructive: true,
    });
    if (!ok) return;
    const err = await a.run();
    toast({ message: err ? err.message : t('admin.moderation.applied', { label: a.label }), tone: err ? 'danger' : 'success' });
    if (!err) onDone?.();
  }

  const visible = actions.filter((a) => a.show);
  if (visible.length === 0) return null;

  return (
    <View className="mb-4" accessibilityRole="toolbar">
      <Text variant="overline" tone="secondary" className="mb-2">{t('admin.moderation.actions')}</Text>
      <View className="flex-row flex-wrap gap-2">
        {visible.map((a) => (
          <ActionButton key={a.label} label={a.label} tone={a.danger ? 'danger' : 'neutral'} onPress={() => exec(a)} />
        ))}
      </View>
    </View>
  );
}
