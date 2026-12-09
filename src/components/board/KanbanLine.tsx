import {
  memo,
  useEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Archive,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { Card, Line, Tag } from '../../domain/types';
import { focusFallbackAfterRemoval } from '../../infrastructure/focusUtils';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { InlineTextInput } from '../ui/InlineTextInput';
import { KanbanCard, type KanbanCardActions } from './KanbanCard';

export interface KanbanLineProps {
  readonly line: Line;
  readonly visibleCards: readonly Card[];
  readonly totalCardCount: number;
  readonly isFilterActive: boolean;
  readonly compactView: boolean;
  readonly todayIso: string;
  readonly tagMap: ReadonlyMap<string, Tag>;
  readonly cardActions: KanbanCardActions;
  readonly onCreateCardAtTop: (lineId: string, title: string) => void;
  readonly onOpenCard: (cardId: string) => void;
  readonly onRenameLine: (lineId: string, title: string) => void;
  readonly onArchiveLineCards: (lineId: string) => void;
  readonly onDeleteLine: (lineId: string) => void;
  readonly isFirstLine?: boolean;
  readonly firstTourCardId?: string | null;
}

export const KanbanLine = memo(function KanbanLine({
  line,
  visibleCards,
  totalCardCount,
  isFilterActive,
  compactView,
  todayIso,
  tagMap,
  cardActions,
  onCreateCardAtTop,
  onOpenCard,
  onRenameLine,
  onArchiveLineCards,
  onDeleteLine,
  isFirstLine = false,
  firstTourCardId = null,
}: KanbanLineProps) {
  const [isCreatingCard, setIsCreatingCard] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuListRef = useRef<HTMLDivElement | null>(null);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: `line:${line.id}`,
    data: {
      kind: 'line',
      lineId: line.id,
    },
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  useEffect(() => {
    if (!isMenuOpen) return;
    const firstItem = menuListRef.current?.querySelector<HTMLButtonElement>(
      'button:not(:disabled)',
    );
    firstItem?.focus();

    const handleOutside = (e: PointerEvent | MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
    };
  }, [isMenuOpen]);

  const handleMenuBlur = (e: ReactFocusEvent<HTMLDivElement>) => {
    if (
      e.relatedTarget !== null &&
      !e.currentTarget.contains(e.relatedTarget as Node)
    ) {
      setIsMenuOpen(false);
    }
  };

  const handleMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!isMenuOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setIsMenuOpen(false);
      menuTriggerRef.current?.focus();
      return;
    }

    const items = Array.from(
      menuListRef.current?.querySelectorAll<HTMLButtonElement>(
        'button:not(:disabled)',
      ) ?? [],
    );
    if (items.length === 0) return;
    const currentIdx = items.indexOf(
      document.activeElement as HTMLButtonElement,
    );

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = items[(currentIdx + 1) % items.length];
      next?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev =
        items[(currentIdx - 1 + items.length) % items.length];
      prev?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const cardSortableIds = visibleCards.map((c) => `card:${c.id}`);

  return (
    <>
      <section
        ref={setNodeRef}
        style={style}
        data-line-id={line.id}
        aria-label={`${line.title} 라인`}
        className={`flex max-h-full w-72 shrink-0 snap-start flex-col rounded-xl border border-slate-200 bg-slate-100/90 transition-opacity ${
          isDragging ? 'opacity-40' : 'opacity-100'
        }`}
      >
        {/* Line Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2.75">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              {...attributes}
              {...listeners}
              title="드래그하여 라인 순서 변경"
              aria-label={`${line.title} 라인 이동 핸들`}
              className="inline-flex min-h-6 min-w-6 cursor-grab touch-none items-center justify-center rounded text-slate-500 hover:bg-slate-200/70 hover:text-slate-700 active:cursor-grabbing"
            >
              <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {isEditingTitle ? (
              <InlineTextInput
                initialValue={line.title}
                restoreInitialWhenEmpty
                onSave={(nextTitle) => {
                  onRenameLine(line.id, nextTitle);
                  setIsEditingTitle(false);
                }}
                onCancel={() => setIsEditingTitle(false)}
              />
            ) : (
              <>
                <h2
                  onDoubleClick={() => setIsEditingTitle(true)}
                  className="truncate text-[13.5px] font-bold text-slate-900"
                >
                  {line.title}
                </h2>
                <span className="shrink-0 rounded-full bg-slate-200/90 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                  {isFilterActive
                    ? `${visibleCards.length} / ${totalCardCount}`
                    : totalCardCount}
                </span>
              </>
            )}
          </div>

          {/* Line Top-Right Actions: [...] Menu & [+] Add Card */}
          <div className="flex shrink-0 items-center gap-1">
            <div
              ref={menuContainerRef}
              onBlur={handleMenuBlur}
              onKeyDown={handleMenuKeyDown}
              className="relative"
            >
              <button
                ref={menuTriggerRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={isMenuOpen}
                onClick={() => setIsMenuOpen((prev) => !prev)}
                title="라인 메뉴"
                aria-label={`${line.title} 라인 메뉴`}
                className="flex h-6.5 w-6.5 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 shadow-2xs transition-colors hover:bg-slate-50"
              >
                <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {isMenuOpen ? (
                <div
                  ref={menuListRef}
                  role="menu"
                  aria-label={`${line.title} 라인 작업 메뉴`}
                  className="kb-popover-right absolute top-8 right-0 z-30 w-50 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMenuOpen(false);
                      setIsEditingTitle(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil
                      className="h-3.25 w-3.25 shrink-0 text-slate-500"
                      aria-hidden="true"
                    />
                    <span>라인 이름 수정</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={totalCardCount === 0}
                    onClick={() => {
                      setIsMenuOpen(false);
                      setConfirmArchiveOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Archive
                      className="h-3.25 w-3.25 shrink-0 text-indigo-500"
                      aria-hidden="true"
                    />
                    <span>이 라인의 카드 모두 보관 ({totalCardCount})</span>
                  </button>
                  <hr
                    aria-hidden="true"
                    className="my-1 border-0 border-t border-slate-100"
                  />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMenuOpen(false);
                      setConfirmDeleteOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.25 w-3.25 shrink-0" aria-hidden="true" />
                    <span>라인 삭제</span>
                  </button>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              data-tour={isFirstLine ? 'line-add-card' : undefined}
              data-line-add-btn={line.id}
              onMouseDown={(e) => {
                if (isCreatingCard) {
                  e.preventDefault();
                }
              }}
              onClick={() => setIsCreatingCard(true)}
              title="이 라인에 새 카드 추가"
              aria-label={`${line.title} 라인에 새 카드 추가`}
              className="flex h-6.5 w-6.5 items-center justify-center rounded-md border border-indigo-600 bg-indigo-600 text-white shadow-2xs transition-colors hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Cards List Body — `min-h-36` ensures even empty columns maintain a generous cross-line drop target */}
        <div className="flex min-h-36 flex-1 flex-col gap-2.25 overflow-y-auto px-2.5 pb-2.5">
          {isCreatingCard ? (
            <div className="kb-surface-enter flex flex-col gap-1.5 rounded-xl border-2 border-indigo-600 bg-white p-2.75 shadow-sm ring-3 ring-indigo-500/15">
              <InlineTextInput
                placeholder="새 카드 제목을 입력하세요..."
                onSave={(title) => {
                  onCreateCardAtTop(line.id, title);
                  setIsCreatingCard(false);
                }}
                onCancel={() => setIsCreatingCard(false)}
                className="text-[13px]"
              />
              <span className="text-[10.5px] font-semibold text-indigo-600">
                ↵ Enter / 포커스 해제 시 저장 · Esc / 빈 값 시 취소
              </span>
            </div>
          ) : null}

          <SortableContext
            items={cardSortableIds}
            strategy={verticalListSortingStrategy}
          >
            {visibleCards.map((card) => (
              <KanbanCard
                key={card.id}
                card={card}
                tagMap={tagMap}
                compactView={compactView}
                todayIso={todayIso}
                onClick={onOpenCard}
                actions={cardActions}
                dataTour={
                  card.id === firstTourCardId ? 'board-first-card' : undefined
                }
              />
            ))}
          </SortableContext>

          {isFilterActive && visibleCards.length === 0 && !isCreatingCard ? (
            <div className="rounded-lg border border-dashed border-slate-300/90 bg-white/65 px-3 py-5 text-center text-xs leading-relaxed text-slate-500">
              필터 조건에 일치하는 카드 없음
            </div>
          ) : !isFilterActive && visibleCards.length === 0 && !isCreatingCard ? (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-slate-200/90 bg-white/45 px-3 py-6 text-center text-[11.5px] font-medium text-slate-500">
              + 버튼 또는 드래그하여 카드를 추가하세요
            </div>
          ) : null}
        </div>
      </section>

      <ConfirmDialog
        open={confirmArchiveOpen}
        title="라인 카드 일괄 보관"
        description={
          isFilterActive && visibleCards.length < totalCardCount
            ? `"${line.title}" 라인의 전체 카드 ${totalCardCount}개(현재 필터로 숨겨진 카드 ${totalCardCount - visibleCards.length}개 포함)를 모두 보관함으로 이동하시겠습니까? 보관함에서 언제든 다시 복원할 수 있습니다.`
            : `"${line.title}" 라인의 카드 ${totalCardCount}개를 모두 보관함으로 이동하시겠습니까? 보관함에서 언제든 다시 복원할 수 있습니다.`
        }
        confirmLabel="모두 보관"
        variant="primary"
        onCancel={() => setConfirmArchiveOpen(false)}
        onConfirm={() => {
          onArchiveLineCards(line.id);
          setConfirmArchiveOpen(false);
          focusFallbackAfterRemoval([
            `[data-line-add-btn="${line.id}"]`,
            '[data-view-heading="true"]',
          ]);
        }}
      />

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="라인 삭제"
        description={
          totalCardCount > 0
            ? `"${line.title}" 라인을 삭제하시겠습니까? 라인 안에 포함된 카드 ${totalCardCount}개도 모두 함께 삭제됩니다.`
            : `"${line.title}" 라인을 삭제하시겠습니까?`
        }
        confirmLabel="라인 삭제"
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          onDeleteLine(line.id);
          setConfirmDeleteOpen(false);
          focusFallbackAfterRemoval([
            '[data-line-id] [data-line-add-btn]',
            '[data-view-heading="true"]',
          ]);
        }}
      />
    </>
  );
});
