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

let memoryFallbackData: KanbanData | null = null;
let memoryFallbackFileHandle: unknown = null;

function openKanbanDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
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

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open IndexedDB.'));
  });
}

export async function loadKanbanSnapshot(): Promise<KanbanData | null> {
  try {
    const db = await openKanbanDatabase();
    return await new Promise<KanbanData | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(PRIMARY_RECORD_KEY);

      getReq.onsuccess = () => {
        const result = getReq.result as KanbanData | undefined;
        resolve(result ?? null);
      };
      getReq.onerror = () =>
        reject(getReq.error ?? new Error('Failed to read IndexedDB snapshot.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return memoryFallbackData;
  }
}

export async function saveKanbanSnapshot(data: KanbanData): Promise<void> {
  memoryFallbackData = data;
  try {
    const db = await openKanbanDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(data, PRIMARY_RECORD_KEY);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to write IndexedDB snapshot.'));
      };
    });
  } catch {
    // Graceful degradation to in-memory snapshot when storage is restricted
  }
}

export async function loadStoredFileHandle<T = unknown>(): Promise<T | null> {
  try {
    const db = await openKanbanDatabase();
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
      tx.oncomplete = () => db.close();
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
    const db = await openKanbanDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(handle, LOCAL_FILE_HANDLE_KEY);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to save file handle.'));
      };
    });
  } catch {
    // Ignore restricted IndexedDB structured clone failure
  }
}

export async function clearStoredFileHandle(): Promise<void> {
  memoryFallbackFileHandle = null;
  try {
    const db = await openKanbanDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(LOCAL_FILE_HANDLE_KEY);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to clear file handle.'));
      };
    });
  } catch {
    // Ignore restricted storage failure
  }
}
