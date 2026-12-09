import { describe, expect, it } from 'vitest';
import {
  createBackupEnvelope,
  validateAndParseBackupJson,
} from './domain/backupSchema';
import {
  sanitizeImportedMarkdown,
  stripBase64ImagesFromMarkdown,
} from './domain/markdownPolicy';
import {
  createSampleKanbanData,
  createTutorialPreviewKanbanData,
} from './domain/seed';
import { kanbanReducer } from './state/kanbanReducer';

describe('backupSchema security & referential integrity', () => {
  it('rejects inverted targetSchedule, duplicate checklist IDs, and bogus archivedAt strings bypassing line checks', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');

    const invertedSchedule = {
      ...base,
      cards: base.cards.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              targetSchedule: {
                mode: 'range' as const,
                startDate: '2026-12-20',
                endDate: '2026-12-10',
              },
            }
          : c,
      ),
    };
    expect(
      validateAndParseBackupJson(JSON.stringify(invertedSchedule)).ok,
    ).toBe(false);

    const dupChecklistItem = {
      ...base,
      cards: base.cards.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              checklistGroups: [
                {
                  id: 'cg_dup_test',
                  title: '그룹',
                  items: [
                    { id: 'ci_same', text: '항목 1', completed: false },
                    { id: 'ci_same', text: '항목 2', completed: true },
                  ],
                },
              ],
            }
          : c,
      ),
    };
    expect(
      validateAndParseBackupJson(JSON.stringify(dupChecklistItem)).ok,
    ).toBe(false);

    const bogusArchivedAt = {
      ...base,
      cards: base.cards.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              lineId: 'ln_deleted_nonexistent',
              archivedAt: 'not-a-valid-date',
            }
          : c,
      ),
    };
    expect(validateAndParseBackupJson(JSON.stringify(bogusArchivedAt)).ok).toBe(
      false,
    );
  });

  it('sanitizes XSS scripts, javascript: links, and angle-bracket Base64 URIs while preserving prose on*= and code blocks', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');
    const dirty = createBackupEnvelope({
      ...base,
      cards: base.cards.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              contentMarkdown: [
                '정상 본문: one = 1, only = true',
                '[조회 링크](https://example.com/api?only=true)',
                '```html',
                '<script>const onClick = 1;</script>',
                '```',
                '<script>alert("xss")</script>',
                '<a href="javascript:alert(3)">우회 링크</a>',
                '<a href="&#106;avascript:alert(4)">엔티티 우회</a>',
                '<img/src=x/onerror=alert(5)>',
                '<img src=x onerror="alert(1>0)">',
                '<iframe src="javascript:alert(6)" title="a>b"></iframe>',
                '<img src=" data:image/png;base64,AAAA" onerror="alert(1)" />',
                '![앵글](<data:image/png;base64,BBBB>)',
                '[악성](javascript:alert(2))',
                '<https://example.com/docs?only=true>',
                '수식 비교: a < b && c > d',
                '![외부](https://example.com/clean.png)',
              ].join('\n'),
            }
          : c,
      ),
    });

    const parsed = validateAndParseBackupJson(JSON.stringify(dirty));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      const md = parsed.data.cards[0]!.contentMarkdown;
      expect(md).toContain('정상 본문: one = 1, only = true');
      expect(md).toContain('[조회 링크](https://example.com/api?only=true)');
      expect(md).toContain('<script>const onClick = 1;</script>');
      expect(md).toContain('<https://example.com/docs?only=true>');
      expect(md).toContain('수식 비교: a < b && c > d');
      expect(md).toContain('<a>우회 링크</a>');
      expect(md).toContain('<a>엔티티 우회</a>');
      expect(md).toContain('![외부](https://example.com/clean.png)');
      expect(md).not.toContain('alert("xss")');
      expect(md).not.toContain('alert(1>0)');
      expect(md).not.toContain('alert(5)');
      expect(md).not.toContain('<iframe');
      expect(md).not.toContain('onerror');
      expect(md).not.toContain('javascript:');
      expect(md).not.toContain('&#106;avascript');
      expect(md).not.toContain('data:image');
    }
  });

  it('prevents orphan entities in kanbanReducer when parent board/line no longer exists and keeps exported backup valid', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');
    const afterOrphanLine = kanbanReducer(base, {
      type: 'ADD_LINE',
      boardId: 'bd_deleted',
      title: '고아 라인',
    });
    expect(afterOrphanLine).toBe(base);

    const afterOrphanCard = kanbanReducer(base, {
      type: 'ADD_CARD_AT_TOP',
      boardId: base.boards[0]!.id,
      lineId: 'ln_deleted',
      title: '고아 카드',
    });
    expect(afterOrphanCard).toBe(base);

    const exported = JSON.stringify(createBackupEnvelope(afterOrphanCard));
    expect(validateAndParseBackupJson(exported).ok).toBe(true);
  });

  it('injects tutorial preview card when all existing board cards are archived', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');
    const allArchived = {
      ...base,
      cards: base.cards.map((c) => ({
        ...c,
        archivedAt: '2026-12-09T01:00:00Z',
      })),
    };
    const preview = createTutorialPreviewKanbanData(
      allArchived,
      '2026-12-09T02:00:00Z',
    );
    expect(
      preview.cards.some((c) => c.id === 'cd_tutorial_preview_sample'),
    ).toBe(true);
    expect(preview.cards.filter((c) => Boolean(c.archivedAt)).length).toBe(
      base.cards.length,
    );

    // Synthesizes ephemeral preview workspace/board/lines when user replays tutorial on an empty 0-line or 0-board workspace
    const emptyWorkspacePreview = createTutorialPreviewKanbanData(
      {
        schemaVersion: 1,
        workspaces: [],
        boards: [],
        lines: [],
        tags: [],
        cards: [],
      },
      '2026-12-09T02:00:00Z',
    );
    expect(emptyWorkspacePreview.workspaces.length).toBe(1);
    expect(emptyWorkspacePreview.boards.length).toBe(1);
    expect(emptyWorkspacePreview.lines.length).toBe(3);
    expect(
      emptyWorkspacePreview.cards.some(
        (c) => c.id === 'cd_tutorial_preview_sample',
      ),
    ).toBe(true);
  });

  it('processes adversarial unclosed bracket + backslash strings in linear O(N) time without ReDoS backtracking', () => {
    const adversarial = `[${'\\'.repeat(250)} and ![${'\\'.repeat(250)}`;
    const t0 = performance.now();
    const out1 = stripBase64ImagesFromMarkdown(adversarial);
    const out2 = sanitizeImportedMarkdown(adversarial);
    const elapsedMs = performance.now() - t0;

    expect(out1).toBe(adversarial);
    expect(out2).toBe(adversarial);
    expect(elapsedMs).toBeLessThan(100);
  });

  it('prevents CommonMark mismatched-backtick spans from bypassing XSS or Base64 sanitization while preserving matched multi-backtick spans', () => {
    const payload = [
      '`` <script>alert("bypass")</script> ![x](data:image/png;base64,AAAA) `',
      '`` const tpl = `<script>keepInsideCode</script>`; ``',
    ].join('\n\n');

    const cleaned = sanitizeImportedMarkdown(payload);
    expect(cleaned).not.toContain('alert("bypass")');
    expect(cleaned).not.toContain('data:image');
    expect(cleaned).toContain(
      '`` const tpl = `<script>keepInsideCode</script>`; ``',
    );
  });
});
