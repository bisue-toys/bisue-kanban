import { isValidIsoDate } from './filterRules';
import { sanitizeImportedMarkdown } from './markdownPolicy';
import {
  hasDuplicateTagNameInOverlappingScope,
  isTagApplicableToBoard,
  normalizeHexColor,
} from './tagRules';
import type {
  Board,
  Card,
  ChecklistGroup,
  ChecklistItem,
  KanbanBackupEnvelope,
  KanbanData,
  Line,
  Tag,
  TagScope,
  TargetSchedule,
  Workspace,
} from './types';

export type BackupParseResult =
  | { readonly ok: true; readonly data: KanbanData }
  | { readonly ok: false; readonly error: string };

export function createBackupEnvelope(
  data: KanbanData,
  exportedAt: string = new Date().toISOString(),
): KanbanBackupEnvelope {
  return {
    app: 'bisue-kanban',
    schemaVersion: 1,
    exportedAt,
    data,
  };
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function readNonEmptyString(
  obj: Record<string, unknown>,
  key: string,
): string | null {
  const val = obj[key];
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseTimestampOrDefault(
  raw: unknown,
  fallbackIso: string,
): string | 'INVALID' {
  if (raw === undefined || raw === null || raw === '') {
    return fallbackIso;
  }
  if (typeof raw !== 'string') return 'INVALID';
  const trimmed = raw.trim();
  if (!trimmed || Number.isNaN(Date.parse(trimmed))) {
    return 'INVALID';
  }
  return trimmed;
}

function parseFiniteOrder(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function normalizeSequentialOrder<T extends { readonly order: number }>(
  items: readonly T[],
): T[] {
  return [...items]
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => a.item.order - b.item.order || a.idx - b.idx)
    .map(({ item }, normalizedIdx) => ({ ...item, order: normalizedIdx }));
}

function parseTargetSchedule(raw: unknown): TargetSchedule | null | 'INVALID' {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) return 'INVALID';

  if (raw.mode === 'single') {
    if (typeof raw.date !== 'string' || !isValidIsoDate(raw.date)) {
      return 'INVALID';
    }
    return { mode: 'single', date: raw.date };
  }

  if (raw.mode === 'range') {
    if (
      typeof raw.startDate !== 'string' ||
      typeof raw.endDate !== 'string' ||
      !isValidIsoDate(raw.startDate) ||
      !isValidIsoDate(raw.endDate)
    ) {
      return 'INVALID';
    }
    if (raw.startDate > raw.endDate) {
      return 'INVALID';
    }
    return {
      mode: 'range',
      startDate: raw.startDate,
      endDate: raw.endDate,
    };
  }

  return 'INVALID';
}

export function validateAndParseBackupJson(rawText: string): BackupParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: '유효한 JSON 파일 형식이 아닙니다.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: '백업 데이터 최상위 구조가 올바르지 않습니다.' };
  }

  // Accept either KanbanBackupEnvelope or direct KanbanData
  const dataCandidate = isRecord(parsed.data) ? parsed.data : parsed;
  const version = parsed.schemaVersion ?? dataCandidate.schemaVersion;

  if (version !== 1) {
    return {
      ok: false,
      error: `지원하지 않는 스키마 버전입니다. (schemaVersion: ${String(version)})`,
    };
  }

  if (
    !Array.isArray(dataCandidate.workspaces) ||
    !Array.isArray(dataCandidate.boards) ||
    !Array.isArray(dataCandidate.lines) ||
    !Array.isArray(dataCandidate.cards) ||
    !Array.isArray(dataCandidate.tags)
  ) {
    return {
      ok: false,
      error: '필수 데이터 컬렉션(workspaces, boards, lines, cards, tags)이 누락되었습니다.',
    };
  }

  const fallbackNowIso = new Date().toISOString();

  const workspaceIds = new Set<string>();
  const workspaces: Workspace[] = [];
  for (const item of dataCandidate.workspaces) {
    if (!isRecord(item)) {
      return { ok: false, error: '워크스페이스 항목 형식이 올바르지 않습니다.' };
    }
    const id = readNonEmptyString(item, 'id');
    const name = readNonEmptyString(item, 'name');
    if (!id || !name || workspaceIds.has(id)) {
      return { ok: false, error: '워크스페이스 ID 또는 이름이 유효하지 않거나 중복되었습니다.' };
    }
    const createdAt = parseTimestampOrDefault(item.createdAt, fallbackNowIso);
    if (createdAt === 'INVALID') {
      return { ok: false, error: '워크스페이스 생성 시각(createdAt) 형식이 올바르지 않습니다.' };
    }
    workspaceIds.add(id);
    workspaces.push({
      id,
      name,
      collapsed: Boolean(item.collapsed),
      order: parseFiniteOrder(item.order, workspaces.length),
      createdAt,
    });
  }

  const boardById = new Map<string, Board>();
  const boards: Board[] = [];
  for (const item of dataCandidate.boards) {
    if (!isRecord(item)) {
      return { ok: false, error: '보드 항목 형식이 올바르지 않습니다.' };
    }
    const id = readNonEmptyString(item, 'id');
    const workspaceId = readNonEmptyString(item, 'workspaceId');
    const name = readNonEmptyString(item, 'name');
    if (!id || !workspaceId || !name || boardById.has(id)) {
      return { ok: false, error: '보드 필수 필드가 누락되었거나 중복된 ID가 있습니다.' };
    }
    if (!workspaceIds.has(workspaceId)) {
      return {
        ok: false,
        error: `보드가 존재하지 않는 워크스페이스(${workspaceId})를 참조하고 있습니다.`,
      };
    }
    const createdAt = parseTimestampOrDefault(item.createdAt, fallbackNowIso);
    if (createdAt === 'INVALID') {
      return { ok: false, error: '보드 생성 시각(createdAt) 형식이 올바르지 않습니다.' };
    }
    const board: Board = {
      id,
      workspaceId,
      name,
      compactView: Boolean(item.compactView),
      order: parseFiniteOrder(item.order, boards.length),
      createdAt,
    };
    boardById.set(id, board);
    boards.push(board);
  }

  const lineById = new Map<string, Line>();
  const lines: Line[] = [];
  for (const item of dataCandidate.lines) {
    if (!isRecord(item)) {
      return { ok: false, error: '라인 항목 형식이 올바르지 않습니다.' };
    }
    const id = readNonEmptyString(item, 'id');
    const boardId = readNonEmptyString(item, 'boardId');
    const title = readNonEmptyString(item, 'title');
    if (!id || !boardId || !title || lineById.has(id)) {
      return { ok: false, error: '라인 필수 필드가 누락되었거나 중복된 ID가 있습니다.' };
    }
    if (!boardById.has(boardId)) {
      return {
        ok: false,
        error: `라인이 존재하지 않는 보드(${boardId})를 참조하고 있습니다.`,
      };
    }
    const line: Line = {
      id,
      boardId,
      title,
      order: parseFiniteOrder(item.order, lines.length),
    };
    lineById.set(id, line);
    lines.push(line);
  }

  const tagById = new Map<string, Tag>();
  const tags: Tag[] = [];
  for (const item of dataCandidate.tags) {
    if (!isRecord(item) || !isRecord(item.scope)) {
      return { ok: false, error: '태그 또는 태그 범위 형식이 올바르지 않습니다.' };
    }
    const id = readNonEmptyString(item, 'id');
    const name = readNonEmptyString(item, 'name');
    const rawColor = typeof item.color === 'string' ? item.color : '';
    const color = normalizeHexColor(rawColor);
    if (!id || !name || !color || tagById.has(id)) {
      return { ok: false, error: '태그 ID, 이름 또는 HEX 색상값이 유효하지 않습니다.' };
    }

    let scope: TagScope;
    if (item.scope.type === 'global') {
      scope = { type: 'global' };
    } else if (item.scope.type === 'workspace') {
      const wsId = readNonEmptyString(item.scope, 'workspaceId');
      if (!wsId || !workspaceIds.has(wsId)) {
        return { ok: false, error: '워크스페이스 태그가 존재하지 않는 워크스페이스를 참조합니다.' };
      }
      scope = { type: 'workspace', workspaceId: wsId };
    } else if (item.scope.type === 'board') {
      const wsId = readNonEmptyString(item.scope, 'workspaceId');
      const bdId = readNonEmptyString(item.scope, 'boardId');
      const targetBoard = bdId ? boardById.get(bdId) : undefined;
      if (!wsId || !bdId || !targetBoard || targetBoard.workspaceId !== wsId) {
        return { ok: false, error: '보드 태그의 소속 워크스페이스·보드 참조가 일치하지 않습니다.' };
      }
      scope = { type: 'board', workspaceId: wsId, boardId: bdId };
    } else {
      return { ok: false, error: '알 수 없는 태그 범위 유형입니다.' };
    }

    if (hasDuplicateTagNameInOverlappingScope(tags, name, scope)) {
      return {
        ok: false,
        error: `중첩되는 범위 내에 동일한 이름의 중복 태그("${name}")가 포함되어 있습니다.`,
      };
    }

    const tagCreatedAt = parseTimestampOrDefault(item.createdAt, fallbackNowIso);
    if (tagCreatedAt === 'INVALID') {
      return { ok: false, error: '태그 생성 시각(createdAt) 형식이 올바르지 않습니다.' };
    }

    const tag: Tag = {
      id,
      name,
      color,
      scope,
      createdAt: tagCreatedAt,
    };
    tagById.set(id, tag);
    tags.push(tag);
  }

  const cardIds = new Set<string>();
  const checklistGroupIds = new Set<string>();
  const checklistItemIds = new Set<string>();
  const cards: Card[] = [];
  for (const item of dataCandidate.cards) {
    if (!isRecord(item)) {
      return { ok: false, error: '카드 항목 형식이 올바르지 않습니다.' };
    }
    const id = readNonEmptyString(item, 'id');
    const boardId = readNonEmptyString(item, 'boardId');
    const lineId = readNonEmptyString(item, 'lineId');
    const title = readNonEmptyString(item, 'title');
    if (!id || !boardId || !lineId || !title || cardIds.has(id)) {
      return { ok: false, error: '카드 필수 필드(id, boardId, lineId, title)가 유효하지 않습니다.' };
    }

    let archivedAt: string | null = null;
    if (item.archivedAt !== undefined && item.archivedAt !== null) {
      if (typeof item.archivedAt !== 'string') {
        return {
          ok: false,
          error: `카드("${title}")의 보관 시각(archivedAt) 형식이 올바르지 않습니다.`,
        };
      }
      const trimmedArchivedAt = item.archivedAt.trim();
      if (trimmedArchivedAt.length > 0) {
        if (Number.isNaN(Date.parse(trimmedArchivedAt))) {
          return {
            ok: false,
            error: `카드("${title}")의 보관 시각(archivedAt) 날짜 형식이 유효하지 않습니다.`,
          };
        }
        archivedAt = trimmedArchivedAt;
      }
    }
    const cardCreatedAt = parseTimestampOrDefault(
      item.createdAt,
      fallbackNowIso,
    );
    if (cardCreatedAt === 'INVALID') {
      return {
        ok: false,
        error: `카드("${title}")의 생성 시각(createdAt) 형식이 올바르지 않습니다.`,
      };
    }
    const archivedFromLineTitle =
      typeof item.archivedFromLineTitle === 'string' &&
      item.archivedFromLineTitle.trim().length > 0
        ? item.archivedFromLineTitle.trim()
        : undefined;

    const board = boardById.get(boardId);
    const line = lineById.get(lineId);
    if (!board || (!archivedAt && (!line || line.boardId !== boardId))) {
      return {
        ok: false,
        error: `카드("${title}")의 소속 보드와 라인 참조가 일치하지 않습니다.`,
      };
    }
    if (line && line.boardId !== boardId) {
      return {
        ok: false,
        error: `카드("${title}")의 소속 보드와 라인 참조가 일치하지 않습니다.`,
      };
    }

    const schedule = parseTargetSchedule(item.targetSchedule);
    if (schedule === 'INVALID') {
      return {
        ok: false,
        error: `카드("${title}")의 목표 일정 날짜 형식이 유효하지 않습니다.`,
      };
    }

    if (!Array.isArray(item.tagIds)) {
      return { ok: false, error: `카드("${title}")의 tagIds 배열이 누락되었습니다.` };
    }

    const validatedTagIds: string[] = [];
    const seenTags = new Set<string>();
    for (const rawTagId of item.tagIds) {
      if (typeof rawTagId !== 'string') {
        return { ok: false, error: '카드 태그 참조 ID가 문자열이 아닙니다.' };
      }
      const tag = tagById.get(rawTagId);
      if (!tag || !isTagApplicableToBoard(tag, board.workspaceId, board.id)) {
        return {
          ok: false,
          error: `카드("${title}")에 유효 범위를 벗어난 태그 ID가 포함되어 있습니다.`,
        };
      }
      if (!seenTags.has(rawTagId)) {
        seenTags.add(rawTagId);
        validatedTagIds.push(rawTagId);
      }
    }

    if (!Array.isArray(item.checklistGroups)) {
      return { ok: false, error: `카드("${title}")의 체크리스트 그룹 배열이 누락되었습니다.` };
    }

    const checklistGroups: ChecklistGroup[] = [];
    for (const rawGroup of item.checklistGroups) {
      if (!isRecord(rawGroup) || !Array.isArray(rawGroup.items)) {
        return { ok: false, error: '체크리스트 그룹 구조가 올바르지 않습니다.' };
      }
      const groupId = readNonEmptyString(rawGroup, 'id');
      const groupTitle = readNonEmptyString(rawGroup, 'title');
      if (!groupId || !groupTitle || checklistGroupIds.has(groupId)) {
        return {
          ok: false,
          error: '체크리스트 그룹 ID가 비어 있거나 중복되었습니다.',
        };
      }
      checklistGroupIds.add(groupId);
      const groupItems: ChecklistItem[] = [];
      for (const rawClItem of rawGroup.items) {
        if (!isRecord(rawClItem)) {
          return { ok: false, error: '체크리스트 항목 구조가 올바르지 않습니다.' };
        }
        const itemId = readNonEmptyString(rawClItem, 'id');
        const itemText = readNonEmptyString(rawClItem, 'text');
        if (!itemId || !itemText || checklistItemIds.has(itemId)) {
          return {
            ok: false,
            error: '체크리스트 항목 ID가 비어 있거나 중복되었습니다.',
          };
        }
        checklistItemIds.add(itemId);
        groupItems.push({
          id: itemId,
          text: itemText,
          completed: Boolean(rawClItem.completed),
        });
      }
      checklistGroups.push({
        id: groupId,
        title: groupTitle,
        items: groupItems,
      });
    }

    cardIds.add(id);
    cards.push({
      id,
      boardId,
      lineId,
      title,
      contentMarkdown:
        typeof item.contentMarkdown === 'string'
          ? sanitizeImportedMarkdown(item.contentMarkdown)
          : '',
      tagIds: validatedTagIds,
      checklistGroups,
      targetSchedule: schedule,
      order: parseFiniteOrder(item.order, cards.length),
      createdAt: cardCreatedAt,
      ...(archivedAt ? { archivedAt } : {}),
      ...(archivedAt && archivedFromLineTitle ? { archivedFromLineTitle } : {}),
    });
  }

  // Normalize sequential 0..N-1 order values per parent container
  const normalizedWorkspaces = normalizeSequentialOrder(workspaces);

  const normalizedBoards: Board[] = [];
  for (const ws of normalizedWorkspaces) {
    normalizedBoards.push(
      ...normalizeSequentialOrder(boards.filter((b) => b.workspaceId === ws.id)),
    );
  }

  const normalizedLines: Line[] = [];
  for (const bd of normalizedBoards) {
    normalizedLines.push(
      ...normalizeSequentialOrder(lines.filter((l) => l.boardId === bd.id)),
    );
  }

  const normalizedActiveOrders = new Map<string, number>();
  for (const ln of normalizedLines) {
    const activeInLine = normalizeSequentialOrder(
      cards.filter((c) => c.lineId === ln.id && !c.archivedAt),
    );
    for (const c of activeInLine) {
      normalizedActiveOrders.set(c.id, c.order);
    }
  }
  const normalizedCards = cards.map((c) => {
    const nextOrder = normalizedActiveOrders.get(c.id);
    return nextOrder !== undefined ? { ...c, order: nextOrder } : c;
  });

  return {
    ok: true,
    data: {
      schemaVersion: 1,
      workspaces: normalizedWorkspaces,
      boards: normalizedBoards,
      lines: normalizedLines,
      cards: normalizedCards,
      tags,
    },
  };
}

