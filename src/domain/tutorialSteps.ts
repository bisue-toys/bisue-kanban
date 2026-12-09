export const TUTORIAL_COMPLETED_STORAGE_KEY =
  'bisue-kanban:v1:tutorial-completed';

export type TutorialPlacement = 'center' | 'right' | 'bottom' | 'left' | 'top';

export interface TutorialSceneConfig {
  readonly view: 'board' | 'tags';
  readonly requireExpandedSidebar: boolean;
  readonly openSampleCardModal: boolean;
}

export interface TutorialStep {
  readonly id: string;
  readonly badge: string;
  readonly title: string;
  readonly description: string;
  readonly tips: readonly string[];
  readonly targetSelector: string | null;
  readonly placement: TutorialPlacement;
  readonly scene: TutorialSceneConfig;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'welcome',
    badge: '시작 가이드',
    title: 'Kanban Workspace에 오신 것을 환영합니다!',
    description:
      '별도의 회원가입이나 서버 DB 없이, 지금 사용 중인 브라우저(IndexedDB)에 모든 작업이 안전하게 자동 저장되는 칸반 보드입니다.',
    tips: [
      '모든 수정 내역은 별도 저장 버튼 없이 실시간 자동 저장됩니다.',
      '약 1분 만에 사이트의 모든 핵심 기능을 실제 화면과 함께 둘러볼 수 있습니다.',
    ],
    targetSelector: null,
    placement: 'center',
    scene: {
      view: 'board',
      requireExpandedSidebar: true,
      openSampleCardModal: false,
    },
  },
  {
    id: 'workspaces-boards',
    badge: '1. 프로젝트 & 보드',
    title: '워크스페이스와 칸반 보드 관리',
    description:
      '가장 큰 프로젝트 분류인 워크스페이스를 만들고, 그 아래에 여러 개의 칸반 보드를 추가해 업무별로 화면을 분리할 수 있습니다.',
    tips: [
      "'+ 추가'로 새 워크스페이스를, '+ 새 보드 추가'로 하위 보드를 즉시 생성합니다.",
      '상단 접기 버튼으로 사이드바를 접으면 칸반 보드를 훨씬 넓게 볼 수 있습니다.',
    ],
    targetSelector: '[data-tour="sidebar-workspaces"]',
    placement: 'right',
    scene: {
      view: 'board',
      requireExpandedSidebar: true,
      openSampleCardModal: false,
    },
  },
  {
    id: 'board-lines',
    badge: '2. 작업 단계(라인)',
    title: '라인 추가 · 수정 및 좌우 드래그 정렬',
    description:
      "새 보드를 생성하면 '할일 · 진행중 · 완료' 3개 라인이 기본 세팅되며, 업무 흐름에 맞춰 라인을 자유롭게 추가·변경할 수 있습니다.",
    tips: [
      "우측 끝 '+ 새 라인 추가' 버튼으로 원하는 단계를 늘릴 수 있습니다.",
      "라인 좌측 핸들(⋮⋮)을 드래그해 순서를 바꾸고, '⋯' 메뉴에서 이름 수정·삭제가 가능합니다.",
    ],
    targetSelector: '[data-tour="board-lines"]',
    placement: 'bottom',
    scene: {
      view: 'board',
      requireExpandedSidebar: true,
      openSampleCardModal: false,
    },
  },
  {
    id: 'inline-add-card',
    badge: '3. 빠른 작업 등록',
    title: '라인 우상단 버튼으로 즉시 카드 추가',
    description:
      "각 라인 우상단의 '+' 버튼을 누르면 해당 라인의 맨 위에 입력창이 바로 열리고 제목 입력 포커스가 이동합니다.",
    tips: [
      '제목을 입력하고 Enter(또는 바깥 클릭)를 누르면 즉시 카드가 생성됩니다.',
      '빈 상태로 포커스를 벗어나거나 Esc를 누르면 생성이 취소됩니다.',
    ],
    targetSelector: '[data-tour="line-add-card"]',
    placement: 'bottom',
    scene: {
      view: 'board',
      requireExpandedSidebar: true,
      openSampleCardModal: false,
    },
  },
  {
    id: 'kanban-card',
    badge: '4. 보드 카드 & 이동',
    title: '카드 요약 정보 확인 및 드래그 앤 드롭',
    description:
      '보드 화면의 카드에는 태그, 제목, 그룹별 체크리스트 달성률(A / B), 목표 일정이 한눈에 파악되도록 표시됩니다.',
    tips: [
      '카드를 마우스 우클릭(또는 우상단 ⋯ 클릭)하면 복제, 제목 수정, 태그 변경, 라인 이동, 보관함 이동을 즉시 실행할 수 있습니다.',
      '체크리스트 달성률(예: 2 / 3)에 마우스를 올리면 그룹명이 표시되며, 드래그로 카드 순서를 바꿀 수 있습니다.',
    ],
    targetSelector: '[data-tour="board-first-card"]',
    placement: 'right',
    scene: {
      view: 'board',
      requireExpandedSidebar: true,
      openSampleCardModal: false,
    },
  },
  {
    id: 'card-detail-modal',
    badge: '5. 카드 상세 모달',
    title: '대형 위지윅 마크다운 에디터 & 그룹 체크리스트',
    description:
      '카드를 클릭하면 열리는 상세 모달입니다. 좌측의 넓은 위지윅(WYSIWYG) 마크다운 에디터와 우측 속성 패널에서 모든 내용이 즉시 자동 저장됩니다.',
    tips: [
      '좌측 에디터에서 제목(H1~H3), 목록, 인용, 코드, 표, 링크를 실시간 서식으로 편집하세요.',
      '우측에서 태그 선택, 목표 일정(날짜 하루 또는 구간), 그룹별 체크리스트 항목을 관리할 수 있습니다.',
    ],
    targetSelector: '[data-tour="card-modal-editor"]',
    placement: 'right',
    scene: {
      view: 'board',
      requireExpandedSidebar: false,
      openSampleCardModal: true,
    },
  },
  {
    id: 'board-filters',
    badge: '6. 필터 & 간략화 보기',
    title: '검색 · 일정 · 다중 태그(OR/AND) 필터와 뷰 스위치',
    description:
      '보드 우상단 도구모음에서 조건에 맞는 카드만 골라 보거나 카드 표시 밀도를 전환할 수 있습니다.',
    tips: [
      '검색어, 6종 목표 일정, 다중 태그(OR 또는 AND 결합 조건 선택) 필터를 조합해 보세요.',
      "'보관함'에서 완료·보관된 카드를 조회·복원하고, '간략화 보기'로 카드를 컴팩트하게 모아볼 수 있습니다.",
    ],
    targetSelector: '[data-tour="board-toolbar"]',
    placement: 'bottom',
    scene: {
      view: 'board',
      requireExpandedSidebar: true,
      openSampleCardModal: false,
    },
  },
  {
    id: 'tag-management',
    badge: '7. 범위별 태그 관리',
    title: '전역 · 워크스페이스 · 보드 3단계 태그 관리',
    description:
      '태그는 전역(모든 보드), 워크스페이스 단위, 특정 보드 전용의 3가지 범위로 나누어 추가하고 원하는 색상(#HEX 포함)을 지정할 수 있습니다.',
    tips: [
      '태그의 범위 구분은 이 관리 화면에서만 표시되며, 카드 상세 모달에서는 사용 가능한 태그가 범위 구분 없이 깔끔하게 통합 노출됩니다.',
    ],
    targetSelector: '[data-tour="tag-create-bar"]',
    placement: 'bottom',
    scene: {
      view: 'tags',
      requireExpandedSidebar: true,
      openSampleCardModal: false,
    },
  },
  {
    id: 'backup-and-replay',
    badge: '8. 백업 & 초기 맞춤 설정',
    title: '로컬 자동 백업 · 가이드 및 초기 데이터 설정',
    description:
      '브라우저에 저장된 전체 데이터는 로컬 JSON 파일 자동 연결이나 수동 백업/복원으로 언제든 안전하게 보관할 수 있습니다.',
    tips: [
      "'로컬 파일 자동 연결 (.json)'로 내 PC 파일에 실시간 자동 백업하거나 'JSON 내보내기 / 가져오기'를 활용하세요.",
      "가이드를 마치면 곧바로 추천 태그와 보드 이름을 직접 고르는 '초기 워크스페이스 맞춤 설정'으로 이어집니다!",
    ],
    targetSelector: '[data-tour="sidebar-footer"]',
    placement: 'right',
    scene: {
      view: 'board',
      requireExpandedSidebar: true,
      openSampleCardModal: false,
    },
  },
];

