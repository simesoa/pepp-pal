import React from 'react';
import { PolicyScreen } from '@/components/PolicyScreen';
import { TERMS_SECTIONS, POLICY_LAST_UPDATED } from '@/lib/policyContent';

export default function TermsScreen() {
  return (
    <PolicyScreen
      title="Terms of Service"
      lastUpdated={POLICY_LAST_UPDATED}
      sections={TERMS_SECTIONS}
    />
  );
}
