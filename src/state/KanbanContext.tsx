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
import { createId } from '../domain/id';
import {
  hasCompletedInitialSetup,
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
  isSnapshotWriteInFlight,
  loadKanbanSnapshot,
  loadStoredFileHandle,
  saveKanbanSnapshot,
  saveStoredFileHandle,
} from '../infrastructure/indexedDbRepository';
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
  const [localFileSync, setLocalFileSync] = useState<LocalFileSyncState>(() => ({
    status: isLocalFileSyncSupported() ? 'disconnected' : 'unsupported',
    fileName: null,
    lastSyncedAt: null,
    errorMessage: null,
  }));

  const lastRemoteSnapshotRef = useRef<KanbanData | null>(null);
  const tabBroadcastTimerRef = useRef<number | null>(null);
  const nextHistoryModeRef = useRef<'push' | 'replace'>('replace');
  const openedCardViaPushRef = useRef(false);
  const exposedData = useMemo(
    () => (isTutorialOpen ? createTutorialPreviewKanbanData(data) : data),
    [data, isTutorialOpen],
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

  const isTutorialOpenRef = useRef<boolean>(isTutorialOpen);
  isTutorialOpenRef.current = isTutorialOpen;

  const tabSyncRef = useRef<ReturnType<typeof createTabSyncController> | null>(
    null,
  );

  // Hydrate initial state from IndexedDB, reconcile initial URL route, and set up multi-tab sync
  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const stored = await loadKanbanSnapshot();
      if (cancelled) return;

      let actualData: KanbanData;
      if (stored) {
        actualData = stored;
        lastRemoteSnapshotRef.current = stored;
        rawDispatch({ type: 'REPLACE_ALL_DATA', data: stored });
      } else {
        const seeded = createInitialKanbanData();
        actualData = seeded;
        lastRemoteSnapshotRef.current = seeded;
        rawDispatch({ type: 'REPLACE_ALL_DATA', data: seeded });
        await saveKanbanSnapshot(seeded);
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

      if (isLocalFileSyncSupported()) {
        const storedHandle = await loadStoredFileHandle<SyncFileHandle>();
        if (!cancelled && storedHandle && typeof storedHandle.name === 'string') {
          activeFileHandleRef.current = storedHandle;
          const perm = await queryFileReadWritePermission(storedHandle);
          if (cancelled) return;

          if (perm === 'granted') {
            isFileSyncGrantedRef.current = true;
            setLocalFileSync({
              status: 'synced',
              fileName: storedHandle.name,
              lastSyncedAt: null,
              errorMessage: null,
            });
            // Reconcile any pre-reload or sibling-tab changes into the linked local JSON file
            autoFileWriterRef.current?.scheduleWrite(storedHandle, actualData);
          } else {
            isFileSyncGrantedRef.current = false;
            setLocalFileSync({
              status: 'permission-needed',
              fileName: storedHandle.name,
              lastSyncedAt: null,
              errorMessage: null,
            });
          }
        }
      }
    }

    void hydrate();

    const syncController = createTabSyncController(() => {
      if (isSnapshotWriteInFlight()) {
        return;
      }
      void loadKanbanSnapshot().then((latest) => {
        if (!cancelled && latest && !isSnapshotWriteInFlight()) {
          lastRemoteSnapshotRef.current = latest;
          rawDispatch({ type: 'REPLACE_ALL_DATA', data: latest });
        }
      });
    });
    tabSyncRef.current = syncController;

    return () => {
      cancelled = true;
      syncController.dispose();
      if (tabBroadcastTimerRef.current !== null) {
        window.clearTimeout(tabBroadcastTimerRef.current);
      }
      autoFileWriterRef.current?.cancelPending();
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

      if (reconciled.cardId === null) {
        openedCardViaPushRef.current = false;
      }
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
    return () => {
      window.removeEventListener('hashchange', applyHashFromLocation);
    };
  }, [isHydrated]);

  // Persist local mutations to IndexedDB, broadcast to sibling tabs, and keep linked local JSON file synced
  useEffect(() => {
    if (!isHydrated) return;

    const isExactRemoteSnapshot = lastRemoteSnapshotRef.current === data;

    if (!isExactRemoteSnapshot) {
      void saveKanbanSnapshot(data).then(() => {
        if (tabBroadcastTimerRef.current !== null) {
          window.clearTimeout(tabBroadcastTimerRef.current);
        }
        tabBroadcastTimerRef.current = window.setTimeout(() => {
          tabBroadcastTimerRef.current = null;
          tabSyncRef.current?.notifyDataSaved();
        }, 120);
      });
    }

    if (activeFileHandleRef.current && isFileSyncGrantedRef.current) {
      autoFileWriterRef.current?.scheduleWrite(
        activeFileHandleRef.current,
        data,
      );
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

  // Keep browser URL hash synchronized with current view, activeBoardId, and open card modal
  useEffect(() => {
    if (!isHydrated) return;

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
  }, []);

  const returnToBoardView = useCallback(() => {
    runWithViewTransition(
      () => {
        nextHistoryModeRef.current = 'push';
        setActiveView('board');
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
      const pushEntry = !isTutorialOpenRef.current && activeCardId === null;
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
    [activeCardId],
  );

  const closeCardModal = useCallback(() => {
    if (
      openedCardViaPushRef.current &&
      !isTutorialOpenRef.current &&
      typeof window !== 'undefined'
    ) {
      openedCardViaPushRef.current = false;
      setActiveCardId(null);
      nextHistoryModeRef.current = 'replace';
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
  }, []);

  const dismissInitialSetup = useCallback(() => {
    markInitialSetupCompleted();
    setIsInitialSetupCompleted(true);
    setIsInitialSetupOpen(false);
  }, []);

  const completeInitialSetup = useCallback(
    (payload: Omit<InitialSetupPayload, 'createdBoardId'>) => {
      const cur = dataRef.current;
      const targetBoardId = cur.boards[0]?.id ?? createId('bd');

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
      nextHistoryModeRef.current = 'replace';
      setPreferredBoardId(targetBoardId);
      setActiveCardId(null);
      setActiveView('board');
      setBoardFilter(DEFAULT_BOARD_FILTER);
      setTempExemptIds(new Set());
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
    await clearStoredFileHandle();
    setLocalFileSync({
      status: isLocalFileSyncSupported() ? 'disconnected' : 'unsupported',
      fileName: null,
      lastSyncedAt: null,
      errorMessage: null,
    });
  }, []);

  const resetAllSiteData = useCallback(() => {
    // Unlink local sync file FIRST so resetting browser data never overwrites user's local backup file
    autoFileWriterRef.current?.cancelPending();
    activeFileHandleRef.current = null;
    isFileSyncGrantedRef.current = false;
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

    nextHistoryModeRef.current = 'replace';
    rawDispatch({ type: 'REPLACE_ALL_DATA', data: freshSeed });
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
    // Unlink local sync file FIRST so resetting browser data never overwrites user's local backup file
    autoFileWriterRef.current?.cancelPending();
    activeFileHandleRef.current = null;
    isFileSyncGrantedRef.current = false;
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

    nextHistoryModeRef.current = 'replace';
    rawDispatch({ type: 'REPLACE_ALL_DATA', data: freshSeed });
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

      if (isBoardFilterActive(boardFilter)) {
        setTempExemptIds((prev) => {
          const next = new Set(prev);
          next.add(newId);
          return next;
        });
      }
      return newId;
    },
    [boardFilter],
  );

  const duplicateCard = useCallback(
    (cardId: string): string | null => {
      const exists = dataRef.current.cards.some((c) => c.id === cardId);
      if (!exists) return null;

      const newCardId = createId('cd');
      rawDispatch({
        type: 'DUPLICATE_CARD',
        cardId,
        newCardId,
      });

      if (isBoardFilterActive(boardFilter)) {
        setTempExemptIds((prev) => {
          const next = new Set(prev);
          next.add(newCardId);
          return next;
        });
      }
      return newCardId;
    },
    [boardFilter],
  );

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
      connectLocalSyncFile,
      resumeLocalSyncPermission,
      disconnectLocalSyncFile,
    ],
  );

  return (
    <KanbanContext.Provider value={value}>{children}</KanbanContext.Provider>
  );
}
