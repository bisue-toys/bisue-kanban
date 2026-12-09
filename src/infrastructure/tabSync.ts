import { createId } from '../domain/id';

const SYNC_CHANNEL_NAME = 'bisue-kanban:sync-v1';
const STORAGE_FALLBACK_KEY = 'bisue-kanban:v1:tab-sync-signal';

export type TabSyncEventType =
  | 'DATA_SAVED'
  | 'DATA_REPLACED'
  | 'FILE_SYNC_LINKED'
  | 'FILE_SYNC_UNLINKED'
  | 'SITE_RESET';

interface SyncMessage {
  readonly eventId: string;
  readonly senderTabId: string;
  readonly type: TabSyncEventType;
  readonly updatedAt: number;
  readonly fileSyncedBySender?: boolean;
}

export interface TabSyncController {
  readonly notifyDataSaved: (fileSyncedBySender?: boolean) => void;
  readonly notifyDataReplaced: () => void;
  readonly notifyFileSyncLinked: () => void;
  readonly notifyFileSyncUnlinked: () => void;
  readonly notifySiteReset: () => void;
  readonly dispose: () => void;
}

export function createTabSyncController(
  onRemoteEvent: (
    type: TabSyncEventType,
    meta?: { readonly fileSyncedBySender: boolean },
  ) => void,
): TabSyncController {
  const tabId = createId('tab');
  const seenEventIds = new Set<string>();
  let disposed = false;

  const rememberEventId = (eventId: string): boolean => {
    if (seenEventIds.has(eventId)) return false;
    seenEventIds.add(eventId);
    if (seenEventIds.size > 120) {
      const oldest = seenEventIds.values().next().value;
      if (oldest !== undefined) {
        seenEventIds.delete(oldest);
      }
    }
    return true;
  };

  const handleIncomingPayload = (rawPayload: unknown) => {
    const payload = rawPayload as Partial<SyncMessage> | null;
    if (
      !payload ||
      typeof payload.senderTabId !== 'string' ||
      payload.senderTabId === tabId ||
      typeof payload.eventId !== 'string'
    ) {
      return;
    }
    const eventType: TabSyncEventType =
      payload.type === 'DATA_REPLACED' ||
      payload.type === 'FILE_SYNC_LINKED' ||
      payload.type === 'FILE_SYNC_UNLINKED' ||
      payload.type === 'SITE_RESET'
        ? payload.type
        : 'DATA_SAVED';

    if (!rememberEventId(payload.eventId)) return;
    onRemoteEvent(eventType, {
      fileSyncedBySender: Boolean(payload.fileSyncedBySender),
    });
  };

  const channel =
    typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(SYNC_CHANNEL_NAME)
      : null;

  if (channel) {
    channel.onmessage = (event: MessageEvent<unknown>) => {
      handleIncomingPayload(event.data);
    };
  }

  const handleWindowStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_FALLBACK_KEY || !event.newValue) return;
    try {
      const parsed: unknown = JSON.parse(event.newValue);
      handleIncomingPayload(parsed);
    } catch {
      // Ignore malformed storage entries
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleWindowStorage);
  }

  const broadcast = (
    type: TabSyncEventType,
    fileSyncedBySender = false,
  ) => {
    if (disposed) return;
    const msg: SyncMessage = {
      eventId: createId('evt'),
      senderTabId: tabId,
      type,
      updatedAt: Date.now(),
      ...(fileSyncedBySender ? { fileSyncedBySender: true } : {}),
    };
    rememberEventId(msg.eventId);

    if (channel) {
      try {
        channel.postMessage(msg);
      } catch {
        // Ignore postMessage if channel is closing
      }
    } else if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_FALLBACK_KEY, JSON.stringify(msg));
      } catch {
        // Ignore restricted storage fallback failure
      }
    }
  };

  return {
    notifyDataSaved: (fileSyncedBySender = false) =>
      broadcast('DATA_SAVED', fileSyncedBySender),
    notifyDataReplaced: () => broadcast('DATA_REPLACED'),
    notifyFileSyncLinked: () => broadcast('FILE_SYNC_LINKED'),
    notifyFileSyncUnlinked: () => broadcast('FILE_SYNC_UNLINKED'),
    notifySiteReset: () => broadcast('SITE_RESET'),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      channel?.close();
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', handleWindowStorage);
      }
    },
  };
}
