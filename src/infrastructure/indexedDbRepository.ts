import { reconcileRemoteWithLocalChanges } from '../domain/snapshotMerge';
import type { KanbanData } from '../domain/types';

/**
 * Namespaced IndexedDB database to isolate storage across all repositories
 * sharing the same `*.github.io` origin on GitHub Pages (DEPLOY 4.3, SPEC 1).
 */
const DB_NAME = 'bisue-kanban-db';
const DB_VERSION = 1;
const STORE_NAME = 'kanban_snapshots';
const PRIMARY_RECORD_KEY = 'bisue-kanban:v1:snapshot';
const QUARANTINE_RECORD_KEY = 'bisue-kanban:v1:quarantine-snapshot';
const LOCAL_FILE_HANDLE_KEY = 'bisue-kanban:v1:local-file-handle';

export interface SaveSnapshotOptions {
  readonly baseSnapshot?: KanbanData | null;
  readonly forceOverwrite?: boolean;
}

export type SnapshotSaveResult =
  | {
      readonly ok: true;
      readonly errorMessage: null;
      readonly persistedSnapshot: KanbanData;
      readonly mergedWithDisk: boolean;
    }
  | { readonly ok: false; readonly errorMessage: string };

interface QueuedSaveJob {
  readonly snapshot: KanbanData;
  readonly baseSnapshot: KanbanData | null;
  readonly forceOverwrite: boolean;
}

let memoryFallbackData: KanbanData | null = null;
let memoryFallbackFileHandle: unknown = null;
let simulateWriteFailureForTest = false;

let cachedDbPromise: Promise<IDBDatabase> | null = null;
let queuedJob: QueuedSaveJob | null = null;
let writeDrainPromise: Promise<SnapshotSaveResult> | null = null;

export function __setIndexedDbWriteFailureForTests(shouldFail: boolean): void {
  simulateWriteFailureForTest = shouldFail;
}

export async function __resetIndexedDbRepositoryForTests(): Promise<void> {
  simulateWriteFailureForTest = false;
  queuedJob = null;
  if (writeDrainPromise) {
    await writeDrainPromise.catch(() => undefined);
  }
  memoryFallbackData = null;
  memoryFallbackFileHandle = null;

  if (cachedDbPromise) {
    try {
      const db = await cachedDbPromise;
      db.close();
    } catch {
      // Ignore already failed connection
    }
    cachedDbPromise = null;
  }

  if (typeof indexedDB !== 'undefined') {
    await new Promise<void>((resolve) => {
      const delReq = indexedDB.deleteDatabase(DB_NAME);
      delReq.onsuccess = () => resolve();
      delReq.onerror = () => resolve();
      delReq.onblocked = () => resolve();
    });
  }
}

function describeStorageWriteError(err: unknown): string {
  if (err instanceof DOMException && err.name === 'QuotaExceededError') {
    return '브라우저 저장 공간(IndexedDB)이 부족하여 변경사항을 영구 저장하지 못했습니다. 즉시 JSON 내보내기로 데이터를 백업해 주세요.';
  }
  return '브라우저 로컬 저장소(IndexedDB)에 기록하지 못했습니다(사생활 보호 모드 또는 저장소 접근 제한). 탭을 닫기 전에 JSON 내보내기로 백업해 주세요.';
}

function getKanbanDatabase(): Promise<IDBDatabase> {
  if (cachedDbPromise) {
    return cachedDbPromise;
  }

  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedDbPromise = null;
      reject(new Error('IndexedDB is not available in this environment.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      cachedDbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB.'));
    };
  });

  return cachedDbPromise;
}

/**
 * Executes an atomic read-merge-write inside a single IndexedDB `readwrite` transaction.
 * Because IndexedDB serializes `readwrite` transactions across all tabs on the same origin,
 * reading `store.get` and merging against `baseSnapshot` before `store.put` makes it
 * impossible for a tab with a slightly stale base to overwrite sibling-tab edits.
 */
async function writeSingleSnapshotToDb(job: QueuedSaveJob): Promise<{
  readonly persistedSnapshot: KanbanData;
  readonly mergedWithDisk: boolean;
}> {
  if (simulateWriteFailureForTest) {
    throw new DOMException('Simulated quota failure', 'QuotaExceededError');
  }

  const db = await getKanbanDatabase();
  return await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);

    let finalSnapshot = job.snapshot;
    let mergedWithDisk = false;

    if (job.forceOverwrite || !job.baseSnapshot) {
      store.put(finalSnapshot, PRIMARY_RECORD_KEY);
    } else {
      const getReq = store.get(PRIMARY_RECORD_KEY);
      getReq.onsuccess = () => {
        const diskSnapshot = getReq.result as KanbanData | undefined;
        if (
          diskSnapshot &&
          diskSnapshot !== job.baseSnapshot &&
          JSON.stringify(diskSnapshot) !== JSON.stringify(job.baseSnapshot)
        ) {
          const reconciled = reconcileRemoteWithLocalChanges(
            job.baseSnapshot,
            job.snapshot,
            diskSnapshot,
          );
          finalSnapshot = reconciled.merged;
          mergedWithDisk =
            JSON.stringify(finalSnapshot) !== JSON.stringify(job.snapshot);
        }
        store.put(finalSnapshot, PRIMARY_RECORD_KEY);
      };
      getReq.onerror = () => {
        reject(
          getReq.error ??
            new Error('Failed to read existing IndexedDB snapshot before write.'),
        );
      };
    }

    tx.oncomplete = () =>
      resolve({ persistedSnapshot: finalSnapshot, mergedWithDisk });
    tx.onerror = () =>
      reject(tx.error ?? new Error('Failed to write IndexedDB snapshot.'));
    tx.onabort = () =>
      reject(tx.error ?? new Error('IndexedDB snapshot transaction aborted.'));
  });
}

