import AsyncStorage from '@react-native-async-storage/async-storage';

export interface OutboxItem {
  clientId: string;
  content: string;
  createdAt: string;
  status: 'queued' | 'failed';
  /** Why a send failed permanently (e.g. muted / rate limited). */
  failReason?: string;
}

const key = (pairId: string, userId: string) => `@pennpal:outbox:${pairId}:${userId}`;

export function newClientId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export async function loadOutbox(pairId: string, userId: string): Promise<OutboxItem[]> {
  try {
    const raw = await AsyncStorage.getItem(key(pairId, userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OutboxItem[]) : [];
  } catch {
    return [];
  }
}

export async function saveOutbox(
  pairId: string,
  userId: string,
  items: OutboxItem[],
): Promise<void> {
  try {
    if (items.length === 0) await AsyncStorage.removeItem(key(pairId, userId));
    else await AsyncStorage.setItem(key(pairId, userId), JSON.stringify(items));
  } catch {
    // best effort
  }
}
