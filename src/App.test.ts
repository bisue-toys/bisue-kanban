import { describe, expect, it } from 'vitest';
import {
  createBackupEnvelope,
  validateAndParseBackupJson,
} from './domain/backupSchema';
import { createSampleKanbanData } from './domain/seed';

describe('backupSchema security & referential integrity', () => {
  it('rejects inverted targetSchedule (startDate > endDate) and duplicate checklist IDs on import', () => {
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
  });

  it('sanitizes XSS scripts, javascript: links, and Base64 data:image URIs when importing JSON backups', () => {
    const base = createSampleKanbanData('2026-12-09T00:00:00Z');
    const dirty = createBackupEnvelope({
      ...base,
      cards: base.cards.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              contentMarkdown: [
                '정상 본문',
                '<script>alert("xss")</script>',
                '<img src=" data:image/png;base64,AAAA" onerror="alert(1)" />',
                '[악성](javascript:alert(2))',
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
      expect(md).toContain('정상 본문');
      expect(md).toContain('![외부](https://example.com/clean.png)');
      expect(md).not.toContain('<script');
      expect(md).not.toContain('onerror');
      expect(md).not.toContain('javascript:');
      expect(md).not.toContain('data:image');
    }
  });
});
