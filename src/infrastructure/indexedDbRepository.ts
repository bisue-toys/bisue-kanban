import type { KanbanData } from '../domain/types';

/**
 * Namespaced IndexedDB database to isolate storage across all repositories
 * sharing the same `*.github.io` origin on GitHub Pages (DEPLOY 4.3, SPEC 1).
 */
const DB_NAME = 'bisue-kanban-db';
const DB_VERSION = 1;
const STORE_NAME = 'kanban_snapshots';
const PRIMARY_RECORD_KEY = 'bisue-kanban:v1:snapshot';
const LOCAL_FILE_HANDLE_KEY = 'bisue-kanban:v1:local-file-handle';

export type SnapshotSaveResult =
  | { readonly ok: true; readonly errorMessage: null }
  | { readonly ok: false; readonly errorMessage: string };

let memoryFallbackData: KanbanData | null = null;
let memoryFallbackFileHandle: unknown = null;
let simulateWriteFailureForTest = false;

let cachedDbPromise: Promise<IDBDatabase> | null = null;
let queuedSnapshot: KanbanData | null = null;
let writeDrainPromise: Promise<SnapshotSaveResult> | null = null;

export function __setIndexedDbWriteFailureForTests(shouldFail: boolean): void {
  simulateWriteFailureForTest = shouldFail;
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

async function writeSingleSnapshotToDb(snapshot: KanbanData): Promise<void> {
  if (simulateWriteFailureForTest) {
    throw new DOMException('Simulated quota failure', 'QuotaExceededError');
  }
  const db = await getKanbanDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(snapshot, PRIMARY_RECORD_KEY);

    tx.oncomplete = () => resolve();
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
 * Strictly serialized latest-wins IndexedDB snapshot writer.
 * Coalesces rapid concurrent writes onto a single sequential transaction loop
 * and returns explicit success/failure status so UI never falsely reports failed writes as saved.
 */
export async function saveKanbanSnapshot(
  data: KanbanData,
): Promise<SnapshotSaveResult> {
  memoryFallbackData = data;
  queuedSnapshot = data;

  if (writeDrainPromise) {
    return writeDrainPromise;
  }

  writeDrainPromise = (async (): Promise<SnapshotSaveResult> => {
    let lastResult: SnapshotSaveResult = { ok: true, errorMessage: null };
    try {
      while (queuedSnapshot !== null) {
        const target = queuedSnapshot;
        queuedSnapshot = null;
        try {
          await writeSingleSnapshotToDb(target);
          lastResult = { ok: true, errorMessage: null };
        } catch (err) {
          cachedDbPromise = null;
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
  return writeDrainPromise !== null || queuedSnapshot !== null;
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
