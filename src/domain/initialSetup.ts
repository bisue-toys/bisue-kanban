export const INITIAL_SETUP_COMPLETED_STORAGE_KEY =
  'bisue-kanban:v1:initial-setup-completed';

export type InitialTagScopeChoice = 'global' | 'workspace' | 'board';

export interface RecommendedTagPreset {
  readonly key: string;
  readonly name: string;
  readonly color: string;
  readonly category: '우선순위 · 상태' | '업무 · 역할 분류';
  readonly defaultRecommended?: boolean;
}

export interface LineFlowPreset {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly titles: readonly string[];
}

export interface InitialSetupTagDraft {
  readonly key: string;
  readonly name: string;
  readonly color: string;
  readonly scopeType: InitialTagScopeChoice;
}

export interface InitialSetupStarterCardDraft {
  readonly key: string;
  readonly title: string;
  readonly tagKeys: readonly string[];
}

export interface InitialSetupPayload {
  readonly workspaceName: string;
  readonly boardName: string;
  readonly lineTitles: readonly string[];
  readonly tags: readonly InitialSetupTagDraft[];
  readonly starterCards: readonly InitialSetupStarterCardDraft[];
  readonly createdBoardId?: string;
}

export const WORKSPACE_NAME_SUGGESTIONS: readonly string[] = [
  '내 워크스페이스',
  '개인 프로젝트',
  '팀 업무 관리',
  '사이드 프로젝트',
  '학습 · 연구',
];

export const BOARD_NAME_SUGGESTIONS: readonly string[] = [
  '메인 칸반 보드',
  '스프린트 보드',
  '주간 업무 보드',
  '서비스 로드맵',
];

export const LINE_FLOW_PRESETS: readonly LineFlowPreset[] = [
  {
    id: 'standard-3',
    label: '기본 3단계',
    description: '가장 보편적인 할일 · 진행중 · 완료 흐름',
    titles: ['할일', '진행중', '완료'],
  },
  {
    id: 'dev-5',
    label: '개발 · 협업 5단계',
    description: '백로그와 검수/QA 단계를 세분화한 흐름',
    titles: ['백로그', '할일', '진행중', '검수/QA', '완료'],
  },
  {
    id: 'simple-3',
    label: '심플 3단계',
    description: '대기 · 진행 · 완료 중심의 간결한 흐름',
    titles: ['대기', '진행', '완료'],
  },
];

export const RECOMMENDED_INITIAL_TAGS: readonly RecommendedTagPreset[] = [
  {
    key: 'rec-urgent',
    name: '긴급',
    color: '#EF4444',
    category: '우선순위 · 상태',
    defaultRecommended: true,
  },
  {
    key: 'rec-important',
    name: '중요',
    color: '#F97316',
    category: '우선순위 · 상태',
  },
  {
    key: 'rec-hold',
    name: '보류',
    color: '#64748B',
    category: '우선순위 · 상태',
  },
  {
    key: 'rec-plan',
    name: '기획',
    color: '#2563EB',
    category: '업무 · 역할 분류',
    defaultRecommended: true,
  },
  {
    key: 'rec-design',
    name: '디자인',
    color: '#EC4899',
    category: '업무 · 역할 분류',
  },
  {
    key: 'rec-dev',
    name: '개발',
    color: '#16A34A',
    category: '업무 · 역할 분류',
    defaultRecommended: true,
  },
  {
    key: 'rec-bug',
    name: '버그',
    color: '#DC2626',
    category: '업무 · 역할 분류',
  },
  {
    key: 'rec-qa',
    name: '검수/QA',
    color: '#7C3AED',
    category: '업무 · 역할 분류',
  },
  {
    key: 'rec-doc',
    name: '문서',
    color: '#0D9488',
    category: '업무 · 역할 분류',
  },
  {
    key: 'rec-meeting',
    name: '회의',
    color: '#CA8A04',
    category: '업무 · 역할 분류',
  },
];

export const CUSTOM_TAG_COLOR_SWATCHES: readonly string[] = [
  '#2563EB',
  '#16A34A',
  '#EF4444',
  '#F97316',
  '#7C3AED',
  '#EC4899',
  '#0D9488',
  '#CA8A04',
  '#4F46E5',
  '#475569',
];

export const STARTER_CARD_SUGGESTIONS: readonly string[] = [
  '이번 주 핵심 목표 정리하기',
  '주요 요구사항 및 목표 일정 점검',
  '우선순위 작업 목록 분류하기',
];

export function hasCompletedInitialSetup(
  storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !==
  'undefined'
    ? localStorage
    : undefined,
): boolean {
  try {
    return storage?.getItem(INITIAL_SETUP_COMPLETED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markInitialSetupCompleted(
  storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage !==
  'undefined'
    ? localStorage
    : undefined,
): void {
  try {
    storage?.setItem(INITIAL_SETUP_COMPLETED_STORAGE_KEY, '1');
  } catch {
    // Ignore restricted storage environments
  }
}

export function resetInitialSetupCompletion(
  storage: Pick<Storage, 'removeItem'> | undefined = typeof localStorage !==
  'undefined'
    ? localStorage
    : undefined,
): void {
  try {
    storage?.removeItem(INITIAL_SETUP_COMPLETED_STORAGE_KEY);
  } catch {
    // Ignore restricted storage environments
  }
}

export function isPristineInitialWorkspace(data: {
  readonly workspaces: readonly { readonly name?: string }[];
  readonly boards: readonly { readonly name?: string }[];
  readonly lines?: readonly { readonly title: string; readonly order: number }[];
  readonly cards: readonly unknown[];
  readonly tags: readonly unknown[];
}): boolean {
  if (
    data.workspaces.length !== 1 ||
    data.boards.length !== 1 ||
    data.cards.length !== 0 ||
    data.tags.length !== 0
  ) {
    return false;
  }

  const wsName = data.workspaces[0]?.name;
  if (wsName !== undefined && wsName !== '내 워크스페이스') {
    return false;
  }

  const bdName = data.boards[0]?.name;
  if (bdName !== undefined && bdName !== '기본 칸반 보드') {
    return false;
  }

  if (data.lines !== undefined) {
    if (data.lines.length !== 3) return false;
    const sortedTitles = [...data.lines]
      .sort((a, b) => a.order - b.order)
      .map((l) => l.title);
    if (
      sortedTitles[0] !== '할일' ||
      sortedTitles[1] !== '진행중' ||
      sortedTitles[2] !== '완료'
    ) {
      return false;
    }
  }

  return true;
}

/**
 * Determines whether the post-tutorial Initial Setup Wizard should open
 * automatically after the tutorial ends or is skipped.
 * Tutorial skip/completion and Initial Setup skip/completion are tracked independently.
 */
export function shouldAutoOpenInitialSetup(params: {
  readonly initialSetupCompleted: boolean;
  readonly isPristineWorkspace: boolean;
}): boolean {
  return !params.initialSetupCompleted && params.isPristineWorkspace;
}

/**
 * Determines whether manually starting Initial Setup must precede with
 * a full site data reset (whenever initial setup was already completed/skipped
 * or the workspace is no longer completely empty).
 */
export function requiresResetBeforeManualInitialSetup(params: {
  readonly initialSetupCompleted: boolean;
  readonly isPristineWorkspace: boolean;
}): boolean {
  return params.initialSetupCompleted || !params.isPristineWorkspace;
}
