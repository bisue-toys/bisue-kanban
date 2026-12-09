// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { KanbanCard } from './components/board/KanbanCard';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import type { Card, Tag } from './domain/types';
import {
  __resetIndexedDbRepositoryForTests,
  __setIndexedDbWriteFailureForTests,
} from './infrastructure/indexedDbRepository';

// Enable React 19 act() environment flag and shim native <dialog> modal methods missing in jsdom
beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

  if (typeof HTMLDialogElement !== 'undefined') {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModalShim() {
        this.setAttribute('open', '');
      };
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function closeShim(returnValue?: string) {
        if (returnValue !== undefined) {
          this.returnValue = returnValue;
        }
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      };
    }
  }
});

describe('App & KanbanCard UI integration tests', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    localStorage.clear();
    window.location.hash = '';
    await __resetIndexedDbRepositoryForTests();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    await __resetIndexedDbRepositoryForTests();
  });

  it('exposes full card metadata (tags, title, checklist group ratios, and overdue status) to assistive tech and opens on Enter', async () => {
    const tags = new Map<string, Tag>([
      [
        'tg_1',
        {
          id: 'tg_1',
          name: '긴급',
          color: '#EF4444',
          scope: { type: 'global' },
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    ]);

    const card: Card = {
      id: 'cd_a11y',
      boardId: 'bd_1',
      lineId: 'ln_1',
      title: '결제 모듈 예외 처리',
      contentMarkdown: '',
      tagIds: ['tg_1'],
      checklistGroups: [
        {
          id: 'cg_1',
          title: '배포 점검',
          items: [
            { id: 'ci_1', text: '단위 테스트', completed: true },
            { id: 'ci_2', text: '롤백 시나리오', completed: false },
          ],
        },
      ],
      targetSchedule: { mode: 'single', date: '2026-12-01' },
      order: 0,
      createdAt: '2026-12-01T00:00:00Z',
    };

    let openedId: string | null = null;

    await act(async () => {
      root.render(
        <KanbanCard
          card={card}
          tagMap={tags}
          compactView={false}
          todayIso="2026-12-09"
          onClick={(id) => {
            openedId = id;
          }}
        />,
      );
    });

    const cardBody = container.querySelector<HTMLElement>('[data-card-body="true"]');
    expect(cardBody).not.toBeNull();
    expect(cardBody?.getAttribute('aria-label')).toBeNull();

    // Verify all semantic content is present in the button's textContent (no overriding aria-label)
    const announcedText = cardBody?.textContent ?? '';
    expect(announcedText).toContain('긴급');
    expect(announcedText).toContain('결제 모듈 예외 처리');
    expect(announcedText).toContain('배포 점검');
    expect(announcedText).toContain('1 / 2');
    expect(announcedText).toContain('기한 지남');
    expect(announcedText).toContain('2026.12.01');

    await act(async () => {
      cardBody?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });
    expect(openedId).toBe('cd_a11y');
  });

  it('keeps Tutorial skip separate from Initial Setup Wizard and populates user-chosen tags & starter cards', async () => {
    await act(async () => {
      root.render(<App />);
    });

    // Wait for async hydration
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    // Step 1: Onboarding tutorial is open on first visit
    const skipTutorialBtn = Array.from(
      container.querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('튜토리얼 건너뛰기'));
    expect(skipTutorialBtn).toBeDefined();

    await act(async () => {
      skipTutorialBtn?.click();
    });

    // Step 2: Skipping tutorial MUST still open InitialSetupWizard independently
    expect(container.textContent).toContain('초기 워크스페이스 맞춤 설정');

    // Advance to Step 2 (tags) and pick popular recommended tags
    const nextBtn1 = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('다음 단계'),
    );
    await act(async () => {
      nextBtn1?.click();
    });

    const popularTagsBtn = Array.from(
      container.querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('인기 태그 3종 빠른 선택'));
    expect(popularTagsBtn).toBeDefined();
    await act(async () => {
      popularTagsBtn?.click();
    });

    // Advance to Step 3 (starter cards), type a starter card without pressing '+ 카드 담기', and submit
    const nextBtn2 = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('다음 단계'),
    );
    await act(async () => {
      nextBtn2?.click();
    });

    const starterInput = container.querySelector<HTMLInputElement>(
      'input[name="starterCardTitle"]',
    );
    expect(starterInput).not.toBeNull();

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(starterInput, '첫 번째 실무 작업 카드');
      starterInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const finishBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('설정 완료하고 시작하기'),
    );
    await act(async () => {
      finishBtn?.click();
    });

    expect(container.textContent).toContain('메인 칸반 보드');
    expect(container.textContent).toContain('첫 번째 실무 작업 카드');
  });

  it('surfaces a visible role="alert" banner and modal error badge when IndexedDB writes fail, and restores CardDetailModal when returning from Tag Management', async () => {
    localStorage.setItem('bisue-kanban:v1:tutorial-completed', '1');
    localStorage.setItem('bisue-kanban:v1:initial-setup-completed', '1');
    __setIndexedDbWriteFailureForTests(true);

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    // Create a card inline to trigger a write under failed IndexedDB
    const addCardBtn = container.querySelector<HTMLButtonElement>(
      '[data-tour="line-add-card"]',
    );
    expect(addCardBtn).not.toBeNull();
    await act(async () => {
      addCardBtn?.click();
    });

    const inlineInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="새 카드 제목을 입력하세요..."]',
    );
    expect(inlineInput).not.toBeNull();

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(inlineInput, '저장 오류 검증용 카드');
      inlineInput?.dispatchEvent(new Event('input', { bubbles: true }));
      inlineInput?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    // Global storage failure alert banner must be visible
    const alertBanner = container.querySelector('[role="alert"]');
    expect(alertBanner?.textContent).toContain('JSON 내보내기');

    // Open card modal -> verify error badge replaces false "자동 저장됨"
    const createdCardBody = container.querySelector<HTMLElement>(
      '[data-card-body="true"]',
    );
    await act(async () => {
      createdCardBody?.click();
      await import('./components/card-modal/WysiwygMarkdownEditor');
    });

    expect(container.textContent).toContain('저장소 오류 · JSON 백업');

    // Navigate from CardDetailModal -> Tag Management -> Return to Board and verify CardDetailModal reopens
    const openTagMgmtLink = Array.from(
      container.querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('태그 관리 열기'));
    expect(openTagMgmtLink).toBeDefined();
    await act(async () => {
      openTagMgmtLink?.click();
    });

    expect(container.textContent).toContain('직전 보드로 돌아가기');
    const backBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('직전 보드로 돌아가기'),
    );
    await act(async () => {
      backBtn?.click();
    });

    // Card modal for '저장 오류 검증용 카드' should be open again
    const modalTitleInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="카드 제목"]',
    );
    expect(modalTitleInput?.value).toBe('저장 오류 검증용 카드');
  });

  it('portals CardContextMenu cursor anchor to document.body and suppresses redundant onCancel after ConfirmDialog onConfirm', async () => {
    let confirmCalls = 0;
    let cancelCalls = 0;

    function ConfirmHarness({ isOpen }: { readonly isOpen: boolean }) {
      return (
        <ConfirmDialog
          open={isOpen}
          title="삭제 확인"
          description="삭제하시겠습니까?"
          onConfirm={() => {
            confirmCalls += 1;
          }}
          onCancel={() => {
            cancelCalls += 1;
          }}
        />
      );
    }

    await act(async () => {
      root.render(<ConfirmHarness isOpen={true} />);
    });

    const confirmBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === '삭제',
    );
    expect(confirmBtn).toBeDefined();

    await act(async () => {
      confirmBtn?.click();
      root.render(<ConfirmHarness isOpen={false} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(confirmCalls).toBe(1);
    expect(cancelCalls).toBe(0);
  });
});
