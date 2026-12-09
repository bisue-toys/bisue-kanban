import { useId, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Calendar,
  CheckSquare,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatScheduleDisplay,
  stripMarkdownToPlainText,
} from '../../domain/filterRules';
import type { Board, Card, Line, Tag } from '../../domain/types';
import { focusFallbackAfterRemoval } from '../../infrastructure/focusUtils';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ModalDialog } from '../ui/ModalDialog';
import { TagBadge } from '../ui/TagBadge';

export interface ArchiveModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly board: Board;
  readonly archivedCards: readonly Card[];
  readonly boardLines: readonly Line[];
  readonly tagMap: ReadonlyMap<string, Tag>;
  readonly onRestoreCard: (cardId: string) => void;
  readonly onDeleteCardPermanently: (cardId: string) => void;
  readonly onClearArchive: () => void;
}

function formatArchivedTimestamp(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
}

export function ArchiveModal({
  open,
  onClose,
  board,
  archivedCards,
  boardLines,
  tagMap,
  onRestoreCard,
  onDeleteCardPermanently,
  onClearArchive,
}: ArchiveModalProps) {
  const headingId = useId();
  const [searchQuery, setSearchQuery] = useState('');
  const [cardToDelete, setCardToDelete] = useState<Card | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const lineById = useMemo(() => {
    const map = new Map<string, Line>();
    for (const line of boardLines) {
      map.set(line.id, line);
    }
    return map;
  }, [boardLines]);

  const sortedAndFiltered = useMemo(() => {
    const sorted = [...archivedCards].sort((a, b) =>
      (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''),
    );
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sorted;

    return sorted.filter((card) => {
      if (card.title.toLowerCase().includes(q)) return true;
      const plain = stripMarkdownToPlainText(card.contentMarkdown).toLowerCase();
      return plain.includes(q);
    });
  }, [archivedCards, searchQuery]);

  return (
    <ModalDialog
      open={open}
      onClose={() => {
        setSearchQuery('');
        onClose();
      }}
      ariaLabelledBy={headingId}
      maxWidthClassName="max-w-2xl"
      closeOnBackdropClick={cardToDelete === null && !confirmClearAll}
    >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Archive className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id={headingId}
                  className="text-[15px] font-bold tracking-tight text-slate-900"
                >
                  완료 · 보관된 카드
                </h2>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                  {archivedCards.length}개
                </span>
              </div>
              <p className="text-[11.5px] text-slate-500">
                {board.name} 보드에서 보관함으로 옮긴 카드를 조회하거나 다시 보드로 복원합니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {archivedCards.length > 0 ? (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1.25 rounded-lg border border-red-200 bg-white px-2.75 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>보관함 비우기</span>
              </button>
            ) : null}

            <form method="dialog">
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                <X className="h-3.5 w-3.5" />
                <span>닫기</span>
              </button>
            </form>
          </div>
        </div>

        {/* Search Bar */}
        {archivedCards.length > 0 ? (
          <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-2.5">
            <div className="flex h-8.5 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 focus-within:border-indigo-400">
              <Search className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="보관된 카드 제목 또는 내용 검색..."
                aria-label="보관된 카드 검색"
                className="min-w-0 flex-1 bg-transparent text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="검색어 지우기"
                  className="-mr-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Body */}
        <div className="flex max-h-[65vh] min-h-64 flex-col gap-2.5 overflow-y-auto bg-slate-50/90 p-5">
          {archivedCards.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                <Archive className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-slate-700">
                보관된 카드가 없습니다
              </p>
              <p className="max-w-sm text-xs leading-relaxed text-slate-500">
                완료된 카드를 우클릭(또는 카드 우상단 ⋯ 메뉴)하거나 라인 메뉴의
                &lsquo;이 라인의 카드 모두 보관&rsquo;을 눌러 보드를 깔끔하게 정돈해 보세요.
              </p>
            </div>
          ) : sortedAndFiltered.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center text-xs text-slate-500">
              검색어와 일치하는 보관된 카드가 없습니다.
            </div>
          ) : (
            sortedAndFiltered.map((card) => {
              const liveLine = lineById.get(card.lineId);
              const originLineLabel = liveLine
                ? liveLine.title
                : card.archivedFromLineTitle
                  ? `${card.archivedFromLineTitle} (삭제됨 → 첫 라인으로 복원)`
                  : '첫 라인으로 복원';

              const resolvedTags = card.tagIds
                .map((tid) => tagMap.get(tid))
                .filter((t): t is Tag => t !== undefined);

              const totalItems = card.checklistGroups.reduce(
                (acc, g) => acc + g.items.length,
                0,
              );
              const completedItems = card.checklistGroups.reduce(
                (acc, g) => acc + g.items.filter((i) => i.completed).length,
                0,
              );
              const archivedTime = formatArchivedTimestamp(card.archivedAt);

              return (
                <div
                  key={card.id}
                  className="kb-surface-enter flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs transition-colors hover:border-indigo-200"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    {resolvedTags.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {resolvedTags.map((tag) => (
                          <TagBadge key={tag.id} tag={tag} />
                        ))}
                      </div>
                    ) : null}

                    <div className="text-[13.5px] leading-snug font-bold text-slate-900">
                      {card.title}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                        원래 라인: {originLineLabel}
                      </span>

                      {card.checklistGroups.length > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.75 py-0.5 font-semibold text-slate-600">
                          <CheckSquare className="h-3 w-3" />
                          <span>
                            {completedItems} / {totalItems}
                          </span>
                        </span>
                      ) : null}

                      {card.targetSchedule ? (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-slate-400" />
                          <span>
                            {formatScheduleDisplay(card.targetSchedule)}
                          </span>
                        </span>
                      ) : null}

                      {archivedTime ? (
                        <span className="text-slate-500">
                          · {archivedTime} 보관됨
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      data-archive-restore-btn="true"
                      onClick={() => {
                        onRestoreCard(card.id);
                        focusFallbackAfterRemoval([
                          '[data-archive-restore-btn="true"]',
                          'input[aria-label="보관된 카드 검색"]',
                          'button[type="submit"]',
                        ]);
                      }}
                      className="inline-flex items-center gap-1.25 rounded-lg border border-indigo-200 bg-indigo-50 px-2.75 py-1.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" />
                      <span>보드로 복원</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCardToDelete(card)}
                      title="영구 삭제"
                      aria-label={`${card.title} 영구 삭제`}
                      className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <ConfirmDialog
          open={cardToDelete !== null}
          title="보관된 카드 영구 삭제"
          description={
            cardToDelete
              ? `"${cardToDelete.title}" 카드를 보관함에서 영구 삭제하시겠습니까? 삭제 후에는 복구할 수 없습니다.`
              : ''
          }
          confirmLabel="영구 삭제"
          onCancel={() => setCardToDelete(null)}
          onConfirm={() => {
            if (cardToDelete) {
              onDeleteCardPermanently(cardToDelete.id);
            }
            setCardToDelete(null);
            focusFallbackAfterRemoval([
              '[data-archive-restore-btn="true"]',
              'input[aria-label="보관된 카드 검색"]',
              'button[type="submit"]',
            ]);
          }}
        />

        <ConfirmDialog
          open={confirmClearAll}
          title="보관함 전체 비우기"
          description={`"${board.name}" 보드의 보관함에 있는 카드 ${archivedCards.length}개를 모두 영구 삭제하시겠습니까? 삭제 후에는 복구할 수 없습니다.`}
          confirmLabel="모두 영구 삭제"
          onCancel={() => setConfirmClearAll(false)}
          onConfirm={() => {
            onClearArchive();
            setConfirmClearAll(false);
          }}
        />
      </ModalDialog>
  );
}
