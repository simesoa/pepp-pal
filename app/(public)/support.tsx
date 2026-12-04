import React from 'react';
import { PolicyScreen, PolicySection } from '@/components/PolicyScreen';
import { SUPPORT_EMAIL, POLICY_EFFECTIVE_DATE } from '@/lib/config';
import { t } from '@/lib/i18n';

export default function SupportScreen() {
  const email = SUPPORT_EMAIL;
  const sections: PolicySection[] = [
    { body: t('public.support.intro', { email }) },
    { heading: t('public.support.forgotHeading'), body: t('public.support.forgotBody') },
    { heading: t('public.support.suspendedHeading'), body: t('public.support.suspendedBody', { email }) },
    { heading: t('public.support.bugHeading'), body: t('public.support.bugBody', { email }) },
    { heading: t('public.support.deleteHeading'), body: t('public.support.deleteBody') },
    { heading: t('public.support.crisisHeading'), body: t('public.support.crisisBody') },
  ];
  return <PolicyScreen title={t('public.support.title')} lastUpdated={POLICY_EFFECTIVE_DATE} sections={sections} />;
}
