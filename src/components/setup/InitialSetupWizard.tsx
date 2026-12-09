import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Layers,
  ListChecks,
  Plus,
  Sparkles,
  Tag as TagIcon,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { validateAndParseBackupJson } from '../../domain/backupSchema';
import { createId } from '../../domain/id';
import {
  BOARD_NAME_SUGGESTIONS,
  CUSTOM_TAG_COLOR_SWATCHES,
  LINE_FLOW_PRESETS,
  RECOMMENDED_INITIAL_TAGS,
  STARTER_CARD_SUGGESTIONS,
  WORKSPACE_NAME_SUGGESTIONS,
  type InitialSetupStarterCardDraft,
  type InitialSetupTagDraft,
  type InitialTagScopeChoice,
} from '../../domain/initialSetup';
import { normalizeHexColor } from '../../domain/tagRules';
import type { Tag } from '../../domain/types';
import { useKanban } from '../../state/useKanban';
import { ModalDialog } from '../ui/ModalDialog';
import { TagBadge } from '../ui/TagBadge';

type WizardStepIndex = 0 | 1 | 2;

const WIZARD_STEPS: readonly {
  readonly index: WizardStepIndex;
  readonly label: string;
  readonly heading: string;
  readonly subtitle: string;
}[] = [
  {
    index: 0,
    label: '공간 · 단계 구성',
    heading: '워크스페이스와 첫 칸반 보드 이름을 정해주세요',
    subtitle:
      '추천 예시를 눌러 바로 채우거나 원하는 프로젝트·보드 이름과 작업 단계(라인)를 직접 구성할 수 있습니다.',
  },
  {
    index: 1,
    label: '초기 태그 설정',
    heading: '카드 분류에 사용할 초기 태그를 골라보세요',
    subtitle:
      '추천 태그 예시 중 필요한 것만 클릭해 담거나, 내 업무에 맞는 태그와 색상을 직접 추가할 수 있습니다.',
  },
  {
    index: 2,
    label: '첫 카드 시작 (선택)',
    heading: '바로 시작할 첫 작업 카드가 있다면 가볍게 적어보세요',
    subtitle:
      '입력한 카드는 첫 번째 라인에 바로 등록되며, 비워두고 완료하면 깨끗한 빈 보드로 즉시 시작합니다.',
  },
];

const SCOPE_LABELS: Readonly<Record<InitialTagScopeChoice, string>> = {
  global: '전역',
  workspace: '워크스페이스',
  board: '보드',
};

function draftToPreviewTag(draft: InitialSetupTagDraft): Tag {
  return {
    id: draft.key,
    name: draft.name,
    color: draft.color,
    scope: { type: 'global' },
    createdAt: '',
  };
}

