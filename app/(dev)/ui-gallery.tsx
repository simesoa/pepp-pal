import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  ActionButton, Banner, Button, Card, ChoiceRow, Chip, LinkButton, LoadingState, Panel, Pill, StatTile, DayDivider, EmptyState, Icon, Input, ListGroup, ListRow, MessageBubble, PairMark,
  Screen, ScreenHeader, Sheet, Skeleton, SkeletonLines, SystemNote, Tabs, Text, TypingIndicator, iconNames,
  useConfirm, useToast,
} from '@/components/ui';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemePreference } from '@/lib/theme/theme';
import type { ColorToken } from '@/lib/theme/tokens';

/**
 * DEV-ONLY component gallery (route: /ui-gallery). Not linked from the app;
 * (dev)/_layout.tsx redirects away in production builds. Shows every primitive
 * in the active scheme — flip System/Light/Dark with the switcher at the top.
 */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="mt-8">
      <Text variant="overline" tone="accent" className="mb-3">{title}</Text>
      <View style={{ gap: 12 }}>{children}</View>
    </View>
  );
}

// Full class names (Tailwind can't see dynamically built ones).
const swatches: [ColorToken, string][] = [
  ['bg', 'bg-bg'], ['surface', 'bg-surface'], ['surface-2', 'bg-surface-2'], ['accent', 'bg-accent'], ['accent-soft', 'bg-accent-soft'],
  ['accent-deep', 'bg-accent-deep'], ['butter', 'bg-butter'], ['mint', 'bg-mint'], ['pink', 'bg-pink'],
  ['danger', 'bg-danger'], ['success', 'bg-success'], ['warning', 'bg-warning'],
];

