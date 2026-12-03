/**
 * The UI gallery (app/(dev)/ui-gallery) is available in dev builds only, or when a
 * build explicitly sets EXPO_PUBLIC_ENABLE_UI_GALLERY=1 (e.g. design review preview).
 * It is not linked from any production navigation.
 */
export function isUiGalleryEnabled(): boolean {
  return (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_ENABLE_UI_GALLERY === '1';
}
