import {
  Fragment,
  memo,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AlertCircle, Calendar, CheckSquare } from 'lucide-react';
import {
  formatScheduleDisplay,
  getScheduleBounds,
} from '../../domain/filterRules';
import type { Card, Line, Tag } from '../../domain/types';
import { InlineTextInput } from '../ui/InlineTextInput';
import { TagBadge } from '../ui/TagBadge';
import {
  CardContextMenu,
  type CardContextMenuHandle,
} from './CardContextMenu';

export interface KanbanCardActions {
  readonly availableTags: readonly Tag[];
  readonly boardLines: readonly Line[];
  readonly onRenameCard: (cardId: string, title: string) => void;
  readonly onDuplicateCard: (cardId: string) => void;
  readonly onToggleCardTag: (cardId: string, tagId: string) => void;
  readonly onOpenTagManagement: () => void;
  readonly onMoveCardToLine: (cardId: string, targetLineId: string) => void;
  readonly onArchiveCard: (cardId: string) => void;
  readonly onRequestDeleteCard: (card: Card) => void;
}

export interface KanbanCardProps {
  readonly card: Card;
  readonly tagMap: ReadonlyMap<string, Tag>;
  readonly compactView: boolean;
  readonly onClick: (cardId: string) => void;
  readonly todayIso?: string;
  readonly actions?: KanbanCardActions;
  readonly isOverlay?: boolean;
  readonly dataTour?: string;
}

interface FloatingBadgeTooltip {
  readonly text: string;
  readonly left: number;
  readonly top: number;
}