export default function UiGallery() {
  const router = useRouter();
  const { preference, setPreference, scheme } = useTheme();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<'stats' | 'reports' | 'users'>('stats');
  const [chip, setChip] = useState('Harassment');
  const [sheet, setSheet] = useState(false);
  const [sw, setSw] = useState(true);
  const [pw, setPw] = useState('');

  const prefs: ThemePreference[] = ['system', 'light', 'dark'];

  return (
    <Screen scroll>
      <ScreenHeader title="UI gallery" subtitle={`Sunroom · ${scheme} (pref: ${preference})`} onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Tabs items={prefs.map((p) => ({ key: p, label: p }))} value={preference} onChange={setPreference} />

      <Section title="Colour tokens">
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          {swatches.map(([s, cls]) => (
            <View key={s} className="items-center" style={{ width: 72 }}>
              <View className={`w-14 h-14 rounded-2xl border-[2.5px] border-line ${cls}`} />
              <Text variant="caption" tone="secondary" className="mt-1 text-center">{s}</Text>
            </View>
          ))}
        </View>
      </Section>

      <Section title="Typography">
        <Text variant="hero">Hey, new friend</Text>
        <Text variant="display">One classmate</Text>
        <Text variant="title">Your whole college story</Text>
        <Text variant="body">Body — Nunito 500. Anonymous until you graduate.</Text>
        <Text variant="bodyBold">Body bold — Nunito 700</Text>
        <Text variant="footnote" tone="secondary">Footnote secondary</Text>
        <Text variant="caption" tone="secondary">Caption secondary</Text>
        <Text variant="overline" tone="accent">Overline</Text>
      </Section>

      <Section title="Buttons">
        <Button label="Let's go!" variant="butter" size="lg" onPress={() => toast('Pressed butter')} />
        <Button label="Primary" onPress={() => toast({ message: 'Saved', tone: 'success' })} leftIcon="sparkle" />
        <Button label="Secondary" variant="secondary" />
        <Button label="Ghost" variant="ghost" />
        <Button label="Delete account" variant="danger" onPress={async () => { const ok = await confirm({ title: 'Delete account?', message: 'This removes your data and login permanently.', confirmLabel: 'Delete', destructive: true }); toast(ok ? 'Confirmed' : 'Cancelled'); }} />
        <Button label="Loading" loading />
        <Button label="Disabled" disabled />
      </Section>

      <Section title="Inputs">
        <Input label="Email" placeholder="you@school.edu" hint="Use your .edu address" keyboardType="email-address" autoCapitalize="none" />
        <Input label="Password" password value={pw} onChangeText={setPw} placeholder="At least 8 characters" />
        <Input label="With error" error="That email isn't a .edu address" defaultValue="me@gmail.com" />
        <Input label="Describe the issue" multiline placeholder="What happened?" />
      </Section>

      <Section title="Cards & list rows">
        <Card className="p-4"><Text variant="title">Raised card</Text><Text variant="body" tone="secondary">Chunky outline + hard shadow.</Text></Card>
        <Card variant="flat" tone="surface" className="p-4"><Text variant="bodyBold">Flat card — calm variant for safety/admin</Text></Card>
        <View className="flex-row" style={{ gap: 12 }}>
          <Card tone="mint" className="p-4 flex-1"><Text tone="inherit" variant="bodyBold" className="text-ink">Mint</Text></Card>
          <Card tone="pink" className="p-4 flex-1"><Text tone="inherit" variant="bodyBold" className="text-ink">Pink</Text></Card>
        </View>
        <ListGroup title="Safety">
          <ListRow title="Crisis resources" subtitle="Call or text 988 · Text HOME to 741741" icon="heart" tile="pink" onPress={() => toast('Crisis resources')} />
          <ListRow title="Notifications" icon="bell" tile="mint" switchValue={sw} onSwitchChange={setSw} />
          <ListRow title="Appearance" icon="moon" tile="butter" value={preference} onPress={() => setPreference(scheme === 'dark' ? 'light' : 'dark')} />
        </ListGroup>
        <ListGroup title="Account">
          <ListRow title="Sign out" icon="logout" onPress={() => {}} />
          <ListRow title="Delete account" subtitle="Removes your data and login for good" icon="trash" destructive onPress={() => {}} />
        </ListGroup>
      </Section>

      <Section title="Tabs & chips">
        <Tabs items={[{ key: 'stats', label: 'Stats' }, { key: 'reports', label: 'Reports', badge: 3 }, { key: 'users', label: 'Users' }]} value={tab} onChange={setTab} />
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          {['Harassment', 'Spam', 'Personal info', 'Other'].map((c) => <Chip key={c} label={c} selected={chip === c} onPress={() => setChip(c)} />)}
          <Chip label="Mint" tone="mint" onPress={() => {}} />
          <Chip label="Removable" tone="pink" onRemove={() => {}} />
        </View>
      </Section>

      <Section title="Calm / admin pieces">
        <Panel title="Panel" right={<LinkButton label="Export" icon="send" onPress={() => {}} />}>
          <View className="flex-row" style={{ gap: 8 }}><Pill label="open" tone="open" /><Pill label="resolved" tone="success" /><Pill label="banned" tone="danger" /><Pill label="neutral" /></View>
        </Panel>
        <View className="flex-row" style={{ gap: 8 }}><StatTile label="Users" value={128} accent /><StatTile label="Pairs" value={54} /></View>
        <ChoiceRow label="Range" items={[{ key: '7', label: '7 days' }, { key: '30', label: '30 days' }]} value="7" onChange={() => {}} />
        <View className="flex-row" style={{ gap: 8 }}><ActionButton label="Dismiss" onPress={() => {}} grow /><ActionButton label="Ban" tone="danger" onPress={() => {}} grow /></View>
        <View style={{ height: 60 }}><LoadingState label="Loading" /></View>
      </Section>

      <Section title="Banners & toast">
        <Banner tone="info" message="Your Penn Pal hasn't replied in a while. Say hi again?" actionLabel="Send a starter" onAction={() => {}} />
        <Banner tone="warning" title="Keep it anonymous" message="Phone numbers and handles can't be shared here." onDismiss={() => {}} />
        <Banner tone="danger" message="Message failed to send. Check your connection." />
        <Banner tone="success" message="Report sent. Thanks for looking out." />
        <Button label="Show toast" variant="secondary" onPress={() => toast({ message: 'Copied to clipboard', tone: 'info' })} />
        <Button label="Show toast with action" variant="secondary" onPress={() => toast({ message: 'Message deleted', actionLabel: 'Undo', onAction: () => {} })} />
      </Section>

      <Section title="Sheet">
        <Button label="Open sheet" variant="secondary" onPress={() => setSheet(true)} />
        <Sheet visible={sheet} onClose={() => setSheet(false)} title="Report this chat">
          <Text variant="body" tone="secondary" className="mb-4">Tell us what happened. Your report is private.</Text>
          <Button label="Send report" onPress={() => setSheet(false)} />
        </Sheet>
      </Section>

      <Section title="Messages">
        <View className="bg-bg">
          <DayDivider label="Tuesday" />
          <MessageBubble text="Midterms week finally over 😮‍💨 how'd yours go?" isSelf={false} groupPosition="single" time="9:41 PM" />
          <MessageBubble text="Survived! Orgo almost ate me" isSelf groupPosition="first" />
          <MessageBubble text="Going to sleep until Friday" isSelf groupPosition="last" time="9:42 PM" edited />
          <MessageBubble text="The campus cat let me pet it 🐈" isSelf status="pending" />
          <MessageBubble text="Sending this one failed" isSelf status="failed" onRetry={() => toast('Retrying…')} />
          <MessageBubble text="" isSelf={false} status="deleted" />
          <SystemNote text="This chat has been quiet for 14 days" />
          <TypingIndicator />
        </View>
      </Section>

      <Section title="Identity · PairMark">
        <View className="flex-row items-center" style={{ gap: 16 }}>
          {['pair-1', 'pair-2', 'pair-3', 'pair-4'].map((s) => <PairMark key={s} seed={s} size={56} />)}
          <PairMark seed="pair-1" size={24} />
        </View>
      </Section>

      <Section title="Icons">
        <View className="flex-row flex-wrap" style={{ gap: 14 }}>
          {iconNames.map((n) => <View key={n} className="items-center" style={{ width: 64 }}><Icon name={n} /><Text variant="caption" tone="secondary" numberOfLines={1}>{n}</Text></View>)}
        </View>
      </Section>

      <Section title="Loading & empty states">
        <Card className="p-4"><SkeletonLines lines={3} /></Card>
        <View className="flex-row items-center" style={{ gap: 12 }}><Skeleton variant="circle" /><View className="flex-1"><Skeleton /></View></View>
        <Skeleton variant="block" />
        <Card variant="flat"><EmptyState title="Say hi 👋" body="Your Penn Pal is waiting. Pick a starter or write your own." actionLabel="Show starters" onAction={() => {}} /></Card>
      </Section>
    </Screen>
  );
}
