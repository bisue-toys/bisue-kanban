import {
  isValidTargetSchedule,
  normalizeTargetSchedule,
} from '../domain/filterRules';
import { createId } from '../domain/id';
import type { InitialSetupPayload } from '../domain/initialSetup';
import { stripBase64ImagesFromMarkdown } from '../domain/markdownPolicy';
import {
  moveOrReorderCard,
  reorderBoardLines,
  sortByOrder,
} from '../domain/orderRules';
import {
  createDefaultLinesForBoard,
  DEFAULT_LINE_TITLES,
} from '../domain/seed';
import {
  hasDuplicateTagNameInOverlappingScope,
  isTagApplicableToBoard,
  normalizeHexColor,
} from '../domain/tagRules';
import {
  isCardArchived,
  type Board,
  type Card,
  type KanbanData,
  type Line,
  type Tag,
  type TagScope,
  type TargetSchedule,
  type Workspace,
} from '../domain/types';

export type KanbanAction =
  | { readonly type: 'REPLACE_ALL_DATA'; readonly data: KanbanData }
  | {
      readonly type: 'ADD_WORKSPACE';
      readonly id?: string;
      readonly name: string;
      readonly initialBoardId?: string;
    }
  | {
      readonly type: 'RENAME_WORKSPACE';
      readonly workspaceId: string;
      readonly name: string;
    }
  | {
      readonly type: 'TOGGLE_WORKSPACE_COLLAPSE';
      readonly workspaceId: string;
    }
  | { readonly type: 'DELETE_WORKSPACE'; readonly workspaceId: string }
  | {
      readonly type: 'ADD_BOARD';
      readonly id?: string;
      readonly workspaceId: string;
      readonly name: string;
    }
  | {
      readonly type: 'RENAME_BOARD';
      readonly boardId: string;
      readonly name: string;
    }
  | {
      readonly type: 'SET_BOARD_COMPACT_VIEW';
      readonly boardId: string;
      readonly compactView: boolean;
    }
  | { readonly type: 'DELETE_BOARD'; readonly boardId: string }
  | {
      readonly type: 'ADD_LINE';
      readonly boardId: string;
      readonly title: string;
    }
  | {
      readonly type: 'RENAME_LINE';
      readonly lineId: string;
      readonly title: string;
    }
  | { readonly type: 'DELETE_LINE'; readonly lineId: string }
  | {
      readonly type: 'REORDER_LINES';
      readonly boardId: string;
      readonly activeLineId: string;
      readonly overLineId: string;
    }
  | {
      readonly type: 'ADD_CARD_AT_TOP';
      readonly id?: string;
      readonly boardId: string;
      readonly lineId: string;
      readonly title: string;
    }
  | {
      readonly type: 'UPDATE_CARD';
      readonly cardId: string;
      readonly patch: {
        readonly title?: string;
        readonly contentMarkdown?: string;
        readonly lineId?: string;
        readonly tagIds?: readonly string[];
        readonly targetSchedule?: TargetSchedule | null;
      };
    }
  | {
      readonly type: 'MOVE_OR_REORDER_CARD';
      readonly activeCardId: string;
      readonly targetLineId: string;
      readonly overCardId?: string;
    }
  | {
      readonly type: 'RESTORE_CARD_POSITIONS';
      readonly positions: ReadonlyArray<{
        readonly cardId: string;
        readonly lineId: string;
        readonly order: number;
      }>;
    }
  | {
      readonly type: 'DUPLICATE_CARD';
      readonly cardId: string;
      readonly newCardId?: string;
    }
  | { readonly type: 'ARCHIVE_CARD'; readonly cardId: string }
  | { readonly type: 'ARCHIVE_CARDS_IN_LINE'; readonly lineId: string }
  | { readonly type: 'RESTORE_ARCHIVED_CARD'; readonly cardId: string }
  | { readonly type: 'CLEAR_ARCHIVED_CARDS'; readonly boardId: string }
  | { readonly type: 'DELETE_CARD'; readonly cardId: string }
  | {
      readonly type: 'ADD_CHECKLIST_GROUP';
      readonly cardId: string;
      readonly title: string;
    }
  | {
      readonly type: 'RENAME_CHECKLIST_GROUP';
      readonly cardId: string;
      readonly groupId: string;
      readonly title: string;
    }
  | {
      readonly type: 'DELETE_CHECKLIST_GROUP';
      readonly cardId: string;
      readonly groupId: string;
    }
  | {
      readonly type: 'ADD_CHECKLIST_ITEM';
      readonly cardId: string;
      readonly groupId: string;
      readonly text: string;
    }
  | {
      readonly type: 'UPDATE_CHECKLIST_ITEM';
      readonly cardId: string;
      readonly groupId: string;
      readonly itemId: string;
      readonly patch: { readonly text?: string; readonly completed?: boolean };
    }
  | {
      readonly type: 'DELETE_CHECKLIST_ITEM';
      readonly cardId: string;
      readonly groupId: string;
      readonly itemId: string;
    }
  | {
      readonly type: 'ADD_TAG';
      readonly id?: string;
      readonly name: string;
      readonly color: string;
      readonly scope: TagScope;
    }
  | {
      readonly type: 'UPDATE_TAG';
      readonly tagId: string;
      readonly name: string;
      readonly color: string;
    }
  | { readonly type: 'DELETE_TAG'; readonly tagId: string }
  | {
      readonly type: 'APPLY_INITIAL_SETUP';
      readonly payload: InitialSetupPayload;
    };

