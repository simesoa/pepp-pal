import React from 'react';
import { PolicyScreen } from '@/components/PolicyScreen';
import { TERMS_SECTIONS, POLICY_LAST_UPDATED } from '@/lib/policyContent';
import { t } from '@/lib/i18n';

export default function TermsScreen() {
  return (
    <PolicyScreen
      title={t('policy.titles.terms')}
      lastUpdated={POLICY_LAST_UPDATED}
      sections={TERMS_SECTIONS}
    />
  );
}
