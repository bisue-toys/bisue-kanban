import { createId } from '../domain/id';

const SYNC_CHANNEL_NAME = 'bisue-kanban:sync-v1';

interface SyncMessage {
  readonly senderTabId: string;
  readonly updatedAt: number;
}

export interface TabSyncController {
  readonly notifyDataSaved: () => void;
  readonly dispose: () => void;
}

export function createTabSyncController(
  onRemoteUpdate: () => void,
): TabSyncController {
  if (typeof BroadcastChannel === 'undefined') {
    return {
      notifyDataSaved: () => undefined,
      dispose: () => undefined,
    };
  }

  const tabId = createId('tab');
  const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);

  channel.onmessage = (event: MessageEvent<unknown>) => {
    const payload = event.data as Partial<SyncMessage> | null;
    if (
      payload &&
      typeof payload.senderTabId === 'string' &&
      payload.senderTabId !== tabId
    ) {
      onRemoteUpdate();
    }
  };

  return {
    notifyDataSaved: () => {
      const msg: SyncMessage = {
        senderTabId: tabId,
        updatedAt: Date.now(),
      };
      channel.postMessage(msg);
    },
    dispose: () => {
      channel.close();
    },
  };
}
