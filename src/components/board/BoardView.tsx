import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  closestCenter,
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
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
import {
  applyCardDragOverTarget,
  computeCardDragInsertAfter,
  sortByOrder,
} from '../../domain/orderRules';
import { getAvailableTagsForBoard } from '../../domain/tagRules';
import {
  isCardArchived,
  type Board,
  type Card,
  type Tag,
} from '../../domain/types';
import { focusFallbackAfterRemoval } from '../../infrastructure/focusUtils';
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

const EMPTY_VISIBLE_CARDS: readonly Card[] = [];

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
    toggleCardTag,
  } = useKanban();

  const [isAddingLine, setIsAddingLine] = useState(false);
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const [pendingDeleteCard, setPendingDeleteCard] = useState<Card | null>(null);
  const [activeDragCardId, setActiveDragCardId] = useState<string | null>(null);
  const [activeDragLineId, setActiveDragLineId] = useState<string | null>(null);
  const [dragPreviewCards, setDragPreviewCards] = useState<
    readonly Card[] | null
  >(null);
  const lastProcessedOverIdRef = useRef<string | null>(null);
  const [todayIso, setTodayIso] = useState(() => getTodayLocalIso());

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
    useSensor(MouseSensor, {
      activationConstraint: { distance: 5 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 220, tolerance: 6 },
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
  const allBoardCardsRef = useRef(allBoardCards);
  allBoardCardsRef.current = allBoardCards;

  // Use transient local preview state during active drag so pointer moves never trigger mid-drag IndexedDB / BroadcastChannel / file writes
  const effectiveBoardCards =
    activeDragCardId !== null && dragPreviewCards !== null
      ? dragPreviewCards
      : allBoardCards;

  const archivedBoardCards = useMemo(
    () => data.cards.filter((c) => c.boardId === board.id && isCardArchived(c)),
    [data.cards, board.id],
  );

  // Suspend active boardFilter while OnboardingTutorial is open so spotlighted cards are never filtered out
  const filterActive = !isTutorialOpen && isBoardFilterActive(boardFilter);

  const visibleBoardCards = useMemo(
    () =>
      filterActive
        ? filterCardsForBoard(
            effectiveBoardCards,
            boardFilter,
            todayIso,
            tempExemptCardIds,
          )
        : [...effectiveBoardCards],
    [
      filterActive,
      effectiveBoardCards,
      boardFilter,
      todayIso,
      tempExemptCardIds,
    ],
  );

  const totalCountByLineId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const card of effectiveBoardCards) {
      counts.set(card.lineId, (counts.get(card.lineId) ?? 0) + 1);
    }
    return counts;
  }, [effectiveBoardCards]);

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

  const firstVisibleTourCardId = useMemo(() => {
    for (const line of boardLines) {
      const cards = visibleCardsByLineId.get(line.id);
      if (cards && cards.length > 0) {
        return cards[0]!.id;
      }
    }
    return null;
  }, [boardLines, visibleCardsByLineId]);

  const kanbanCollisionDetection: CollisionDetection = useCallback((args) => {
    // When dragging a column (`line:*`), filter droppable containers exclusively to `line:*`
    // so `card:*` droppables inside non-empty columns never intercept column swaps
    if (String(args.active.id).startsWith('line:')) {
      return closestCenter({
        ...args,
        droppableContainers: args.droppableContainers.filter((container) =>
          String(container.id).startsWith('line:'),
        ),
      });
    }

    // Prefer direct pointer hit (`pointerWithin`) first, then horizontal column lane X-bounds
    // when hovering below an empty/shorter column so cards never snap back to a taller neighbor column
    const pointerHits = pointerWithin(args);
    if (pointerHits.length > 0) {
      const cardHit = pointerHits.find((c) => String(c.id).startsWith('card:'));
      return cardHit ? [cardHit] : pointerHits;
    }

    if (args.pointerCoordinates) {
      const px = args.pointerCoordinates.x;
      const laneContainer = args.droppableContainers.find((container) => {
        if (!String(container.id).startsWith('line:')) return false;
        const rect = container.rect.current;
        return Boolean(rect && px >= rect.left && px <= rect.right);
      });
      if (laneContainer) {
        const laneLineId = String(laneContainer.id).slice(5);
        const cardsInLane = args.droppableContainers.filter(
          (c) =>
            String(c.id).startsWith('card:') &&
            c.data.current?.lineId === laneLineId,
        );
        if (cardsInLane.length > 0) {
          return closestCorners({
            ...args,
            droppableContainers: cardsInLane,
          });
        }
        return [{ id: laneContainer.id, data: { droppableContainer: laneContainer, value: 0 } }];
      }
    }

    return closestCorners(args);
  }, []);

  const describeSortableLabel = useCallback(
    (rawId: string | number): string => {
      const parsed = parseSortableId(rawId);
      if (!parsed) return '항목';
      if (parsed.kind === 'line') {
        const line = boardLines.find((l) => l.id === parsed.entityId);
        return line ? `"${line.title}" 라인` : '라인';
      }
      const card = allBoardCardsRef.current.find(
        (c) => c.id === parsed.entityId,
      );
      return card ? `"${card.title}" 카드` : '카드';
    },
    [boardLines],
  );

  const dndAccessibility = useMemo<{
    readonly screenReaderInstructions: { readonly draggable: string };
    readonly announcements: Announcements;
  }>(
    () => ({
      screenReaderInstructions: {
        draggable:
          'Enter 키를 눌러 카드 상세를 열거나, Space 키를 눌러 항목 이동을 시작하고 화살표 키로 위치를 옮긴 뒤 Space 또는 Enter 키로 놓으세요. 이동을 취소하려면 Esc 키를 누르세요.',
      },
      announcements: {
        onDragStart({ active }) {
          return `${describeSortableLabel(active.id)} 이동을 시작했습니다.`;
        },
        onDragOver({ active, over }) {
          if (!over) {
            return `${describeSortableLabel(active.id)}가 놓을 수 있는 영역 밖에 있습니다.`;
          }
          return `${describeSortableLabel(active.id)}를 ${describeSortableLabel(over.id)} 위치로 이동 중입니다.`;
        },
        onDragEnd({ active, over }) {
          if (!over) {
            return `${describeSortableLabel(active.id)} 이동이 완료되었습니다.`;
          }
          return `${describeSortableLabel(active.id)}를 ${describeSortableLabel(over.id)} 위치에 놓았습니다.`;
        },
        onDragCancel({ active }) {
          return `${describeSortableLabel(active.id)} 이동을 취소했습니다.`;
        },
      },
    }),
    [describeSortableLabel],
  );

  const activeDragCard = useMemo(
    () =>
      activeDragCardId
        ? effectiveBoardCards.find((c) => c.id === activeDragCardId) ?? null
        : null,
    [activeDragCardId, effectiveBoardCards],
  );

  const activeDragLine = useMemo(
    () =>
      activeDragLineId
        ? boardLines.find((l) => l.id === activeDragLineId) ?? null
        : null,
    [activeDragLineId, boardLines],
  );

  const isKeyboardDragRef = useRef(false);

  const handleDragStart = (event: DragStartEvent) => {
    lastProcessedOverIdRef.current = null;
    isKeyboardDragRef.current =
      typeof KeyboardEvent !== 'undefined' &&
      event.activatorEvent instanceof KeyboardEvent;
    const parsed = parseSortableId(event.active.id);
    if (parsed?.kind === 'card') {
      setDragPreviewCards(allBoardCards);
      setActiveDragCardId(parsed.entityId);
      setActiveDragLineId(null);
    } else if (parsed?.kind === 'line') {
      setDragPreviewCards(null);
      setActiveDragLineId(parsed.entityId);
      setActiveDragCardId(null);
    }
  };

  const handleDragCancel = () => {
    lastProcessedOverIdRef.current = null;
    isKeyboardDragRef.current = false;
    setDragPreviewCards(null);
    setActiveDragCardId(null);
    setActiveDragLineId(null);
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) return;

    const activeParsed = parseSortableId(active.id);
    const overParsed = parseSortableId(over.id);
    if (!activeParsed || activeParsed.kind !== 'card' || !overParsed) return;

    const currentCards = dragPreviewCards ?? allBoardCards;
    const insertAfter = computeCardDragInsertAfter(
      active,
      over,
      overParsed,
      currentCards,
      activeParsed.entityId,
      isKeyboardDragRef.current,
    );
    const overKey = `${String(over.id)}:${insertAfter ? 'after' : 'before'}`;
    if (lastProcessedOverIdRef.current === overKey) return;
    lastProcessedOverIdRef.current = overKey;

    setDragPreviewCards((prev) =>
      applyCardDragOverTarget(prev ?? allBoardCards, activeParsed.entityId, {
        ...overParsed,
        insertAfter,
      }),
    );
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const currentPreview = dragPreviewCards ?? allBoardCards;
    const alreadyAppliedOverId = lastProcessedOverIdRef.current;
    const wasKeyboardDrag = isKeyboardDragRef.current;
    lastProcessedOverIdRef.current = null;
    isKeyboardDragRef.current = false;
    setDragPreviewCards(null);
    setActiveDragCardId(null);
    setActiveDragLineId(null);

    const { active, over } = event;
    if (!over) return;

    const activeParsed = parseSortableId(active.id);
    const overParsed = parseSortableId(over.id);
    if (!activeParsed || !overParsed) return;

    if (activeParsed.kind === 'line' && overParsed.kind === 'line') {
      if (active.id !== over.id) {
        dispatch({
          type: 'REORDER_LINES',
          boardId: board.id,
          activeLineId: activeParsed.entityId,
          overLineId: overParsed.entityId,
        });
      }
      return;
    }

    if (activeParsed.kind === 'card') {
      const insertAfter = computeCardDragInsertAfter(
        active,
        over,
        overParsed,
        currentPreview,
        activeParsed.entityId,
        wasKeyboardDrag,
      );
      const overKey = `${String(over.id)}:${insertAfter ? 'after' : 'before'}`;
      // Only apply `overParsed` if `handleDragOver` did not already position the card for this exact `over.id` + half
      const finalCards =
        overKey === alreadyAppliedOverId
          ? currentPreview
          : applyCardDragOverTarget(currentPreview, activeParsed.entityId, {
              ...overParsed,
              insertAfter,
            });

      const origById = new Map(
        allBoardCards.map((c) => [c.id, { lineId: c.lineId, order: c.order }]),
      );
      const changedPositions = finalCards
        .filter((c) => {
          const orig = origById.get(c.id);
          return !orig || orig.lineId !== c.lineId || orig.order !== c.order;
        })
        .map((c) => ({ cardId: c.id, lineId: c.lineId, order: c.order }));

      if (changedPositions.length > 0) {
        // When a board filter is active, avoid silently shuffling a card behind hidden cards
        // if its line AND visible relative order did not actually change
        if (filterActive) {
          const visibleIdSet = new Set(visibleBoardCards.map((c) => c.id));
          const beforeVisibleSignature = sortByOrder(
            allBoardCards.filter((c) => visibleIdSet.has(c.id)),
          )
            .map((c) => `${c.lineId}:${c.id}`)
            .join('|');
          const afterVisibleSignature = sortByOrder(
            finalCards.filter((c) => visibleIdSet.has(c.id)),
          )
            .map((c) => `${c.lineId}:${c.id}`)
            .join('|');
          if (beforeVisibleSignature === afterVisibleSignature) {
            return;
          }
        }

        dispatch({
          type: 'RESTORE_CARD_POSITIONS',
          positions: changedPositions,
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
        toggleCardTag(cardId, tagId);
      },
      onOpenTagManagement: openTagManagement,
      onMoveCardToLine: (cardId, targetLineId) =>
        dispatch({
          type: 'MOVE_OR_REORDER_CARD',
          activeCardId: cardId,
          targetLineId,
        }),
      onArchiveCard: (cardId) => {
        const target = allBoardCardsRef.current.find((c) => c.id === cardId);
        dispatch({ type: 'ARCHIVE_CARD', cardId });
        focusFallbackAfterRemoval(
          target
            ? [
                `[data-line-id="${target.lineId}"] [data-card-body]`,
                `[data-line-add-btn="${target.lineId}"]`,
                '[data-view-heading="true"]',
              ]
            : ['[data-view-heading="true"]'],
        );
      },
      onRequestDeleteCard: (targetCard) => setPendingDeleteCard(targetCard),
    }),
    [
      availableBoardTags,
      boardLines,
      dispatch,
      duplicateCard,
      toggleCardTag,
      openTagManagement,
    ],
  );

  const handleCreateCardAtTop = useCallback(
    (lineId: string, title: string) => {
      createInlineCardAtTop(board.id, lineId, title);
    },
    [createInlineCardAtTop, board.id],
  );

  const handleRenameLine = useCallback(
    (lineId: string, title: string) => {
      dispatch({ type: 'RENAME_LINE', lineId, title });
    },
    [dispatch],
  );

  const handleArchiveLineCards = useCallback(
    (lineId: string) => {
      dispatch({ type: 'ARCHIVE_CARDS_IN_LINE', lineId });
    },
    [dispatch],
  );

  const handleDeleteLine = useCallback(
    (lineId: string) => {
      dispatch({ type: 'DELETE_LINE', lineId });
    },
    [dispatch],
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
        <div className="kb-surface-enter mx-3 mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3.5 py-2.25 md:mx-6 md:mt-4 md:gap-3 md:px-4 md:py-2.75">
          <div className="flex items-center gap-2.5 text-xs text-slate-700">
            <span className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span>
              아직 등록된 태그와 카드가 없습니다. 각 라인의{' '}
              <strong className="font-semibold text-slate-900">+</strong>{' '}
              버튼으로 바로 카드를 추가하거나 추천 예시로 초기 태그를 한 번에 세팅해 보세요.
            </span>
          </div>
          <button
            type="button"
            onClick={openInitialSetup}
            className="inline-flex shrink-0 items-center gap-1.25 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700"
          >
            <Wand2 className="h-3.25 w-3.25" aria-hidden="true" />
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
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>새 라인 추가</span>
          </button>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={kanbanCollisionDetection}
          accessibility={dndAccessibility}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <div
            className={`flex flex-1 ${
              activeDragCardId !== null || activeDragLineId !== null
                ? 'snap-none'
                : 'snap-x snap-mandatory'
            } items-start gap-3 overflow-x-auto overflow-y-hidden px-3 py-3.5 md:snap-none md:gap-4 md:px-6 md:py-5`}
          >
            <div
              data-tour="board-lines"
              className="flex h-full items-start gap-3 md:gap-4"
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
                    firstTourCardId={firstVisibleTourCardId}
                    visibleCards={
                      visibleCardsByLineId.get(line.id) ?? EMPTY_VISIBLE_CARDS
                    }
                    totalCardCount={totalCountByLineId.get(line.id) ?? 0}
                    isFilterActive={filterActive}
                    compactView={board.compactView}
                    todayIso={todayIso}
                    tagMap={tagMap}
                    cardActions={cardActions}
                    onCreateCardAtTop={handleCreateCardAtTop}
                    onOpenCard={openCardModal}
                    onRenameLine={handleRenameLine}
                    onArchiveLineCards={handleArchiveLineCards}
                    onDeleteLine={handleDeleteLine}
                  />
                ))}
              </SortableContext>
            </div>

            {/* Add New Line Column */}
            {isAddingLine ? (
              <div className="w-60 shrink-0 snap-start rounded-xl border border-indigo-200 bg-white p-3 shadow-xs">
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
                className="flex h-11 w-48 shrink-0 snap-start items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white/65 text-xs font-semibold text-slate-600 transition-colors hover:border-indigo-300 hover:bg-white hover:text-indigo-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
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
                  onClick={() => undefined}
                  isOverlay
                />
              </div>
            ) : activeDragLine ? (
              <div className="flex w-72 items-center justify-between rounded-xl border border-indigo-300 bg-slate-100/95 px-3 py-2.75 shadow-2xl ring-4 ring-indigo-500/15">
                <div className="flex items-center gap-1.5">
                  <GripVertical
                    className="h-3.5 w-3.5 text-indigo-500"
                    aria-hidden="true"
                  />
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
          const targetLineId = pendingDeleteCard?.lineId;
          if (pendingDeleteCard) {
            dispatch({ type: 'DELETE_CARD', cardId: pendingDeleteCard.id });
          }
          setPendingDeleteCard(null);
          focusFallbackAfterRemoval(
            targetLineId
              ? [
                  `[data-line-id="${targetLineId}"] [data-card-body]`,
                  `[data-line-add-btn="${targetLineId}"]`,
                  '[data-view-heading="true"]',
                ]
              : ['[data-view-heading="true"]'],
          );
        }}
      />
    </div>
  );
}