export type HydratedSnapshotValidationResult =
  | { readonly status: 'valid'; readonly data: KanbanData }
  | { readonly status: 'salvaged'; readonly data: KanbanData }
  | { readonly status: 'corrupted' };

/**
 * Validates an IndexedDB snapshot on startup hydration. If strict validation fails due to
 * recoverable referential drift (such as a dangling `tagId`, inverted date range, or orphaned child),
 * repairs the drift in place without discarding the user's workspaces, boards, lines, tags, or cards.
 */
export function salvageKanbanSnapshotFromStorage(
  raw: unknown,
): HydratedSnapshotValidationResult {
  try {
    const strict = validateAndParseBackupJson(
      JSON.stringify(createBackupEnvelope(raw as KanbanData)),
    );
    if (strict.ok) {
      return { status: 'valid', data: strict.data };
    }
  } catch {
    // Fall through to best-effort salvage
  }

  if (!isRecord(raw)) {
    return { status: 'corrupted' };
  }

  const rawWs: unknown[] | null = Array.isArray(raw.workspaces)
    ? raw.workspaces
    : null;
  const rawBoards: unknown[] | null = Array.isArray(raw.boards)
    ? raw.boards
    : null;
  const rawLines: unknown[] | null = Array.isArray(raw.lines)
    ? raw.lines
    : null;
  const rawTags: unknown[] | null = Array.isArray(raw.tags) ? raw.tags : null;
  const rawCards: unknown[] | null = Array.isArray(raw.cards)
    ? raw.cards
    : null;
  if (!rawWs || !rawBoards || !rawLines || !rawTags || !rawCards) {
    return { status: 'corrupted' };
  }

  try {
    const fallbackIso = new Date().toISOString();
    const safeTimestamp = (value: unknown): string => {
      const parsed = parseTimestampOrDefault(value, fallbackIso);
      return parsed === 'INVALID' ? fallbackIso : parsed;
    };

    const seenWs = new Set<string>();
    const cleanWs = rawWs.filter((w: unknown): w is Record<string, unknown> => {
      if (!isRecord(w)) return false;
      const id = readNonEmptyString(w, 'id');
      const name = readNonEmptyString(w, 'name');
      if (!id || !name || seenWs.has(id)) return false;
      seenWs.add(id);
      return true;
    });

    const seenBoards = new Set<string>();
    const boardWsMap = new Map<string, string>();
    const cleanBoards = rawBoards.filter(
      (b: unknown): b is Record<string, unknown> => {
        if (!isRecord(b)) return false;
        const id = readNonEmptyString(b, 'id');
        const wsId = readNonEmptyString(b, 'workspaceId');
        const name = readNonEmptyString(b, 'name');
        if (!id || !wsId || !name || seenBoards.has(id) || !seenWs.has(wsId)) {
          return false;
        }
        seenBoards.add(id);
        boardWsMap.set(id, wsId);
        return true;
      },
    );

    const seenLines = new Set<string>();
    const lineBoardMap = new Map<string, string>();
    const cleanLines = rawLines.filter(
      (l: unknown): l is Record<string, unknown> => {
        if (!isRecord(l)) return false;
        const id = readNonEmptyString(l, 'id');
        const bdId = readNonEmptyString(l, 'boardId');
        const title = readNonEmptyString(l, 'title');
        if (!id || !bdId || !title || seenLines.has(id) || !seenBoards.has(bdId)) {
          return false;
        }
        seenLines.add(id);
        lineBoardMap.set(id, bdId);
        return true;
      },
    );

    const seenTagIds = new Set<string>();
    const cleanTags: Tag[] = [];
    for (const t of rawTags) {
      if (!isRecord(t)) continue;
      const id = readNonEmptyString(t, 'id');
      const name = readNonEmptyString(t, 'name');
      const color =
        typeof t.color === 'string' ? normalizeHexColor(t.color) : null;
      if (!id || !name || !color || seenTagIds.has(id) || !isRecord(t.scope)) {
        continue;
      }
      const st = t.scope.type;
      let scope: TagScope | null = null;
      if (st === 'global') {
        scope = { type: 'global' };
      } else if (st === 'workspace') {
        const wsId = readNonEmptyString(t.scope, 'workspaceId');
        if (wsId && seenWs.has(wsId)) {
          scope = { type: 'workspace', workspaceId: wsId };
        }
      } else if (st === 'board') {
        const wsId = readNonEmptyString(t.scope, 'workspaceId');
        const bdId = readNonEmptyString(t.scope, 'boardId');
        if (wsId && bdId && boardWsMap.get(bdId) === wsId) {
          scope = { type: 'board', workspaceId: wsId, boardId: bdId };
        }
      }
      if (
        !scope ||
        hasDuplicateTagNameInOverlappingScope(cleanTags, name, scope)
      ) {
        continue;
      }
      seenTagIds.add(id);
      cleanTags.push({
        id,
        name,
        color,
        scope,
        createdAt: safeTimestamp(t.createdAt),
      });
    }
    const tagById = new Map(cleanTags.map((t) => [t.id, t]));

    const seenCards = new Set<string>();
    const seenGroupIds = new Set<string>();
    const seenItemIds = new Set<string>();
    const cleanCards: Record<string, unknown>[] = [];

    for (const c of rawCards) {
      if (!isRecord(c)) continue;
      const id = readNonEmptyString(c, 'id');
      const bdId = readNonEmptyString(c, 'boardId');
      const lnId = readNonEmptyString(c, 'lineId');
      const title = readNonEmptyString(c, 'title');
      const wsId = bdId ? boardWsMap.get(bdId) : undefined;
      if (!id || !bdId || !wsId || !lnId || !title || seenCards.has(id)) {
        continue;
      }
      const archivedRaw = readNonEmptyString(c, 'archivedAt');
      const validArchivedAt =
        archivedRaw && !Number.isNaN(Date.parse(archivedRaw))
          ? archivedRaw
          : undefined;
      const lineOwner = lineBoardMap.get(lnId);
      if (
        validArchivedAt
          ? lineOwner !== undefined && lineOwner !== bdId
          : lineOwner !== bdId
      ) {
        continue;
      }

      const rawTids = Array.isArray(c.tagIds) ? c.tagIds : [];
      const validTids: string[] = [];
      const seenCardTids = new Set<string>();
      for (const tid of rawTids) {
        if (typeof tid !== 'string' || seenCardTids.has(tid)) continue;
        const tag = tagById.get(tid);
        if (tag && isTagApplicableToBoard(tag, wsId, bdId)) {
          seenCardTids.add(tid);
          validTids.push(tid);
        }
      }

      let repairedSchedule: unknown = null;
      if (isRecord(c.targetSchedule)) {
        if (
          c.targetSchedule.mode === 'single' &&
          typeof c.targetSchedule.date === 'string' &&
          isValidIsoDate(c.targetSchedule.date)
        ) {
          repairedSchedule = { mode: 'single', date: c.targetSchedule.date };
        } else if (
          c.targetSchedule.mode === 'range' &&
          typeof c.targetSchedule.startDate === 'string' &&
          typeof c.targetSchedule.endDate === 'string' &&
          isValidIsoDate(c.targetSchedule.startDate) &&
          isValidIsoDate(c.targetSchedule.endDate)
        ) {
          const [s, e] =
            c.targetSchedule.startDate <= c.targetSchedule.endDate
              ? [c.targetSchedule.startDate, c.targetSchedule.endDate]
              : [c.targetSchedule.endDate, c.targetSchedule.startDate];
          repairedSchedule = { mode: 'range', startDate: s, endDate: e };
        }
      }

      const cleanGroups: Record<string, unknown>[] = [];
      if (Array.isArray(c.checklistGroups)) {
        for (const g of c.checklistGroups) {
          if (!isRecord(g)) continue;
          const gid = readNonEmptyString(g, 'id');
          const gtitle = readNonEmptyString(g, 'title');
          if (!gid || !gtitle || seenGroupIds.has(gid) || !Array.isArray(g.items)) {
            continue;
          }
          seenGroupIds.add(gid);
          const cleanItems: Record<string, unknown>[] = [];
          for (const it of g.items) {
            if (!isRecord(it)) continue;
            const iid = readNonEmptyString(it, 'id');
            const itext = readNonEmptyString(it, 'text');
            if (!iid || !itext || seenItemIds.has(iid)) continue;
            seenItemIds.add(iid);
            cleanItems.push({
              id: iid,
              text: itext,
              completed: Boolean(it.completed),
            });
          }
          cleanGroups.push({ id: gid, title: gtitle, items: cleanItems });
        }
      }

      const archivedFromLineTitle = readNonEmptyString(
        c,
        'archivedFromLineTitle',
      );
      seenCards.add(id);
      cleanCards.push({
        id,
        boardId: bdId,
        lineId: lnId,
        title,
        contentMarkdown:
          typeof c.contentMarkdown === 'string' ? c.contentMarkdown : '',
        tagIds: validTids,
        checklistGroups: cleanGroups,
        targetSchedule: repairedSchedule,
        order: parseFiniteOrder(c.order, cleanCards.length),
        createdAt: safeTimestamp(c.createdAt),
        ...(validArchivedAt ? { archivedAt: validArchivedAt } : {}),
        ...(validArchivedAt && archivedFromLineTitle
          ? { archivedFromLineTitle }
          : {}),
      });
    }

    const candidate = {
      schemaVersion: 1,
      exportedAt: fallbackIso,
      workspaces: cleanWs.map((w, idx) => ({
        id: w.id,
        name: w.name,
        collapsed: Boolean(w.collapsed),
        order: parseFiniteOrder(w.order, idx),
        createdAt: safeTimestamp(w.createdAt),
      })),
      boards: cleanBoards.map((b, idx) => ({
        id: b.id,
        workspaceId: b.workspaceId,
        name: b.name,
        compactView: Boolean(b.compactView),
        order: parseFiniteOrder(b.order, idx),
        createdAt: safeTimestamp(b.createdAt),
      })),
      lines: cleanLines.map((l, idx) => ({
        id: l.id,
        boardId: l.boardId,
        title: l.title,
        order: parseFiniteOrder(l.order, idx),
      })),
      tags: cleanTags,
      cards: cleanCards,
    };

    const rechecked = validateAndParseBackupJson(JSON.stringify(candidate));
    if (rechecked.ok) {
      return { status: 'salvaged', data: rechecked.data };
    }
  } catch {
    // Unrecoverable payload
  }

  return { status: 'corrupted' };
}
