import { Message } from '@/types';

export type OutgoingStatus = 'queued' | 'failed';

/** A message as rendered in chat: server fields + local delivery state. */
export interface ChatMessage extends Message {
  client_id?: string | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  /** Present only for messages not yet confirmed by the server. */
  status?: OutgoingStatus;
  /** Human-readable reason when status === 'failed' (muted / rate limited). */
  failReason?: string;
}

export type ConnectionState = 'connected' | 'reconnecting';

/** Edit window; must match migration 009 (`interval '5 minutes'`). */
export const EDIT_WINDOW_MS = 5 * 60 * 1000;
