import { createBackupEnvelope } from '../domain/backupSchema';
import type { KanbanData } from '../domain/types';

export type FilePermissionState = 'granted' | 'denied' | 'prompt';

export interface SyncFileWritableStream {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

export interface SyncFileHandle {
  readonly name: string;
  queryPermission?: (descriptor?: {
    readonly mode?: 'read' | 'readwrite';
  }) => Promise<FilePermissionState>;
  requestPermission?: (descriptor?: {
    readonly mode?: 'read' | 'readwrite';
  }) => Promise<FilePermissionState>;
  createWritable: () => Promise<SyncFileWritableStream>;
}

interface SaveFilePickerWindow {
  showSaveFilePicker?: (options?: {
    readonly suggestedName?: string;
    readonly types?: readonly {
      readonly description?: string;
      readonly accept: Readonly<Record<string, readonly string[]>>;
    }[];
  }) => Promise<SyncFileHandle>;
}

export function isLocalFileSyncSupported(
  win: unknown = typeof window !== 'undefined' ? window : undefined,
): boolean {
  if (!win || typeof win !== 'object') return false;
  return (
    typeof (win as SaveFilePickerWindow).showSaveFilePicker === 'function'
  );
}

export async function pickLocalBackupFileForSync(
  suggestedName: string,
): Promise<SyncFileHandle | null> {
  if (typeof window === 'undefined') return null;
  const picker = (window as unknown as SaveFilePickerWindow).showSaveFilePicker;
  if (typeof picker !== 'function') return null;

  try {
    return await picker.call(window, {
      suggestedName,
      types: [
        {
          description: 'Kanban JSON Backup (.json)',
          accept: { 'application/json': ['.json'] },
        },
      ],
    });
  } catch (err) {
    // User dismissed native OS file picker
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    if (
      typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name?: string }).name === 'AbortError'
    ) {
      return null;
    }
    throw err;
  }
}

export async function queryFileReadWritePermission(
  handle: SyncFileHandle,
): Promise<FilePermissionState> {
  if (typeof handle.queryPermission !== 'function') {
    return 'granted';
  }
  try {
    return await handle.queryPermission({ mode: 'readwrite' });
  } catch {
    return 'prompt';
  }
}

export async function requestFileReadWritePermission(
  handle: SyncFileHandle,
): Promise<FilePermissionState> {
  if (typeof handle.requestPermission !== 'function') {
    return 'granted';
  }
  try {
    return await handle.requestPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

export async function writeBackupJsonToHandle(
  handle: SyncFileHandle,
  data: KanbanData,
  nowIso: string = new Date().toISOString(),
): Promise<string> {
  const performWrite = async () => {
    const envelope = createBackupEnvelope(data, nowIso);
    const serialized = JSON.stringify(envelope, null, 2);
    const writable = await handle.createWritable();
    await writable.write(serialized);
    await writable.close();
    return nowIso;
  };

  if (
    typeof navigator !== 'undefined' &&
    'locks' in navigator &&
    typeof navigator.locks?.request === 'function'
  ) {
    return await navigator.locks.request(
      'bisue-kanban:local-file-sync',
      performWrite,
    );
  }

  return await performWrite();
}

export interface AutoWriterCallbacks {
  readonly onWriteStart?: () => void;
  readonly onWriteSuccess?: (savedAtIso: string) => void;
  readonly onWriteError?: (error: unknown) => void;
}

export interface LocalFileAutoWriter {
  readonly scheduleWrite: (handle: SyncFileHandle, data: KanbanData) => void;
  readonly flushImmediate: (
    handle: SyncFileHandle,
    data: KanbanData,
  ) => Promise<string | null>;
  readonly cancelPending: () => void;
}

/**
 * Debounced, strictly serialized latest-wins file writer.
 * Prevents overlapping `createWritable()` calls on rapid edits and guarantees
 * cancelled sessions never write stale snapshots after disconnect/reset.
 */
export function createLocalFileAutoWriter(
  debounceMs = 350,
  callbacks: AutoWriterCallbacks = {},
): LocalFileAutoWriter {
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;
  let queuedJob: { handle: SyncFileHandle; data: KanbanData } | null = null;
  let generation = 0;

  async function drainQueue(expectedGen: number): Promise<string | null> {
    if (inFlight) return null;
    inFlight = true;
    let lastSavedIso: string | null = null;

    try {
      while (queuedJob && expectedGen === generation) {
        const currentJob = queuedJob;
        queuedJob = null;
        callbacks.onWriteStart?.();

        try {
          const savedIso = await writeBackupJsonToHandle(
            currentJob.handle,
            currentJob.data,
          );
          if (expectedGen === generation) {
            lastSavedIso = savedIso;
            callbacks.onWriteSuccess?.(savedIso);
          }
        } catch (err) {
          if (expectedGen === generation) {
            callbacks.onWriteError?.(err);
          }
          break;
        }
      }
    } finally {
      inFlight = false;
    }

    return lastSavedIso;
  }

  return {
    scheduleWrite(handle: SyncFileHandle, data: KanbanData) {
      const currentGen = generation;
      queuedJob = { handle, data };
      if (timerId !== null) {
        clearTimeout(timerId);
      }
      timerId = setTimeout(() => {
        timerId = null;
        if (currentGen === generation) {
          void drainQueue(currentGen);
        }
      }, debounceMs);
    },

    async flushImmediate(
      handle: SyncFileHandle,
      data: KanbanData,
    ): Promise<string | null> {
      const currentGen = generation;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      queuedJob = { handle, data };
      return await drainQueue(currentGen);
    },

    cancelPending() {
      generation += 1;
      queuedJob = null;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    },
  };
}
