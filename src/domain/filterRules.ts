import type { BoardFilterState, Card, TargetSchedule } from './types';

export const DEFAULT_BOARD_FILTER: BoardFilterState = {
  searchQuery: '',
  scheduleMode: 'all',
  customRangeStart: '',
  customRangeEnd: '',
  selectedTagIds: [],
  tagMatchMode: 'OR',
};

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

export function getTodayLocalIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidTargetSchedule(schedule: TargetSchedule): boolean {
  if (schedule.mode === 'single') {
    return isValidIsoDate(schedule.date);
  }
  return (
    isValidIsoDate(schedule.startDate) && isValidIsoDate(schedule.endDate)
  );
}

export function normalizeTargetSchedule(
  schedule: TargetSchedule,
): TargetSchedule {
  if (schedule.mode === 'single') {
    return schedule;
  }
  if (schedule.startDate <= schedule.endDate) {
    return schedule;
  }
  return {
    mode: 'range',
    startDate: schedule.endDate,
    endDate: schedule.startDate,
  };
}

function formatDotDate(isoDate: string): string {
  return isoDate.replaceAll('-', '.');
}

export function formatScheduleDisplay(schedule: TargetSchedule): string {
  const normalized = normalizeTargetSchedule(schedule);
  if (normalized.mode === 'single') {
    return formatDotDate(normalized.date);
  }
  return `${formatDotDate(normalized.startDate)} ~ ${formatDotDate(normalized.endDate)}`;
}

export function getScheduleBounds(schedule: TargetSchedule): {
  readonly start: string;
  readonly end: string;
} {
  const normalized = normalizeTargetSchedule(schedule);
  if (normalized.mode === 'single') {
    return { start: normalized.date, end: normalized.date };
  }
  return { start: normalized.startDate, end: normalized.endDate };
}

export function getWeekBoundsMondayToSunday(todayIso: string): {
  readonly weekStart: string;
  readonly weekEnd: string;
} {
  const [yStr, mStr, dStr] = todayIso.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = date.getUTCDay(); // 0 (Sun) .. 6 (Sat)
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() + diffToMonday);

  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);

  return {
    weekStart: monday.toISOString().slice(0, 10),
    weekEnd: sunday.toISOString().slice(0, 10),
  };
}

const PLAIN_TEXT_CACHE_MAX = 400;
const plainTextCache = new Map<string, string>();

export function stripMarkdownToPlainText(markdown: string): string {
  if (!markdown) return '';
  const cached = plainTextCache.get(markdown);
  if (cached !== undefined) {
    return cached;
  }

  // Extract fenced and inline code tokens first so snake_case / pointer identifiers (`VITE_BASE_PATH`, `a * b`) stay intact
  const preservedCodeTokens: string[] = [];
  const withCodePlaceholders = markdown
    .replace(/```[\w+-]*\n?([\s\S]*?)```/g, (_full, codeBody: string) => {
      const idx = preservedCodeTokens.push(codeBody) - 1;
      return ` @@KBCODETOKEN${idx}@@ `;
    })
    .replace(/`([^`\n]+)`/g, (_full, inlineCode: string) => {
      const idx = preservedCodeTokens.push(inlineCode) - 1;
      return ` @@KBCODETOKEN${idx}@@ `;
    });

  const stripped = withCodePlaceholders
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-z][a-z0-9-]*\b[^<>]*>/gi, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^\|?[\s:-]+\|[\s|:-]*$/gm, ' ')
    .replace(/\|/g, ' ')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/(^|[\s([{"'])\*([^*\n]+?)\*(?=$|[\s)\]}"'.,!?;:])/gm, '$1$2')
    .replace(/(^|[\s([{"'])_([^_\n]+?)_(?=$|[\s)\]}"'.,!?;:])/gm, '$1$2')
    // Unescape Turndown backslash-escaped punctuation (`\_`, `\[`, `\]`, `\*`, `\\`) outside code tokens
    .replace(/\\([\\`*_{}[\]()#+\-.!|~>])/g, '$1');

  const plain = stripped
    .replace(/@@KBCODETOKEN(\d+)@@/g, (_full, rawIdx: string) => {
      return preservedCodeTokens[Number(rawIdx)] ?? '';
    })
    .replace(/\s+/g, ' ')
    .trim();

  if (plainTextCache.size >= PLAIN_TEXT_CACHE_MAX) {
    const oldestKey = plainTextCache.keys().next().value;
    if (oldestKey !== undefined) {
      plainTextCache.delete(oldestKey);
    }
  }
  plainTextCache.set(markdown, plain);
  return plain;
}

export function matchesSearchQuery(card: Card, rawQuery: string): boolean {
  const query = rawQuery.trim().toLocaleLowerCase();
  if (!query) return true;

  if (card.title.toLocaleLowerCase().includes(query)) {
    return true;
  }
  const plainBody = stripMarkdownToPlainText(card.contentMarkdown).toLocaleLowerCase();
  return plainBody.includes(query);
}

export function matchesScheduleFilter(
  schedule: TargetSchedule | null,
  filter: BoardFilterState,
  todayIso: string,
): boolean {
  switch (filter.scheduleMode) {
    case 'all':
      return true;
    case 'unscheduled':
      return schedule === null;
    case 'overdue': {
      if (!schedule) return false;
      const { end } = getScheduleBounds(schedule);
      return end < todayIso;
    }
    case 'today': {
      if (!schedule) return false;
      const { start, end } = getScheduleBounds(schedule);
      return start <= todayIso && todayIso <= end;
    }
    case 'this_week': {
      if (!schedule) return false;
      const { start, end } = getScheduleBounds(schedule);
      const { weekStart, weekEnd } = getWeekBoundsMondayToSunday(todayIso);
      return start <= weekEnd && end >= weekStart;
    }
    case 'custom_range': {
      if (!schedule) return false;
      const { start, end } = getScheduleBounds(schedule);
      let rangeStart = filter.customRangeStart || '0000-01-01';
      let rangeEnd = filter.customRangeEnd || '9999-12-31';
      if (rangeStart > rangeEnd) {
        [rangeStart, rangeEnd] = [rangeEnd, rangeStart];
      }
      return start <= rangeEnd && end >= rangeStart;
    }
  }
}

export function matchesTagFilter(
  cardTagIds: readonly string[],
  selectedTagIds: readonly string[],
  matchMode: 'OR' | 'AND',
): boolean {
  if (selectedTagIds.length === 0) return true;
  const cardTagSet = new Set(cardTagIds);

  if (matchMode === 'AND') {
    return selectedTagIds.every((id) => cardTagSet.has(id));
  }
  return selectedTagIds.some((id) => cardTagSet.has(id));
}

export function isBoardFilterActive(filter: BoardFilterState): boolean {
  return (
    filter.searchQuery.trim().length > 0 ||
    filter.scheduleMode !== 'all' ||
    filter.selectedTagIds.length > 0
  );
}

export function filterCardsForBoard(
  cards: readonly Card[],
  filter: BoardFilterState,
  todayIso: string,
  tempExemptCardIds: ReadonlySet<string> = new Set(),
): Card[] {
  if (!isBoardFilterActive(filter)) {
    return [...cards];
  }

  return cards.filter((card) => {
    if (tempExemptCardIds.has(card.id)) {
      return true;
    }
    return (
      matchesSearchQuery(card, filter.searchQuery) &&
      matchesScheduleFilter(card.targetSchedule, filter, todayIso) &&
      matchesTagFilter(card.tagIds, filter.selectedTagIds, filter.tagMatchMode)
    );
  });
}
