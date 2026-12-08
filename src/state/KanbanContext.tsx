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
  isBoardFilterActive,
} from '../domain/filterRules';
import { createId } from '../domain/id';
import { sortByOrder } from '../domain/orderRules';
import { createInitialKanbanData } from '../domain/seed';
import {
  hasCompletedTutorial,
  markTutorialCompleted,
} from '../domain/tutorialSteps';
import type { BoardFilterState, KanbanData } from '../domain/types';
import {
  loadKanbanSnapshot,
  saveKanbanSnapshot,
} from '../infrastructure/indexedDbRepository';
import { createTabSyncController } from '../infrastructure/tabSync';
import { kanbanReducer, type KanbanAction } from './kanbanReducer';
import {
  KanbanContext,
  type ActiveMainView,
  type KanbanContextValue,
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

function pickFallbackBoardId(
  data: KanbanData,
  preferredBoardId: string | null,
): string | null {
  if (
    preferredBoardId &&
    data.boards.some((board) => board.id === preferredBoardId)
  ) {
    return preferredBoardId;
  }
  const orderedWorkspaces = sortByOrder(data.workspaces);
  for (const ws of orderedWorkspaces) {
    const firstBoard = sortByOrder(
      data.boards.filter((b) => b.workspaceId === ws.id),
    )[0];
    if (firstBoard) return firstBoard.id;
  }
  return data.boards[0]?.id ?? null;
}

export function KanbanProvider({ children }: { readonly children: ReactNode }) {
  const initialPrefs = useMemo(() => readUiPrefs(), []);

  const [data, rawDispatch] = useReducer(kanbanReducer, null, () =>
    createInitialKanbanData(),
  );
  const [isHydrated, setIsHydrated] = useState(false);
  const [activeView, setActiveView] = useState<ActiveMainView>('board');
  const [preferredBoardId, setPreferredBoardId] = useState<string | null>(
    initialPrefs.activeBoardId ?? null,
  );
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    Boolean(initialPrefs.sidebarCollapsed),
  );
  const [boardFilter, setBoardFilter] =
    useState<BoardFilterState>(DEFAULT_BOARD_FILTER);
  const [tempExemptIds, setTempExemptIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [isTutorialOpen, setIsTutorialOpen] = useState<boolean>(false);

  const isRemoteReloadRef = useRef(false);
  const tabSyncRef = useRef<ReturnType<typeof createTabSyncController> | null>(
    null,
  );

  // Hydrate initial state from IndexedDB and set up multi-tab BroadcastChannel sync
  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const stored = await loadKanbanSnapshot();
      if (cancelled) return;

      if (stored) {
        isRemoteReloadRef.current = true;
        rawDispatch({ type: 'REPLACE_ALL_DATA', data: stored });
      } else {
        const seeded = createInitialKanbanData();
        isRemoteReloadRef.current = true;
        rawDispatch({ type: 'REPLACE_ALL_DATA', data: seeded });
        await saveKanbanSnapshot(seeded);
      }
      setIsHydrated(true);
      if (!hasCompletedTutorial()) {
        setIsTutorialOpen(true);
      }
    }

    void hydrate();

    const syncController = createTabSyncController(() => {
      void loadKanbanSnapshot().then((latest) => {
        if (!cancelled && latest) {
          isRemoteReloadRef.current = true;
          rawDispatch({ type: 'REPLACE_ALL_DATA', data: latest });
        }
      });
    });
    tabSyncRef.current = syncController;

    return () => {
      cancelled = true;
      syncController.dispose();
    };
  }, []);

  // Persist local mutations to IndexedDB and broadcast to sibling tabs
  useEffect(() => {
    if (!isHydrated) return;

    if (isRemoteReloadRef.current) {
      isRemoteReloadRef.current = false;
      return;
    }

    void saveKanbanSnapshot(data).then(() => {
      tabSyncRef.current?.notifyDataSaved();
    });
  }, [data, isHydrated]);

  const activeBoardId = useMemo(
    () => pickFallbackBoardId(data, preferredBoardId),
    [data, preferredBoardId],
  );

  const activeBoard = useMemo(
    () => data.boards.find((b) => b.id === activeBoardId) ?? null,
    [data.boards, activeBoardId],
  );

  useEffect(() => {
    writeUiPrefs({ activeBoardId, sidebarCollapsed });
  }, [activeBoardId, sidebarCollapsed]);

  // Clean up deleted tag IDs from active boardFilter automatically (SPEC 4.5)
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
    setPreferredBoardId(boardId);
    setActiveView('board');
    setBoardFilter(DEFAULT_BOARD_FILTER);
    setTempExemptIds(new Set());
  }, []);

  const openTagManagement = useCallback(() => {
    setActiveCardId(null);
    setActiveView('tags');
  }, []);

  const returnToBoardView = useCallback(() => {
    setActiveView('board');
  }, []);

  const openCardModal = useCallback((cardId: string) => {
    setActiveCardId(cardId);
  }, []);

  const closeCardModal = useCallback(() => {
    setActiveCardId(null);
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  const ensureSidebarExpanded = useCallback(() => {
    setSidebarCollapsed(false);
  }, []);

  const startTutorial = useCallback(() => {
    setIsTutorialOpen(true);
  }, []);

  const dismissTutorial = useCallback(() => {
    markTutorialCompleted();
    setIsTutorialOpen(false);
    setActiveCardId(null);
    setActiveView('board');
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

  // Ensure activeCardId clears if the card was deleted
  const resolvedActiveCardId = useMemo(() => {
    if (!activeCardId) return null;
    return data.cards.some((c) => c.id === activeCardId) ? activeCardId : null;
  }, [activeCardId, data.cards]);

  const value = useMemo<KanbanContextValue>(
    () => ({
      data,
      isHydrated,
      activeView,
      activeBoardId,
      activeBoard,
      activeCardId: resolvedActiveCardId,
      sidebarCollapsed,
      boardFilter,
      tempExemptCardIds: tempExemptIds,
      isTutorialOpen,
      dispatch,
      selectBoard,
      openTagManagement,
      returnToBoardView,
      openCardModal,
      closeCardModal,
      toggleSidebarCollapsed,
      ensureSidebarExpanded,
      startTutorial,
      dismissTutorial,
      updateBoardFilter,
      resetBoardFilter,
      createInlineCardAtTop,
    }),
    [
      data,
      isHydrated,
      activeView,
      activeBoardId,
      activeBoard,
      resolvedActiveCardId,
      sidebarCollapsed,
      boardFilter,
      tempExemptIds,
      isTutorialOpen,
      dispatch,
      selectBoard,
      openTagManagement,
      returnToBoardView,
      openCardModal,
      closeCardModal,
      toggleSidebarCollapsed,
      ensureSidebarExpanded,
      startTutorial,
      dismissTutorial,
      updateBoardFilter,
      resetBoardFilter,
      createInlineCardAtTop,
    ],
  );

  return (
    <KanbanContext.Provider value={value}>{children}</KanbanContext.Provider>
  );
}
