import React from 'react';
import { PolicyScreen, PolicySection } from '@/components/PolicyScreen';
import { SUPPORT_EMAIL, POLICY_EFFECTIVE_DATE } from '@/lib/config';

const sections: PolicySection[] = [
  {
    body: 'You can delete your Penn Pal account at any time. Here is exactly what happens when you do.',
  },
  {
    heading: 'How to delete your account',
    body: '1. Open Penn Pal and sign in.\n2. Go to Settings.\n3. Tap "Delete account".\n4. Confirm in the prompt.',
  },
  {
    heading: 'What is removed',
    body: 'Your login credentials and your account record (email, graduation year, match status, and account flags) are permanently deleted. You will not be able to sign back in with the same account.',
  },
  {
    heading: 'What happens to your messages',
    body: `Your messages are anonymized, not deleted: they remain in your former partner's conversation but are no longer linked to you. To have them removed entirely, email ${SUPPORT_EMAIL} after deleting your account.`,
  },
  {
    heading: "Can't access the app?",
    body: `Email ${SUPPORT_EMAIL} from the .edu address on your account and we will process the deletion manually and confirm when it is done.`,
  },
  {
    heading: 'Signing up again',
    body: 'You can register again later with the same .edu email. You will start fresh and will not be reconnected with your previous partner.',
  },
];

export default function DeleteAccountScreen() {
  return (
    <PolicyScreen title="Delete your account" lastUpdated={POLICY_EFFECTIVE_DATE} sections={sections} />
  );
}
