import React from 'react';
import { PolicyScreen } from '@/components/PolicyScreen';
import { GUIDELINES_SECTIONS, POLICY_LAST_UPDATED } from '@/lib/policyContent';

export default function GuidelinesScreen() {
  return (
    <PolicyScreen
      title="Community Guidelines"
      lastUpdated={POLICY_LAST_UPDATED}
      sections={GUIDELINES_SECTIONS}
    />
  );
}
