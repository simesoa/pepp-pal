# Penn Pal design system ("Sunroom")

All screens are migrated. This is the living guide for extending it.

## Use it

- **Colours:** semantic Tailwind classes only — `bg-bg`, `bg-surface`, `bg-surface-2`, `text-primary`, `text-secondary`, `bg-accent`/`text-on-accent`, `bg-butter|mint|pink`, `border-line`, `border-field-border`, `bg-danger-soft`, … (see `lib/theme/tokens.js`). Never hex, never `dark:` for colours — light/dark is handled by CSS variables.
- **Non-class APIs** (StatusBar, `placeholderTextColor`, Stack `contentStyle`, SVG): `const { colors, isDark } = useTheme()` from `@/lib/theme/ThemeContext`.
- **Theme preference:** `system | light | dark`, persisted in AsyncStorage (`pp.theme`); default is `system` (`DEFAULT_THEME_PREFERENCE` in `lib/theme/theme.ts`). On web, `ThemeProvider` also mirrors the variables onto `<html>` so Modals/portals are themed.
- **Type:** `font-display` (Bricolage 800), `font-body`/`font-body-bold`/`font-body-heavy` (Nunito 500/700/800) or the `<Text variant>` component. Sizes: `text-caption|footnote|body|chat|title|display|hero`.
- **Components:** `import { Button, Input, … } from '@/components/ui'`. Gallery: dev builds → `/ui-gallery` (production redirects home unless `EXPO_PUBLIC_ENABLE_UI_GALLERY=1`).
- **Strings:** `import { t } from '@/lib/i18n'`; keys live in `locales/en.json` (typed `TranslationKey`). Extraction of existing screens happens in the screen PRs, each in its own namespace.
- **Alerts/toasts:** `useConfirm()` replaces `Alert.alert`; `useToast()` for transient messages (providers are mounted in `app/_layout.tsx`).
- **Motion:** every animation checks `useReducedMotion()`; constants in `lib/motion.ts`.
- **Safety/admin calm mode:** `Card variant="flat"`, `HardShadow flat`, no bouncy motion.

## Gotchas

- `Animated.View` ignores `className` (NativeWind doesn't wrap it) — put layout classes on a plain `View` and colours/transforms in `style`.
- Tailwind can't see dynamically built class names (`bg-${x}`); use full class strings.
- Import fonts via `lib/fonts.ts` (direct `.ttf` requires). Importing `@expo-google-fonts/*` index files bundles every weight.
- The legacy `penn-*` palette was removed. Don't reintroduce hex literals; use semantic classes or `useTheme().colors`. (`components/AppErrorBoundary.tsx` is the one place that reads `palettes` directly because it renders above `ThemeProvider`.)
- `global.css` mirrors `lib/theme/tokens.js` for the pre-JS web paint (incl. a `prefers-color-scheme: dark` block); `tests/theme/tokens.test.ts` fails on drift and enforces WCAG contrast for both schemes.
- Guards that run in `npm test`: `tests/i18n` (every key used exists in `locales/en.json`), `tests/a11y` (role + label on every interactive element, 44pt target heuristic).

## Component map (`components/ui`)

Text, Icon, HardShadow, Button, LinkButton, ActionButton, Input, Card, Panel, Section, ListRow/ListGroup, Chip, ChoiceRow, Tabs, Banner, Toast, Sheet, ConfirmSheet, EmptyState (`compact` for lists), Skeleton, LoadingState, PairMark, Pill, StatTile, Screen/ScreenHeader, MessageBubble (+DayDivider, TypingIndicator, SystemNote). Admin-only chrome stays in `components/admin/AdminUi.tsx` (`AdminHeader`). Shared formatters: `lib/format.ts`.

## Where things live

| Area | Files |
|---|---|
| Auth | `app/(auth)/*`, `app/auth/*` |
| Status / waiting / banned | `app/(app)/{status,waiting,banned}.tsx`, `components/ErrorState.tsx` |
| Chat | `app/(app)/chat.tsx`, `components/{MessageBubble,StarterPrompts,IdentityWarningBanner,WarningNotice,ReadReceiptsModal}.tsx` |
| Safety modals | `components/{ChatMenuModal,SafetyModal,ReportMessageModal}.tsx` |
| Settings / policy / public | `app/(app)/{settings.tsx,policy/*}`, `app/(public)/*`, `components/{PolicyScreen,NotificationSettings}.tsx` |
| Reveal / onboarding | `app/(app)/{reveal,onboarding}.tsx`, `components/{RevealBanner,RevealHero}.tsx` |
| Admin | `app/(admin)/*`, `components/admin/*` |
