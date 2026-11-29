import React from 'react';
import { PolicyScreen, PolicySection } from '@/components/PolicyScreen';
import { SUPPORT_EMAIL, POLICY_EFFECTIVE_DATE } from '@/lib/config';

const sections: PolicySection[] = [
  {
    body: `Penn Pal is a small team. If something is not working, you have a question, or you want to appeal a suspension, email us at ${SUPPORT_EMAIL}. We aim to respond within 1–2 business days.`,
  },
  {
    heading: 'Forgot your password?',
    body: 'On the sign-in screen, tap "Forgot password" and we will send a reset link to your .edu email.',
  },
  {
    heading: 'Suspended and think it was a mistake?',
    body: `Email ${SUPPORT_EMAIL} with the subject "Account Suspension Appeal" and the email address on your account. We will review and respond.`,
  },
  {
    heading: 'Found a bug?',
    body: `Email ${SUPPORT_EMAIL} with a description of what happened and what device you are on.`,
  },
  {
    heading: 'Delete your account',
    body: 'See the account deletion page at /delete-account.',
  },
  {
    heading: 'Crisis support',
    body: 'Penn Pal is peer connection, not a mental health service. If you are in crisis: call or text 988 (Suicide and Crisis Lifeline), text HOME to 741741 (Crisis Text Line), or call 911 in an emergency.',
  },
];

export default function SupportScreen() {
  return <PolicyScreen title="Support" lastUpdated={POLICY_EFFECTIVE_DATE} sections={sections} />;
}
