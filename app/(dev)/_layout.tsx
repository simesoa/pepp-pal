import { Redirect, Stack } from 'expo-router';
import { isUiGalleryEnabled } from '@/lib/devFlags';

/** Dev-only routes. Production builds redirect home unless EXPO_PUBLIC_ENABLE_UI_GALLERY=1. */
export default function DevLayout() {
  if (!isUiGalleryEnabled()) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}
