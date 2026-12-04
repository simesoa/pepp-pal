import { detectPlatform, shouldOfferInstall } from '@/lib/pwa';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36';
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';

describe('pwa install hint helpers', () => {
  it('detects platforms', () => {
    expect(detectPlatform(IPHONE)).toBe('ios');
    expect(detectPlatform(ANDROID)).toBe('android');
    expect(detectPlatform(DESKTOP, 0)).toBe('other');
    expect(detectPlatform(DESKTOP, 5)).toBe('ios'); // iPadOS desktop-class UA
  });
  it('offers install only on mobile browsers that are not already installed', () => {
    expect(shouldOfferInstall({ userAgent: IPHONE })).toBe(true);
    expect(shouldOfferInstall({ userAgent: ANDROID })).toBe(true);
    expect(shouldOfferInstall({ userAgent: DESKTOP })).toBe(false);
    expect(shouldOfferInstall({ userAgent: IPHONE, standaloneNav: true })).toBe(false);
    expect(shouldOfferInstall({ userAgent: ANDROID, standaloneMedia: true })).toBe(false);
    expect(shouldOfferInstall({})).toBe(false);
  });
});
