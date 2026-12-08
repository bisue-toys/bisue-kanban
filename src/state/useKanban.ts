import { createContext, useContext } from 'react';
import type { Board, BoardFilterState, KanbanData } from '../domain/types';
import type { KanbanAction } from './kanbanReducer';

export type ActiveMainView = 'board' | 'tags';

export interface KanbanContextValue {
  readonly data: KanbanData;
  readonly isHydrated: boolean;
  readonly activeView: ActiveMainView;
  readonly activeBoardId: string | null;
  readonly activeBoard: Board | null;
  readonly activeCardId: string | null;
  readonly sidebarCollapsed: boolean;
  readonly boardFilter: BoardFilterState;
  readonly tempExemptCardIds: ReadonlySet<string>;
  readonly isTutorialOpen: boolean;
  readonly dispatch: (action: KanbanAction) => void;
  readonly selectBoard: (boardId: string) => void;
  readonly openTagManagement: () => void;
  readonly returnToBoardView: () => void;
  readonly openCardModal: (cardId: string) => void;
  readonly closeCardModal: () => void;
  readonly toggleSidebarCollapsed: () => void;
  readonly ensureSidebarExpanded: () => void;
  readonly startTutorial: () => void;
  readonly dismissTutorial: () => void;
  readonly resetAllSiteData: () => void;
  readonly updateBoardFilter: (patch: Partial<BoardFilterState>) => void;
  readonly resetBoardFilter: () => void;
  readonly createInlineCardAtTop: (
    boardId: string,
    lineId: string,
    title: string,
  ) => string | null;
  readonly duplicateCard: (cardId: string) => string | null;
}

export const KanbanContext = createContext<KanbanContextValue | null>(null);

export function useKanban(): KanbanContextValue {
  const ctx = useContext(KanbanContext);
  if (!ctx) {
    throw new Error('useKanban must be used within a KanbanProvider');
  }
  return ctx;
}
