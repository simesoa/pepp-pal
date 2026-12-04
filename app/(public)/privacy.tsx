import React from 'react';
import { PolicyScreen } from '@/components/PolicyScreen';
import { PRIVACY_SECTIONS, POLICY_LAST_UPDATED } from '@/lib/policyContent';
import { t } from '@/lib/i18n';

export default function PrivacyScreen() {
  return (
    <PolicyScreen
      title={t('policy.titles.privacy')}
      lastUpdated={POLICY_LAST_UPDATED}
      sections={PRIVACY_SECTIONS}
    />
  );
}
