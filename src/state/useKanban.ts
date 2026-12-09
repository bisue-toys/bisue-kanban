import { createContext, useContext } from 'react';
import type { InitialSetupPayload } from '../domain/initialSetup';
import type { Board, BoardFilterState, KanbanData } from '../domain/types';
import type { KanbanAction } from './kanbanReducer';

export type ActiveMainView = 'board' | 'tags';

export type StorageSaveStatus = 'saved' | 'saving' | 'error';

export type LocalFileSyncStatus =
  | 'unsupported'
  | 'disconnected'
  | 'permission-needed'
  | 'syncing'
  | 'synced'
  | 'error';

export interface LocalFileSyncState {
  readonly status: LocalFileSyncStatus;
  readonly fileName: string | null;
  readonly lastSyncedAt: string | null;
  readonly errorMessage: string | null;
}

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
  readonly isInitialSetupOpen: boolean;
  readonly isInitialSetupCompleted: boolean;
  readonly requiresResetForInitialSetup: boolean;
  readonly storageStatus: StorageSaveStatus;
  readonly storageErrorMessage: string | null;
  readonly localFileSync: LocalFileSyncState;
  readonly dispatch: (action: KanbanAction) => void;
  readonly selectBoard: (boardId: string) => void;
  readonly openTagManagement: () => void;
  readonly returnToBoardView: () => void;
  readonly openCardModal: (cardId: string) => void;
  readonly closeCardModal: () => void;
  readonly toggleSidebarCollapsed: () => void;
  readonly ensureSidebarExpanded: () => void;
  readonly collapseSidebar: () => void;
  readonly startTutorial: () => void;
  readonly dismissTutorial: () => void;
  readonly openInitialSetup: () => void;
  readonly resetAndStartInitialSetup: () => void;
  readonly dismissInitialSetup: () => void;
  readonly completeInitialSetup: (
    payload: Omit<InitialSetupPayload, 'createdBoardId'>,
  ) => void;
  readonly resetAllSiteData: () => void;
  readonly updateBoardFilter: (patch: Partial<BoardFilterState>) => void;
  readonly resetBoardFilter: () => void;
  readonly createInlineCardAtTop: (
    boardId: string,
    lineId: string,
    title: string,
  ) => string | null;
  readonly duplicateCard: (cardId: string) => string | null;
  readonly toggleCardTag: (cardId: string, tagId: string) => void;
  readonly replaceAllDataAuthoritatively: (nextData: KanbanData) => void;
  readonly exportBackupJson: () => void;
  readonly connectLocalSyncFile: () => Promise<void>;
  readonly resumeLocalSyncPermission: () => Promise<void>;
  readonly disconnectLocalSyncFile: () => Promise<void>;
}

export const KanbanContext = createContext<KanbanContextValue | null>(null);

export function useKanban(): KanbanContextValue {
  const ctx = useContext(KanbanContext);
  if (!ctx) {
    throw new Error('useKanban must be used within a KanbanProvider');
  }
  return ctx;
}
