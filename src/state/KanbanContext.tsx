import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_BOARD_FILTER,
  getTodayLocalIso,
  isBoardFilterActive,
} from '../domain/filterRules';
import {
  createBackupEnvelope,
  salvageKanbanSnapshotFromStorage,
} from '../domain/backupSchema';
import { createId } from '../domain/id';
import {
  hasCompletedInitialSetup,
  INITIAL_SETUP_COMPLETED_STORAGE_KEY,
  isPristineInitialWorkspace,
  markInitialSetupCompleted,
  requiresResetBeforeManualInitialSetup,
  resetInitialSetupCompletion,
  shouldAutoOpenInitialSetup,
  type InitialSetupPayload,
} from '../domain/initialSetup';
import {
  createInitialKanbanData,
  createTutorialPreviewKanbanData,
} from '../domain/seed';
import { reconcileRemoteWithLocalChanges } from '../domain/snapshotMerge';
import {
  hasCompletedTutorial,
  markTutorialCompleted,
  resetTutorialCompletion,
} from '../domain/tutorialSteps';
import {
  isCardArchived,
  type BoardFilterState,
  type KanbanData,
} from '../domain/types';
import {
  buildHashFromRoute,
  parseHashToRoute,
  pickValidBoardId,
  reconcileRouteWithData,
  type AppRouteState,
} from '../domain/urlRouter';
import {
  clearStoredFileHandle,
  loadKanbanSnapshot,
  loadStoredFileHandle,
  saveKanbanSnapshot,
  saveQuarantineSnapshot,
  saveStoredFileHandle,
  waitForPendingSnapshotWrites,
} from '../infrastructure/indexedDbRepository';
import { isTagApplicableToBoard } from '../domain/tagRules';
import {
  createLocalFileAutoWriter,
  isLocalFileSyncSupported,
  pickLocalBackupFileForSync,
  queryFileReadWritePermission,
  requestFileReadWritePermission,
  type SyncFileHandle,
} from '../infrastructure/localFileSync';
import { createTabSyncController } from '../infrastructure/tabSync';
import { runWithViewTransition } from '../infrastructure/viewTransition';
import { kanbanReducer, type KanbanAction } from './kanbanReducer';
import {
  KanbanContext,
  type ActiveMainView,
  type KanbanContextValue,
  type LocalFileSyncState,
  type StorageSaveStatus,
} from './useKanban';

const UI_PREFS_STORAGE_KEY = 'bisue-kanban:v1:ui-prefs';

interface StoredUiPrefs {
  readonly activeBoardId?: string | null;
  readonly sidebarCollapsed?: boolean;
}

function readUiPrefs(): StoredUiPrefs {
  try {
    const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as StoredUiPrefs;
  } catch {
    return {};
  }
}

function writeUiPrefs(prefs: StoredUiPrefs): void {
  try {
    localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage restriction
  }
}

function readCurrentWindowHash(): string {
  return typeof window !== 'undefined' ? window.location.hash : '';
}

function isNarrowScreenViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

function syncBrowserHash(route: AppRouteState, mode: 'push' | 'replace'): void {
  if (typeof window === 'undefined') return;
  const targetHash = buildHashFromRoute(route);
  if (window.location.hash === targetHash) return;

  if (mode === 'push') {
    window.history.pushState(null, '', targetHash);
  } else {
    window.history.replaceState(null, '', targetHash);
  }
}

