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

  it('drains a newly linked flushImmediate job cleanly even when cancelPending was called during an in-flight write', async () => {
    const writesByFile: Array<{ file: string; payload: string }> = [];
    let successCount = 0;

    const makeSlowHandle = (name: string, delayMs: number): SyncFileHandle => ({
      name,
      async createWritable() {
        let buf = '';
        return {
          async write(chunk: string) {
            await new Promise((r) => setTimeout(r, delayMs));
            buf = chunk;
          },
          async close() {
            writesByFile.push({ file: name, payload: buf });
          },
        };
      },
    });

    const oldHandle = makeSlowHandle('old.json', 45);
    const newHandle = makeSlowHandle('new.json', 10);

    const writer = createLocalFileAutoWriter(10, {
      onWriteSuccess: () => {
        successCount += 1;
      },
    });

    const dataOld = createInitialKanbanData('2026-12-08T00:00:00Z');
    const dataNew = {
      ...dataOld,
      workspaces: [{ ...dataOld.workspaces[0]!, name: '신규 연결 파일 데이터' }],
    };

    // Start slow write on oldHandle without awaiting completion yet
    const firstPromise = writer.flushImmediate(oldHandle, dataOld);
    await new Promise((r) => setTimeout(r, 10));

    // User switches to newHandle while oldHandle write is still in flight
    writer.cancelPending();
    const secondSavedAt = await writer.flushImmediate(newHandle, dataNew);
    await firstPromise;

    expect(secondSavedAt).not.toBeNull();
    expect(successCount).toBe(1);
    expect(writesByFile.some((w) => w.file === 'new.json')).toBe(true);
    const latestNewWrite = writesByFile.find((w) => w.file === 'new.json')!;
    const parsed = validateAndParseBackupJson(latestNewWrite.payload);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.workspaces[0]?.name).toBe('신규 연결 파일 데이터');
    }
  });
});
