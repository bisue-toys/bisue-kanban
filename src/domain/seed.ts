import { createId } from './id';
import { isCardArchived, type KanbanData, type Line } from './types';

export const DEFAULT_LINE_TITLES: readonly [string, string, string] = [
  '할일',
  '진행중',
  '완료',
];

export function createDefaultLinesForBoard(boardId: string): Line[] {
  return DEFAULT_LINE_TITLES.map((title, index) => ({
    id: createId('ln'),
    boardId,
    title,
    order: index,
  }));
}

/**
 * Clean first-visit initial state: creates 1 starter workspace, 1 starter board,
 * and 3 empty default lines without forcing pre-populated dummy tags or dummy cards.
 */
export function createInitialKanbanData(
  nowIso: string = new Date().toISOString(),
): KanbanData {
  const workspaceId = createId('ws');
  const boardId = createId('bd');
  const defaultLines = createDefaultLinesForBoard(boardId);

  return {
    schemaVersion: 1,
    workspaces: [
      {
        id: workspaceId,
        name: '내 워크스페이스',
        collapsed: false,
        order: 0,
        createdAt: nowIso,
      },
    ],
    boards: [
      {
        id: boardId,
        workspaceId,
        name: '기본 칸반 보드',
        compactView: false,
        order: 0,
        createdAt: nowIso,
      },
    ],
    lines: defaultLines,
    tags: [],
    cards: [],
  };
}

/**
 * Ephemeral in-memory overlay shown ONLY while the interactive Onboarding Tutorial
 * is open on an empty workspace so card/modal spotlight steps can demonstrate real UI
 * without ever writing dummy tags or dummy cards to IndexedDB.
 */
export function createTutorialPreviewKanbanData(
  baseData: KanbanData,
  nowIso: string = new Date().toISOString(),
  preferredBoardId?: string | null,
): KanbanData {
  const targetBoard =
    (preferredBoardId
      ? baseData.boards.find((b) => b.id === preferredBoardId)
      : undefined) ?? baseData.boards[0];
  if (!targetBoard) {
    return baseData;
  }

  const hasActiveBoardCards = baseData.cards.some(
    (c) => c.boardId === targetBoard.id && !isCardArchived(c),
  );
  if (hasActiveBoardCards) {
    return baseData;
  }

  const boardLines = [...baseData.lines]
    .filter((l) => l.boardId === targetBoard.id)
    .sort((a, b) => a.order - b.order);
  const firstLine = boardLines[0];
  if (!firstLine) {
    return baseData;
  }

  const previewUrgentTagId = 'tg_tutorial_preview_urgent';
  const previewPlanTagId = 'tg_tutorial_preview_plan';
  const today = nowIso.slice(0, 10);

  const previewTags =
    baseData.tags.length > 0
      ? baseData.tags
      : [
          {
            id: previewUrgentTagId,
            name: '긴급 (예시)',
            color: '#EF4444',
            scope: { type: 'global' as const },
            createdAt: nowIso,
          },
          {
            id: previewPlanTagId,
            name: '기획 (예시)',
            color: '#2563EB',
            scope: { type: 'global' as const },
            createdAt: nowIso,
          },
        ];

  const attachedTagIds =
    baseData.tags.length > 0
      ? baseData.tags.slice(0, 2).map((t) => t.id)
      : [previewPlanTagId, previewUrgentTagId];

  return {
    ...baseData,
    tags: previewTags,
    cards: [
      ...baseData.cards,
      {
        id: 'cd_tutorial_preview_sample',
        boardId: targetBoard.id,
        lineId: firstLine.id,
        title: '[튜토리얼 예시] 프로젝트 요구사항 및 체크리스트 점검',
        contentMarkdown: [
          '### 튜토리얼 미리보기 카드',
          '> 이 카드는 기능 안내를 위한 **임시 미리보기**이며, 튜토리얼이 끝나면 자동으로 사라지고 **초기 데이터 맞춤 설정**으로 이어집니다.',
          '',
          '- 좌측 위지윅 마크다운 에디터에서 서식을 실시간 편집할 수 있습니다.',
          '- 우측에서 태그, 목표 일정(하루/구간), 그룹별 체크리스트를 관리합니다.',
        ].join('\n'),
        tagIds: attachedTagIds,
        checklistGroups: [
          {
            id: 'cg_tutorial_preview_1',
            title: '스펙 확인 필요',
            items: [
              {
                id: 'ci_tutorial_preview_1',
                text: '고객 처리 방향',
                completed: true,
              },
              {
                id: 'ci_tutorial_preview_2',
                text: 'POC 범위 확정',
                completed: true,
              },
              {
                id: 'ci_tutorial_preview_3',
                text: '보고서 양식 점검',
                completed: false,
              },
            ],
          },
          {
            id: 'cg_tutorial_preview_2',
            title: '작업 항목',
            items: [
              {
                id: 'ci_tutorial_preview_4',
                text: '화면 레이아웃 구성',
                completed: true,
              },
              {
                id: 'ci_tutorial_preview_5',
                text: '검수 테스트',
                completed: false,
              },
            ],
          },
        ],
        targetSchedule: {
          mode: 'range',
          startDate: today,
          endDate: today,
        },
        order: 0,
        createdAt: nowIso,
      },
    ],
  };
}

