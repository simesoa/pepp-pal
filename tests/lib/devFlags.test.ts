import { isUiGalleryEnabled } from '@/lib/devFlags';

describe('ui gallery guard', () => {
  const g = globalThis as unknown as { __DEV__?: boolean };
  const orig = g.__DEV__;
  const env = process.env.EXPO_PUBLIC_ENABLE_UI_GALLERY;
  afterEach(() => {
    g.__DEV__ = orig;
    if (env === undefined) delete process.env.EXPO_PUBLIC_ENABLE_UI_GALLERY; else process.env.EXPO_PUBLIC_ENABLE_UI_GALLERY = env;
  });

  it('is off in production builds unless explicitly enabled', () => {
    // (EXPO_PUBLIC_ENABLE_UI_GALLERY is inlined at bundle time, so only the default can be asserted here.)
    g.__DEV__ = false;
    expect(isUiGalleryEnabled()).toBe(false);
  });
  it('is on in dev', () => {
    g.__DEV__ = true;
    expect(isUiGalleryEnabled()).toBe(true);
  });
});
