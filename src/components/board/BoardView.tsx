import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import { GripVertical, Plus, Wand2 } from 'lucide-react';
import {
  filterCardsForBoard,
  getTodayLocalIso,
  isBoardFilterActive,
} from '../../domain/filterRules';
import { isPristineInitialWorkspace } from '../../domain/initialSetup';
import { sortByOrder } from '../../domain/orderRules';
import { getAvailableTagsForBoard } from '../../domain/tagRules';
import {
  isCardArchived,
  type Board,
  type Card,
  type Tag,
} from '../../domain/types';
import { useKanban } from '../../state/useKanban';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { InlineTextInput } from '../ui/InlineTextInput';
import { ArchiveModal } from './ArchiveModal';
import { BoardFilterBar } from './BoardFilterBar';
import { BoardHeader } from './BoardHeader';
import { KanbanCard, type KanbanCardActions } from './KanbanCard';
import { KanbanLine } from './KanbanLine';

export interface BoardViewProps {
  readonly board: Board;
  readonly filterSlot?: ReactNode;
}

function parseSortableId(rawId: string | number): {
  readonly kind: 'line' | 'card';
  readonly entityId: string;
} | null {
  const str = String(rawId);
  if (str.startsWith('line:')) {
    return { kind: 'line', entityId: str.slice(5) };
  }
  if (str.startsWith('card:')) {
    return { kind: 'card', entityId: str.slice(5) };
  }
  return null;
}