export function KanbanProvider({ children }: { readonly children: ReactNode }) {
  const initialPrefs = useMemo(() => readUiPrefs(), []);
  const initialParsed = useMemo(
    () => parseHashToRoute(readCurrentWindowHash()),
    [],
  );

  const [data, rawDispatch] = useReducer(kanbanReducer, null, () =>
    createInitialKanbanData(),
  );
  const [isHydrated, setIsHydrated] = useState(false);
  const [activeView, setActiveView] = useState<ActiveMainView>(
    initialParsed.hasExplicitRoute ? initialParsed.route.view : 'board',
  );
  const [preferredBoardId, setPreferredBoardId] = useState<string | null>(
    initialParsed.route.boardId ?? initialPrefs.activeBoardId ?? null,
  );
  const [activeCardId, setActiveCardId] = useState<string | null>(
    initialParsed.hasExplicitRoute ? initialParsed.route.cardId : null,
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => initialPrefs.sidebarCollapsed ?? isNarrowScreenViewport(),
  );
  const [boardFilter, setBoardFilter] =
    useState<BoardFilterState>(DEFAULT_BOARD_FILTER);
  const [tempExemptIds, setTempExemptIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [isTutorialOpen, setIsTutorialOpen] = useState<boolean>(false);
  const [isInitialSetupOpen, setIsInitialSetupOpen] = useState<boolean>(false);
  const [isInitialSetupCompleted, setIsInitialSetupCompleted] =
    useState<boolean>(() => hasCompletedInitialSetup());
  const [storageStatus, setStorageStatus] =
    useState<StorageSaveStatus>('saved');
  const [storageErrorMessage, setStorageErrorMessage] = useState<string | null>(
    null,
  );
  const [localFileSync, setLocalFileSync] = useState<LocalFileSyncState>(() => ({
    status: isLocalFileSyncSupported() ? 'disconnected' : 'unsupported',
    fileName: null,
    lastSyncedAt: null,
    errorMessage: null,
  }));

  const lastRemoteSnapshotRef = useRef<KanbanData | null>(null);
  const lastSyncedBaseRef = useRef<KanbanData | null>(null);
  const forceNextSaveOverwriteRef = useRef(false);
  const saveSeqRef = useRef(0);
  const nextHistoryModeRef = useRef<'push' | 'replace'>('replace');
  const openedCardViaPushRef = useRef(false);
  const isNavigatingBackRef = useRef(false);
  const returnCardIdFromTagsRef = useRef<string | null>(null);
  const exposedData = useMemo(
    () =>
      isTutorialOpen
        ? createTutorialPreviewKanbanData(data, undefined, preferredBoardId)
        : data,
    [data, isTutorialOpen, preferredBoardId],
  );
  const dataRef = useRef<KanbanData>(data);
  dataRef.current = data;
  const exposedDataRef = useRef<KanbanData>(exposedData);
  exposedDataRef.current = exposedData;

  const activeFileHandleRef = useRef<SyncFileHandle | null>(null);
  const isFileSyncGrantedRef = useRef<boolean>(false);

  const autoFileWriterRef = useRef<ReturnType<
    typeof createLocalFileAutoWriter
  > | null>(null);
  if (!autoFileWriterRef.current) {
    autoFileWriterRef.current = createLocalFileAutoWriter(350, {
      onWriteStart: () => {
        setLocalFileSync((prev) =>
          prev.fileName
            ? { ...prev, status: 'syncing', errorMessage: null }
            : prev,
        );
      },
      onWriteSuccess: (savedAtIso) => {
        setLocalFileSync((prev) =>
          prev.fileName
            ? {
                ...prev,
                status: 'synced',
                lastSyncedAt: savedAtIso,
                errorMessage: null,
              }
            : prev,
        );
      },
      onWriteError: (err) => {
        const isPermErr =
          err instanceof DOMException &&
          (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        if (isPermErr) {
          isFileSyncGrantedRef.current = false;
          setLocalFileSync((prev) => ({
            ...prev,
            status: 'permission-needed',
            errorMessage: null,
          }));
        } else {
          isFileSyncGrantedRef.current = false;
          setLocalFileSync((prev) => ({
            ...prev,
            status: 'error',
            errorMessage:
              '로컬 백업 파일에 기록하지 못했습니다. 파일이 이동·삭제되었는지 확인 후 다시 연결해 주세요.',
          }));
        }
      },
    });
  }

  const preferredBoardIdRef = useRef<string | null>(preferredBoardId);
  preferredBoardIdRef.current = preferredBoardId;

  const boardFilterRef = useRef<BoardFilterState>(boardFilter);
  boardFilterRef.current = boardFilter;

  const isTutorialOpenRef = useRef<boolean>(isTutorialOpen);
  isTutorialOpenRef.current = isTutorialOpen;

  const isMountedRef = useRef(true);
  const tabSyncRef = useRef<ReturnType<typeof createTabSyncController> | null>(
    null,
  );

  // Hydrate initial state from IndexedDB, reconcile initial URL route, and set up multi-tab sync
  useEffect(() => {
    isMountedRef.current = true;
    let cancelled = false;

    const clearLocalFileHandleInMemory = () => {
      autoFileWriterRef.current?.cancelPending();
      activeFileHandleRef.current = null;
      isFileSyncGrantedRef.current = false;
      setLocalFileSync({
        status: isLocalFileSyncSupported() ? 'disconnected' : 'unsupported',
        fileName: null,
        lastSyncedAt: null,
        errorMessage: null,
      });
    };

    const refreshStoredFileHandleFromDb = async (syncLatestAfterGrant = false) => {
      if (!isLocalFileSyncSupported()) return;
      const storedHandle = await loadStoredFileHandle<SyncFileHandle>();
      if (cancelled) return;
      if (!storedHandle || typeof storedHandle.name !== 'string') {
        clearLocalFileHandleInMemory();
        return;
      }

      activeFileHandleRef.current = storedHandle;
      const perm = await queryFileReadWritePermission(storedHandle);
      if (cancelled) return;

      if (perm === 'granted') {
        isFileSyncGrantedRef.current = true;
        setLocalFileSync((prev) => ({
          status: 'synced',
          fileName: storedHandle.name,
          lastSyncedAt:
            prev.fileName === storedHandle.name ? prev.lastSyncedAt : null,
          errorMessage: null,
        }));
        if (syncLatestAfterGrant) {
          autoFileWriterRef.current?.scheduleWrite(
            storedHandle,
            dataRef.current,
          );
        }
      } else {
        isFileSyncGrantedRef.current = false;
        setLocalFileSync({
          status: 'permission-needed',
          fileName: storedHandle.name,
          lastSyncedAt: null,
          errorMessage: null,
        });
      }
    };

    async function hydrate() {
      const stored = await loadKanbanSnapshot();
      if (cancelled) return;

      let actualData: KanbanData;
      let shouldReconnectFileHandle = false;
      let shouldSyncSalvagedToFile = false;
      if (stored) {
        const check = salvageKanbanSnapshotFromStorage(stored);
        if (check.status === 'valid' || check.status === 'salvaged') {
          actualData = check.data;
          shouldReconnectFileHandle = true;
          shouldSyncSalvagedToFile = check.status === 'salvaged';
          dataRef.current = check.data;
          lastRemoteSnapshotRef.current = check.data;
          lastSyncedBaseRef.current = check.data;
          rawDispatch({ type: 'REPLACE_ALL_DATA', data: check.data });
          if (check.status === 'salvaged') {
            await saveKanbanSnapshot(check.data, { forceOverwrite: true });
          }
        } else {
          // Quarantine the raw unparseable payload in IndexedDB AND unlink any stored local file handle FIRST
          // so neither IndexedDB forensic data nor the user's `.json` backup file on disk is overwritten
          await saveQuarantineSnapshot(stored);
          clearLocalFileHandleInMemory();
          await clearStoredFileHandle();
          tabSyncRef.current?.notifyFileSyncUnlinked();

          const recoveredSeed = createInitialKanbanData();
          actualData = recoveredSeed;
          dataRef.current = recoveredSeed;
          lastRemoteSnapshotRef.current = recoveredSeed;
          lastSyncedBaseRef.current = recoveredSeed;
          rawDispatch({ type: 'REPLACE_ALL_DATA', data: recoveredSeed });
          setStorageStatus('error');
          setStorageErrorMessage(
            '손상된 브라우저 로컬 데이터가 감지되어 원본을 격리 보관하고 안전한 기본 보드로 복구되었습니다(연결된 로컬 백업 파일은 보호를 위해 연결 해제됨). 백업 JSON 파일이 있다면 JSON 가져오기로 복원해 주세요.',
          );
        }
      } else {
        const seeded = createInitialKanbanData();
        actualData = seeded;
        dataRef.current = seeded;
        lastRemoteSnapshotRef.current = seeded;
        lastSyncedBaseRef.current = seeded;
        rawDispatch({ type: 'REPLACE_ALL_DATA', data: seeded });
        const initSave = await saveKanbanSnapshot(seeded, {
          forceOverwrite: true,
        });
        if (!cancelled && !initSave.ok) {
          setStorageStatus('error');
          setStorageErrorMessage(initSave.errorMessage);
        }
      }

      const parsedOnHydrate = parseHashToRoute(readCurrentWindowHash());
      const reconciled = reconcileRouteWithData(
        parsedOnHydrate.route,
        actualData,
        initialPrefs.activeBoardId ?? null,
      );

      nextHistoryModeRef.current = 'replace';
      setActiveView(reconciled.view);
      setPreferredBoardId(reconciled.boardId);
      setActiveCardId(reconciled.cardId);
      setIsHydrated(true);

      const isDeepLinkedExistingEntity =
        parsedOnHydrate.hasExplicitRoute &&
        (actualData.cards.length > 0 || actualData.tags.length > 0) &&
        (reconciled.cardId !== null || reconciled.view === 'tags');

      if (!hasCompletedTutorial() && !isDeepLinkedExistingEntity) {
        setIsTutorialOpen(true);
      } else if (
        !isDeepLinkedExistingEntity &&
        shouldAutoOpenInitialSetup({
          initialSetupCompleted: hasCompletedInitialSetup(),
          isPristineWorkspace: isPristineInitialWorkspace(actualData),
        })
      ) {
        setIsInitialSetupOpen(true);
      }

      if (shouldReconnectFileHandle) {
        await refreshStoredFileHandleFromDb(shouldSyncSalvagedToFile);
      }
    }

    void hydrate();

    const syncController = createTabSyncController((eventType, meta) => {
      if (eventType === 'FILE_SYNC_LINKED') {
        void refreshStoredFileHandleFromDb();
        return;
      }

      if (eventType === 'FILE_SYNC_UNLINKED') {
        clearLocalFileHandleInMemory();
        return;
      }

      if (eventType === 'DATA_REPLACED') {
        openedCardViaPushRef.current = false;
        returnCardIdFromTagsRef.current = null;
        nextHistoryModeRef.current = 'replace';
        setIsInitialSetupOpen(false);
        setIsTutorialOpen(false);
        setActiveCardId(null);
        setBoardFilter(DEFAULT_BOARD_FILTER);
        setTempExemptIds(new Set());
        void waitForPendingSnapshotWrites()
          .then(() => loadKanbanSnapshot())
          .then((latest) => {
            if (cancelled || !latest) return;
            dataRef.current = latest;
            lastRemoteSnapshotRef.current = latest;
            lastSyncedBaseRef.current = latest;
            setPreferredBoardId(latest.boards[0]?.id ?? null);
            rawDispatch({ type: 'REPLACE_ALL_DATA', data: latest });
            if (activeFileHandleRef.current && isFileSyncGrantedRef.current) {
              autoFileWriterRef.current?.scheduleWrite(
                activeFileHandleRef.current,
                latest,
              );
            }
          });
        return;
      }

      if (eventType === 'SITE_RESET') {
        clearLocalFileHandleInMemory();
        openedCardViaPushRef.current = false;
        returnCardIdFromTagsRef.current = null;
        nextHistoryModeRef.current = 'replace';
        setIsInitialSetupCompleted(hasCompletedInitialSetup());
        setIsInitialSetupOpen(false);
        setIsTutorialOpen(false);
        setActiveCardId(null);
        setActiveView('board');
        setBoardFilter(DEFAULT_BOARD_FILTER);
        setTempExemptIds(new Set());
        void waitForPendingSnapshotWrites()
          .then(() => loadKanbanSnapshot())
          .then((latest) => {
            if (cancelled || !latest) return;
            dataRef.current = latest;
            lastRemoteSnapshotRef.current = latest;
            lastSyncedBaseRef.current = latest;
            setPreferredBoardId(latest.boards[0]?.id ?? null);
            rawDispatch({ type: 'REPLACE_ALL_DATA', data: latest });
          });
        return;
      }

      void waitForPendingSnapshotWrites()
        .then(() => loadKanbanSnapshot())
        .then((latest) => {
          if (cancelled || !latest) return;
          const { merged, hasLocalOverlay } = reconcileRemoteWithLocalChanges(
            lastSyncedBaseRef.current,
            dataRef.current,
            latest,
          );
          // `latest` (not `merged`) is what currently resides in IndexedDB. Keeping `lastSyncedBaseRef`
          // equal to `latest` ensures the next persistence effect diffs `latest -> merged` onto disk
          // instead of comparing `merged === merged` and discarding unsaved local overlay edits.
          lastSyncedBaseRef.current = latest;
          dataRef.current = merged;
          if (!hasLocalOverlay) {
            lastRemoteSnapshotRef.current = merged;
            // Only write from this passive tab if the sender tab did not already sync the linked file
            if (
              !meta?.fileSyncedBySender &&
              activeFileHandleRef.current &&
              isFileSyncGrantedRef.current
            ) {
              autoFileWriterRef.current?.scheduleWrite(
                activeFileHandleRef.current,
                merged,
              );
            }
          }
          rawDispatch({ type: 'REPLACE_ALL_DATA', data: merged });
        });
    });
    tabSyncRef.current = syncController;

    const handleCrossTabSetupStorage = (e: StorageEvent) => {
      if (e.key === INITIAL_SETUP_COMPLETED_STORAGE_KEY || e.key === null) {
        setIsInitialSetupCompleted(hasCompletedInitialSetup());
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', handleCrossTabSetupStorage);
    }

    return () => {
      cancelled = true;
      isMountedRef.current = false;
      syncController.dispose();
      tabSyncRef.current = null;
      autoFileWriterRef.current?.cancelPending();
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', handleCrossTabSetupStorage);
      }
    };
  }, [initialPrefs.activeBoardId]);

  // Listen to browser Back/Forward (popstate) and manual URL hash edits (hashchange)
  useEffect(() => {
    if (!isHydrated || typeof window === 'undefined') return;

    const applyHashFromLocation = () => {
      const parsed = parseHashToRoute(window.location.hash);
      const reconciled = reconcileRouteWithData(
        parsed.route,
        dataRef.current,
        preferredBoardIdRef.current,
      );

      isNavigatingBackRef.current = false;
      openedCardViaPushRef.current = false;
      nextHistoryModeRef.current = 'replace';
      setActiveView(reconciled.view);
      setActiveCardId(reconciled.cardId);
      setPreferredBoardId((prevBoardId) => {
        if (reconciled.boardId !== prevBoardId) {
          setBoardFilter(DEFAULT_BOARD_FILTER);
          setTempExemptIds(new Set());
        }
        return reconciled.boardId;
      });
    };

    window.addEventListener('hashchange', applyHashFromLocation);
    window.addEventListener('popstate', applyHashFromLocation);
    return () => {
      window.removeEventListener('hashchange', applyHashFromLocation);
      window.removeEventListener('popstate', applyHashFromLocation);
    };
  }, [isHydrated]);

  // Persist local mutations to IndexedDB, broadcast to sibling tabs, and keep linked local JSON file synced
  useEffect(() => {
    if (!isHydrated) return;

    const isExactRemoteSnapshot = lastRemoteSnapshotRef.current === data;

    if (!isExactRemoteSnapshot) {
      const seq = ++saveSeqRef.current;
      const forceOverwrite = forceNextSaveOverwriteRef.current;
      forceNextSaveOverwriteRef.current = false;
      const baseForSave = lastSyncedBaseRef.current;
      setStorageStatus('saving');

      void saveKanbanSnapshot(data, {
        baseSnapshot: baseForSave,
        forceOverwrite,
      }).then((result) => {
        if (!isMountedRef.current) return;

        if (!result.ok) {
          if (seq === saveSeqRef.current) {
            setStorageStatus('error');
            setStorageErrorMessage(result.errorMessage);
          }
          return;
        }

        if (result.mergedWithDisk) {
          // Reconcile disk snapshot (including sibling-tab additions) against the latest live `dataRef.current`
          // in lockstep with `lastSyncedBaseRef` so sibling-tab entities are never treated as locally deleted,
          // and write the merged snapshot to any linked local JSON auto-backup file.
          const { merged, hasLocalOverlay } = reconcileRemoteWithLocalChanges(
            data,
            dataRef.current,
            result.persistedSnapshot,
          );
          lastSyncedBaseRef.current = result.persistedSnapshot;
          dataRef.current = merged;
          if (!hasLocalOverlay) {
            lastRemoteSnapshotRef.current = merged;
            if (seq === saveSeqRef.current) {
              setStorageStatus('saved');
              setStorageErrorMessage(null);
            }
            if (activeFileHandleRef.current && isFileSyncGrantedRef.current) {
              autoFileWriterRef.current?.scheduleWrite(
                activeFileHandleRef.current,
                merged,
              );
            }
          }
          rawDispatch({
            type: 'REPLACE_ALL_DATA',
            data: merged,
          });
        } else {
          lastSyncedBaseRef.current = result.persistedSnapshot;
          if (seq === saveSeqRef.current) {
            setStorageStatus('saved');
            setStorageErrorMessage(null);
          }
        }

        if (seq === saveSeqRef.current || result.mergedWithDisk) {
          tabSyncRef.current?.notifyDataSaved(
            Boolean(
              activeFileHandleRef.current && isFileSyncGrantedRef.current,
            ),
          );
        }
      });

      if (activeFileHandleRef.current && isFileSyncGrantedRef.current) {
        autoFileWriterRef.current?.scheduleWrite(
          activeFileHandleRef.current,
          data,
        );
      }
    }
  }, [data, isHydrated]);

  const resolvedActiveCard = useMemo(() => {
    if (!activeCardId) return null;
    return (
      exposedData.cards.find(
        (c) => c.id === activeCardId && !isCardArchived(c),
      ) ?? null
    );
  }, [activeCardId, exposedData.cards]);

  const activeBoardId = useMemo(() => {
    if (resolvedActiveCard) {
      return resolvedActiveCard.boardId;
    }
    return pickValidBoardId(exposedData, preferredBoardId);
  }, [exposedData, preferredBoardId, resolvedActiveCard]);

  const activeBoard = useMemo(
    () => exposedData.boards.find((b) => b.id === activeBoardId) ?? null,
    [exposedData.boards, activeBoardId],
  );

  const resolvedActiveCardId = resolvedActiveCard?.id ?? null;

  // Clear stale activeCardId whenever the open card was deleted or archived (locally or by a sibling tab)
  // so restoring an archived card later never pops open a ghost modal unexpectedly
  useEffect(() => {
    if (!isHydrated || isTutorialOpen) return;
    if (activeCardId !== null && resolvedActiveCard === null) {
      openedCardViaPushRef.current = false;
      nextHistoryModeRef.current = 'replace';
      setActiveCardId(null);
    }
  }, [isHydrated, isTutorialOpen, activeCardId, resolvedActiveCard]);

  // Keep browser URL hash synchronized with current view, activeBoardId, and open card modal
  useEffect(() => {
    if (!isHydrated) return;
    if (isNavigatingBackRef.current) {
      isNavigatingBackRef.current = false;
      return;
    }

    const route: AppRouteState =
      activeView === 'tags'
        ? { view: 'tags', boardId: activeBoardId, cardId: null }
        : {
            view: 'board',
            boardId: activeBoardId,
            cardId: resolvedActiveCardId,
          };

    const mode = isTutorialOpen ? 'replace' : nextHistoryModeRef.current;
    syncBrowserHash(route, mode);
    nextHistoryModeRef.current = 'replace';
  }, [
    isHydrated,
    activeView,
    activeBoardId,
    resolvedActiveCardId,
    isTutorialOpen,
  ]);

  useEffect(() => {
    if (!isHydrated) return;
    writeUiPrefs({ activeBoardId, sidebarCollapsed });
  }, [isHydrated, activeBoardId, sidebarCollapsed]);

  // Clean up deleted tag IDs from active boardFilter automatically
  useEffect(() => {
    if (boardFilter.selectedTagIds.length === 0) return;
    const validTagIds = new Set(data.tags.map((t) => t.id));
    const cleaned = boardFilter.selectedTagIds.filter((id) =>
      validTagIds.has(id),
    );
    if (cleaned.length !== boardFilter.selectedTagIds.length) {
      setBoardFilter((prev) => ({ ...prev, selectedTagIds: cleaned }));
    }
  }, [data.tags, boardFilter.selectedTagIds]);

  const dispatch = useCallback((action: KanbanAction) => {
    rawDispatch(action);
  }, []);

  const selectBoard = useCallback((boardId: string) => {
    runWithViewTransition(
      () => {
        openedCardViaPushRef.current = false;
        returnCardIdFromTagsRef.current = null;
        nextHistoryModeRef.current = 'push';
        setPreferredBoardId(boardId);
        setActiveCardId(null);
        setActiveView('board');
        setBoardFilter(DEFAULT_BOARD_FILTER);
        setTempExemptIds(new Set());
        if (!isTutorialOpenRef.current && isNarrowScreenViewport()) {
          setSidebarCollapsed(true);
        }
      },
      {
        skip: isTutorialOpenRef.current,
        focusSelectorAfter: '[data-view-heading="true"]',
      },
    );
  }, []);

  const openTagManagement = useCallback(() => {
    runWithViewTransition(
      () => {
        returnCardIdFromTagsRef.current = isTutorialOpenRef.current
          ? null
          : activeCardId;
        openedCardViaPushRef.current = false;
        nextHistoryModeRef.current = 'push';
        setActiveCardId(null);
        setActiveView('tags');
        if (!isTutorialOpenRef.current && isNarrowScreenViewport()) {
          setSidebarCollapsed(true);
        }
      },
      {
        skip: isTutorialOpenRef.current,
        focusSelectorAfter: '[data-view-heading="true"]',
      },
    );
  }, [activeCardId]);

  const returnToBoardView = useCallback(() => {
    runWithViewTransition(
      () => {
        const candidateCardId = returnCardIdFromTagsRef.current;
        returnCardIdFromTagsRef.current = null;
        const shouldRestoreCard =
          candidateCardId !== null &&
          exposedDataRef.current.cards.some(
            (c) => c.id === candidateCardId && !isCardArchived(c),
          );

        openedCardViaPushRef.current = false;
        nextHistoryModeRef.current = 'push';
        setActiveView('board');
        if (shouldRestoreCard) {
          setActiveCardId(candidateCardId);
        }
      },
      {
        skip: isTutorialOpenRef.current,
        focusSelectorAfter: '[data-view-heading="true"]',
      },
    );
  }, []);

  const openCardModal = useCallback(
    (cardId: string) => {
      const targetCard = exposedDataRef.current.cards.find(
        (c) => c.id === cardId,
      );
      returnCardIdFromTagsRef.current = null;
      const pushEntry =
        !isTutorialOpenRef.current && resolvedActiveCardId === null;
      nextHistoryModeRef.current = pushEntry ? 'push' : 'replace';
      if (pushEntry) {
        openedCardViaPushRef.current = true;
      }
      if (targetCard) {
        setPreferredBoardId(targetCard.boardId);
      }
      setActiveView('board');
      setActiveCardId(cardId);
    },
    [resolvedActiveCardId],
  );

  const closeCardModal = useCallback(() => {
    returnCardIdFromTagsRef.current = null;
    if (
      openedCardViaPushRef.current &&
      !isTutorialOpenRef.current &&
      typeof window !== 'undefined'
    ) {
      openedCardViaPushRef.current = false;
      isNavigatingBackRef.current = true;
      nextHistoryModeRef.current = 'replace';
      setActiveCardId(null);
      window.history.back();
      return;
    }
    openedCardViaPushRef.current = false;
    nextHistoryModeRef.current = 'replace';
    setActiveCardId(null);
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    runWithViewTransition(() => {
      setSidebarCollapsed((prev) => !prev);
    });
  }, []);

  const ensureSidebarExpanded = useCallback(() => {
    setSidebarCollapsed(false);
  }, []);

  const collapseSidebar = useCallback(() => {
    setSidebarCollapsed(true);
  }, []);

  const startTutorial = useCallback(() => {
    setIsInitialSetupOpen(false);
    setIsTutorialOpen(true);
  }, []);

  const dismissTutorial = useCallback(() => {
    markTutorialCompleted();
    nextHistoryModeRef.current = 'replace';
    setIsTutorialOpen(false);
    setActiveCardId(null);
    setActiveView('board');
    if (isNarrowScreenViewport()) {
      setSidebarCollapsed(true);
    }

    if (
      shouldAutoOpenInitialSetup({
        initialSetupCompleted: hasCompletedInitialSetup(),
        isPristineWorkspace: isPristineInitialWorkspace(dataRef.current),
      })
    ) {
      setIsInitialSetupOpen(true);
    }
  }, []);

  const openInitialSetup = useCallback(() => {
    setIsTutorialOpen(false);
    setActiveCardId(null);
    setIsInitialSetupOpen(true);
    if (isNarrowScreenViewport()) {
      setSidebarCollapsed(true);
    }
  }, []);

  const dismissInitialSetup = useCallback(() => {
    markInitialSetupCompleted();
    setIsInitialSetupCompleted(true);
    setIsInitialSetupOpen(false);
    if (isNarrowScreenViewport()) {
      setSidebarCollapsed(true);
    }
  }, []);

  const completeInitialSetup = useCallback(
    (payload: Omit<InitialSetupPayload, 'createdBoardId'>) => {
      const cur = dataRef.current;
      const targetBoardId = cur.boards[0]?.id ?? createId('bd');

      forceNextSaveOverwriteRef.current = true;
      rawDispatch({
        type: 'APPLY_INITIAL_SETUP',
        payload: {
          ...payload,
          createdBoardId: targetBoardId,
        },
      });
      markInitialSetupCompleted();
      setIsInitialSetupCompleted(true);
      setIsInitialSetupOpen(false);
      openedCardViaPushRef.current = false;
      returnCardIdFromTagsRef.current = null;
      nextHistoryModeRef.current = 'replace';
      setPreferredBoardId(targetBoardId);
      setActiveCardId(null);
      setActiveView('board');
      setBoardFilter(DEFAULT_BOARD_FILTER);
      setTempExemptIds(new Set());
      if (isNarrowScreenViewport()) {
        setSidebarCollapsed(true);
      }
    },
    [],
  );

  const connectLocalSyncFile = useCallback(async () => {
    if (!isLocalFileSyncSupported()) return;
    try {
      const handle = await pickLocalBackupFileForSync(
        `bisue-kanban-auto-${getTodayLocalIso()}.json`,
      );
      if (!handle) return;

      autoFileWriterRef.current?.cancelPending();

      const perm = await requestFileReadWritePermission(handle);
      if (perm !== 'granted') {
        activeFileHandleRef.current = handle;
        isFileSyncGrantedRef.current = false;
        await saveStoredFileHandle(handle);
        tabSyncRef.current?.notifyFileSyncLinked();
        setLocalFileSync({
          status: 'permission-needed',
          fileName: handle.name,
          lastSyncedAt: null,
          errorMessage: null,
        });
        return;
      }

      activeFileHandleRef.current = handle;
      isFileSyncGrantedRef.current = true;
      await saveStoredFileHandle(handle);
      tabSyncRef.current?.notifyFileSyncLinked();

      setLocalFileSync({
        status: 'syncing',
        fileName: handle.name,
        lastSyncedAt: null,
        errorMessage: null,
      });

      await autoFileWriterRef.current?.flushImmediate(handle, dataRef.current);
    } catch {
      setLocalFileSync((prev) => ({
        ...prev,
        status: 'error',
        errorMessage: '로컬 파일 연결 중 오류가 발생했습니다.',
      }));
    }
  }, []);

  const resumeLocalSyncPermission = useCallback(async () => {
    const handle = activeFileHandleRef.current;
    if (!handle) {
      await connectLocalSyncFile();
      return;
    }

    const perm = await requestFileReadWritePermission(handle);
    if (perm !== 'granted') {
      isFileSyncGrantedRef.current = false;
      setLocalFileSync((prev) => ({
        ...prev,
        status: 'permission-needed',
        errorMessage: '파일 쓰기 권한이 허용되지 않았습니다.',
      }));
      return;
    }

    isFileSyncGrantedRef.current = true;
    tabSyncRef.current?.notifyFileSyncLinked();
    setLocalFileSync((prev) => ({
      ...prev,
      status: 'syncing',
      errorMessage: null,
    }));
    await autoFileWriterRef.current?.flushImmediate(handle, dataRef.current);
  }, [connectLocalSyncFile]);

  const disconnectLocalSyncFile = useCallback(async () => {
    autoFileWriterRef.current?.cancelPending();
    activeFileHandleRef.current = null;
    isFileSyncGrantedRef.current = false;
    tabSyncRef.current?.notifyFileSyncUnlinked();
    await clearStoredFileHandle();
    setLocalFileSync({
      status: isLocalFileSyncSupported() ? 'disconnected' : 'unsupported',
      fileName: null,
      lastSyncedAt: null,
      errorMessage: null,
    });
  }, []);

  const resetAllSiteData = useCallback(() => {
    // Unlink local sync file FIRST across this tab AND sibling tabs so resetting browser data never overwrites user's local backup file
    autoFileWriterRef.current?.cancelPending();
    activeFileHandleRef.current = null;
    isFileSyncGrantedRef.current = false;
    tabSyncRef.current?.notifyFileSyncUnlinked();
    void clearStoredFileHandle();
    setLocalFileSync({
      status: isLocalFileSyncSupported() ? 'disconnected' : 'unsupported',
      fileName: null,
      lastSyncedAt: null,
      errorMessage: null,
    });

    try {
      localStorage.removeItem(UI_PREFS_STORAGE_KEY);
    } catch {
      // Ignore storage restriction
    }
    resetTutorialCompletion();
    resetInitialSetupCompletion();
    setIsInitialSetupCompleted(false);

    const freshSeed = createInitialKanbanData();
    const initialBoardId = freshSeed.boards[0]?.id ?? null;

    openedCardViaPushRef.current = false;
    returnCardIdFromTagsRef.current = null;
    nextHistoryModeRef.current = 'replace';
    dataRef.current = freshSeed;
    lastRemoteSnapshotRef.current = freshSeed;
    lastSyncedBaseRef.current = freshSeed;
    rawDispatch({ type: 'REPLACE_ALL_DATA', data: freshSeed });
    const resetSeq = ++saveSeqRef.current;
    setStorageStatus('saving');
    void saveKanbanSnapshot(freshSeed, { forceOverwrite: true }).then(
      (result) => {
        if (!isMountedRef.current) return;
        if (!result.ok) {
          if (resetSeq === saveSeqRef.current) {
            setStorageStatus('error');
            setStorageErrorMessage(result.errorMessage);
          }
          return;
        }
        lastSyncedBaseRef.current = result.persistedSnapshot;
        if (resetSeq === saveSeqRef.current) {
          setStorageStatus('saved');
          setStorageErrorMessage(null);
        }
        tabSyncRef.current?.notifySiteReset();
      },
    );
    setSidebarCollapsed(isNarrowScreenViewport());
    setBoardFilter(DEFAULT_BOARD_FILTER);
    setTempExemptIds(new Set());
    setActiveCardId(null);
    setActiveView('board');
    setPreferredBoardId(initialBoardId);
    setIsInitialSetupOpen(false);
    setIsTutorialOpen(true);
  }, []);

  const resetAndStartInitialSetup = useCallback(() => {
    // Unlink local sync file FIRST across this tab AND sibling tabs so resetting browser data never overwrites user's local backup file
    autoFileWriterRef.current?.cancelPending();
    activeFileHandleRef.current = null;
    isFileSyncGrantedRef.current = false;
    tabSyncRef.current?.notifyFileSyncUnlinked();
    void clearStoredFileHandle();
    setLocalFileSync({
      status: isLocalFileSyncSupported() ? 'disconnected' : 'unsupported',
      fileName: null,
      lastSyncedAt: null,
      errorMessage: null,
    });

    try {
      localStorage.removeItem(UI_PREFS_STORAGE_KEY);
    } catch {
      // Ignore storage restriction
    }

    markTutorialCompleted();
    resetInitialSetupCompletion();
    setIsInitialSetupCompleted(false);

    const freshSeed = createInitialKanbanData();
    const initialBoardId = freshSeed.boards[0]?.id ?? null;

    openedCardViaPushRef.current = false;
    returnCardIdFromTagsRef.current = null;
    nextHistoryModeRef.current = 'replace';
    dataRef.current = freshSeed;
    lastRemoteSnapshotRef.current = freshSeed;
    lastSyncedBaseRef.current = freshSeed;
    rawDispatch({ type: 'REPLACE_ALL_DATA', data: freshSeed });
    const resetSeq = ++saveSeqRef.current;
    setStorageStatus('saving');
    void saveKanbanSnapshot(freshSeed, { forceOverwrite: true }).then(
      (result) => {
        if (!isMountedRef.current) return;
        if (!result.ok) {
          if (resetSeq === saveSeqRef.current) {
            setStorageStatus('error');
            setStorageErrorMessage(result.errorMessage);
          }
          return;
        }
        lastSyncedBaseRef.current = result.persistedSnapshot;
        if (resetSeq === saveSeqRef.current) {
          setStorageStatus('saved');
          setStorageErrorMessage(null);
        }
        tabSyncRef.current?.notifySiteReset();
      },
    );
    setSidebarCollapsed(isNarrowScreenViewport());
    setBoardFilter(DEFAULT_BOARD_FILTER);
    setTempExemptIds(new Set());
    setActiveCardId(null);
    setActiveView('board');
    setPreferredBoardId(initialBoardId);
    setIsTutorialOpen(false);
    setIsInitialSetupOpen(true);
  }, []);

  const updateBoardFilter = useCallback((patch: Partial<BoardFilterState>) => {
    setBoardFilter((prev) => ({ ...prev, ...patch }));
    setTempExemptIds(new Set());
  }, []);

  const resetBoardFilter = useCallback(() => {
    setBoardFilter(DEFAULT_BOARD_FILTER);
    setTempExemptIds(new Set());
  }, []);

  const createInlineCardAtTop = useCallback(
    (boardId: string, lineId: string, title: string): string | null => {
      const trimmed = title.trim();
      if (!trimmed) return null;

      const newId = createId('cd');
      rawDispatch({
        type: 'ADD_CARD_AT_TOP',
        id: newId,
        boardId,
        lineId,
        title: trimmed,
      });

      if (isBoardFilterActive(boardFilterRef.current)) {
        setTempExemptIds((prev) => {
          const next = new Set(prev);
          next.add(newId);
          return next;
        });
      }
      return newId;
    },
    [],
  );

  const duplicateCard = useCallback((cardId: string): string | null => {
    const exists = dataRef.current.cards.some((c) => c.id === cardId);
    if (!exists) return null;

    const newCardId = createId('cd');
    rawDispatch({
      type: 'DUPLICATE_CARD',
      cardId,
      newCardId,
    });

    if (isBoardFilterActive(boardFilterRef.current)) {
      setTempExemptIds((prev) => {
        const next = new Set(prev);
        next.add(newCardId);
        return next;
      });
    }
    return newCardId;
  }, []);

  const toggleCardTag = useCallback((cardId: string, tagId: string) => {
    const target = dataRef.current.cards.find(
      (c) => c.id === cardId && !isCardArchived(c),
    );
    if (!target) return;

    const hasTag = target.tagIds.includes(tagId);
    if (!hasTag) {
      const board = dataRef.current.boards.find((b) => b.id === target.boardId);
      const tag = dataRef.current.tags.find((t) => t.id === tagId);
      if (!board || !tag || !isTagApplicableToBoard(tag, board.workspaceId, board.id)) {
        return;
      }
    }
    const nextTagIds = hasTag
      ? target.tagIds.filter((id) => id !== tagId)
      : [...target.tagIds, tagId];

    rawDispatch({
      type: 'UPDATE_CARD',
      cardId,
      patch: { tagIds: nextTagIds },
    });

    if (isBoardFilterActive(boardFilterRef.current)) {
      setTempExemptIds((prev) => {
        if (prev.has(cardId)) return prev;
        const next = new Set(prev);
        next.add(cardId);
        return next;
      });
    }
  }, []);

  const replaceAllDataAuthoritatively = useCallback((nextData: KanbanData) => {
    openedCardViaPushRef.current = false;
    returnCardIdFromTagsRef.current = null;
    nextHistoryModeRef.current = 'replace';
    setActiveCardId(null);
    setPreferredBoardId(nextData.boards[0]?.id ?? null);
    dataRef.current = nextData;
    lastRemoteSnapshotRef.current = nextData;
    lastSyncedBaseRef.current = nextData;
    rawDispatch({ type: 'REPLACE_ALL_DATA', data: nextData });
    if (isNarrowScreenViewport()) {
      setSidebarCollapsed(true);
    }

    const replaceSeq = ++saveSeqRef.current;
    setStorageStatus('saving');
    void saveKanbanSnapshot(nextData, { forceOverwrite: true }).then(
      (result) => {
        if (!isMountedRef.current) return;
        if (!result.ok) {
          if (replaceSeq === saveSeqRef.current) {
            setStorageStatus('error');
            setStorageErrorMessage(result.errorMessage);
          }
          return;
        }
        lastSyncedBaseRef.current = result.persistedSnapshot;
        if (replaceSeq === saveSeqRef.current) {
          setStorageStatus('saved');
          setStorageErrorMessage(null);
        }
        tabSyncRef.current?.notifyDataReplaced();
      },
    );

    if (activeFileHandleRef.current && isFileSyncGrantedRef.current) {
      autoFileWriterRef.current?.scheduleWrite(
        activeFileHandleRef.current,
        nextData,
      );
    }
  }, []);

  const exportBackupJson = useCallback(() => {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return;
    const envelope = createBackupEnvelope(dataRef.current);
    const jsonString = JSON.stringify(envelope, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `bisue-kanban-backup-${getTodayLocalIso()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, []);

  const requiresResetForInitialSetup = useMemo(
    () =>
      requiresResetBeforeManualInitialSetup({
        initialSetupCompleted: isInitialSetupCompleted,
        isPristineWorkspace: isPristineInitialWorkspace(data),
      }),
    [isInitialSetupCompleted, data],
  );

  const value = useMemo<KanbanContextValue>(
    () => ({
      data: exposedData,
      isHydrated,
      activeView,
      activeBoardId,
      activeBoard,
      activeCardId: resolvedActiveCardId,
      sidebarCollapsed,
      boardFilter,
      tempExemptCardIds: tempExemptIds,
      isTutorialOpen,
      isInitialSetupOpen,
      isInitialSetupCompleted,
      requiresResetForInitialSetup,
      storageStatus,
      storageErrorMessage,
      localFileSync,
      dispatch,
      selectBoard,
      openTagManagement,
      returnToBoardView,
      openCardModal,
      closeCardModal,
      toggleSidebarCollapsed,
      ensureSidebarExpanded,
      collapseSidebar,
      startTutorial,
      dismissTutorial,
      openInitialSetup,
      resetAndStartInitialSetup,
      dismissInitialSetup,
      completeInitialSetup,
      resetAllSiteData,
      updateBoardFilter,
      resetBoardFilter,
      createInlineCardAtTop,
      duplicateCard,
      toggleCardTag,
      replaceAllDataAuthoritatively,
      exportBackupJson,
      connectLocalSyncFile,
      resumeLocalSyncPermission,
      disconnectLocalSyncFile,
    }),
    [
      exposedData,
      isHydrated,
      activeView,
      activeBoardId,
      activeBoard,
      resolvedActiveCardId,
      sidebarCollapsed,
      boardFilter,
      tempExemptIds,
      isTutorialOpen,
      isInitialSetupOpen,
      isInitialSetupCompleted,
      requiresResetForInitialSetup,
      storageStatus,
      storageErrorMessage,
      localFileSync,
      dispatch,
      selectBoard,
      openTagManagement,
      returnToBoardView,
      openCardModal,
      closeCardModal,
      toggleSidebarCollapsed,
      ensureSidebarExpanded,
      collapseSidebar,
      startTutorial,
      dismissTutorial,
      openInitialSetup,
      resetAndStartInitialSetup,
      dismissInitialSetup,
      completeInitialSetup,
      resetAllSiteData,
      updateBoardFilter,
      resetBoardFilter,
      createInlineCardAtTop,
      duplicateCard,
      toggleCardTag,
      replaceAllDataAuthoritatively,
      exportBackupJson,
      connectLocalSyncFile,
      resumeLocalSyncPermission,
      disconnectLocalSyncFile,
    ],
  );

  return (
    <KanbanContext.Provider value={value}>{children}</KanbanContext.Provider>
  );
}
