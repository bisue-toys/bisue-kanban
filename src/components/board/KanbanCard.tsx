import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Calendar, CheckSquare } from 'lucide-react';
import { formatScheduleDisplay } from '../../domain/filterRules';
import type { Card, Tag } from '../../domain/types';
import { TagBadge } from '../ui/TagBadge';

export interface KanbanCardProps {
  readonly card: Card;
  readonly tagMap: ReadonlyMap<string, Tag>;
  readonly compactView: boolean;
  readonly onClick: (cardId: string) => void;
  readonly isOverlay?: boolean;
  readonly dataTour?: string;
}

export function KanbanCard({
  card,
  tagMap,
  compactView,
  onClick,
  isOverlay = false,
  dataTour,
}: KanbanCardProps) {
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
    disabled: isOverlay,
  });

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

  return (
    <div
      ref={isOverlay ? undefined : setNodeRef}
      style={style}
      data-tour={dataTour}
      {...(isOverlay ? {} : attributes)}
      {...(isOverlay ? {} : listeners)}
      onClick={() => {
        if (!isDragging) {
          onClick(card.id);
        }
      }}
      className={`group/card flex flex-col rounded-xl border bg-white text-left transition-[transform,box-shadow,border-color,padding] duration-180 ease-out select-none ${
        compactView ? 'gap-1.5 px-3 py-2.5' : 'gap-2 px-3.25 py-3'
      } ${
        isOverlay
          ? 'scale-[1.03] rotate-1 border-indigo-300 shadow-2xl ring-4 ring-indigo-500/15'
          : isDragging
            ? 'border-indigo-200 opacity-35 shadow-none'
            : 'border-slate-200/90 shadow-2xs motion-safe:hover:-translate-y-0.5 hover:border-indigo-200/90 hover:shadow-md'
      }`}
    >
      {resolvedTags.length > 0 ? (
        <div className="flex flex-wrap gap-1.25">
          {resolvedTags.map((tag) => (
            <TagBadge key={tag.id} tag={tag} />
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

                return (
                  <span
                    key={group.id}
                    title={`${group.title} (${completed} / ${total})`}
                    className={`group/cl relative inline-flex items-center gap-1 rounded-md border px-1.75 py-0.5 text-[11px] font-semibold ${
                      isAllDone
                        ? 'border-green-200 bg-green-50 text-green-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    <CheckSquare className="h-3 w-3 shrink-0" />
                    <span>
                      {completed} / {total}
                    </span>
                    <span className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1 text-[10.5px] font-semibold whitespace-nowrap text-slate-50 opacity-0 shadow-md transition-[opacity,transform] duration-150 motion-safe:translate-y-1 motion-safe:group-hover/cl:translate-y-0 group-hover/cl:visible group-hover/cl:opacity-100">
                      {group.title} ({completed} / {total})
                    </span>
                  </span>
                );
              })}
            </div>
          ) : null}

          {card.targetSchedule ? (
            <div className="inline-flex items-center gap-1.25 text-[11.5px] font-medium text-slate-500">
              <Calendar className="h-3.25 w-3.25 shrink-0 text-slate-400" />
              <span>{formatScheduleDisplay(card.targetSchedule)}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
