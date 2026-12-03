import React from 'react';
import { PolicyScreen, PolicySection } from '@/components/PolicyScreen';
import { SUPPORT_EMAIL, POLICY_EFFECTIVE_DATE } from '@/lib/config';
import { t } from '@/lib/i18n';

export default function DeleteAccountScreen() {
  const email = SUPPORT_EMAIL;
  const sections: PolicySection[] = [
    { body: t('public.deleteAccount.intro') },
    { heading: t('public.deleteAccount.howHeading'), body: t('public.deleteAccount.howBody') },
    { heading: t('public.deleteAccount.removedHeading'), body: t('public.deleteAccount.removedBody') },
    { heading: t('public.deleteAccount.messagesHeading'), body: t('public.deleteAccount.messagesBody', { email }) },
    { heading: t('public.deleteAccount.noAccessHeading'), body: t('public.deleteAccount.noAccessBody', { email }) },
    { heading: t('public.deleteAccount.againHeading'), body: t('public.deleteAccount.againBody') },
  ];
  return (
    <PolicyScreen title={t('public.deleteAccount.title')} lastUpdated={POLICY_EFFECTIVE_DATE} sections={sections} />
  );
}
