# Penn Pal design system ("Sunroom")

Foundation shipped in this repo; screens migrate onto it in separate PRs.

## Use it

- **Colours:** semantic Tailwind classes only — `bg-bg`, `bg-surface`, `bg-surface-2`, `text-primary`, `text-secondary`, `bg-accent`/`text-on-accent`, `bg-butter|mint|pink`, `border-line`, `border-field-border`, `bg-danger-soft`, … (see `lib/theme/tokens.js`). Never hex, never `dark:` for colours — light/dark is handled by CSS variables.
- **Non-class APIs** (StatusBar, `placeholderTextColor`, Stack `contentStyle`, SVG): `const { colors, isDark } = useTheme()` from `@/lib/theme/ThemeContext`.
- **Theme preference:** `system | light | dark`, persisted in AsyncStorage (`pp.theme`). Default is **dark** (`DEFAULT_THEME_PREFERENCE` in `lib/theme/theme.ts`) until every screen has migrated; the final cleanup PR flips it to `system`.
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
- `penn-*` classes still work (aliased to the new tokens). Remove after all screens migrate.
- `global.css` mirrors `lib/theme/tokens.js` for the pre-JS web paint; `tests/theme/tokens.test.ts` fails on drift and enforces WCAG contrast for both schemes.

## Screen tracks (non-overlapping ownership)

| # | Track | Owns |
|---|---|---|
| 1 | Auth entry | `app/(auth)/_layout.tsx`, `welcome.tsx`, `login.tsx`, `signup.tsx` |
| 2 | Auth recovery | `app/(auth)/forgot-password.tsx`, `app/auth/reset-password.tsx`, `app/auth/callback.tsx` |
| 3 | Status / waiting / banned | `app/(app)/status.tsx`, `waiting.tsx`, `banned.tsx`, `app/(app)/_layout.tsx`, `components/ErrorState.tsx` |
| 4 | Chat | `app/(app)/chat.tsx`, `components/MessageBubble.tsx` (migrate onto `ui/MessageBubble`), `StarterPrompts.tsx`, `IdentityWarningBanner.tsx`, `WarningNotice.tsx`, `ReadReceiptsModal.tsx` |
| 5 | Safety modals | `components/ChatMenuModal.tsx`, `SafetyModal.tsx`, `ReportMessageModal.tsx` |
| 6 | Settings & policy | `app/(app)/settings.tsx`, `app/(app)/policy/*`, `components/PolicyScreen.tsx`, `NotificationSettings.tsx`, `app/(public)/*` |
| 7 | Reveal & onboarding | `app/(app)/reveal.tsx`, `onboarding.tsx`, `components/RevealBanner.tsx` |
| 8 | Admin | `app/(admin)/*`, `components/admin/*` |
| 9 | Cleanup (last) | remove `penn.*` aliases + hex literals, flip default theme to `system`, update `app.json` (`userInterfaceStyle: automatic`, splash colour), QA doc |