export function kanbanReducer(
  state: KanbanData,
  action: KanbanAction,
): KanbanData {
  const nowIso = new Date().toISOString();

  switch (action.type) {
    case 'REPLACE_ALL_DATA':
      return action.data;

    case 'ADD_WORKSPACE': {
      const name = action.name.trim();
      if (!name) return state;

      const wsId = action.id ?? createId('ws');
      const boardId = action.initialBoardId ?? createId('bd');
      const maxOrder = state.workspaces.reduce(
        (max, ws) => Math.max(max, ws.order),
        -1,
      );
      const nextOrder = maxOrder + 1;

      const newWorkspace: Workspace = {
        id: wsId,
        name,
        collapsed: false,
        order: nextOrder,
        createdAt: nowIso,
      };
      const defaultBoard: Board = {
        id: boardId,
        workspaceId: wsId,
        name: '기본 보드',
        compactView: false,
        order: 0,
        createdAt: nowIso,
      };
      const defaultLines = createDefaultLinesForBoard(boardId);

      return {
        ...state,
        workspaces: [...state.workspaces, newWorkspace],
        boards: [...state.boards, defaultBoard],
        lines: [...state.lines, ...defaultLines],
      };
    }

    case 'RENAME_WORKSPACE': {
      const name = action.name.trim();
      if (!name) return state;
      return {
        ...state,
        workspaces: state.workspaces.map((ws) =>
          ws.id === action.workspaceId ? { ...ws, name } : ws,
        ),
      };
    }

    case 'TOGGLE_WORKSPACE_COLLAPSE':
      return {
        ...state,
        workspaces: state.workspaces.map((ws) =>
          ws.id === action.workspaceId
            ? { ...ws, collapsed: !ws.collapsed }
            : ws,
        ),
      };

    case 'DELETE_WORKSPACE': {
      const deletedBoardIds = new Set(
        state.boards
          .filter((b) => b.workspaceId === action.workspaceId)
          .map((b) => b.id),
      );
      const deletedTagIds = new Set(
        state.tags
          .filter(
            (t) =>
              (t.scope.type === 'workspace' &&
                t.scope.workspaceId === action.workspaceId) ||
              (t.scope.type === 'board' &&
                t.scope.workspaceId === action.workspaceId),
          )
          .map((t) => t.id),
      );

      const remainingWorkspaces = sortByOrder(
        state.workspaces.filter((ws) => ws.id !== action.workspaceId),
      ).map((ws, idx) => (ws.order === idx ? ws : { ...ws, order: idx }));

      return {
        ...state,
        workspaces: remainingWorkspaces,
        boards: state.boards.filter(
          (b) => b.workspaceId !== action.workspaceId,
        ),
        lines: state.lines.filter((l) => !deletedBoardIds.has(l.boardId)),
        cards: state.cards
          .filter((c) => !deletedBoardIds.has(c.boardId))
          .map((c) => ({
            ...c,
            tagIds: c.tagIds.filter((tid) => !deletedTagIds.has(tid)),
          })),
        tags: state.tags.filter((t) => !deletedTagIds.has(t.id)),
      };
    }

    case 'ADD_BOARD': {
      const name = action.name.trim();
      if (!name) return state;
      const wsExists = state.workspaces.some(
        (ws) => ws.id === action.workspaceId,
      );
      if (!wsExists) return state;

      const boardId = action.id ?? createId('bd');
      const siblingBoards = state.boards.filter(
        (b) => b.workspaceId === action.workspaceId,
      );
      const maxBoardOrder = siblingBoards.reduce(
        (max, b) => Math.max(max, b.order),
        -1,
      );
      const newBoard: Board = {
        id: boardId,
        workspaceId: action.workspaceId,
        name,
        compactView: false,
        order: maxBoardOrder + 1,
        createdAt: nowIso,
      };
      const defaultLines = createDefaultLinesForBoard(boardId);

      return {
        ...state,
        workspaces: state.workspaces.map((ws) =>
          ws.id === action.workspaceId ? { ...ws, collapsed: false } : ws,
        ),
        boards: [...state.boards, newBoard],
        lines: [...state.lines, ...defaultLines],
      };
    }

    case 'RENAME_BOARD': {
      const name = action.name.trim();
      if (!name) return state;
      return {
        ...state,
        boards: state.boards.map((b) =>
          b.id === action.boardId ? { ...b, name } : b,
        ),
      };
    }

    case 'SET_BOARD_COMPACT_VIEW':
      return {
        ...state,
        boards: state.boards.map((b) =>
          b.id === action.boardId
            ? { ...b, compactView: action.compactView }
            : b,
        ),
      };

    case 'DELETE_BOARD': {
      const deletedBoard = state.boards.find((b) => b.id === action.boardId);
      if (!deletedBoard) return state;

      const deletedTagIds = new Set(
        state.tags
          .filter(
            (t) =>
              t.scope.type === 'board' && t.scope.boardId === action.boardId,
          )
          .map((t) => t.id),
      );

      const remainingBoardsRaw = state.boards.filter(
        (b) => b.id !== action.boardId,
      );
      const reorderedSiblings = new Map<string, number>();
      sortByOrder(
        remainingBoardsRaw.filter(
          (b) => b.workspaceId === deletedBoard.workspaceId,
        ),
      ).forEach((b, idx) => {
        reorderedSiblings.set(b.id, idx);
      });
      const remainingBoards = remainingBoardsRaw.map((b) => {
        const nextOrder = reorderedSiblings.get(b.id);
        return nextOrder !== undefined && nextOrder !== b.order
          ? { ...b, order: nextOrder }
          : b;
      });

      return {
        ...state,
        boards: remainingBoards,
        lines: state.lines.filter((l) => l.boardId !== action.boardId),
        cards: state.cards
          .filter((c) => c.boardId !== action.boardId)
          .map((c) => ({
            ...c,
            tagIds: c.tagIds.filter((tid) => !deletedTagIds.has(tid)),
          })),
        tags: state.tags.filter((t) => !deletedTagIds.has(t.id)),
      };
    }

    case 'ADD_LINE': {
      const title = action.title.trim();
      if (!title) return state;
      const boardExists = state.boards.some((b) => b.id === action.boardId);
      if (!boardExists) return state;

      const boardLines = state.lines.filter(
        (l) => l.boardId === action.boardId,
      );
      const maxOrder = boardLines.reduce(
        (max, l) => Math.max(max, l.order),
        -1,
      );
      const newLine: Line = {
        id: createId('ln'),
        boardId: action.boardId,
        title,
        order: maxOrder + 1,
      };
      return {
        ...state,
        lines: [...state.lines, newLine],
      };
    }

    case 'RENAME_LINE': {
      const title = action.title.trim();
      if (!title) return state;
      return {
        ...state,
        lines: state.lines.map((l) =>
          l.id === action.lineId ? { ...l, title } : l,
        ),
      };
    }

    case 'DELETE_LINE': {
      const deletedLine = state.lines.find((l) => l.id === action.lineId);
      if (!deletedLine) return state;

      const remainingLinesRaw = state.lines.filter(
        (l) => l.id !== action.lineId,
      );
      const reorderedBoardLines = new Map<string, number>();
      sortByOrder(
        remainingLinesRaw.filter((l) => l.boardId === deletedLine.boardId),
      ).forEach((l, idx) => {
        reorderedBoardLines.set(l.id, idx);
      });
      const remainingLines = remainingLinesRaw.map((l) => {
        const nextOrder = reorderedBoardLines.get(l.id);
        return nextOrder !== undefined && nextOrder !== l.order
          ? { ...l, order: nextOrder }
          : l;
      });

      // Keep archived cards' original deleted `lineId` intact while recording `archivedFromLineTitle`
      // so ArchiveModal accurately displays "<원래 라인명> (삭제됨 → 첫 라인으로 복원)" and
      // RESTORE_ARCHIVED_CARD dynamically restores to whatever line is first at restoration time.
      const nextCards = state.cards
        .filter((c) => c.lineId !== action.lineId || isCardArchived(c))
        .map((c) => {
          if (c.lineId === action.lineId && isCardArchived(c)) {
            return {
              ...c,
              archivedFromLineTitle:
                c.archivedFromLineTitle ?? deletedLine.title,
            };
          }
          return c;
        });

      return {
        ...state,
        lines: remainingLines,
        cards: nextCards,
      };
    }

    case 'REORDER_LINES':
      return {
        ...state,
        lines: reorderBoardLines(
          state.lines,
          action.boardId,
          action.activeLineId,
          action.overLineId,
        ),
      };

    case 'ADD_CARD_AT_TOP': {
      const title = action.title.trim();
      if (!title) return state;
      const validParentLine = state.lines.some(
        (l) => l.id === action.lineId && l.boardId === action.boardId,
      );
      if (!validParentLine) return state;

      const cardId = action.id ?? createId('cd');
      const existingLineCards = sortByOrder(
        state.cards.filter(
          (c) => c.lineId === action.lineId && !isCardArchived(c),
        ),
      );
      const shiftedOrderById = new Map<string, number>();
      existingLineCards.forEach((card, index) => {
        shiftedOrderById.set(card.id, index + 1);
      });

      const newCard: Card = {
        id: cardId,
        boardId: action.boardId,
        lineId: action.lineId,
        title,
        contentMarkdown: '',
        tagIds: [],
        checklistGroups: [],
        targetSchedule: null,
        order: 0,
        createdAt: nowIso,
      };

      const updatedCards = state.cards.map((c) => {
        const nextOrder = shiftedOrderById.get(c.id);
        return nextOrder !== undefined ? { ...c, order: nextOrder } : c;
      });

      return {
        ...state,
        cards: [newCard, ...updatedCards],
      };
    }

    case 'UPDATE_CARD': {
      const existing = state.cards.find((c) => c.id === action.cardId);
      if (!existing) return state;

      let nextCards = [...state.cards];

      if (
        action.patch.lineId !== undefined &&
        action.patch.lineId !== existing.lineId
      ) {
        const targetLine = state.lines.find(
          (l) => l.id === action.patch.lineId && l.boardId === existing.boardId,
        );
        if (targetLine) {
          nextCards = moveOrReorderCard(
            nextCards,
            existing.id,
            targetLine.id,
          );
        }
      }

      const parentBoard = state.boards.find((b) => b.id === existing.boardId);
      const tagMap =
        action.patch.tagIds !== undefined
          ? new Map(state.tags.map((t) => [t.id, t]))
          : null;

      return {
        ...state,
        cards: nextCards.map((card) => {
          if (card.id !== action.cardId) return card;

          const nextTitle =
            action.patch.title !== undefined
              ? action.patch.title.trim() || card.title
              : card.title;
          const nextContent =
            action.patch.contentMarkdown !== undefined
              ? stripBase64ImagesFromMarkdown(action.patch.contentMarkdown)
              : card.contentMarkdown;
          const nextTagIds =
            action.patch.tagIds !== undefined && tagMap && parentBoard
              ? [...new Set(action.patch.tagIds)].filter((tid) => {
                  const tag = tagMap.get(tid);
                  return Boolean(
                    tag &&
                      isTagApplicableToBoard(
                        tag,
                        parentBoard.workspaceId,
                        card.boardId,
                      ),
                  );
                })
              : card.tagIds;
          const nextSchedule =
            action.patch.targetSchedule !== undefined
              ? action.patch.targetSchedule === null
                ? null
                : isValidTargetSchedule(action.patch.targetSchedule)
                  ? normalizeTargetSchedule(action.patch.targetSchedule)
                  : card.targetSchedule
              : card.targetSchedule;

          return {
            ...card,
            title: nextTitle,
            contentMarkdown: nextContent,
            tagIds: nextTagIds,
            targetSchedule: nextSchedule,
          };
        }),
      };
    }

    case 'MOVE_OR_REORDER_CARD': {
      const movingCard = state.cards.find((c) => c.id === action.activeCardId);
      if (!movingCard) return state;
      const targetLineValid = state.lines.some(
        (l) =>
          l.id === action.targetLineId && l.boardId === movingCard.boardId,
      );
      if (!targetLineValid) return state;

      return {
        ...state,
        cards: moveOrReorderCard(
          state.cards,
          action.activeCardId,
          action.targetLineId,
          action.overCardId,
        ),
      };
    }

    case 'RESTORE_CARD_POSITIONS': {
      const posMap = new Map(
        action.positions.map((p) => [p.cardId, { lineId: p.lineId, order: p.order }]),
      );
      return {
        ...state,
        cards: state.cards.map((card) => {
          const restored = posMap.get(card.id);
          if (!restored) return card;
          const lineStillExists = state.lines.some(
            (l) => l.id === restored.lineId && l.boardId === card.boardId,
          );
          return lineStillExists
            ? { ...card, lineId: restored.lineId, order: restored.order }
            : card;
        }),
      };
    }

    case 'DUPLICATE_CARD': {
      const source = state.cards.find((c) => c.id === action.cardId);
      if (!source) return state;

      const newCardId = action.newCardId ?? createId('cd');
      const clonedChecklists = source.checklistGroups.map((group) => ({
        id: createId('cg'),
        title: group.title,
        items: group.items.map((item) => ({
          id: createId('ci'),
          text: item.text,
          completed: item.completed,
        })),
      }));

      const targetLineExists = state.lines.some(
        (l) => l.id === source.lineId && l.boardId === source.boardId,
      );
      const fallbackLine = sortByOrder(
        state.lines.filter((l) => l.boardId === source.boardId),
      )[0];
      const targetLineId = targetLineExists
        ? source.lineId
        : fallbackLine?.id ?? null;
      if (!targetLineId) return state;

      const duplicatedCard: Card = {
        id: newCardId,
        boardId: source.boardId,
        lineId: targetLineId,
        title: `${source.title} (복사본)`,
        contentMarkdown: source.contentMarkdown,
        tagIds: [...source.tagIds],
        checklistGroups: clonedChecklists,
        targetSchedule: source.targetSchedule
          ? { ...source.targetSchedule }
          : null,
        order: 0,
        createdAt: nowIso,
        archivedAt: null,
      };

      const activeInLine = sortByOrder(
        state.cards.filter(
          (c) => c.lineId === targetLineId && !isCardArchived(c),
        ),
      );
      const sourceIdx = activeInLine.findIndex((c) => c.id === source.id);
      const insertAt = sourceIdx >= 0 ? sourceIdx + 1 : 0;

      const nextLineCards = [...activeInLine];
      nextLineCards.splice(insertAt, 0, duplicatedCard);

      const orderMap = new Map<string, number>();
      nextLineCards.forEach((c, idx) => orderMap.set(c.id, idx));

      const updatedExisting = state.cards.map((c) => {
        const nextOrder = orderMap.get(c.id);
        return nextOrder !== undefined ? { ...c, order: nextOrder } : c;
      });

      const finalDuplicated: Card = {
        ...duplicatedCard,
        order: orderMap.get(newCardId) ?? 0,
      };

      return {
        ...state,
        cards: [...updatedExisting, finalDuplicated],
      };
    }

    case 'ARCHIVE_CARD': {
      const target = state.cards.find((c) => c.id === action.cardId);
      if (!target || isCardArchived(target)) return state;

      const originLine = state.lines.find((l) => l.id === target.lineId);
      const remainingActiveInLine = sortByOrder(
        state.cards.filter(
          (c) =>
            c.lineId === target.lineId &&
            c.id !== target.id &&
            !isCardArchived(c),
        ),
      );
      const orderMap = new Map<string, number>();
      remainingActiveInLine.forEach((c, idx) => orderMap.set(c.id, idx));

      return {
        ...state,
        cards: state.cards.map((c) => {
          if (c.id === target.id) {
            return {
              ...c,
              archivedAt: nowIso,
              archivedFromLineTitle:
                originLine?.title ?? c.archivedFromLineTitle,
            };
          }
          const nextOrder = orderMap.get(c.id);
          return nextOrder !== undefined ? { ...c, order: nextOrder } : c;
        }),
      };
    }

    case 'ARCHIVE_CARDS_IN_LINE': {
      const originLine = state.lines.find((l) => l.id === action.lineId);
      if (!originLine) return state;

      const hasActive = state.cards.some(
        (c) => c.lineId === action.lineId && !isCardArchived(c),
      );
      if (!hasActive) return state;

      return {
        ...state,
        cards: state.cards.map((c) =>
          c.lineId === action.lineId && !isCardArchived(c)
            ? {
                ...c,
                archivedAt: nowIso,
                archivedFromLineTitle: originLine.title,
              }
            : c,
        ),
      };
    }

    case 'RESTORE_ARCHIVED_CARD': {
      const target = state.cards.find((c) => c.id === action.cardId);
      if (!target || !isCardArchived(target)) return state;

      const sameLineExists = state.lines.some(
        (l) => l.id === target.lineId && l.boardId === target.boardId,
      );
      const boardLines = sortByOrder(
        state.lines.filter((l) => l.boardId === target.boardId),
      );

      let nextLines = state.lines;
      let targetLineId = target.lineId;

      if (!sameLineExists) {
        if (boardLines.length > 0) {
          targetLineId = boardLines[0]!.id;
        } else {
          const recreatedLine: Line = {
            id: createId('ln'),
            boardId: target.boardId,
            title: target.archivedFromLineTitle ?? '할일',
            order: 0,
          };
          nextLines = [...state.lines, recreatedLine];
          targetLineId = recreatedLine.id;
        }
      }

      const existingActiveInTarget = sortByOrder(
        state.cards.filter(
          (c) =>
            c.lineId === targetLineId &&
            c.id !== target.id &&
            !isCardArchived(c),
        ),
      );
      const shiftedOrderMap = new Map<string, number>();
      existingActiveInTarget.forEach((c, idx) =>
        shiftedOrderMap.set(c.id, idx + 1),
      );

      return {
        ...state,
        lines: nextLines,
        cards: state.cards.map((c) => {
          if (c.id === target.id) {
            return {
              ...c,
              lineId: targetLineId,
              order: 0,
              archivedAt: null,
              archivedFromLineTitle: undefined,
            };
          }
          const nextOrder = shiftedOrderMap.get(c.id);
          return nextOrder !== undefined ? { ...c, order: nextOrder } : c;
        }),
      };
    }

    case 'CLEAR_ARCHIVED_CARDS':
      return {
        ...state,
        cards: state.cards.filter(
          (c) => !(c.boardId === action.boardId && isCardArchived(c)),
        ),
      };

    case 'DELETE_CARD':
      return {
        ...state,
        cards: state.cards.filter((c) => c.id !== action.cardId),
      };

    case 'ADD_CHECKLIST_GROUP': {
      const title = action.title.trim();
      if (!title) return state;
      return {
        ...state,
        cards: state.cards.map((card) =>
          card.id === action.cardId
            ? {
                ...card,
                checklistGroups: [
                  ...card.checklistGroups,
                  { id: createId('cg'), title, items: [] },
                ],
              }
            : card,
        ),
      };
    }

    case 'RENAME_CHECKLIST_GROUP': {
      const title = action.title.trim();
      if (!title) return state;
      return {
        ...state,
        cards: state.cards.map((card) =>
          card.id === action.cardId
            ? {
                ...card,
                checklistGroups: card.checklistGroups.map((group) =>
                  group.id === action.groupId ? { ...group, title } : group,
                ),
              }
            : card,
        ),
      };
    }

    case 'DELETE_CHECKLIST_GROUP':
      return {
        ...state,
        cards: state.cards.map((card) =>
          card.id === action.cardId
            ? {
                ...card,
                checklistGroups: card.checklistGroups.filter(
                  (group) => group.id !== action.groupId,
                ),
              }
            : card,
        ),
      };

    case 'ADD_CHECKLIST_ITEM': {
      const text = action.text.trim();
      if (!text) return state;
      return {
        ...state,
        cards: state.cards.map((card) =>
          card.id === action.cardId
            ? {
                ...card,
                checklistGroups: card.checklistGroups.map((group) =>
                  group.id === action.groupId
                    ? {
                        ...group,
                        items: [
                          ...group.items,
                          { id: createId('ci'), text, completed: false },
                        ],
                      }
                    : group,
                ),
              }
            : card,
        ),
      };
    }

    case 'UPDATE_CHECKLIST_ITEM':
      return {
        ...state,
        cards: state.cards.map((card) => {
          if (card.id !== action.cardId) return card;
          return {
            ...card,
            checklistGroups: card.checklistGroups.map((group) => {
              if (group.id !== action.groupId) return group;
              return {
                ...group,
                items: group.items.map((item) => {
                  if (item.id !== action.itemId) return item;
                  const nextText =
                    action.patch.text !== undefined
                      ? action.patch.text.trim() || item.text
                      : item.text;
                  const nextCompleted =
                    action.patch.completed !== undefined
                      ? action.patch.completed
                      : item.completed;
                  return { ...item, text: nextText, completed: nextCompleted };
                }),
              };
            }),
          };
        }),
      };

    case 'DELETE_CHECKLIST_ITEM':
      return {
        ...state,
        cards: state.cards.map((card) =>
          card.id === action.cardId
            ? {
                ...card,
                checklistGroups: card.checklistGroups.map((group) =>
                  group.id === action.groupId
                    ? {
                        ...group,
                        items: group.items.filter(
                          (item) => item.id !== action.itemId,
                        ),
                      }
                    : group,
                ),
              }
            : card,
        ),
      };

    case 'ADD_TAG': {
      const name = action.name.trim();
      const color = normalizeHexColor(action.color);
      if (!name || !color) return state;
      if (action.scope.type === 'workspace') {
        const wsId = action.scope.workspaceId;
        if (!state.workspaces.some((ws) => ws.id === wsId)) {
          return state;
        }
      }
      if (action.scope.type === 'board') {
        const scope = action.scope;
        const boardValid = state.boards.some(
          (b) => b.id === scope.boardId && b.workspaceId === scope.workspaceId,
        );
        if (!boardValid) return state;
      }
      if (
        hasDuplicateTagNameInOverlappingScope(state.tags, name, action.scope)
      ) {
        return state;
      }

      const newTag: Tag = {
        id: action.id ?? createId('tg'),
        name,
        color,
        scope: action.scope,
        createdAt: nowIso,
      };
      return {
        ...state,
        tags: [...state.tags, newTag],
      };
    }

    case 'UPDATE_TAG': {
      const existing = state.tags.find((t) => t.id === action.tagId);
      if (!existing) return state;

      const name = action.name.trim();
      const color = normalizeHexColor(action.color);
      if (!name || !color) return state;
      if (
        hasDuplicateTagNameInOverlappingScope(
          state.tags,
          name,
          existing.scope,
          existing.id,
        )
      ) {
        return state;
      }

      return {
        ...state,
        tags: state.tags.map((t) =>
          t.id === action.tagId ? { ...t, name, color } : t,
        ),
      };
    }

    case 'DELETE_TAG':
      return {
        ...state,
        tags: state.tags.filter((t) => t.id !== action.tagId),
        cards: state.cards.map((card) =>
          card.tagIds.includes(action.tagId)
            ? {
                ...card,
                tagIds: card.tagIds.filter((tid) => tid !== action.tagId),
              }
            : card,
        ),
      };

    case 'APPLY_INITIAL_SETUP': {
      const { payload } = action;
      const wsName = payload.workspaceName.trim() || '내 워크스페이스';
      const bdName = payload.boardName.trim() || '기본 칸반 보드';
      const rawLineTitles = payload.lineTitles
        .map((t) => t.trim())
        .filter((t) => t.length > 0);
      const lineTitles =
        rawLineTitles.length > 0 ? rawLineTitles : [...DEFAULT_LINE_TITLES];

      const resolvedWorkspaceId = state.workspaces[0]?.id ?? createId('ws');
      const resolvedBoardId =
        payload.createdBoardId ?? state.boards[0]?.id ?? createId('bd');

      const nextWorkspaces: Workspace[] = [
        {
          id: resolvedWorkspaceId,
          name: wsName,
          collapsed: false,
          order: 0,
          createdAt: state.workspaces[0]?.createdAt ?? nowIso,
        },
      ];

      const nextBoards: Board[] = [
        {
          id: resolvedBoardId,
          workspaceId: resolvedWorkspaceId,
          name: bdName,
          compactView: false,
          order: 0,
          createdAt: state.boards[0]?.createdAt ?? nowIso,
        },
      ];

      const createdLinesForBoard: Line[] = lineTitles.map((title, idx) => ({
        id: createId('ln'),
        boardId: resolvedBoardId,
        title,
        order: idx,
      }));

      const nextTags: Tag[] = [];
      const tagIdByDraftKey = new Map<string, string>();

      for (const draft of payload.tags) {
        const name = draft.name.trim();
        const color = normalizeHexColor(draft.color);
        if (!name || !color) continue;

        const scope: TagScope =
          draft.scopeType === 'global'
            ? { type: 'global' }
            : draft.scopeType === 'workspace'
              ? { type: 'workspace', workspaceId: resolvedWorkspaceId }
              : {
                  type: 'board',
                  workspaceId: resolvedWorkspaceId,
                  boardId: resolvedBoardId,
                };

        if (hasDuplicateTagNameInOverlappingScope(nextTags, name, scope)) {
          const existingApplicable = nextTags.find(
            (t) =>
              t.name.trim().toLowerCase() === name.toLowerCase() &&
              isTagApplicableToBoard(t, resolvedWorkspaceId, resolvedBoardId),
          );
          if (existingApplicable) {
            tagIdByDraftKey.set(draft.key, existingApplicable.id);
          }
          continue;
        }

        const newTag: Tag = {
          id: createId('tg'),
          name,
          color,
          scope,
          createdAt: nowIso,
        };
        nextTags.push(newTag);
        tagIdByDraftKey.set(draft.key, newTag.id);
      }

      const firstLine = createdLinesForBoard[0]!;
      const starterCards: Card[] = payload.starterCards
        .map((c) => ({
          title: c.title.trim(),
          tagKeys: c.tagKeys,
        }))
        .filter((c) => c.title.length > 0)
        .map((c, idx) => {
          const resolvedTagIds = [
            ...new Set(
              c.tagKeys
                .map((k) => tagIdByDraftKey.get(k))
                .filter((id): id is string => Boolean(id)),
            ),
          ];
          return {
            id: createId('cd'),
            boardId: resolvedBoardId,
            lineId: firstLine.id,
            title: c.title,
            contentMarkdown: '',
            tagIds: resolvedTagIds,
            checklistGroups: [],
            targetSchedule: null,
            order: idx,
            createdAt: nowIso,
          };
        });

      return {
        ...state,
        workspaces: nextWorkspaces,
        boards: nextBoards,
        lines: createdLinesForBoard,
        tags: nextTags,
        cards: starterCards,
      };
    }
  }
}
