import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
} from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  Copy,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  getTodayLocalIso,
  isValidIsoDate,
  normalizeTargetSchedule,
} from '../../domain/filterRules';
import { sortByOrder } from '../../domain/orderRules';
import { getAvailableTagsForBoard } from '../../domain/tagRules';
import type { Board, Card, Line, Tag, TargetSchedule } from '../../domain/types';
import { focusFallbackAfterRemoval } from '../../infrastructure/focusUtils';
import { useKanban } from '../../state/useKanban';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ModalDialog } from '../ui/ModalDialog';
import { TagBadge } from '../ui/TagBadge';
import { ChecklistGroupList } from './ChecklistGroupList';

function isCompleteFourDigitYearIsoDate(iso: string): boolean {
  if (!isValidIsoDate(iso)) return false;
  const year = Number(iso.slice(0, 4));
  return Number.isFinite(year) && year >= 1900;
}

const LazyWysiwygMarkdownEditor = lazy(() =>
  import('./WysiwygMarkdownEditor').then((m) => ({
    default: m.WysiwygMarkdownEditor,
  })),
);

export function CardDetailModal() {
  const {
    data,
    activeCardId,
    storageStatus,
    dispatch,
    openCardModal,
    closeCardModal,
    openTagManagement,
    duplicateCard,
    exportBackupJson,
  } = useKanban();

  const headingId = useId();

  const card: Card | null = useMemo(
    () =>
      activeCardId
        ? data.cards.find((c) => c.id === activeCardId) ?? null
        : null,
    [data.cards, activeCardId],
  );

  const board = useMemo(
    () =>
      card ? data.boards.find((b) => b.id === card.boardId) ?? null : null,
    [data.boards, card],
  );

  const boardLines = useMemo(
    () =>
      card
        ? sortByOrder(data.lines.filter((l) => l.boardId === card.boardId))
        : [],
    [data.lines, card],
  );

  const availableTags = useMemo(
    () =>
      board
        ? getAvailableTagsForBoard(data.tags, board.workspaceId, board.id)
        : [],
    [data.tags, board],
  );

  const [titleDraft, setTitleDraft] = useState('');
  const [singleDateDraft, setSingleDateDraft] = useState('');
  const [rangeStartDraft, setRangeStartDraft] = useState('');
  const [rangeEndDraft, setRangeEndDraft] = useState('');
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [, setClosedCleanupTick] = useState(0);

  const tagDropdownRef = useRef<HTMLDivElement | null>(null);
  const tagTriggerRef = useRef<HTMLButtonElement | null>(null);
  const isTitleFocusedRef = useRef(false);
  const isScheduleFocusedRef = useRef(false);
  const titleDebounceTimerRef = useRef<number | null>(null);
  const pendingTitleCommitRef = useRef<(() => void) | null>(null);
  const lastCardIdRef = useRef<string | undefined>(undefined);

  const flushPendingTitleUpdate = useCallback(() => {
    if (titleDebounceTimerRef.current !== null) {
      window.clearTimeout(titleDebounceTimerRef.current);
      titleDebounceTimerRef.current = null;
    }
    if (pendingTitleCommitRef.current) {
      const commitFn = pendingTitleCommitRef.current;
      pendingTitleCommitRef.current = null;
      commitFn();
    }
  }, []);

  useEffect(() => {
    return () => {
      flushPendingTitleUpdate();
    };
  }, [flushPendingTitleUpdate]);
  const lastSnapshotRef = useRef<{
    readonly card: Card;
    readonly board: Board;
    readonly boardLines: readonly Line[];
    readonly availableTags: readonly Tag[];
  } | null>(null);

  if (card && board) {
    lastSnapshotRef.current = {
      card,
      board,
      boardLines,
      availableTags,
    };
  }

  const cardId = card?.id;
  const cardTitle = card?.title;
  const cardSchedule = card?.targetSchedule ?? null;

  useEffect(() => {
    const switchedCard = lastCardIdRef.current !== cardId;
    if (switchedCard) {
      flushPendingTitleUpdate();
      lastCardIdRef.current = cardId;
      isTitleFocusedRef.current = false;
      isScheduleFocusedRef.current = false;
      setTagDropdownOpen(false);
      setConfirmDeleteOpen(false);
    }
    if (
      cardTitle !== undefined &&
      (switchedCard ||
        (!isTitleFocusedRef.current && pendingTitleCommitRef.current === null))
    ) {
      setTitleDraft(cardTitle);
    }
    if (switchedCard || !isScheduleFocusedRef.current) {
      if (cardSchedule?.mode === 'single') {
        setSingleDateDraft(cardSchedule.date);
        setRangeStartDraft(cardSchedule.date);
        setRangeEndDraft(cardSchedule.date);
      } else if (cardSchedule?.mode === 'range') {
        setSingleDateDraft(cardSchedule.startDate);
        setRangeStartDraft(cardSchedule.startDate);
        setRangeEndDraft(cardSchedule.endDate);
      } else {
        setSingleDateDraft('');
        setRangeStartDraft('');
        setRangeEndDraft('');
      }
    }
  }, [cardId, cardTitle, cardSchedule, flushPendingTitleUpdate]);

  useEffect(() => {
    if (!tagDropdownOpen) return;
    const handleOutside = (e: PointerEvent | MouseEvent) => {
      if (
        tagDropdownRef.current &&
        !tagDropdownRef.current.contains(e.target as Node)
      ) {
        setTagDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [tagDropdownOpen]);

  const isOpen = Boolean(card && board);
  const activeSnapshot =
    card && board
      ? { card, board, boardLines, availableTags }
      : lastSnapshotRef.current;

  if (!activeSnapshot) {
    return null;
  }

  const displayCard = activeSnapshot.card;
  const displayLines = activeSnapshot.boardLines;
  const displayTags = activeSnapshot.availableTags;

  const attachedTagSet = new Set(displayCard.tagIds);
  const attachedTags = displayTags.filter((t) => attachedTagSet.has(t.id));
  const unattachedTags = displayTags.filter((t) => !attachedTagSet.has(t.id));

  const scheduleMode: 'single' | 'range' =
    displayCard.targetSchedule?.mode === 'range' ? 'range' : 'single';

  const handleSwitchScheduleMode = (nextMode: 'single' | 'range') => {
    const today = getTodayLocalIso();
    if (nextMode === 'single') {
      const nextDate =
        displayCard.targetSchedule?.mode === 'range'
          ? displayCard.targetSchedule.startDate
          : displayCard.targetSchedule?.date ?? today;
      dispatch({
        type: 'UPDATE_CARD',
        cardId: displayCard.id,
        patch: {
          targetSchedule: { mode: 'single', date: nextDate },
        },
      });
    } else {
      const start =
        displayCard.targetSchedule?.mode === 'single'
          ? displayCard.targetSchedule.date
          : displayCard.targetSchedule?.startDate ?? today;
      const end =
        displayCard.targetSchedule?.mode === 'single'
          ? displayCard.targetSchedule.date
          : displayCard.targetSchedule?.endDate ?? start;
      dispatch({
        type: 'UPDATE_CARD',
        cardId: displayCard.id,
        patch: {
          targetSchedule: normalizeTargetSchedule({
            mode: 'range',
            startDate: start,
            endDate: end,
          }),
        },
      });
    }
  };

  const updateSchedule = (nextSchedule: TargetSchedule | null) => {
    dispatch({
      type: 'UPDATE_CARD',
      cardId: displayCard.id,
      patch: { targetSchedule: nextSchedule },
    });
  };

  const attachTag = (tag: Tag) => {
    dispatch({
      type: 'UPDATE_CARD',
      cardId: displayCard.id,
      patch: { tagIds: [...displayCard.tagIds, tag.id] },
    });
  };

  const detachTag = (tagId: string) => {
    dispatch({
      type: 'UPDATE_CARD',
      cardId: displayCard.id,
      patch: { tagIds: displayCard.tagIds.filter((id) => id !== tagId) },
    });
  };

  const scheduleDebouncedTitleCommit = (targetCardId: string, rawVal: string) => {
    const trimmed = rawVal.trim();
    if (!trimmed) {
      if (titleDebounceTimerRef.current !== null) {
        window.clearTimeout(titleDebounceTimerRef.current);
        titleDebounceTimerRef.current = null;
      }
      pendingTitleCommitRef.current = null;
      return;
    }

    const commitNow = () => {
      dispatch({
        type: 'UPDATE_CARD',
        cardId: targetCardId,
        patch: { title: trimmed },
      });
    };

    pendingTitleCommitRef.current = commitNow;
    if (titleDebounceTimerRef.current !== null) {
      window.clearTimeout(titleDebounceTimerRef.current);
    }
    titleDebounceTimerRef.current = window.setTimeout(() => {
      titleDebounceTimerRef.current = null;
      pendingTitleCommitRef.current = null;
      commitNow();
    }, 160);
  };

  return (
    <ModalDialog
      open={isOpen}
      onClose={() => {
        flushPendingTitleUpdate();
        if (isOpen) {
          closeCardModal();
        }
      }}
      onAfterClose={() => {
        // Release cached card snapshot once the closing transition completes so ProseMirror unmounts cleanly
        lastSnapshotRef.current = null;
        setClosedCleanupTick((n) => n + 1);
      }}
      ariaLabelledBy={headingId}
      maxWidthClassName="max-w-[1120px]"
      closeOnBackdropClick={!confirmDeleteOpen}
    >
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <select
              aria-label="소속 라인 변경"
              value={displayCard.lineId}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_CARD',
                  cardId: displayCard.id,
                  patch: { lineId: e.target.value },
                })
              }
              className="shrink-0 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.25 text-xs font-bold text-indigo-700 focus:border-indigo-500 focus:outline-none"
            >
              {displayLines.map((line) => (
                <option key={line.id} value={line.id}>
                  {line.title}
                </option>
              ))}
            </select>

            <h1 id={headingId} className="sr-only">
              {displayCard.title} 카드 상세 편집
            </h1>
            <input
              type="text"
              aria-label="카드 제목"
              value={titleDraft}
              onFocus={() => {
                isTitleFocusedRef.current = true;
              }}
              onChange={(e) => {
                const val = e.target.value;
                setTitleDraft(val);
                if (
                  !(
                    e.nativeEvent as InputEvent & { isComposing?: boolean }
                  ).isComposing
                ) {
                  scheduleDebouncedTitleCommit(displayCard.id, val);
                }
              }}
              onCompositionEnd={(e) => {
                scheduleDebouncedTitleCommit(
                  displayCard.id,
                  e.currentTarget.value,
                );
              }}
              onBlur={() => {
                isTitleFocusedRef.current = false;
                flushPendingTitleUpdate();
                if (!titleDraft.trim()) {
                  setTitleDraft(displayCard.title);
                } else {
                  const trimmed = titleDraft.trim();
                  setTitleDraft(trimmed);
                  if (trimmed !== displayCard.title) {
                    dispatch({
                      type: 'UPDATE_CARD',
                      cardId: displayCard.id,
                      patch: { title: trimmed },
                    });
                  }
                }
              }}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.75 text-base font-bold tracking-tight text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {storageStatus === 'error' ? (
              <button
                type="button"
                onClick={exportBackupJson}
                title="브라우저 로컬 저장소 쓰기 실패 — 클릭하여 JSON 백업 파일 다운로드"
                className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-2.5 py-1 text-[11.5px] font-semibold text-red-700 hover:bg-red-100"
              >
                <AlertTriangle className="h-3.25 w-3.25" aria-hidden="true" />
                <span>저장소 오류 · JSON 백업</span>
              </button>
            ) : storageStatus === 'saving' ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11.5px] font-semibold text-slate-600">
                <RefreshCw
                  className="h-3 w-3 animate-spin text-indigo-600"
                  aria-hidden="true"
                />
                <span>저장 중...</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2.5 py-1 text-[11.5px] font-semibold text-green-700">
                <Check className="h-3.25 w-3.25" aria-hidden="true" />
                <span>자동 저장됨</span>
              </span>
            )}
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

        {/* 2-Column Body: Spacious WYSIWYG Editor Left + Properties & Checklists Right */}
        <div className="grid min-h-0 flex-1 max-h-[calc(90dvh-4.25rem)] grid-cols-1 overflow-y-auto lg:h-[min(780px,calc(90dvh-4.25rem))] lg:min-h-[min(560px,calc(90dvh-4.25rem))] lg:grid-cols-[1.45fr_1fr] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
          {/* Left Main Column: Large WYSIWYG Markdown Editor */}
          <div
            data-tour="card-modal-editor"
            className="flex min-h-0 flex-col border-b border-slate-200 bg-white p-5 lg:overflow-hidden lg:border-r lg:border-b-0 lg:px-6"
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600">
                카드 내용
              </span>
              <span className="text-[11px] font-semibold text-indigo-600">
                위지윅(WYSIWYG) 마크다운 에디터
              </span>
            </div>

            <Suspense
              fallback={
                <div className="flex min-h-80 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  마크다운 에디터를 불러오는 중...
                </div>
              }
            >
              <LazyWysiwygMarkdownEditor
                cardId={displayCard.id}
                markdown={displayCard.contentMarkdown}
                onChangeMarkdown={(nextMarkdown) =>
                  dispatch({
                    type: 'UPDATE_CARD',
                    cardId: displayCard.id,
                    patch: { contentMarkdown: nextMarkdown },
                  })
                }
              />
            </Suspense>
          </div>

          {/* Right Column: Tags, Target Schedule, Grouped Checklists, Separated Bottom Delete */}
          <div className="flex min-h-0 flex-col gap-3.5 bg-slate-50/90 p-5 lg:overflow-y-auto">
            {/* 1. Tags Section */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.25 shadow-2xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">
                  태그{' '}
                  <span className="text-[10.5px] font-medium text-slate-500">
                    (범위 구분 없이 통합 선택)
                  </span>
                </span>
                <button
                  type="button"
                  onClick={openTagManagement}
                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  태그 관리 열기 →
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {attachedTags.map((tag) => (
                  <TagBadge
                    key={tag.id}
                    tag={tag}
                    onRemove={() => detachTag(tag.id)}
                  />
                ))}

                <div
                  ref={tagDropdownRef}
                  className="relative"
                  onBlur={(e: ReactFocusEvent<HTMLDivElement>) => {
                    if (
                      tagDropdownOpen &&
                      e.relatedTarget !== null &&
                      !e.currentTarget.contains(e.relatedTarget as Node)
                    ) {
                      setTagDropdownOpen(false);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (tagDropdownOpen && e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setTagDropdownOpen(false);
                      tagTriggerRef.current?.focus();
                    }
                  }}
                >
                  <button
                    ref={tagTriggerRef}
                    type="button"
                    aria-expanded={tagDropdownOpen}
                    onClick={() => setTagDropdownOpen((prev) => !prev)}
                    className="inline-flex min-h-6 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.75 text-[11px] font-semibold text-slate-700 shadow-2xs hover:bg-slate-50"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>태그 선택</span>
                    <ChevronDown
                      className="h-3 w-3 opacity-70"
                      aria-hidden="true"
                    />
                  </button>

                  {tagDropdownOpen ? (
                    <div className="kb-popover-left absolute top-7 right-0 z-30 w-56 max-w-[calc(100vw-3rem)] rounded-xl border border-slate-200 bg-white p-2 shadow-xl sm:right-auto sm:left-0">
                      {unattachedTags.length === 0 ? (
                        <p className="px-2 py-2.5 text-center text-[11.5px] text-slate-500">
                          선택 가능한 태그가 더 없습니다.
                        </p>
                      ) : (
                        <div className="flex max-h-44 flex-col gap-1 overflow-y-auto">
                          {unattachedTags.map((tag) => (
                            <button
                              key={tag.id}
                              type="button"
                              data-unattached-tag-btn="true"
                              onClick={() => {
                                const willClose = unattachedTags.length <= 1;
                                attachTag(tag);
                                if (willClose) {
                                  setTagDropdownOpen(false);
                                  window.requestAnimationFrame(() => {
                                    tagTriggerRef.current?.focus();
                                  });
                                } else {
                                  window.requestAnimationFrame(() => {
                                    const nextBtn =
                                      tagDropdownRef.current?.querySelector<HTMLButtonElement>(
                                        '[data-unattached-tag-btn="true"]',
                                      );
                                    (nextBtn ?? tagTriggerRef.current)?.focus();
                                  });
                                }
                              }}
                              className="flex items-center justify-between rounded-lg px-2 py-1.25 text-left hover:bg-slate-50"
                            >
                              <TagBadge tag={tag} showDot />
                              <span className="text-[10.5px] text-slate-500">
                                추가
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="mt-1.5 border-t border-slate-100 pt-1.5 text-center">
                        <button
                          type="button"
                          onClick={openTagManagement}
                          className="text-[11px] font-semibold text-indigo-600 hover:underline"
                        >
                          새 태그는 태그 관리 화면에서 추가 →
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {/* 2. Target Schedule Section */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.25 shadow-2xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">
                  목표 일정
                </span>
                {displayCard.targetSchedule ? (
                  <button
                    type="button"
                    onClick={() => updateSchedule(null)}
                    className="text-[11px] font-medium text-slate-500 hover:text-red-600"
                  >
                    일정 초기화
                  </button>
                ) : null}
              </div>

              <div className="mb-2 flex gap-1 rounded-lg bg-slate-100 p-0.75">
                <button
                  type="button"
                  aria-pressed={
                    displayCard.targetSchedule !== null &&
                    scheduleMode === 'single'
                  }
                  onClick={() => handleSwitchScheduleMode('single')}
                  className={`flex-1 rounded-md py-1 text-[11.5px] transition-colors ${
                    displayCard.targetSchedule !== null &&
                    scheduleMode === 'single'
                      ? 'bg-white font-bold text-indigo-700 shadow-2xs'
                      : 'font-semibold text-slate-600 hover:text-slate-900'
                  }`}
                >
                  날짜 하루
                </button>
                <button
                  type="button"
                  aria-pressed={
                    displayCard.targetSchedule !== null &&
                    scheduleMode === 'range'
                  }
                  onClick={() => handleSwitchScheduleMode('range')}
                  className={`flex-1 rounded-md py-1 text-[11.5px] transition-colors ${
                    displayCard.targetSchedule !== null &&
                    scheduleMode === 'range'
                      ? 'bg-white font-bold text-indigo-700 shadow-2xs'
                      : 'font-semibold text-slate-600 hover:text-slate-900'
                  }`}
                >
                  날짜 구간
                </button>
              </div>

              {displayCard.targetSchedule?.mode === 'range' ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    max="9999-12-31"
                    aria-label="목표 시작일"
                    value={rangeStartDraft}
                    onFocus={() => {
                      isScheduleFocusedRef.current = true;
                    }}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setRangeStartDraft(nextStart);
                      // Commit immediately once a full 4-digit year (`>= 1900`) is chosen, auto-advancing `endDate` if needed;
                      // partial keystrokes like `0002-12-09` (`< 1900`) remain buffered in draft without touching `endDate`.
                      if (isCompleteFourDigitYearIsoDate(nextStart)) {
                        const nextEnd =
                          isCompleteFourDigitYearIsoDate(rangeEndDraft) &&
                          nextStart <= rangeEndDraft
                            ? rangeEndDraft
                            : nextStart;
                        if (nextEnd !== rangeEndDraft) {
                          setRangeEndDraft(nextEnd);
                        }
                        updateSchedule({
                          mode: 'range',
                          startDate: nextStart,
                          endDate: nextEnd,
                        });
                      }
                    }}
                    onBlur={() => {
                      isScheduleFocusedRef.current = false;
                      if (!rangeStartDraft) {
                        if (isValidIsoDate(rangeEndDraft)) {
                          setRangeStartDraft(rangeEndDraft);
                          updateSchedule({
                            mode: 'range',
                            startDate: rangeEndDraft,
                            endDate: rangeEndDraft,
                          });
                        } else {
                          updateSchedule(null);
                        }
                        return;
                      }
                      if (!isValidIsoDate(rangeStartDraft)) {
                        setRangeStartDraft(
                          displayCard.targetSchedule?.mode === 'range'
                            ? displayCard.targetSchedule.startDate
                            : '',
                        );
                        return;
                      }
                      const curEnd = isValidIsoDate(rangeEndDraft)
                        ? rangeEndDraft
                        : rangeStartDraft;
                      const nextEnd =
                        rangeStartDraft > curEnd ? rangeStartDraft : curEnd;
                      setRangeEndDraft(nextEnd);
                      updateSchedule({
                        mode: 'range',
                        startDate: rangeStartDraft,
                        endDate: nextEnd,
                      });
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.25 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                  <span className="text-xs font-semibold text-slate-500">
                    ~
                  </span>
                  <input
                    type="date"
                    max="9999-12-31"
                    aria-label="목표 종료일"
                    value={rangeEndDraft}
                    onFocus={() => {
                      isScheduleFocusedRef.current = true;
                    }}
                    onChange={(e) => {
                      const nextEnd = e.target.value;
                      setRangeEndDraft(nextEnd);
                      if (isCompleteFourDigitYearIsoDate(nextEnd)) {
                        const nextStart =
                          isCompleteFourDigitYearIsoDate(rangeStartDraft) &&
                          rangeStartDraft <= nextEnd
                            ? rangeStartDraft
                            : nextEnd;
                        if (nextStart !== rangeStartDraft) {
                          setRangeStartDraft(nextStart);
                        }
                        updateSchedule({
                          mode: 'range',
                          startDate: nextStart,
                          endDate: nextEnd,
                        });
                      }
                    }}
                    onBlur={() => {
                      isScheduleFocusedRef.current = false;
                      if (!rangeEndDraft) {
                        if (isValidIsoDate(rangeStartDraft)) {
                          setRangeEndDraft(rangeStartDraft);
                          updateSchedule({
                            mode: 'range',
                            startDate: rangeStartDraft,
                            endDate: rangeStartDraft,
                          });
                        } else {
                          updateSchedule(null);
                        }
                        return;
                      }
                      if (!isValidIsoDate(rangeEndDraft)) {
                        setRangeEndDraft(
                          displayCard.targetSchedule?.mode === 'range'
                            ? displayCard.targetSchedule.endDate
                            : '',
                        );
                        return;
                      }
                      const curStart = isValidIsoDate(rangeStartDraft)
                        ? rangeStartDraft
                        : rangeEndDraft;
                      const nextStart =
                        rangeEndDraft < curStart ? rangeEndDraft : curStart;
                      setRangeStartDraft(nextStart);
                      updateSchedule({
                        mode: 'range',
                        startDate: nextStart,
                        endDate: rangeEndDraft,
                      });
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.25 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              ) : (
                <input
                  type="date"
                  max="9999-12-31"
                  aria-label="목표 날짜"
                  value={singleDateDraft}
                  onFocus={() => {
                    isScheduleFocusedRef.current = true;
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSingleDateDraft(val);
                    if (isCompleteFourDigitYearIsoDate(val)) {
                      updateSchedule({ mode: 'single', date: val });
                    }
                  }}
                  onBlur={() => {
                    isScheduleFocusedRef.current = false;
                    if (!singleDateDraft) {
                      if (displayCard.targetSchedule !== null) {
                        updateSchedule(null);
                      }
                      return;
                    }
                    if (!isValidIsoDate(singleDateDraft)) {
                      setSingleDateDraft(
                        displayCard.targetSchedule?.mode === 'single'
                          ? displayCard.targetSchedule.date
                          : '',
                      );
                      return;
                    }
                    updateSchedule({ mode: 'single', date: singleDateDraft });
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.25 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                />
              )}
            </div>

            {/* 3. Grouped Checklists Section */}
            <ChecklistGroupList
              cardId={displayCard.id}
              groups={displayCard.checklistGroups}
            />

            {/* 4. Separated Card Actions & Destructive Footer */}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const newId = duplicateCard(displayCard.id);
                    if (newId) {
                      openCardModal(newId);
                    }
                  }}
                  className="inline-flex items-center gap-1.25 rounded-lg border border-slate-200 bg-white px-2.75 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5 text-slate-500" />
                  <span>카드 복제</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetLineId = displayCard.lineId;
                    dispatch({ type: 'ARCHIVE_CARD', cardId: displayCard.id });
                    closeCardModal();
                    focusFallbackAfterRemoval([
                      `[data-line-id="${targetLineId}"] [data-card-body]`,
                      `[data-line-add-btn="${targetLineId}"]`,
                      '[data-view-heading="true"]',
                    ]);
                  }}
                  className="inline-flex items-center gap-1.25 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.75 py-1.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>보관함으로 이동</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="inline-flex shrink-0 items-center gap-1.25 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>카드 삭제</span>
              </button>
            </div>
          </div>
        </div>

        <ConfirmDialog
          open={confirmDeleteOpen}
          title="카드 삭제"
          description={`"${displayCard.title}" 카드를 삭제하시겠습니까? 카드 내용과 체크리스트가 모두 영구 삭제됩니다.`}
          confirmLabel="카드 삭제"
          onCancel={() => setConfirmDeleteOpen(false)}
          onConfirm={() => {
            const targetLineId = displayCard.lineId;
            dispatch({ type: 'DELETE_CARD', cardId: displayCard.id });
            setConfirmDeleteOpen(false);
            closeCardModal();
            focusFallbackAfterRemoval([
              `[data-line-id="${targetLineId}"] [data-card-body]`,
              `[data-line-add-btn="${targetLineId}"]`,
              '[data-view-heading="true"]',
            ]);
          }}
        />
      </ModalDialog>
  );
}
