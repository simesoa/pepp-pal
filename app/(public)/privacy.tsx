import React from 'react';
import { PolicyScreen } from '@/components/PolicyScreen';
import { PRIVACY_SECTIONS, POLICY_LAST_UPDATED } from '@/lib/policyContent';

export default function PrivacyScreen() {
  return (
    <PolicyScreen
      title="Privacy Policy"
      lastUpdated={POLICY_LAST_UPDATED}
      sections={PRIVACY_SECTIONS}
    />
  );
}