export function BoardView({ board, filterSlot }: BoardViewProps) {
  const {
    data,
    boardFilter,
    tempExemptCardIds,
    isTutorialOpen,
    isInitialSetupCompleted,
    dispatch,
    openCardModal,
    openTagManagement,
    openInitialSetup,
    createInlineCardAtTop,
    duplicateCard,
  } = useKanban();

  const [isAddingLine, setIsAddingLine] = useState(false);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const [pendingDeleteCard, setPendingDeleteCard] = useState<Card | null>(null);
  const [activeDragCardId, setActiveDragCardId] = useState<string | null>(null);
  const [activeDragLineId, setActiveDragLineId] = useState<string | null>(null);
  const [todayIso, setTodayIso] = useState(() => getTodayLocalIso());
  const dragCardSnapshotRef = useRef<
    ReadonlyArray<{
      readonly cardId: string;
      readonly lineId: string;
      readonly order: number;
    }> | null
  >(null);

  // Refresh todayIso when tab regains visibility or crosses midnight
  useEffect(() => {
    const syncToday = () => {
      setTodayIso((prev) => {
        const next = getTodayLocalIso();
        return next !== prev ? next : prev;
      });
    };
    const handleVis = () => {
      if (document.visibilityState === 'visible') {
        syncToday();
      }
    };
    document.addEventListener('visibilitychange', handleVis);
    const interval = window.setInterval(syncToday, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', handleVis);
      window.clearInterval(interval);
    };
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: {
        start: ['Space'],
        cancel: ['Escape'],
        end: ['Space', 'Enter'],
      },
    }),
  );

  const workspace = useMemo(
    () => data.workspaces.find((ws) => ws.id === board.workspaceId),
    [data.workspaces, board.workspaceId],
  );

  const tagMap = useMemo(() => {
    const map = new Map<string, Tag>();
    for (const tag of data.tags) {
      map.set(tag.id, tag);
    }
    return map;
  }, [data.tags]);

  const boardLines = useMemo(
    () => sortByOrder(data.lines.filter((l) => l.boardId === board.id)),
    [data.lines, board.id],
  );

  const availableBoardTags = useMemo(
    () => getAvailableTagsForBoard(data.tags, board.workspaceId, board.id),
    [data.tags, board.workspaceId, board.id],
  );

  const allBoardCards = useMemo(
    () =>
      data.cards.filter((c) => c.boardId === board.id && !isCardArchived(c)),
    [data.cards, board.id],
  );

  const archivedBoardCards = useMemo(
    () => data.cards.filter((c) => c.boardId === board.id && isCardArchived(c)),
    [data.cards, board.id],
  );

  const filterActive = isBoardFilterActive(boardFilter);

  const visibleBoardCards = useMemo(
    () =>
      filterCardsForBoard(
        allBoardCards,
        boardFilter,
        todayIso,
        tempExemptCardIds,
      ),
    [allBoardCards, boardFilter, todayIso, tempExemptCardIds],
  );

  const totalCountByLineId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const card of allBoardCards) {
      counts.set(card.lineId, (counts.get(card.lineId) ?? 0) + 1);
    }
    return counts;
  }, [allBoardCards]);

  const visibleCardsByLineId = useMemo(() => {
    const grouped = new Map<string, typeof visibleBoardCards>();
    for (const line of boardLines) {
      grouped.set(
        line.id,
        sortByOrder(visibleBoardCards.filter((c) => c.lineId === line.id)),
      );
    }
    return grouped;
  }, [boardLines, visibleBoardCards]);

  const activeDragCard = useMemo(
    () =>
      activeDragCardId
        ? allBoardCards.find((c) => c.id === activeDragCardId) ?? null
        : null,
    [activeDragCardId, allBoardCards],
  );

  const activeDragLine = useMemo(
    () =>
      activeDragLineId
        ? boardLines.find((l) => l.id === activeDragLineId) ?? null
        : null,
    [activeDragLineId, boardLines],
  );

  const handleDragStart = (event: DragStartEvent) => {
    const parsed = parseSortableId(event.active.id);
    if (parsed?.kind === 'card') {
      dragCardSnapshotRef.current = allBoardCards.map((c) => ({
        cardId: c.id,
        lineId: c.lineId,
        order: c.order,
      }));
      setActiveDragCardId(parsed.entityId);
      setActiveDragLineId(null);
    } else if (parsed?.kind === 'line') {
      setActiveDragLineId(parsed.entityId);
      setActiveDragCardId(null);
    }
  };

  const handleDragCancel = () => {
    if (dragCardSnapshotRef.current) {
      dispatch({
        type: 'RESTORE_CARD_POSITIONS',
        positions: dragCardSnapshotRef.current,
      });
      dragCardSnapshotRef.current = null;
    }
    setActiveDragCardId(null);
    setActiveDragLineId(null);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) return;

    const activeParsed = parseSortableId(active.id);
    const overParsed = parseSortableId(over.id);
    if (!activeParsed || activeParsed.kind !== 'card' || !overParsed) return;

    const activeCard = allBoardCards.find(
      (c) => c.id === activeParsed.entityId,
    );
    if (!activeCard) return;

    if (overParsed.kind === 'card') {
      const overCard = allBoardCards.find((c) => c.id === overParsed.entityId);
      if (!overCard || activeCard.lineId === overCard.lineId) return;

      dispatch({
        type: 'MOVE_OR_REORDER_CARD',
        activeCardId: activeCard.id,
        targetLineId: overCard.lineId,
        overCardId: overCard.id,
      });
    } else if (overParsed.kind === 'line') {
      if (activeCard.lineId === overParsed.entityId) return;

      dispatch({
        type: 'MOVE_OR_REORDER_CARD',
        activeCardId: activeCard.id,
        targetLineId: overParsed.entityId,
      });
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    dragCardSnapshotRef.current = null;
    setActiveDragCardId(null);
    setActiveDragLineId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const activeParsed = parseSortableId(active.id);
    const overParsed = parseSortableId(over.id);
    if (!activeParsed || !overParsed) return;

    if (activeParsed.kind === 'line' && overParsed.kind === 'line') {
      dispatch({
        type: 'REORDER_LINES',
        boardId: board.id,
        activeLineId: activeParsed.entityId,
        overLineId: overParsed.entityId,
      });
      return;
    }

    if (activeParsed.kind === 'card') {
      if (overParsed.kind === 'card') {
        const overCard = allBoardCards.find(
          (c) => c.id === overParsed.entityId,
        );
        if (!overCard) return;
        dispatch({
          type: 'MOVE_OR_REORDER_CARD',
          activeCardId: activeParsed.entityId,
          targetLineId: overCard.lineId,
          overCardId: overCard.id,
        });
      } else if (overParsed.kind === 'line') {
        dispatch({
          type: 'MOVE_OR_REORDER_CARD',
          activeCardId: activeParsed.entityId,
          targetLineId: overParsed.entityId,
        });
      }
    }
  };

  const lineSortableIds = boardLines.map((l) => `line:${l.id}`);

  const cardActions = useMemo<KanbanCardActions>(
    () => ({
      availableTags: availableBoardTags,
      boardLines,
      onRenameCard: (cardId, title) =>
        dispatch({ type: 'UPDATE_CARD', cardId, patch: { title } }),
      onDuplicateCard: (cardId) => {
        duplicateCard(cardId);
      },
      onToggleCardTag: (cardId, tagId) => {
        const target = allBoardCards.find((c) => c.id === cardId);
        if (!target) return;
        const hasTag = target.tagIds.includes(tagId);
        const nextTagIds = hasTag
          ? target.tagIds.filter((id) => id !== tagId)
          : [...target.tagIds, tagId];
        dispatch({
          type: 'UPDATE_CARD',
          cardId,
          patch: { tagIds: nextTagIds },
        });
      },
      onOpenTagManagement: openTagManagement,
      onMoveCardToLine: (cardId, targetLineId) =>
        dispatch({
          type: 'MOVE_OR_REORDER_CARD',
          activeCardId: cardId,
          targetLineId,
        }),
      onArchiveCard: (cardId) => dispatch({ type: 'ARCHIVE_CARD', cardId }),
      onRequestDeleteCard: (targetCard) => setPendingDeleteCard(targetCard),
    }),
    [
      availableBoardTags,
      boardLines,
      allBoardCards,
      dispatch,
      duplicateCard,
      openTagManagement,
    ],
  );

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <BoardHeader
        workspace={workspace}
        board={board}
        archivedCount={archivedBoardCards.length}
        onOpenArchive={() => setIsArchiveOpen(true)}
        filterSlot={filterSlot ?? <BoardFilterBar board={board} />}
        onRenameBoard={(name) =>
          dispatch({ type: 'RENAME_BOARD', boardId: board.id, name })
        }
        onToggleCompactView={(compactView) =>
          dispatch({
            type: 'SET_BOARD_COMPACT_VIEW',
            boardId: board.id,
            compactView,
          })
        }
      />

      {!isTutorialOpen &&
      !isInitialSetupCompleted &&
      isPristineInitialWorkspace(data) ? (
        <div className="kb-surface-enter mx-6 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-2.75">
          <div className="flex items-center gap-2.5 text-xs text-slate-700">
            <span className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Wand2 className="h-3.5 w-3.5" />
            </span>
            <span>
              아직 등록된 태그와 카드가 없습니다. 각 라인의{' '}
              <strong className="font-semibold text-slate-900">+</strong> 버튼으로 바로 카드를 추가하거나 추천 예시로 초기 태그를 한 번에 세팅해 보세요.
            </span>
          </div>
          <button
            type="button"
            onClick={openInitialSetup}
            className="inline-flex shrink-0 items-center gap-1.25 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700"
          >
            <Wand2 className="h-3.25 w-3.25" />
            <span>초기 태그 · 보드 설정하기</span>
          </button>
        </div>
      ) : null}

      {boardLines.length === 0 && !isAddingLine ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-sm font-medium text-slate-500">
            이 보드에 라인이 없습니다. 새 라인을 추가해 작업을 관리해 보세요.
          </p>
          <button
            type="button"
            onClick={() => setIsAddingLine(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            <span>새 라인 추가</span>
          </button>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div className="flex flex-1 items-start gap-4 overflow-x-auto overflow-y-hidden px-6 py-5">
            <div
              data-tour="board-lines"
              className="flex max-h-full items-start gap-4"
            >
              <SortableContext
                items={lineSortableIds}
                strategy={horizontalListSortingStrategy}
              >
                {boardLines.map((line, index) => (
                  <KanbanLine
                    key={line.id}
                    line={line}
                    isFirstLine={index === 0}
                    visibleCards={visibleCardsByLineId.get(line.id) ?? []}
                    totalCardCount={totalCountByLineId.get(line.id) ?? 0}
                    isFilterActive={filterActive}
                    compactView={board.compactView}
                    todayIso={todayIso}
                    tagMap={tagMap}
                    cardActions={cardActions}
                    onCreateCardAtTop={(lineId, title) => {
                      createInlineCardAtTop(board.id, lineId, title);
                    }}
                    onOpenCard={openCardModal}
                    onRenameLine={(lineId, title) =>
                      dispatch({ type: 'RENAME_LINE', lineId, title })
                    }
                    onArchiveLineCards={(lineId) =>
                      dispatch({ type: 'ARCHIVE_CARDS_IN_LINE', lineId })
                    }
                    onDeleteLine={(lineId) =>
                      dispatch({ type: 'DELETE_LINE', lineId })
                    }
                  />
                ))}
              </SortableContext>
            </div>

            {/* Add New Line Column */}
            {isAddingLine ? (
              <div className="w-60 shrink-0 rounded-xl border border-indigo-200 bg-white p-3 shadow-xs">
                <InlineTextInput
                  placeholder="새 라인 이름 (예: 검수중)..."
                  onSave={(title) => {
                    dispatch({
                      type: 'ADD_LINE',
                      boardId: board.id,
                      title,
                    });
                    setIsAddingLine(false);
                  }}
                  onCancel={() => setIsAddingLine(false)}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsAddingLine(true)}
                className="flex h-11 w-48 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white/65 text-xs font-semibold text-slate-600 transition-colors hover:border-indigo-300 hover:bg-white hover:text-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>새 라인 추가</span>
              </button>
            )}
          </div>

          <DragOverlay>
            {activeDragCard ? (
              <div className="w-67">
                <KanbanCard
                  card={activeDragCard}
                  tagMap={tagMap}
                  compactView={board.compactView}
                  todayIso={todayIso}
                  isCompletedLine={/완료|done|complete/i.test(
                    boardLines
                      .find((l) => l.id === activeDragCard.lineId)
                      ?.title.trim() ?? '',
                  )}
                  onClick={() => undefined}
                  isOverlay
                />
              </div>
            ) : activeDragLine ? (
              <div className="flex w-72 items-center justify-between rounded-xl border border-indigo-300 bg-slate-100/95 px-3 py-2.75 shadow-2xl ring-4 ring-indigo-500/15">
                <div className="flex items-center gap-1.5">
                  <GripVertical className="h-3.5 w-3.5 text-indigo-500" />
                  <span className="text-[13.5px] font-bold text-slate-900">
                    {activeDragLine.title}
                  </span>
                </div>
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                  {totalCountByLineId.get(activeDragLine.id) ?? 0}
                </span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <ArchiveModal
        open={isArchiveOpen}
        onClose={() => setIsArchiveOpen(false)}
        board={board}
        archivedCards={archivedBoardCards}
        boardLines={boardLines}
        tagMap={tagMap}
        onRestoreCard={(cardId) =>
          dispatch({ type: 'RESTORE_ARCHIVED_CARD', cardId })
        }
        onDeleteCardPermanently={(cardId) =>
          dispatch({ type: 'DELETE_CARD', cardId })
        }
        onClearArchive={() =>
          dispatch({ type: 'CLEAR_ARCHIVED_CARDS', boardId: board.id })
        }
      />

      <ConfirmDialog
        open={pendingDeleteCard !== null}
        title="카드 삭제"
        description={
          pendingDeleteCard
            ? `"${pendingDeleteCard.title}" 카드를 삭제하시겠습니까? 카드 내용과 체크리스트가 모두 영구 삭제됩니다.`
            : ''
        }
        confirmLabel="카드 삭제"
        onCancel={() => setPendingDeleteCard(null)}
        onConfirm={() => {
          if (pendingDeleteCard) {
            dispatch({ type: 'DELETE_CARD', cardId: pendingDeleteCard.id });
          }
          setPendingDeleteCard(null);
        }}
      />
    </div>
  );
}