export const KanbanCard = memo(function KanbanCard({
  card,
  tagMap,
  compactView,
  onClick,
  todayIso,
  actions,
  isOverlay = false,
  dataTour,
}: KanbanCardProps) {
  const [isRenamingInline, setIsRenamingInline] = useState(false);
  const [badgeTooltip, setBadgeTooltip] =
    useState<FloatingBadgeTooltip | null>(null);
  const contextMenuRef = useRef<CardContextMenuHandle | null>(null);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: `card:${card.id}`,
    data: {
      kind: 'card',
      cardId: card.id,
      lineId: card.lineId,
    },
    disabled: isOverlay || isRenamingInline,
  });

  useEffect(() => {
    if (isDragging && badgeTooltip) {
      setBadgeTooltip(null);
    }
  }, [isDragging, badgeTooltip]);

  useEffect(() => {
    if (!badgeTooltip || typeof window === 'undefined') return;
    const dismissTooltip = () => setBadgeTooltip(null);
    window.addEventListener('scroll', dismissTooltip, true);
    window.addEventListener('pointerdown', dismissTooltip, true);
    return () => {
      window.removeEventListener('scroll', dismissTooltip, true);
      window.removeEventListener('pointerdown', dismissTooltip, true);
    };
  }, [badgeTooltip]);

  const style = isOverlay
    ? undefined
    : {
        transform: CSS.Transform.toString(transform),
        transition,
      };

  const resolvedTags = card.tagIds
    .map((tid) => tagMap.get(tid))
    .filter((t): t is Tag => t !== undefined);

  const hasChecklist = card.checklistGroups.length > 0;
  const hasSchedule = card.targetSchedule !== null;
  const showMetaSection = !compactView && (hasChecklist || hasSchedule);

  const scheduleEndIso = card.targetSchedule
    ? getScheduleBounds(card.targetSchedule).end
    : null;
  const isScheduleOverdue =
    Boolean(todayIso) && scheduleEndIso !== null && scheduleEndIso < todayIso!;
  const isScheduleDueToday =
    Boolean(todayIso) &&
    !isScheduleOverdue &&
    scheduleEndIso !== null &&
    scheduleEndIso === todayIso!;

  const showFloatingChecklistTooltip = (
    el: HTMLElement,
    label: string,
  ): void => {
    if (typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const estimatedWidth = Math.min(240, label.length * 8 + 24);
    const clampedLeft = Math.max(
      8,
      Math.min(
        window.innerWidth - estimatedWidth - 8,
        Math.round(rect.left),
      ),
    );
    const top = Math.max(8, Math.round(rect.top - 30));
    setBadgeTooltip({ text: label, left: clampedLeft, top });
  };

  const handleCardContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (isDragging) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (isOverlay || isRenamingInline || !actions) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.clientX === 0 && e.clientY === 0) {
      contextMenuRef.current?.openAtTrigger(true);
    } else {
      contextMenuRef.current?.openAtPoint(e.clientX, e.clientY, true);
    }
  };

  const formattedSchedule = card.targetSchedule
    ? formatScheduleDisplay(card.targetSchedule)
    : null;

  return (
    <div
      ref={isOverlay ? undefined : setNodeRef}
      style={style}
      data-tour={dataTour}
      data-card-id={card.id}
      onContextMenu={handleCardContextMenu}
      className={`group/card relative rounded-xl border bg-white text-left transition-[transform,box-shadow,border-color] duration-180 ease-out select-none ${
        isOverlay
          ? 'scale-[1.03] rotate-1 border-indigo-300 shadow-2xl ring-4 ring-indigo-500/15'
          : isDragging
            ? 'border-indigo-200 opacity-35 shadow-none'
            : 'border-slate-200/90 shadow-2xs motion-safe:hover:-translate-y-0.5 hover:border-indigo-200/90 hover:shadow-md'
      }`}
    >
      {isRenamingInline && actions ? (
        <div
          className={compactView ? 'px-3 py-2.5' : 'px-3.25 py-3'}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <InlineTextInput
            initialValue={card.title}
            restoreInitialWhenEmpty
            onSave={(nextTitle) => {
              actions.onRenameCard(card.id, nextTitle);
              setIsRenamingInline(false);
            }}
            onCancel={() => setIsRenamingInline(false)}
            className="text-[13px]"
          />
        </div>
      ) : (
        <>
          {/* Primary Draggable & Clickable Card Body — accessible name derives from full card content (tags + title + checklist + schedule) */}
          <div
            {...(isOverlay ? {} : attributes)}
            {...(isOverlay ? {} : listeners)}
            data-card-body="true"
            {...({
              'aria-description': 'Enter 키로 카드 상세 열기, Space 키로 위치 이동',
            } as Record<string, string>)}
            onKeyDown={(e) => {
              if (!isOverlay && !isDragging && e.key === 'Enter') {
                e.preventDefault();
                onClick(card.id);
                return;
              }
              if (!isOverlay) {
                listeners?.onKeyDown?.(e);
              }
            }}
            onClick={() => {
              if (!isDragging) {
                onClick(card.id);
              }
            }}
            className={`group/cardbody flex flex-col rounded-xl outline-offset-[-2px] ${
              compactView ? 'gap-1.5 px-3 py-2.5' : 'gap-2 px-3.25 py-3'
            } ${actions && !isOverlay ? 'pr-9' : ''}`}
          >
            {resolvedTags.length > 0 ? (
              <div className="flex flex-wrap gap-1.25">
                <span className="sr-only">태그: </span>
                {resolvedTags.map((tag, idx) => (
                  <Fragment key={tag.id}>
                    <TagBadge tag={tag} />
                    {idx < resolvedTags.length - 1 ? (
                      <span className="sr-only">, </span>
                    ) : (
                      <span className="sr-only">. </span>
                    )}
                  </Fragment>
                ))}
              </div>
            ) : null}

            <div
              className={`leading-snug font-semibold tracking-tight text-slate-900 ${
                compactView ? 'text-[13px]' : 'text-[13.5px]'
              }`}
            >
              {card.title}
            </div>

            {showMetaSection ? (
              <div className="flex flex-col gap-1.5 border-t border-slate-100 pt-2">
                {hasChecklist ? (
                  <div className="flex flex-wrap items-center gap-1.25">
                    {card.checklistGroups.map((group) => {
                      const total = group.items.length;
                      const completed = group.items.filter(
                        (item) => item.completed,
                      ).length;
                      const isAllDone = total > 0 && completed === total;
                      const tooltipLabel = `${group.title} (${completed} / ${total})`;

                      return (
                        <span
                          key={group.id}
                          onPointerEnter={(e) =>
                            showFloatingChecklistTooltip(
                              e.currentTarget,
                              tooltipLabel,
                            )
                          }
                          onPointerLeave={() => setBadgeTooltip(null)}
                          onPointerCancel={() => setBadgeTooltip(null)}
                          className={`inline-flex items-center gap-1 rounded-md border px-1.75 py-0.5 text-[11px] font-semibold ${
                            isAllDone
                              ? 'border-green-200 bg-green-50 text-green-700'
                              : 'border-slate-200 bg-slate-50 text-slate-600'
                          }`}
                        >
                          <CheckSquare
                            className="h-3 w-3 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="sr-only">
                            , 체크리스트 {group.title} {completed} / {total}
                          </span>
                          <span
                            aria-hidden="true"
                            className="hidden max-w-28 truncate group-focus-visible/cardbody:inline"
                          >
                            {group.title} ·{' '}
                          </span>
                          <span aria-hidden="true">
                            {completed} / {total}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                ) : null}

                {formattedSchedule ? (
                  <div
                    className={`inline-flex items-center gap-1.25 text-[11.5px] ${
                      isScheduleOverdue
                        ? 'font-semibold text-red-600'
                        : isScheduleDueToday
                          ? 'font-semibold text-amber-700'
                          : 'font-medium text-slate-500'
                    }`}
                  >
                    {isScheduleOverdue ? (
                      <AlertCircle
                        className="h-3.25 w-3.25 shrink-0 text-red-500"
                        aria-hidden="true"
                      />
                    ) : (
                      <Calendar
                        className={`h-3.25 w-3.25 shrink-0 ${
                          isScheduleDueToday
                            ? 'text-amber-600'
                            : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span className="sr-only">
                      , 목표 일정{' '}
                      {isScheduleOverdue
                        ? '기한 지남 '
                        : isScheduleDueToday
                          ? '오늘 마감 '
                          : ''}
                      {formattedSchedule}
                    </span>
                    <span aria-hidden="true">{formattedSchedule}</span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Sibling Top-Right Context Menu Trigger (>=24x24px, always visible for touch/voice/keyboard discoverability) */}
          {actions && !isOverlay ? (
            <div className="absolute top-2 right-2 z-10">
              <CardContextMenu
                ref={contextMenuRef}
                card={card}
                availableTags={actions.availableTags}
                boardLines={actions.boardLines}
                onOpenDetail={onClick}
                onStartInlineRename={() => setIsRenamingInline(true)}
                onDuplicateCard={actions.onDuplicateCard}
                onToggleCardTag={actions.onToggleCardTag}
                onOpenTagManagement={actions.onOpenTagManagement}
                onMoveCardToLine={actions.onMoveCardToLine}
                onArchiveCard={actions.onArchiveCard}
                onRequestDeleteCard={actions.onRequestDeleteCard}
              />
            </div>
          ) : null}
        </>
      )}

      {badgeTooltip && typeof document !== 'undefined'
        ? createPortal(
            <div
              aria-hidden="true"
              style={{
                left: `${badgeTooltip.left}px`,
                top: `${badgeTooltip.top}px`,
              }}
              className="pointer-events-none fixed z-[90] max-w-60 truncate rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-semibold text-slate-50 shadow-md"
            >
              {badgeTooltip.text}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
});
