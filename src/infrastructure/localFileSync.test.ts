import { describe, expect, it } from 'vitest';
import { validateAndParseBackupJson } from '../domain/backupSchema';
import { createInitialKanbanData } from '../domain/seed';
import {
  createLocalFileAutoWriter,
  isLocalFileSyncSupported,
  type SyncFileHandle,
} from './localFileSync';

describe('localFileSync', () => {
  it('detects showSaveFilePicker capability accurately', () => {
    expect(isLocalFileSyncSupported(undefined)).toBe(false);
    expect(isLocalFileSyncSupported({})).toBe(false);
    expect(
      isLocalFileSyncSupported({ showSaveFilePicker: async () => null }),
    ).toBe(true);
  });

  it('coalesces rapid edits and serializes createWritable calls without overlap', async () => {
    let activeWriters = 0;
    let maxConcurrentWriters = 0;
    const writtenPayloads: string[] = [];

    const mockHandle: SyncFileHandle = {
      name: 'kanban-auto.json',
      async createWritable() {
        activeWriters += 1;
        maxConcurrentWriters = Math.max(maxConcurrentWriters, activeWriters);
        let buffer = '';
        return {
          async write(chunk: string) {
            await new Promise((r) => setTimeout(r, 15));
            buffer = chunk;
          },
          async close() {
            writtenPayloads.push(buffer);
            activeWriters -= 1;
          },
        };
      },
    };

    const writer = createLocalFileAutoWriter(20);
    const seed1 = createInitialKanbanData('2026-12-08T00:00:00Z');
    const seed2 = {
      ...seed1,
      workspaces: [
        { ...seed1.workspaces[0]!, name: '최종 동기화 워크스페이스' },
      ],
    };

    // Rapid edits within debounce window -> coalesced to latest snapshot
    writer.scheduleWrite(mockHandle, seed1);
    writer.scheduleWrite(mockHandle, seed2);

    await new Promise((r) => setTimeout(r, 90));

    expect(maxConcurrentWriters).toBe(1);
    expect(writtenPayloads.length).toBe(1);

    const parsed = validateAndParseBackupJson(writtenPayloads[0]!);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.workspaces[0]?.name).toBe('최종 동기화 워크스페이스');
    }

    // cancelPending prevents queued writes from touching the file after disconnect/reset
    writer.scheduleWrite(mockHandle, seed1);
    writer.cancelPending();
    await new Promise((r) => setTimeout(r, 60));
    expect(writtenPayloads.length).toBe(1);
  });
});
