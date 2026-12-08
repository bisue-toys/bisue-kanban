export type TagScope =
  | { readonly type: 'global' }
  | { readonly type: 'workspace'; readonly workspaceId: string }
  | {
      readonly type: 'board';
      readonly workspaceId: string;
      readonly boardId: string;
    };

export interface Tag {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly scope: TagScope;
  readonly createdAt: string;
}

export type TargetSchedule =
  | { readonly mode: 'single'; readonly date: string }
  | {
      readonly mode: 'range';
      readonly startDate: string;
      readonly endDate: string;
    };

export interface ChecklistItem {
  readonly id: string;
  readonly text: string;
  readonly completed: boolean;
}

export interface ChecklistGroup {
  readonly id: string;
  readonly title: string;
  readonly items: readonly ChecklistItem[];
}

export interface Card {
  readonly id: string;
  readonly boardId: string;
  readonly lineId: string;
  readonly title: string;
  readonly contentMarkdown: string;
  readonly tagIds: readonly string[];
  readonly checklistGroups: readonly ChecklistGroup[];
  readonly targetSchedule: TargetSchedule | null;
  readonly order: number;
  readonly createdAt: string;
  readonly archivedAt?: string | null;
  readonly archivedFromLineTitle?: string;
}

export function isCardArchived(card: Pick<Card, 'archivedAt'>): boolean {
  return typeof card.archivedAt === 'string' && card.archivedAt.length > 0;
}

export interface Line {
  readonly id: string;
  readonly boardId: string;
  readonly title: string;
  readonly order: number;
}

export interface Board {
  readonly id: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly compactView: boolean;
  readonly order: number;
  readonly createdAt: string;
}

export interface Workspace {
  readonly id: string;
  readonly name: string;
  readonly collapsed: boolean;
  readonly order: number;
  readonly createdAt: string;
}

export interface KanbanData {
  readonly schemaVersion: 1;
  readonly workspaces: readonly Workspace[];
  readonly boards: readonly Board[];
  readonly lines: readonly Line[];
  readonly cards: readonly Card[];
  readonly tags: readonly Tag[];
}

export type ScheduleFilterMode =
  | 'all'
  | 'overdue'
  | 'today'
  | 'this_week'
  | 'custom_range'
  | 'unscheduled';

export type TagMatchMode = 'OR' | 'AND';

export interface BoardFilterState {
  readonly searchQuery: string;
  readonly scheduleMode: ScheduleFilterMode;
  readonly customRangeStart: string;
  readonly customRangeEnd: string;
  readonly selectedTagIds: readonly string[];
  readonly tagMatchMode: TagMatchMode;
}

export interface KanbanBackupEnvelope {
  readonly app: 'bisue-kanban';
  readonly schemaVersion: 1;
  readonly exportedAt: string;
  readonly data: KanbanData;
}
