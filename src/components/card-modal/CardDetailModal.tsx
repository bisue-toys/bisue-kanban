import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  Copy,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  getTodayLocalIso,
  normalizeTargetSchedule,
} from '../../domain/filterRules';
import { sortByOrder } from '../../domain/orderRules';
import { getAvailableTagsForBoard } from '../../domain/tagRules';
import type { Card, Tag, TargetSchedule } from '../../domain/types';
import { useKanban } from '../../state/useKanban';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ModalDialog } from '../ui/ModalDialog';
import { TagBadge } from '../ui/TagBadge';
import { ChecklistGroupList } from './ChecklistGroupList';

const LazyWysiwygMarkdownEditor = lazy(() =>
  import('./WysiwygMarkdownEditor').then((m) => ({
    default: m.WysiwygMarkdownEditor,
  })),
);

export function CardDetailModal() {
  const {
    data,
    activeCardId,
    dispatch,
    openCardModal,
    closeCardModal,
    openTagManagement,
    duplicateCard,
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
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const tagDropdownRef = useRef<HTMLDivElement | null>(null);

  const cardId = card?.id;
  const cardTitle = card?.title;

  useEffect(() => {
    if (cardTitle !== undefined) {
      setTitleDraft(cardTitle);
    }
    setTagDropdownOpen(false);
    setConfirmDeleteOpen(false);
  }, [cardId, cardTitle]);

  useEffect(() => {
    if (!tagDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        tagDropdownRef.current &&
        !tagDropdownRef.current.contains(e.target as Node)
      ) {
        setTagDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [tagDropdownOpen]);

  if (!card || !board) {
    return null;
  }

  const attachedTagSet = new Set(card.tagIds);
  const attachedTags = availableTags.filter((t) => attachedTagSet.has(t.id));
  const unattachedTags = availableTags.filter((t) => !attachedTagSet.has(t.id));

  const scheduleMode: 'single' | 'range' =
    card.targetSchedule?.mode === 'range' ? 'range' : 'single';

  const handleSwitchScheduleMode = (nextMode: 'single' | 'range') => {
    const today = getTodayLocalIso();
    if (nextMode === 'single') {
      const nextDate =
        card.targetSchedule?.mode === 'range'
          ? card.targetSchedule.startDate
          : card.targetSchedule?.date ?? today;
      dispatch({
        type: 'UPDATE_CARD',
        cardId: card.id,
        patch: {
          targetSchedule: { mode: 'single', date: nextDate },
        },
      });
    } else {
      const start =
        card.targetSchedule?.mode === 'single'
          ? card.targetSchedule.date
          : card.targetSchedule?.startDate ?? today;
      const end =
        card.targetSchedule?.mode === 'single'
          ? card.targetSchedule.date
          : card.targetSchedule?.endDate ?? start;
      dispatch({
        type: 'UPDATE_CARD',
        cardId: card.id,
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
      cardId: card.id,
      patch: { targetSchedule: nextSchedule },
    });
  };

  const attachTag = (tag: Tag) => {
    dispatch({
      type: 'UPDATE_CARD',
      cardId: card.id,
      patch: { tagIds: [...card.tagIds, tag.id] },
    });
  };

  const detachTag = (tagId: string) => {
    dispatch({
      type: 'UPDATE_CARD',
      cardId: card.id,
      patch: { tagIds: card.tagIds.filter((id) => id !== tagId) },
    });
  };

  return (
    <>
      <ModalDialog
        open={Boolean(card)}
        onClose={closeCardModal}
        ariaLabelledBy={headingId}
        maxWidthClassName="max-w-[1120px]"
      >
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <select
              aria-label="소속 라인 변경"
              value={card.lineId}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_CARD',
                  cardId: card.id,
                  patch: { lineId: e.target.value },
                })
              }
              className="shrink-0 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.25 text-xs font-bold text-indigo-700 focus:border-indigo-500 focus:outline-none"
            >
              {boardLines.map((line) => (
                <option key={line.id} value={line.id}>
                  {line.title}
                </option>
              ))}
            </select>

            <h1 id={headingId} className="sr-only">
              {card.title} 카드 상세 편집
            </h1>
            <input
              type="text"
              aria-label="카드 제목"
              value={titleDraft}
              onChange={(e) => {
                const val = e.target.value;
                setTitleDraft(val);
                if (val.trim()) {
                  dispatch({
                    type: 'UPDATE_CARD',
                    cardId: card.id,
                    patch: { title: val.trim() },
                  });
                }
              }}
              onBlur={() => {
                if (!titleDraft.trim()) {
                  setTitleDraft(card.title);
                } else {
                  setTitleDraft(titleDraft.trim());
                }
              }}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-1.75 text-base font-bold tracking-tight text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2.5 py-1 text-[11.5px] font-semibold text-green-700">
              <Check className="h-3.25 w-3.25" />
              <span>자동 저장됨</span>
            </span>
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
        <div className="grid max-h-[calc(90vh-4.5rem)] min-h-[580px] grid-cols-1 overflow-y-auto lg:grid-cols-[1.45fr_1fr] lg:overflow-hidden">
          {/* Left Main Column: Large WYSIWYG Markdown Editor */}
          <div
            data-tour="card-modal-editor"
            className="flex flex-col border-b border-slate-200 bg-white p-5 lg:overflow-hidden lg:border-r lg:border-b-0 lg:px-6"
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
                <div className="flex min-h-80 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-400">
                  마크다운 에디터를 불러오는 중...
                </div>
              }
            >
              <LazyWysiwygMarkdownEditor
                cardId={card.id}
                markdown={card.contentMarkdown}
                onChangeMarkdown={(nextMarkdown) =>
                  dispatch({
                    type: 'UPDATE_CARD',
                    cardId: card.id,
                    patch: { contentMarkdown: nextMarkdown },
                  })
                }
              />
            </Suspense>
          </div>

          {/* Right Column: Tags, Target Schedule, Grouped Checklists, Separated Bottom Delete */}
          <div className="flex flex-col gap-3.5 bg-slate-50/90 p-5 lg:overflow-y-auto">
            {/* 1. Tags Section */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.25 shadow-2xs">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">
                  태그{' '}
                  <span className="text-[10.5px] font-medium text-slate-400">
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
                  onKeyDown={(e) => {
                    if (tagDropdownOpen && e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setTagDropdownOpen(false);
                    }
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setTagDropdownOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.75 text-[11px] font-semibold text-slate-700 shadow-2xs hover:bg-slate-50"
                  >
                    <Plus className="h-3 w-3" />
                    <span>태그 선택</span>
                    <ChevronDown className="h-3 w-3 opacity-70" />
                  </button>

                  {tagDropdownOpen ? (
                    <div className="kb-popover-left absolute top-7 left-0 z-30 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                      {unattachedTags.length === 0 ? (
                        <p className="px-2 py-2.5 text-center text-[11.5px] text-slate-400">
                          선택 가능한 태그가 더 없습니다.
                        </p>
                      ) : (
                        <div className="flex max-h-44 flex-col gap-1 overflow-y-auto">
                          {unattachedTags.map((tag) => (
                            <button
                              key={tag.id}
                              type="button"
                              onClick={() => {
                                attachTag(tag);
                                if (unattachedTags.length <= 1) {
                                  setTagDropdownOpen(false);
                                }
                              }}
                              className="flex items-center justify-between rounded-lg px-2 py-1.25 text-left hover:bg-slate-50"
                            >
                              <TagBadge tag={tag} showDot />
                              <span className="text-[10.5px] text-slate-400">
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
                {card.targetSchedule ? (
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
                  onClick={() => handleSwitchScheduleMode('single')}
                  className={`flex-1 rounded-md py-1 text-[11.5px] transition-colors ${
                    card.targetSchedule !== null && scheduleMode === 'single'
                      ? 'bg-white font-bold text-indigo-700 shadow-2xs'
                      : 'font-semibold text-slate-600 hover:text-slate-900'
                  }`}
                >
                  날짜 하루
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchScheduleMode('range')}
                  className={`flex-1 rounded-md py-1 text-[11.5px] transition-colors ${
                    card.targetSchedule !== null && scheduleMode === 'range'
                      ? 'bg-white font-bold text-indigo-700 shadow-2xs'
                      : 'font-semibold text-slate-600 hover:text-slate-900'
                  }`}
                >
                  날짜 구간
                </button>
              </div>

              {card.targetSchedule?.mode === 'range' ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    aria-label="목표 시작일"
                    value={card.targetSchedule.startDate}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      updateSchedule(
                        normalizeTargetSchedule({
                          mode: 'range',
                          startDate: e.target.value,
                          endDate:
                            card.targetSchedule?.mode === 'range'
                              ? card.targetSchedule.endDate
                              : e.target.value,
                        }),
                      );
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.25 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                  <span className="text-xs font-semibold text-slate-400">
                    ~
                  </span>
                  <input
                    type="date"
                    aria-label="목표 종료일"
                    value={card.targetSchedule.endDate}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      updateSchedule(
                        normalizeTargetSchedule({
                          mode: 'range',
                          startDate:
                            card.targetSchedule?.mode === 'range'
                              ? card.targetSchedule.startDate
                              : e.target.value,
                          endDate: e.target.value,
                        }),
                      );
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.25 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              ) : (
                <input
                  type="date"
                  aria-label="목표 날짜"
                  value={
                    card.targetSchedule?.mode === 'single'
                      ? card.targetSchedule.date
                      : ''
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    updateSchedule(
                      val ? { mode: 'single', date: val } : null,
                    );
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.25 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                />
              )}
            </div>

            {/* 3. Grouped Checklists Section */}
            <ChecklistGroupList
              cardId={card.id}
              groups={card.checklistGroups}
            />

            {/* 4. Separated Card Actions & Destructive Footer */}
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const newId = duplicateCard(card.id);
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
                    dispatch({ type: 'ARCHIVE_CARD', cardId: card.id });
                    closeCardModal();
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
      </ModalDialog>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="카드 삭제"
        description={`"${card.title}" 카드를 삭제하시겠습니까? 카드 내용과 체크리스트가 모두 영구 삭제됩니다.`}
        confirmLabel="카드 삭제"
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={() => {
          dispatch({ type: 'DELETE_CARD', cardId: card.id });
          setConfirmDeleteOpen(false);
          closeCardModal();
        }}
      />
    </>
  );
}
