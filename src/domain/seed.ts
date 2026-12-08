import { createId } from './id';
import type { KanbanData, Line } from './types';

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

export function createInitialKanbanData(
  nowIso: string = new Date().toISOString(),
): KanbanData {
  const workspaceId = createId('ws');
  const boardId = createId('bd');
  const defaultLines = createDefaultLinesForBoard(boardId);
  const todoLine = defaultLines[0]!;
  const inProgressLine = defaultLines[1]!;
  const doneLine = defaultLines[2]!;

  const tagUrgentId = createId('tg');
  const tagPlanId = createId('tg');
  const tagDevId = createId('tg');

  const today = nowIso.slice(0, 10);

  return {
    schemaVersion: 1,
    workspaces: [
      {
        id: workspaceId,
        name: '기본 워크스페이스',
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
        contentMarkdown: [
          '### 작업 안내',
          '> 카드를 클릭해 **위지윅 마크다운 에디터**, **태그**, **목표 일정**, **그룹별 체크리스트**를 자유롭게 편집할 수 있습니다.',
          '',
          '- 라인 우상단 `+` 버튼으로 새 카드를 즉시 추가할 수 있습니다.',
          '- 좌측 하단에서 전체 데이터를 `JSON` 파일로 백업하거나 복원할 수 있습니다.',
        ].join('\n'),
        tagIds: [tagPlanId, tagUrgentId],
        checklistGroups: [
          {
            id: createId('cg'),
            title: '스펙 확인 필요',
            items: [
              { id: createId('ci'), text: '고객 처리 방향', completed: true },
              { id: createId('ci'), text: 'POC 범위', completed: true },
              { id: createId('ci'), text: '보고서 양식', completed: false },
            ],
          },
          {
            id: createId('cg'),
            title: '작업',
            items: [
              { id: createId('ci'), text: 'DB 설계 검토', completed: true },
              { id: createId('ci'), text: 'WEB 화면 구현', completed: false },
              { id: createId('ci'), text: '검수 테스트', completed: false },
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
        contentMarkdown: '우상단 검색·일정·다중 태그(`OR`/`AND`) 필터 및 간략화 보기 스위치를 테스트해 보세요.',
        tagIds: [tagDevId],
        checklistGroups: [
          {
            id: createId('cg'),
            title: '핵심 기능 확인',
            items: [
              { id: createId('ci'), text: '드래그 앤 드롭 이동', completed: true },
              { id: createId('ci'), text: '다중 태그 필터링', completed: false },
            ],
          },
        ],
        targetSchedule: {
          mode: 'single',
          date: today,
        },
        order: 0,
        createdAt: nowIso,
      },
      {
        id: createId('cd'),
        boardId,
        lineId: doneLine.id,
        title: '초기 워크스페이스 생성 완료',
        contentMarkdown: '브라우저 `IndexedDB`에 모든 변경사항이 자동 저장됩니다.',
        tagIds: [tagPlanId],
        checklistGroups: [],
        targetSchedule: null,
        order: 0,
        createdAt: nowIso,
      },
    ],
  };
}