export function InitialSetupWizard() {
  const {
    data,
    isInitialSetupOpen,
    dismissInitialSetup,
    completeInitialSetup,
    replaceAllDataAuthoritatively,
    resetBoardFilter,
  } = useKanban();

  const quickImportInputRef = useRef<HTMLInputElement | null>(null);
  const [quickImportError, setQuickImportError] = useState<string | null>(null);

  const dialogTitleId = useId();
  const wsInputId = useId();
  const boardInputId = useId();
  const newLineInputId = useId();
  const customTagNameId = useId();
  const customTagScopeId = useId();
  const customTagColorId = useId();
  const recScopeSelectId = useId();
  const starterCardInputId = useId();

  const [stepIndex, setStepIndex] = useState<WizardStepIndex>(0);
  const [workspaceName, setWorkspaceName] = useState('내 워크스페이스');
  const [boardName, setBoardName] = useState('메인 칸반 보드');
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);

  const [selectedPresetId, setSelectedPresetId] = useState<string>('standard-3');
  const [lineTitles, setLineTitles] = useState<readonly string[]>([
    '할일',
    '진행중',
    '완료',
  ]);
  const [newLineDraft, setNewLineDraft] = useState('');

  // Step 2: Recommended tags + Custom tags
  const [recommendedScope, setRecommendedScope] =
    useState<InitialTagScopeChoice>('global');
  const [selectedTags, setSelectedTags] = useState<
    readonly InitialSetupTagDraft[]
  >([]);
  const [customTagName, setCustomTagName] = useState('');
  const [customTagColor, setCustomTagColor] = useState(
    CUSTOM_TAG_COLOR_SWATCHES[0] ?? '#2563EB',
  );
  const [customTagScope, setCustomTagScope] =
    useState<InitialTagScopeChoice>('global');
  const [customTagError, setCustomTagError] = useState<string | null>(null);

  // Step 3: Optional starter cards
  const [starterCardTitle, setStarterCardTitle] = useState('');
  const [starterCardTagKeys, setStarterCardTagKeys] = useState<
    readonly string[]
  >([]);
  const [starterCards, setStarterCards] = useState<
    readonly InitialSetupStarterCardDraft[]
  >([]);

  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const wsInputRef = useRef<HTMLInputElement | null>(null);
  const boardInputRef = useRef<HTMLInputElement | null>(null);
  const hasMountedOpenRef = useRef(false);
  const wasWizardOpenRef = useRef(false);
  const openedAtRef = useRef(0);

  // Reset form defaults ONLY on the false -> true open edge so external tab-sync updates never wipe user drafts
  useEffect(() => {
    if (!isInitialSetupOpen) {
      wasWizardOpenRef.current = false;
      hasMountedOpenRef.current = false;
      return;
    }
    if (wasWizardOpenRef.current) {
      return;
    }
    wasWizardOpenRef.current = true;
    openedAtRef.current =
      typeof performance !== 'undefined' ? performance.now() : 0;

    const firstWsName = data.workspaces[0]?.name ?? '내 워크스페이스';
    setStepIndex(0);
    setWorkspaceName(firstWsName);
    setBoardName('메인 칸반 보드');
    setWorkspaceError(null);
    setBoardError(null);
    setSelectedPresetId('standard-3');
    setLineTitles(['할일', '진행중', '완료']);
    setNewLineDraft('');
    setRecommendedScope('global');
    setSelectedTags([]);
    setCustomTagName('');
    setCustomTagColor(CUSTOM_TAG_COLOR_SWATCHES[0] ?? '#2563EB');
    setCustomTagScope('global');
    setCustomTagError(null);
    setStarterCardTitle('');
    setStarterCardTagKeys([]);
    setStarterCards([]);
  }, [isInitialSetupOpen, data.workspaces]);

  // Move focus to the step heading when dynamically advancing/returning between wizard steps
  useEffect(() => {
    if (!isInitialSetupOpen) return;
    if (!hasMountedOpenRef.current) {
      hasMountedOpenRef.current = true;
      return;
    }
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [isInitialSetupOpen, stepIndex]);

  const selectedTagByKey = useMemo(() => {
    const map = new Map<string, InitialSetupTagDraft>();
    for (const tag of selectedTags) {
      map.set(tag.key, tag);
    }
    return map;
  }, [selectedTags]);

  const priorityRecTags = useMemo(
    () =>
      RECOMMENDED_INITIAL_TAGS.filter(
        (t) => t.category === '우선순위 · 상태',
      ),
    [],
  );

  const workTypeRecTags = useMemo(
    () =>
      RECOMMENDED_INITIAL_TAGS.filter(
        (t) => t.category === '업무 · 역할 분류',
      ),
    [],
  );

  const currentStepMeta = WIZARD_STEPS[stepIndex]!;
  const firstLineTitle = lineTitles[0] ?? '할일';

  const validateStepOne = (): boolean => {
    let valid = true;
    if (!workspaceName.trim()) {
      setWorkspaceError('워크스페이스 이름을 입력해 주세요.');
      wsInputRef.current?.focus();
      valid = false;
    }
    if (!boardName.trim()) {
      setBoardError('칸반 보드 이름을 입력해 주세요.');
      if (valid) boardInputRef.current?.focus();
      valid = false;
    }
    return valid;
  };

  const handleAddLineTitle = () => {
    const trimmed = newLineDraft.trim();
    if (!trimmed) return;
    if (
      lineTitles.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())
    ) {
      setNewLineDraft('');
      return;
    }
    setSelectedPresetId('custom');
    setLineTitles((prev) => [...prev, trimmed]);
    setNewLineDraft('');
  };

  const handleRemoveLineTitle = (idxToRemove: number) => {
    if (lineTitles.length <= 1) return;
    setSelectedPresetId('custom');
    setLineTitles((prev) => prev.filter((_, idx) => idx !== idxToRemove));
  };

  const handleToggleRecommendedTag = (
    presetKey: string,
    name: string,
    color: string,
  ) => {
    setSelectedTags((prev) => {
      const exists = prev.some((t) => t.key === presetKey);
      if (exists) {
        setStarterCardTagKeys((keys) => keys.filter((k) => k !== presetKey));
        return prev.filter((t) => t.key !== presetKey);
      }
      if (
        prev.some((t) => t.name.trim().toLowerCase() === name.toLowerCase())
      ) {
        return prev;
      }
      return [
        ...prev,
        {
          key: presetKey,
          name,
          color,
          scopeType: recommendedScope,
        },
      ];
    });
  };

  const handleSelectPopularRecommendedTags = () => {
    setSelectedTags((prev) => {
      const next = [...prev];
      for (const preset of RECOMMENDED_INITIAL_TAGS) {
        if (!preset.defaultRecommended) continue;
        const already = next.some(
          (t) =>
            t.key === preset.key ||
            t.name.trim().toLowerCase() === preset.name.toLowerCase(),
        );
        if (!already) {
          next.push({
            key: preset.key,
            name: preset.name,
            color: preset.color,
            scopeType: recommendedScope,
          });
        }
      }
      return next;
    });
  };

  const handleAddCustomTag = () => {
    const trimmed = customTagName.trim();
    if (!trimmed) {
      setCustomTagError('추가할 태그 이름을 입력해 주세요.');
      return;
    }
    const normalizedColor = normalizeHexColor(customTagColor);
    if (!normalizedColor) {
      setCustomTagError('올바른 #HEX 색상 코드(예: #2563EB)를 입력해 주세요.');
      return;
    }
    const isDup = selectedTags.some(
      (t) => t.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (isDup) {
      setCustomTagError(`"${trimmed}" 태그가 이미 선택 목록에 있습니다.`);
      return;
    }

    const newKey = createId('draft_tg');
    setSelectedTags((prev) => [
      ...prev,
      {
        key: newKey,
        name: trimmed,
        color: normalizedColor,
        scopeType: customTagScope,
      },
    ]);
    setCustomTagName('');
    setCustomTagError(null);
  };

  const handleRemoveSelectedTag = (tagKey: string) => {
    setSelectedTags((prev) => prev.filter((t) => t.key !== tagKey));
    setStarterCardTagKeys((prev) => prev.filter((k) => k !== tagKey));
    setStarterCards((prev) =>
      prev.map((card) => ({
        ...card,
        tagKeys: card.tagKeys.filter((k) => k !== tagKey),
      })),
    );
  };

  const handleAddStarterCard = (explicitTitle?: string) => {
    const title = (explicitTitle ?? starterCardTitle).trim();
    if (!title) return;

    setStarterCards((prev) => [
      ...prev,
      {
        key: createId('draft_cd'),
        title,
        tagKeys: explicitTitle ? [] : [...starterCardTagKeys],
      },
    ]);
    if (!explicitTitle) {
      setStarterCardTitle('');
      setStarterCardTagKeys([]);
    }
  };

  const handleImeSafeEnter = (
    e: ReactKeyboardEvent<HTMLInputElement>,
    action: () => void,
  ) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      action();
    }
  };

  const commitPendingStepDrafts = () => {
    if (newLineDraft.trim()) {
      const trimmedLine = newLineDraft.trim();
      setLineTitles((prev) =>
        prev.some((existing) => existing.toLowerCase() === trimmedLine.toLowerCase())
          ? prev
          : [...prev, trimmedLine],
      );
      setSelectedPresetId('custom');
      setNewLineDraft('');
    }

    if (customTagName.trim()) {
      const trimmedTag = customTagName.trim();
      const validHex = normalizeHexColor(customTagColor) ?? '#2563EB';
      setSelectedTags((prev) =>
        prev.some((t) => t.name.trim().toLowerCase() === trimmedTag.toLowerCase())
          ? prev
          : [
              ...prev,
              {
                key: createId('draft_tg'),
                name: trimmedTag,
                color: validHex,
                scopeType: customTagScope,
              },
            ],
      );
      setCustomTagName('');
      setCustomTagError(null);
    }
  };

  const handleFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (stepIndex === 0) {
      if (!validateStepOne()) return;
      commitPendingStepDrafts();
      setStepIndex(1);
      return;
    }

    if (stepIndex === 1) {
      if (customTagName.trim() && !normalizeHexColor(customTagColor)) {
        setCustomTagError('올바른 #HEX 색상 코드(예: #2563EB)를 입력해 주세요.');
        return;
      }
      commitPendingStepDrafts();
      setStepIndex(2);
      return;
    }

    if (!validateStepOne()) {
      setStepIndex(0);
      return;
    }

    const finalLines =
      newLineDraft.trim() &&
      !lineTitles.some(
        (existing) =>
          existing.toLowerCase() === newLineDraft.trim().toLowerCase(),
      )
        ? [...lineTitles, newLineDraft.trim()]
        : lineTitles;

    const finalTags =
      customTagName.trim() &&
      !selectedTags.some(
        (t) =>
          t.name.trim().toLowerCase() === customTagName.trim().toLowerCase(),
      )
        ? [
            ...selectedTags,
            {
              key: createId('draft_tg'),
              name: customTagName.trim(),
              color: normalizeHexColor(customTagColor) ?? '#2563EB',
              scopeType: customTagScope,
            },
          ]
        : selectedTags;

    // Include any uncommitted starter card draft still sitting in the input box
    const finalStarterCards = starterCardTitle.trim()
      ? [
          ...starterCards,
          {
            key: createId('draft_cd'),
            title: starterCardTitle.trim(),
            tagKeys: [...starterCardTagKeys],
          },
        ]
      : starterCards;

    completeInitialSetup({
      workspaceName: workspaceName.trim(),
      boardName: boardName.trim(),
      lineTitles: finalLines,
      tags: finalTags,
      starterCards: finalStarterCards,
    });
  };

  return (
    <ModalDialog
      open={isInitialSetupOpen}
      onClose={() => {
        if (isInitialSetupOpen) {
          dismissInitialSetup();
        }
      }}
      ariaLabelledBy={dialogTitleId}
      maxWidthClassName="max-w-2xl"
      closeOnBackdropClick={false}
      closeOnEscape={true}
      canCancelOnEscape={() => {
        const now =
          typeof performance !== 'undefined' ? performance.now() : 1000;
        return now - openedAtRef.current > 350;
      }}
    >
      {/* Top Header */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8.5 w-8.5 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
            <Wand2 className="h-4 w-4" />
          </div>
          <div>
            <h2
              id={dialogTitleId}
              className="text-[15.5px] font-bold tracking-tight text-slate-900"
            >
              초기 워크스페이스 맞춤 설정
            </h2>
            <p className="text-xs text-slate-500">
              불필요한 샘플 데이터 없이, 실제로 사용할 태그와 보드 구성을 직접 선택해 시작하세요.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={quickImportInputRef}
            type="file"
            accept="application/json,.json"
            aria-label="기존 백업 JSON 파일 선택"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setQuickImportError(null);
              void file.text().then((raw) => {
                const parsed = validateAndParseBackupJson(raw);
                if (!parsed.ok) {
                  setQuickImportError(parsed.error);
                  return;
                }
                replaceAllDataAuthoritatively(parsed.data);
                resetBoardFilter();
                dismissInitialSetup();
              });
            }}
          />
          <button
            type="button"
            onClick={() => quickImportInputRef.current?.click()}
            title="백업해 둔 JSON 파일로 즉시 복원"
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.75 py-1.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>기존 백업 JSON 불러오기</span>
          </button>

          <button
            type="button"
            onClick={dismissInitialSetup}
            title="초기 데이터 설정 건너뛰기"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.75 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50"
          >
            <span>초기 설정 건너뛰기</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {quickImportError ? (
        <div
          role="alert"
          className="border-b border-red-200 bg-red-50 px-6 py-2 text-xs font-semibold text-red-700"
        >
          백업 복원 실패: {quickImportError}
        </div>
      ) : null}

      {/* Multi-Step Accessible Progress Nav */}
      <nav
        aria-label="초기 데이터 설정 진행 단계"
        className="border-b border-slate-100 bg-slate-50/80 px-6 py-3"
      >
        <ol className="grid grid-cols-3 gap-2">
          {WIZARD_STEPS.map((step) => {
            const isCurrent = step.index === stepIndex;
            const isCompleted = step.index < stepIndex;
            return (
              <li key={step.index}>
                <button
                  type="button"
                  aria-current={isCurrent ? 'step' : undefined}
                  onClick={() => {
                    if (step.index > 0 && stepIndex === 0 && !validateStepOne()) {
                      return;
                    }
                    commitPendingStepDrafts();
                    setStepIndex(step.index);
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                    isCurrent
                      ? 'border-indigo-300 bg-white font-bold text-indigo-700 shadow-2xs'
                      : isCompleted
                        ? 'border-emerald-200 bg-emerald-50/60 font-semibold text-emerald-800 hover:bg-emerald-50'
                        : 'border-transparent bg-transparent font-medium text-slate-500 hover:bg-white/70'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      isCurrent
                        ? 'bg-indigo-600 text-white'
                        : isCompleted
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {isCompleted ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      step.index + 1
                    )}
                  </span>
                  <span className="truncate">{step.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Main Form Body */}
      <form
        aria-labelledby={dialogTitleId}
        onSubmit={handleFormSubmit}
        noValidate
        className="flex flex-col"
      >
        <div className="max-h-[62vh] min-h-[370px] overflow-y-auto px-6 py-5">
          {/* Dynamic Step Heading (focused on step transition) */}
          <div className="mb-4">
            <h3
              ref={stepHeadingRef}
              tabIndex={-1}
              className="text-[15px] font-bold tracking-tight text-slate-900 outline-none"
            >
              {currentStepMeta.heading}
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              {currentStepMeta.subtitle}
            </p>
          </div>

          {/* ==================== STEP 1: Workspace, Board & Lines ==================== */}
          {stepIndex === 0 ? (
            <div className="kb-surface-enter flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {/* Workspace Name */}
                <div className="flex flex-col gap-1.25">
                  <label
                    htmlFor={wsInputId}
                    className="text-xs font-bold text-slate-700"
                  >
                    워크스페이스 이름 <span aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={wsInputRef}
                    id={wsInputId}
                    name="workspaceName"
                    type="text"
                    required
                    value={workspaceName}
                    aria-invalid={workspaceError ? 'true' : undefined}
                    enterKeyHint="next"
                    onChange={(e) => {
                      setWorkspaceName(e.target.value);
                      if (workspaceError) setWorkspaceError(null);
                    }}
                    onBlur={() => {
                      if (!workspaceName.trim()) {
                        setWorkspaceError('워크스페이스 이름을 입력해 주세요.');
                      }
                    }}
                    placeholder="예: 개인 프로젝트"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                  {workspaceError ? (
                    <span
                      role="alert"
                      className="text-[11px] font-semibold text-red-600"
                    >
                      {workspaceError}
                    </span>
                  ) : null}
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {WORKSPACE_NAME_SUGGESTIONS.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => {
                          setWorkspaceName(suggestion);
                          setWorkspaceError(null);
                        }}
                        className={`inline-flex min-h-6 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                          workspaceName.trim() === suggestion
                            ? 'border-indigo-300 bg-indigo-50 font-semibold text-indigo-700'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Board Name */}
                <div className="flex flex-col gap-1.25">
                  <label
                    htmlFor={boardInputId}
                    className="text-xs font-bold text-slate-700"
                  >
                    첫 칸반 보드 이름 <span aria-hidden="true">*</span>
                  </label>
                  <input
                    ref={boardInputRef}
                    id={boardInputId}
                    name="boardName"
                    type="text"
                    required
                    value={boardName}
                    aria-invalid={boardError ? 'true' : undefined}
                    enterKeyHint="next"
                    onChange={(e) => {
                      setBoardName(e.target.value);
                      if (boardError) setBoardError(null);
                    }}
                    onBlur={() => {
                      if (!boardName.trim()) {
                        setBoardError('칸반 보드 이름을 입력해 주세요.');
                      }
                    }}
                    placeholder="예: 메인 칸반 보드"
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                  {boardError ? (
                    <span
                      role="alert"
                      className="text-[11px] font-semibold text-red-600"
                    >
                      {boardError}
                    </span>
                  ) : null}
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {BOARD_NAME_SUGGESTIONS.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => {
                          setBoardName(suggestion);
                          setBoardError(null);
                        }}
                        className={`inline-flex min-h-6 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                          boardName.trim() === suggestion
                            ? 'border-indigo-300 bg-indigo-50 font-semibold text-indigo-700'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Line Flow Presets & Customizer */}
              <fieldset className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <legend className="px-1 text-xs font-bold text-slate-700">
                  초기 작업 단계(라인) 구성
                </legend>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {LINE_FLOW_PRESETS.map((preset) => {
                    const active = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setSelectedPresetId(preset.id);
                          setLineTitles([...preset.titles]);
                        }}
                        className={`flex flex-col gap-1 rounded-lg border p-2.5 text-left transition-colors ${
                          active
                            ? 'border-indigo-400 bg-white shadow-2xs ring-2 ring-indigo-500/10'
                            : 'border-slate-200 bg-white/80 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900">
                            {preset.label}
                          </span>
                          {active ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600" />
                          ) : null}
                        </div>
                        <span className="text-[11px] leading-snug text-slate-500">
                          {preset.description}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Live Line Pills + Custom Stage Add */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {lineTitles.map((title, idx) => (
                    <span
                      key={`${title}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 shadow-2xs"
                    >
                      <Layers className="h-3 w-3 text-indigo-500" />
                      <span>{title}</span>
                      {lineTitles.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveLineTitle(idx)}
                          aria-label={`${title} 단계 제거`}
                          className="-my-0.5 -mr-1 ml-0.5 inline-flex min-h-6 min-w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-red-600"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      ) : null}
                    </span>
                  ))}
                </div>

                <div className="mt-2.5 flex items-center gap-1.5">
                  <label htmlFor={newLineInputId} className="sr-only">
                    추가할 작업 단계 이름
                  </label>
                  <input
                    id={newLineInputId}
                    name="newLineDraft"
                    type="text"
                    value={newLineDraft}
                    onChange={(e) => setNewLineDraft(e.target.value)}
                    onKeyDown={(e) => handleImeSafeEnter(e, handleAddLineTitle)}
                    placeholder="단계 직접 추가 (예: 보류, 배포 완료)..."
                    className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.75 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddLineTitle}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.75 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>단계 추가</span>
                  </button>
                </div>
              </fieldset>
            </div>
          ) : null}

          {/* ==================== STEP 2: Recommended & Custom Initial Tags ==================== */}
          {stepIndex === 1 ? (
            <div className="kb-surface-enter flex flex-col gap-3.5">
              {/* Recommended Tag Examples Palette */}
              <fieldset className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <legend className="px-1 text-xs font-bold text-slate-700">
                  추천 태그 예시 (클릭하여 선택 / 해제)
                </legend>

                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor={recScopeSelectId}
                      className="text-[11px] font-semibold text-slate-600"
                    >
                      추천 태그 적용 범위:
                    </label>
                    <select
                      id={recScopeSelectId}
                      name="recommendedScope"
                      value={recommendedScope}
                      onChange={(e) => {
                        const nextScope = e.target
                          .value as InitialTagScopeChoice;
                        setRecommendedScope(nextScope);
                        setSelectedTags((prev) =>
                          prev.map((t) =>
                            t.key.startsWith('rec-')
                              ? { ...t, scopeType: nextScope }
                              : t,
                          ),
                        );
                      }}
                      className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="global">전역 태그 (모든 보드 공통)</option>
                      <option value="workspace">이 워크스페이스 전용</option>
                      <option value="board">이 보드 전용</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectPopularRecommendedTags}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>인기 태그 3종 빠른 선택</span>
                    </button>
                    {selectedTags.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTags([]);
                          setStarterCardTagKeys([]);
                          setStarterCards((prev) =>
                            prev.map((c) => ({ ...c, tagKeys: [] })),
                          );
                        }}
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-50"
                      >
                        모두 해제
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  <div>
                    <div className="mb-1.25 text-[11px] font-semibold text-slate-500">
                      우선순위 · 상태
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {priorityRecTags.map((preset) => {
                        const isPicked = selectedTagByKey.has(preset.key);
                        return (
                          <button
                            key={preset.key}
                            type="button"
                            aria-pressed={isPicked}
                            onClick={() =>
                              handleToggleRecommendedTag(
                                preset.key,
                                preset.name,
                                preset.color,
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.25 text-xs transition-all ${
                              isPicked
                                ? 'border-indigo-400 bg-white shadow-xs ring-2 ring-indigo-500/15'
                                : 'border-slate-200 bg-white/80 opacity-85 hover:opacity-100'
                            }`}
                          >
                            <TagBadge
                              tag={draftToPreviewTag({
                                key: preset.key,
                                name: preset.name,
                                color: preset.color,
                                scopeType: recommendedScope,
                              })}
                              showDot
                            />
                            {isPicked ? (
                              <Check className="h-3.25 w-3.25 text-indigo-600" />
                            ) : (
                              <Plus className="h-3 w-3 text-slate-400" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.25 text-[11px] font-semibold text-slate-500">
                      업무 · 역할 분류
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {workTypeRecTags.map((preset) => {
                        const isPicked = selectedTagByKey.has(preset.key);
                        return (
                          <button
                            key={preset.key}
                            type="button"
                            aria-pressed={isPicked}
                            onClick={() =>
                              handleToggleRecommendedTag(
                                preset.key,
                                preset.name,
                                preset.color,
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.25 text-xs transition-all ${
                              isPicked
                                ? 'border-indigo-400 bg-white shadow-xs ring-2 ring-indigo-500/15'
                                : 'border-slate-200 bg-white/80 opacity-85 hover:opacity-100'
                            }`}
                          >
                            <TagBadge
                              tag={draftToPreviewTag({
                                key: preset.key,
                                name: preset.name,
                                color: preset.color,
                                scopeType: recommendedScope,
                              })}
                              showDot
                            />
                            {isPicked ? (
                              <Check className="h-3.25 w-3.25 text-indigo-600" />
                            ) : (
                              <Plus className="h-3 w-3 text-slate-400" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </fieldset>

              {/* Direct Custom Tag Creator */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="mb-2 text-xs font-bold text-slate-700">
                  나만의 태그 직접 추가
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-40 flex-1">
                    <label htmlFor={customTagNameId} className="sr-only">
                      새 태그 이름
                    </label>
                    <input
                      id={customTagNameId}
                      name="customTagName"
                      type="text"
                      value={customTagName}
                      onChange={(e) => {
                        setCustomTagName(e.target.value);
                        if (customTagError) setCustomTagError(null);
                      }}
                      onKeyDown={(e) =>
                        handleImeSafeEnter(e, handleAddCustomTag)
                      }
                      placeholder="태그 이름 입력 (예: 백엔드, 고객사A)..."
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.75 py-1.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor={customTagScopeId} className="sr-only">
                      새 태그 범위
                    </label>
                    <select
                      id={customTagScopeId}
                      name="customTagScope"
                      value={customTagScope}
                      onChange={(e) =>
                        setCustomTagScope(
                          e.target.value as InitialTagScopeChoice,
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="global">전역</option>
                      <option value="workspace">워크스페이스</option>
                      <option value="board">보드</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-1">
                    {CUSTOM_TAG_COLOR_SWATCHES.slice(0, 6).map((hex) => {
                      const isSelected =
                        customTagColor.toUpperCase() === hex.toUpperCase();
                      return (
                        <button
                          key={hex}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            setCustomTagColor(hex);
                            setCustomTagError(null);
                          }}
                          aria-label={`태그 색상 ${hex} 선택`}
                          style={{ backgroundColor: hex }}
                          className={`h-6 w-6 rounded-full border transition-transform ${
                            isSelected
                              ? 'scale-110 border-slate-900 ring-2 ring-indigo-500/30'
                              : 'border-black/15'
                          }`}
                        />
                      );
                    })}
                    <div className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 focus-within:border-indigo-500">
                      <label htmlFor={customTagColorId} className="sr-only">
                        직접 색상 선택
                      </label>
                      <input
                        id={customTagColorId}
                        name="customTagColor"
                        type="color"
                        value={normalizeHexColor(customTagColor) ?? '#2563EB'}
                        onChange={(e) => {
                          setCustomTagColor(e.target.value.toUpperCase());
                          if (customTagError) setCustomTagError(null);
                        }}
                        title="직접 색상 선택 (#HEX)"
                        className="h-4.5 w-4.5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                      />
                      <input
                        type="text"
                        aria-label="새 태그 색상 HEX 코드"
                        value={customTagColor}
                        maxLength={7}
                        placeholder="#2563EB"
                        onChange={(e) => {
                          setCustomTagColor(e.target.value.toUpperCase());
                          if (customTagError) setCustomTagError(null);
                        }}
                        onKeyDown={(e) =>
                          handleImeSafeEnter(e, handleAddCustomTag)
                        }
                        className="w-15 bg-transparent font-mono text-[11px] font-semibold text-slate-700 uppercase focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddCustomTag}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>태그 담기</span>
                  </button>
                </div>

                {customTagError ? (
                  <p
                    role="alert"
                    className="mt-1.5 text-[11px] font-semibold text-red-600"
                  >
                    {customTagError}
                  </p>
                ) : null}
              </div>

              {/* Selected Tags Tray */}
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/45 px-3.5 py-2.75">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <TagIcon className="h-3.5 w-3.5 text-indigo-600" />
                    <span>생성될 초기 태그 ({selectedTags.length}개)</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    나중에 태그 관리 화면에서도 자유롭게 추가·수정할 수 있습니다
                  </span>
                </div>

                {selectedTags.length === 0 ? (
                  <p className="py-1 text-xs text-slate-500">
                    아직 선택한 태그가 없습니다. 위 추천 예시를 클릭하거나 직접 태그를 담아보세요(비워두어도 됩니다).
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedTags.map((draft) => (
                      <span
                        key={draft.key}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 shadow-2xs"
                      >
                        <TagBadge tag={draftToPreviewTag(draft)} showDot />
                        <span className="text-[10px] font-semibold text-slate-500">
                          {SCOPE_LABELS[draft.scopeType]}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveSelectedTag(draft.key)}
                          aria-label={`${draft.name} 태그 선택 취소`}
                          className="-my-0.5 -mr-0.5 inline-flex min-h-6 min-w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-red-600"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}

          {/* ==================== STEP 3: Optional First Starter Cards ==================== */}
          {stepIndex === 2 ? (
            <div className="kb-surface-enter flex flex-col gap-3.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor={starterCardInputId}
                    className="text-xs font-bold text-slate-700"
                  >
                    &lsquo;{firstLineTitle}&rsquo; 라인에 추가할 첫 작업 카드 (선택 사항)
                  </label>
                  <span className="text-[11px] font-medium text-slate-500">
                    Enter로 여러 개 연속 추가 가능
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    id={starterCardInputId}
                    name="starterCardTitle"
                    type="text"
                    value={starterCardTitle}
                    onChange={(e) => setStarterCardTitle(e.target.value)}
                    onKeyDown={(e) =>
                      handleImeSafeEnter(e, () => handleAddStarterCard())
                    }
                    placeholder="첫 할 일 제목 입력 (예: API 명세서 초안 작성)..."
                    className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddStarterCard()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3.25 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>카드 담기</span>
                  </button>
                </div>

                {/* Attach Selected Tags to New Starter Card */}
                {selectedTags.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.25">
                    <span className="text-[11px] font-semibold text-slate-500">
                      카드에 함께 붙일 태그:
                    </span>
                    {selectedTags.map((tag) => {
                      const active = starterCardTagKeys.includes(tag.key);
                      return (
                        <button
                          key={tag.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setStarterCardTagKeys((prev) =>
                              prev.includes(tag.key)
                                ? prev.filter((k) => k !== tag.key)
                                : [...prev, tag.key],
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-md border px-1.75 py-0.5 transition-all ${
                            active
                              ? 'border-indigo-400 bg-white ring-2 ring-indigo-500/15'
                              : 'border-slate-200 bg-white/75 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <TagBadge tag={draftToPreviewTag(tag)} />
                          {active ? (
                            <Check className="h-3 w-3 text-indigo-600" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {/* Quick Example Starter Cards */}
                <div className="mt-2.5 flex flex-wrap items-center gap-1.25">
                  <span className="text-[11px] font-medium text-slate-500">
                    빠른 예시 추가:
                  </span>
                  {STARTER_CARD_SUGGESTIONS.map((idea) => (
                    <button
                      key={idea}
                      type="button"
                      onClick={() => handleAddStarterCard(idea)}
                      className="inline-flex min-h-6 items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <Plus className="h-2.75 w-2.75" />
                      <span>{idea}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Queued Starter Cards List */}
              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <ListChecks className="h-3.5 w-3.5 text-indigo-600" />
                    <span>시작 카드 목록 ({starterCards.length}개)</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    비워두면 카드 없는 깨끗한 보드로 시작합니다
                  </span>
                </div>

                {starterCards.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center text-xs text-slate-500">
                    등록된 시작 카드가 없습니다. 이대로 완료하면{' '}
                    <strong className="font-semibold text-slate-700">
                      {boardName.trim() || '기본 칸반 보드'}
                    </strong>
                    ({lineTitles.join(' · ')})와 선택한 태그{' '}
                    <strong className="font-semibold text-indigo-700">
                      {selectedTags.length}개
                    </strong>
                    만 깔끔하게 준비됩니다.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {starterCards.map((sc) => (
                      <div
                        key={sc.key}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/75 px-3 py-2"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900">
                            {sc.title}
                          </span>
                          {sc.tagKeys.map((tk) => {
                            const draft = selectedTagByKey.get(tk);
                            return draft ? (
                              <TagBadge
                                key={tk}
                                tag={draftToPreviewTag(draft)}
                              />
                            ) : null;
                          })}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setStarterCards((prev) =>
                              prev.filter((item) => item.key !== sc.key),
                            )
                          }
                          aria-label={`${sc.title} 시작 카드 제외`}
                          className="shrink-0 rounded p-1 text-slate-500 hover:bg-white hover:text-red-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-6 py-3.5">
          <button
            type="button"
            onClick={dismissInitialSetup}
            className="inline-flex min-h-6 items-center rounded px-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800"
          >
            설정 없이 빈 보드로 바로 시작
          </button>

          <div className="flex items-center gap-2">
            {stepIndex > 0 ? (
              <button
                type="button"
                onClick={() =>
                  setStepIndex((prev) => (prev - 1) as WizardStepIndex)
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>이전</span>
              </button>
            ) : null}

            <button
              type="submit"
              {...({
                enterKeyHint: stepIndex < 2 ? 'next' : 'done',
              } as Record<string, string>)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-indigo-700"
            >
              {stepIndex < 2 ? (
                <>
                  <span>다음 단계</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>설정 완료하고 시작하기</span>
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </ModalDialog>
  );
}