/**
 * Rich sample fixture generator used for domain/reducer unit tests.
 */
export function createSampleKanbanData(
  nowIso: string = new Date().toISOString(),
): KanbanData {
  const base = createInitialKanbanData(nowIso);
  const workspaceId = base.workspaces[0]!.id;
  const boardId = base.boards[0]!.id;
  const boardLines = base.lines.filter((l) => l.boardId === boardId);
  const todoLine = boardLines[0]!;
  const inProgressLine = boardLines[1]!;
  const doneLine = boardLines[2]!;

  const tagUrgentId = createId('tg');
  const tagPlanId = createId('tg');
  const tagDevId = createId('tg');
  const today = nowIso.slice(0, 10);

  return {
    ...base,
    tags: [
      {
        id: tagUrgentId,
        name: '긴급',
        color: '#EF4444',
        scope: { type: 'global' },
        createdAt: nowIso,
      },
      {
        id: tagPlanId,
        name: '기획',
        color: '#2563EB',
        scope: { type: 'workspace', workspaceId },
        createdAt: nowIso,
      },
      {
        id: tagDevId,
        name: '개발',
        color: '#16A34A',
        scope: { type: 'board', workspaceId, boardId },
        createdAt: nowIso,
      },
    ],
    cards: [
      {
        id: createId('cd'),
        boardId,
        lineId: todoLine.id,
        title: '요구사항 스펙 및 체크리스트 점검',
        contentMarkdown: '### 작업 안내\n- 초기 샘플 카드',
        tagIds: [tagPlanId, tagUrgentId],
        checklistGroups: [
          {
            id: createId('cg'),
            title: '스펙 확인 필요',
            items: [
              { id: createId('ci'), text: '고객 처리 방향', completed: true },
              { id: createId('ci'), text: '보고서 양식', completed: false },
            ],
          },
        ],
        targetSchedule: {
          mode: 'range',
          startDate: today,
          endDate: today,
        },
        order: 0,
        createdAt: nowIso,
      },
      {
        id: createId('cd'),
        boardId,
        lineId: inProgressLine.id,
        title: '칸반 보드 레이아웃 및 필터 구성',
        contentMarkdown: '필터 테스트',
        tagIds: [tagDevId],
        checklistGroups: [],
        targetSchedule: { mode: 'single', date: today },
        order: 0,
        createdAt: nowIso,
      },
      {
        id: createId('cd'),
        boardId,
        lineId: doneLine.id,
        title: '초기 워크스페이스 생성 완료',
        contentMarkdown: '',
        tagIds: [tagPlanId],
        checklistGroups: [],
        targetSchedule: null,
        order: 0,
        createdAt: nowIso,
      },
    ],
  };
}
