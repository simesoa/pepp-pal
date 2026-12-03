import React from 'react';
import { PolicyScreen } from '@/components/PolicyScreen';
import { GUIDELINES_SECTIONS, POLICY_LAST_UPDATED } from '@/lib/policyContent';
import { t } from '@/lib/i18n';

export default function GuidelinesScreen() {
  return (
    <PolicyScreen
      title={t('policy.titles.guidelines')}
      lastUpdated={POLICY_LAST_UPDATED}
      sections={GUIDELINES_SECTIONS}
    />
  );
}
