/**
 * Policy copy shared by in-app screens (app/(app)/policy/*) and the public
 * web pages (app/(public)/*). Contact/legal values come from lib/config.ts.
 */
import type { PolicySection } from '@/components/PolicyScreen';
import { SUPPORT_EMAIL, LEGAL_ENTITY, LEGAL_STATE, POLICY_EFFECTIVE_DATE } from '@/lib/config';

export const POLICY_LAST_UPDATED = POLICY_EFFECTIVE_DATE;

export const PRIVACY_SECTIONS: PolicySection[] = [
  {
    body: 'Penn Pal ("we", "us") is committed to protecting your privacy. This policy explains what information we collect, why we collect it, and how we use it.',
  },
  {
    heading: '1. Information we collect',
    body: 'When you create an account we collect your .edu email address and graduation year. You may optionally share a brief prompt about what you are going through. We store messages you send within the app. We do not collect your real name, phone number, location, or any social media identifiers.',
  },
  {
    heading: '2. How we use your information',
    body: 'Your email and graduation year are used solely to create your account and match you with a partner in your graduating class. Your messages are stored in order to deliver them to your matched partner and to allow moderation if a report is filed. We do not sell, rent, or share your personal data with third parties for marketing purposes.',
  },
  {
    heading: '3. Anonymity',
    body: 'Penn Pal is designed to be anonymous. Your matched partner never sees your email address or graduation year. Automated filters prevent identity-revealing content from being sent. Your identity is protected until you choose to reveal it, if ever.',
  },
  {
    heading: '4. Data retention',
    body: 'Your account data and messages are retained for the duration of your account. If you delete your account, your profile is anonymised and your auth credentials are removed. Message content may be retained in anonymised form for safety and moderation purposes.',
  },
  {
    heading: '5. Security',
    body: 'We use Supabase to store your data, which encrypts data in transit (TLS) and at rest. Row Level Security ensures you can only access data belonging to your account and your matched pair. We do not store passwords in plain text.',
  },
  {
    heading: '6. Children',
    body: `Penn Pal is intended for college students. We do not knowingly collect information from users under the age of 13. If you believe a minor has created an account, please contact ${SUPPORT_EMAIL}.`,
  },
  {
    heading: '7. Changes to this policy',
    body: 'We may update this policy from time to time. We will notify you of significant changes via the app. Continued use of Penn Pal after changes constitutes acceptance of the updated policy.',
  },
  {
    heading: '8. Contact',
    body: `Questions? Email us at ${SUPPORT_EMAIL}.`,
  },
];

export const TERMS_SECTIONS: PolicySection[] = [
  {
    body: 'By using Penn Pal you agree to these Terms of Service. Please read them carefully.',
  },
  {
    heading: '1. Eligibility',
    body: 'You must be a current college student with a valid .edu email address to use Penn Pal. By creating an account you represent that this is true.',
  },
  {
    heading: '2. Account',
    body: 'You are responsible for maintaining the security of your password. You may not share your account with another person. Each student is limited to one account.',
  },
  {
    heading: '3. Acceptable use',
    body: 'Penn Pal is a private emotional support platform. You agree not to use it to harass, threaten, or abuse your matched partner; share sexually explicit content; attempt to identify your matched partner before graduation; spam or send unsolicited commercial messages; circumvent any safety or technical measures; or violate any applicable law.',
  },
  {
    heading: '4. Anonymous match',
    body: 'You are matched with one partner per matching cycle. We do not guarantee a match will be available immediately. Matches are made by graduation year only. We do not guarantee any particular quality or compatibility of match.',
  },
  {
    heading: '5. Reporting and moderation',
    body: 'We reserve the right to review conversations that have been reported, to ban accounts that violate these terms, and to preserve data for safety and legal purposes. Reporting a conversation does not guarantee action.',
  },
  {
    heading: '6. Disclaimers',
    body: 'Penn Pal is not a mental health service, crisis line, or substitute for professional help. If you are in crisis please contact 988 (US) or your local emergency services. We provide the service "as is" without warranty of any kind.',
  },
  {
    heading: '7. Limitation of liability',
    body: 'To the maximum extent permitted by law, Penn Pal and its creators shall not be liable for any indirect, incidental, or consequential damages arising out of your use of the app.',
  },
  {
    heading: '8. Changes',
    body: 'We may modify these terms at any time. Continued use of the app after changes constitutes acceptance. We will provide notice of material changes within the app.',
  },
  {
    heading: '9. Governing law',
    body: `Penn Pal is operated by ${LEGAL_ENTITY}. These terms are governed by the laws of ${LEGAL_STATE}, United States, without regard to conflict of law principles.`,
  },
  {
    heading: '10. Contact',
    body: `For questions about these terms, contact ${SUPPORT_EMAIL}.`,
  },
];

export const GUIDELINES_SECTIONS: PolicySection[] = [
  {
    body: 'Penn Pal is built on trust and human connection. These guidelines exist to keep it that way. Violating them may result in your account being suspended or removed.',
  },
  {
    heading: 'Be kind',
    body: 'Your Penn Pal is a real person going through their own college journey. Treat them with the same respect you would want. Harassment, insults, and cruelty of any kind will not be tolerated.',
  },
  {
    heading: 'Stay anonymous',
    body: 'Do not share your real name, phone number, email, social media handles, school name, or any other information that could identify you. This protects both of you and preserves what makes Penn Pal special. Automated filters are in place, but they are not perfect — please act in good faith.',
  },
  {
    heading: 'No explicit content',
    body: 'Penn Pal is not a dating or adult platform. Sexual content, solicitation, or any content inappropriate for a general audience is prohibited.',
  },
  {
    heading: 'No threats or violence',
    body: 'Threatening language, encouragement of self-harm, or any content that could endanger you or your partner is prohibited. If you or someone else is in immediate danger, please call emergency services.',
  },
  {
    heading: 'No spam',
    body: 'Repeated, irrelevant, or automated messages are not allowed.',
  },
  {
    heading: 'Use the tools provided',
    body: 'If you are uncomfortable with a conversation, use the "Block and rematch" option to leave safely. If you believe a conversation violates these guidelines, tap "Report conversation" so our team can review it. We take all reports seriously.',
  },
  {
    heading: 'Mental health',
    body: 'Penn Pal is a peer connection, not a substitute for professional mental health support. If you or your partner appear to be in crisis, please share the 988 Suicide & Crisis Lifeline (call or text 988 in the US) or encourage them to seek professional help.',
  },
  {
    heading: 'Enforcement',
    body: 'We review reported conversations and reserve the right to remove content, ban accounts, or involve authorities if necessary. We aim to be fair and consistent.',
  },
];
