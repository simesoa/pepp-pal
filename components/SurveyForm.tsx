import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Banner, Button, Panel, Text } from '@/components/ui';
import { SurveyQuestion } from '@/components/SurveyQuestion';
import { t } from '@/lib/i18n';
import {
  AnswerProblem, Answers, AnswerValue, CRISIS_PHONE, DueCheckin, RESOURCES_ROUTE, validateAnswers, wantsSupport,
} from '@/lib/surveys';
import { Linking } from 'react-native';

interface Props {
  checkin: DueCheckin;
  onSubmit: (answers: Answers) => Promise<{ ok: boolean; message?: string }>;
  onDone: () => void;
}

/** Renders a check-in, validates like the server, shows a support panel if the user asked to talk to someone. */
export function SurveyForm({ checkin, onSubmit, onDone }: Props) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>({});
  const [problems, setProblems] = useState<Record<string, AnswerProblem>>({});
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const set = (id: string, v: AnswerValue | undefined) => {
    setAnswers((a) => { const n = { ...a }; if (v === undefined) delete n[id]; else n[id] = v; return n; });
    setProblems((p) => { const n = { ...p }; delete n[id]; return n; });
  };

  const send = async () => {
    const p = validateAnswers(checkin.questions, answers);
    setProblems(p);
    if (Object.keys(p).length) return;
    setSending(true); setError('');
    const res = await onSubmit(answers);
    setSending(false);
    if (res.ok) setSent(true); else setError(t('research.checkin.errors.server'));
  };

  const support = wantsSupport(checkin.questions, answers);
  if (sent) {
    return (
      <View>
        <Panel title={t('research.checkin.thanks')}><Text variant="body">{t('research.checkin.thanksBody')}</Text></Panel>
        {support ? (
          <Panel title={t('research.checkin.supportTitle')}>
            <Text variant="body" className="mb-3">{t('research.checkin.supportBody')}</Text>
            <View style={{ gap: 8 }}>
              <Button label={t('research.checkin.supportCta')} onPress={() => router.push(RESOURCES_ROUTE as never)} />
              <Button label={t('research.checkin.call988')} variant="secondary" onPress={() => Linking.openURL(CRISIS_PHONE)} />
            </View>
          </Panel>
        ) : null}
        <Button label={t('research.checkin.done')} variant="secondary" onPress={onDone} />
      </View>
    );
  }

  return (
    <View>
      {checkin.questions.map((q) => (
        <SurveyQuestion key={q.id} q={q} value={answers[q.id]} onChange={(v) => set(q.id, v)} problem={problems[q.id]} />
      ))}
      {support ? <View className="mb-4"><Banner tone="info" message={t('research.checkin.supportBody')} /></View> : null}
      {error ? <View className="mb-3"><Banner tone="danger" message={error} /></View> : null}
      <Button label={sending ? t('research.checkin.sending') : t('research.checkin.submit')} loading={sending} onPress={send} />
    </View>
  );
}
