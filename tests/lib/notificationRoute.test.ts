jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }));
import { routeForNotificationType } from '@/lib/notifications';

describe('routeForNotificationType', () => {
  it('sends new notification types to their own screens, everything else to chat', () => {
    expect(routeForNotificationType('graduation')).toBe('/(app)/graduation');
    expect(routeForNotificationType('support')).toBe('/(app)/my-support');
    expect(routeForNotificationType('message')).toBe('/chat');
    expect(routeForNotificationType('matched')).toBe('/chat');
    expect(routeForNotificationType(undefined)).toBe('/chat');
  });
});