export async function loadKanbanSnapshot(): Promise<KanbanData | null> {
  try {
    const db = await getKanbanDatabase();
    return await new Promise<KanbanData | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(PRIMARY_RECORD_KEY);

      getReq.onsuccess = () => {
        const result = getReq.result as KanbanData | undefined;
        resolve(result ?? null);
      };
      getReq.onerror = () =>
        reject(
          getReq.error ?? new Error('Failed to read IndexedDB snapshot.'),
        );
    });
  } catch {
    return memoryFallbackData;
  }
}

/**
 * Strictly serialized latest-wins + atomic cross-tab read-merge-write IndexedDB writer.
 */
export async function saveKanbanSnapshot(
  data: KanbanData,
  options: SaveSnapshotOptions = {},
): Promise<SnapshotSaveResult> {
  memoryFallbackData = data;
  const preserveInitialBase =
    queuedJob !== null && !options.forceOverwrite && !queuedJob.forceOverwrite
      ? queuedJob.baseSnapshot
      : (options.baseSnapshot ?? null);

  queuedJob = {
    snapshot: data,
    baseSnapshot: preserveInitialBase,
    forceOverwrite: Boolean(options.forceOverwrite),
  };

  if (writeDrainPromise) {
    return writeDrainPromise;
  }

  writeDrainPromise = (async (): Promise<SnapshotSaveResult> => {
    let lastResult: SnapshotSaveResult = {
      ok: true,
      errorMessage: null,
      persistedSnapshot: data,
      mergedWithDisk: false,
    };

    try {
      while (queuedJob !== null) {
        const targetJob: QueuedSaveJob = queuedJob;
        queuedJob = null;
        try {
          const outcome = await writeSingleSnapshotToDb(targetJob);
          memoryFallbackData = outcome.persistedSnapshot;
          // `nextPending.snapshot` was derived in this tab's reducer from `targetJob.snapshot` (not from
          // `outcome.persistedSnapshot`, which may include sibling-tab additions). Setting `baseSnapshot`
          // to `targetJob.snapshot` ensures the next iteration diffs `targetJob.snapshot -> nextPending.snapshot`
          // cleanly onto `outcome.persistedSnapshot` without treating sibling-tab entities as local deletions.
          const nextPending = queuedJob as QueuedSaveJob | null;
          if (nextPending !== null && !nextPending.forceOverwrite) {
            queuedJob = {
              ...nextPending,
              baseSnapshot: targetJob.snapshot,
            };
          }
          lastResult = {
            ok: true,
            errorMessage: null,
            persistedSnapshot: outcome.persistedSnapshot,
            mergedWithDisk: outcome.mergedWithDisk,
          };
        } catch (err) {
          cachedDbPromise = null;
          const nextPending = queuedJob as QueuedSaveJob | null;
          if (nextPending !== null && !nextPending.forceOverwrite) {
            queuedJob = {
              ...nextPending,
              baseSnapshot: targetJob.baseSnapshot,
            };
          }
          lastResult = {
            ok: false,
            errorMessage: describeStorageWriteError(err),
          };
        }
      }
      return lastResult;
    } finally {
      writeDrainPromise = null;
    }
  })();

  return writeDrainPromise;
}

export function isSnapshotWriteInFlight(): boolean {
  return writeDrainPromise !== null || queuedJob !== null;
}

export function waitForPendingSnapshotWrites(): Promise<void> {
  return writeDrainPromise
    ? writeDrainPromise.then(() => undefined)
    : Promise.resolve();
}

export async function loadStoredFileHandle<T = unknown>(): Promise<T | null> {
  try {
    const db = await getKanbanDatabase();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(LOCAL_FILE_HANDLE_KEY);

      getReq.onsuccess = () => {
        const result = getReq.result as T | undefined;
        resolve(result ?? null);
      };
      getReq.onerror = () =>
        reject(getReq.error ?? new Error('Failed to read stored file handle.'));
    });
  } catch {
    return (memoryFallbackFileHandle as T | null) ?? null;
  }
}

export async function saveStoredFileHandle<T = unknown>(
  handle: T,
): Promise<void> {
  memoryFallbackFileHandle = handle;
  try {
    const db = await getKanbanDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(handle, LOCAL_FILE_HANDLE_KEY);

      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to save file handle.'));
    });
  } catch {
    // Ignore restricted IndexedDB structured clone failure
  }
}

export async function clearStoredFileHandle(): Promise<void> {
  memoryFallbackFileHandle = null;
  try {
    const db = await getKanbanDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(LOCAL_FILE_HANDLE_KEY);

      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to clear file handle.'));
    });
  } catch {
    // Ignore restricted storage failure
  }
}

export async function saveQuarantineSnapshot(rawPayload: unknown): Promise<void> {
  try {
    const db = await getKanbanDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(
        { quarantinedAt: new Date().toISOString(), payload: rawPayload },
        QUARANTINE_RECORD_KEY,
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to save quarantine snapshot.'));
    });
  } catch {
    // Ignore restricted storage failure
  }
}

export async function loadQuarantineSnapshot(): Promise<unknown> {
  try {
    const db = await getKanbanDatabase();
    return await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(QUARANTINE_RECORD_KEY);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () =>
        reject(req.error ?? new Error('Failed to read quarantine snapshot.'));
    });
  } catch {
    return null;
  }
}