export function hasCompletedTutorial(
  storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !==
  'undefined'
    ? localStorage
    : undefined,
): boolean {
  try {
    return storage?.getItem(TUTORIAL_COMPLETED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTutorialCompleted(
  storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage !==
  'undefined'
    ? localStorage
    : undefined,
): void {
  try {
    storage?.setItem(TUTORIAL_COMPLETED_STORAGE_KEY, '1');
  } catch {
    // Ignore restricted storage environments
  }
}

export function resetTutorialCompletion(
  storage: Pick<Storage, 'removeItem'> | undefined = typeof localStorage !==
  'undefined'
    ? localStorage
    : undefined,
): void {
  try {
    storage?.removeItem(TUTORIAL_COMPLETED_STORAGE_KEY);
  } catch {
    // Ignore restricted storage environments
  }
}

export interface RectBox {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export interface CoachmarkCoordinates {
  readonly top: number;
  readonly left: number;
}

export function computeCoachmarkPosition(
  targetRect: RectBox | null,
  viewport: { readonly width: number; readonly height: number },
  cardSize: { readonly width: number; readonly height: number },
  preferredPlacement: TutorialPlacement,
): CoachmarkCoordinates {
  const margin = 16;
  const gap = 14;

  const clamp = (val: number, min: number, max: number) =>
    Math.max(min, Math.min(Math.max(min, max), val));

  const centered: CoachmarkCoordinates = {
    top: clamp(
      Math.round((viewport.height - cardSize.height) / 2),
      margin,
      viewport.height - cardSize.height - margin,
    ),
    left: clamp(
      Math.round((viewport.width - cardSize.width) / 2),
      margin,
      viewport.width - cardSize.width - margin,
    ),
  };

  if (!targetRect || preferredPlacement === 'center') {
    return centered;
  }

  // On narrow/mobile screens (< 640px), dock the coachmark at the opposite vertical edge
  // from the spotlighted target so the highlighted UI remains unobstructed.
  if (viewport.width < 640) {
    const mobileMargin = 12;
    const effectiveWidth = Math.min(
      cardSize.width,
      viewport.width - mobileMargin * 2,
    );
    const targetCenterY = targetRect.top + targetRect.height / 2;
    const placeAtBottom = targetCenterY <= viewport.height * 0.48;
    const dockedTop = placeAtBottom
      ? viewport.height - cardSize.height - mobileMargin
      : mobileMargin;

    return {
      top: clamp(
        Math.round(dockedTop),
        mobileMargin,
        viewport.height - cardSize.height - mobileMargin,
      ),
      left: Math.max(
        mobileMargin,
        Math.round((viewport.width - effectiveWidth) / 2),
      ),
    };
  }

  let top = centered.top;
  let left = centered.left;

  const targetRight = targetRect.left + targetRect.width;
  const targetBottom = targetRect.top + targetRect.height;

  switch (preferredPlacement) {
    case 'right': {
      const fitsRight =
        targetRight + gap + cardSize.width <= viewport.width - margin;
      const fitsLeft = targetRect.left - gap - cardSize.width >= margin;
      const fitsBottom =
        targetBottom + gap + cardSize.height <= viewport.height - margin;
      if (fitsRight) {
        left = targetRight + gap;
        top = targetRect.top;
      } else if (fitsLeft) {
        left = targetRect.left - gap - cardSize.width;
        top = targetRect.top;
      } else if (fitsBottom) {
        left = targetRect.left;
        top = targetBottom + gap;
      } else {
        // On medium viewports (e.g. Step 5 spotlighting the left WYSIWYG editor inside CardDetailModal),
        // dock to the opposite right side of the viewport so the spotlighted editor stays visible.
        left = viewport.width - cardSize.width - margin;
        top = targetRect.top;
      }
      break;
    }
    case 'left': {
      const fitsLeft = targetRect.left - gap - cardSize.width >= margin;
      if (fitsLeft) {
        left = targetRect.left - gap - cardSize.width;
        top = targetRect.top;
      } else {
        left = targetRight + gap;
        top = targetRect.top;
      }
      break;
    }
    case 'bottom': {
      const fitsBottom =
        targetBottom + gap + cardSize.height <= viewport.height - margin;
      if (fitsBottom) {
        top = targetBottom + gap;
      } else {
        top = targetRect.top - gap - cardSize.height;
      }
      left = targetRect.left;
      break;
    }
    case 'top': {
      const fitsTop = targetRect.top - gap - cardSize.height >= margin;
      if (fitsTop) {
        top = targetRect.top - gap - cardSize.height;
      } else {
        top = targetBottom + gap;
      }
      left = targetRect.left;
      break;
    }
  }

  return {
    top: clamp(
      Math.round(top),
      margin,
      viewport.height - cardSize.height - margin,
    ),
    left: clamp(
      Math.round(left),
      margin,
      viewport.width - cardSize.width - margin,
    ),
  };
}
