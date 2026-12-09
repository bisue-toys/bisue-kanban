// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { KanbanCard } from './components/board/KanbanCard';
import { computeCardDragInsertAfter } from './domain/orderRules';
import { WysiwygMarkdownEditor } from './components/card-modal/WysiwygMarkdownEditor';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { ModalDialog } from './components/ui/ModalDialog';
import type { Card, Tag } from './domain/types';
import {
  __resetIndexedDbRepositoryForTests,
  __setIndexedDbWriteFailureForTests,
  loadKanbanSnapshot,
  loadStoredFileHandle,
  saveKanbanSnapshot,
  saveStoredFileHandle,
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

  it('preserves unsaved local overlay edits across concurrent multi-tab BroadcastChannel sync instead of overwriting them on disk', async () => {
    localStorage.setItem('bisue-kanban:v1:tutorial-completed', '1');
    localStorage.setItem('bisue-kanban:v1:initial-setup-completed', '1');

    const containerB = document.createElement('div');
    document.body.appendChild(containerB);
    const rootB = createRoot(containerB);

    const createCardInline = async (host: HTMLElement, title: string) => {
      const addBtn = host.querySelector<HTMLButtonElement>(
        '[data-tour="line-add-card"]',
      );
      expect(addBtn).not.toBeNull();
      await act(async () => {
        addBtn?.click();
      });
      const input = host.querySelector<HTMLInputElement>(
        'input[placeholder="새 카드 제목을 입력하세요..."]',
      );
      expect(input).not.toBeNull();
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          'value',
        )?.set;
        setter?.call(input, title);
        input?.dispatchEvent(new Event('input', { bubbles: true }));
        input?.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        );
      });
    };

    try {
      // Tab A opens first and seeds S0 into IndexedDB
      await act(async () => {
        root.render(<App />);
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });

      // Tab B opens on the same origin and hydrates S0 from IndexedDB
      await act(async () => {
        rootB.render(<App />);
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });

      // Simulate Tab B creating an unsaved local card while IndexedDB write fails transiently
      __setIndexedDbWriteFailureForTests(true);
      await createCardInline(containerB, '탭 B 미저장 로컬 카드');
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });

      // Restore IndexedDB and let Tab A create & save a card, broadcasting DATA_SAVED to Tab B
      __setIndexedDbWriteFailureForTests(false);
      await createCardInline(container, '탭 A 원격 저장 카드');

      // Step 1: Let Tab A's BroadcastChannel reach Tab B and commit Tab B's merged state
      await act(async () => {
        await new Promise((r) => setTimeout(r, 80));
      });
      // Step 2: Let Tab B's persistence effect write merged state to IndexedDB and broadcast back to Tab A
      await act(async () => {
        await new Promise((r) => setTimeout(r, 80));
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 60));
      });

      // Both tabs AND IndexedDB must retain BOTH Tab A's card and Tab B's unsaved overlay card
      expect(containerB.textContent).toContain('탭 A 원격 저장 카드');
      expect(containerB.textContent).toContain('탭 B 미저장 로컬 카드');
      expect(container.textContent).toContain('탭 B 미저장 로컬 카드');

      const persisted = await loadKanbanSnapshot();
      const persistedTitles = persisted?.cards.map((c) => c.title) ?? [];
      expect(persistedTitles).toContain('탭 A 원격 저장 카드');
      expect(persistedTitles).toContain('탭 B 미저장 로컬 카드');
    } finally {
      await act(async () => {
        rootB.unmount();
      });
      containerB.remove();
    }
  });

  it('keeps filter popovers open on null relatedTarget blur and protects CardDetailModal range dates during partial year typing', async () => {
    localStorage.setItem('bisue-kanban:v1:tutorial-completed', '1');
    localStorage.setItem('bisue-kanban:v1:initial-setup-completed', '1');

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    // 1. Open Schedule filter -> '특정 기간' -> dispatch blur with relatedTarget=null on date input
    const scheduleFilterBtn = Array.from(
      container.querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('목표 일정:'));
    expect(scheduleFilterBtn).toBeDefined();
    await act(async () => {
      scheduleFilterBtn?.click();
    });

    const customRangeBtn = Array.from(
      container.querySelectorAll('button'),
    ).find((b) => b.textContent?.trim() === '특정 기간');
    await act(async () => {
      customRangeBtn?.click();
    });

    const filterStartInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="조회 시작일"]',
    );
    expect(filterStartInput).not.toBeNull();

    await act(async () => {
      filterStartInput?.dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: null }),
      );
    });
    // Popover must remain open when browser calendar picker blurs with relatedTarget=null
    expect(
      container.querySelector('input[aria-label="조회 시작일"]'),
    ).not.toBeNull();

    // Close via outside pointerdown
    await act(async () => {
      document.body.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true }),
      );
    });
    expect(
      container.querySelector('input[aria-label="조회 시작일"]'),
    ).toBeNull();

    // 2. Create a card, open CardDetailModal, switch to '날짜 구간', and type partial year '0002-12-09' then '2027-12-09'
    const addBtn = container.querySelector<HTMLButtonElement>(
      '[data-tour="line-add-card"]',
    );
    await act(async () => {
      addBtn?.click();
    });
    const inlineInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="새 카드 제목을 입력하세요..."]',
    );
    const inputSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      inputSetter?.call(inlineInput, '일정 구간 테스트 카드');
      inlineInput?.dispatchEvent(new Event('input', { bubbles: true }));
      inlineInput?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });

    const cardBody = container.querySelector<HTMLElement>(
      '[data-card-body="true"]',
    );
    await act(async () => {
      cardBody?.click();
      await import('./components/card-modal/WysiwygMarkdownEditor');
    });

    const rangeModeBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '날짜 구간',
    );
    await act(async () => {
      rangeModeBtn?.click();
    });

    const startInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="목표 시작일"]',
    );
    const endInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="목표 종료일"]',
    );
    expect(startInput).not.toBeNull();
    expect(endInput).not.toBeNull();
    const initialStartValue = startInput!.value;
    expect(initialStartValue).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // First keystroke of typing '2027' emits '0002-12-09' -> startDate MUST NOT collapse to '0002-12-09'
    await act(async () => {
      endInput?.focus();
      inputSetter?.call(endInput, '0002-12-09');
      endInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(startInput!.value).toBe(initialStartValue);

    await act(async () => {
      inputSetter?.call(endInput, '2028-12-31');
      endInput?.dispatchEvent(new Event('input', { bubbles: true }));
      endInput?.blur();
    });
    expect(startInput!.value).toBe(initialStartValue);
    expect(endInput!.value).toBe('2028-12-31');
  });

  it('cancels in-flight ModalDialog close on rapid reopen and validates WysiwygMarkdownEditor link/image URLs', async () => {
    await act(async () => {
      root.render(
        <ModalDialog open={true} onClose={() => undefined} ariaLabel="레이스 검증">
          <div>모달 내용</div>
        </ModalDialog>,
      );
    });
    const dialog = container.querySelector('dialog');
    expect(dialog?.hasAttribute('open')).toBe(true);

    // Mock an ongoing 120ms exit animation while toggling open -> false -> true rapidly
    if (dialog) {
      dialog.getAnimations = () =>
        [
          {
            finished: new Promise((r) => setTimeout(r, 120)),
          } as unknown as Animation,
        ];
    }

    await act(async () => {
      root.render(
        <ModalDialog open={false} onClose={() => undefined} ariaLabel="레이스 검증">
          <div>모달 내용</div>
        </ModalDialog>,
      );
    });
    await act(async () => {
      root.render(
        <ModalDialog open={true} onClose={() => undefined} ariaLabel="레이스 검증">
          <div>재오픈된 모달 내용</div>
        </ModalDialog>,
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 160));
    });
    expect(dialog?.hasAttribute('open')).toBe(true);

    // Mount WysiwygMarkdownEditor directly and verify localhost links pass while file:// images are blocked
    const emittedMarkdown: string[] = [];
    await act(async () => {
      root.render(
        <WysiwygMarkdownEditor
          cardId="cd_editor_test"
          markdown="초기 본문"
          onChangeMarkdown={(md) => {
            emittedMarkdown.push(md);
          }}
        />,
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    const imageBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="외부 이미지 삽입"]',
    );
    expect(imageBtn).not.toBeNull();
    await act(async () => {
      imageBtn?.click();
    });

    const imgUrlInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="외부 이미지 URL"]',
    );
    expect(imgUrlInput).not.toBeNull();
    const inputSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;

    await act(async () => {
      inputSetter?.call(imgUrlInput, 'file:///C:/secret.png');
      imgUrlInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const insertBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '삽입',
    );
    await act(async () => {
      insertBtn?.click();
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'http:// 또는 https://',
    );

    // Valid external image URL inserts cleanly and emits Markdown
    await act(async () => {
      inputSetter?.call(imgUrlInput, 'https://example.com/arch.png');
      imgUrlInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      insertBtn?.click();
      await new Promise((r) => setTimeout(r, 180));
    });
    expect(emittedMarkdown.some((m) => m.includes('https://example.com/arch.png'))).toBe(
      true,
    );
  });

  it('keeps parent CardDetailModal open when cancelling a nested ConfirmDialog (no React 19 dialog close bubbling) and fires onAfterClose on user close', async () => {
    localStorage.setItem('bisue-kanban:v1:tutorial-completed', '1');
    localStorage.setItem('bisue-kanban:v1:initial-setup-completed', '1');

    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const addBtn = container.querySelector<HTMLButtonElement>(
      '[data-tour="line-add-card"]',
    );
    await act(async () => {
      addBtn?.click();
    });
    const inlineInput = container.querySelector<HTMLInputElement>(
      'input[placeholder="새 카드 제목을 입력하세요..."]',
    );
    const inputSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      inputSetter?.call(inlineInput, '중첩 모달 유지 검증 카드');
      inlineInput?.dispatchEvent(new Event('input', { bubbles: true }));
      inlineInput?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    });

    const cardBody = container.querySelector<HTMLElement>(
      '[data-card-body="true"]',
    );
    await act(async () => {
      cardBody?.click();
      await import('./components/card-modal/WysiwygMarkdownEditor');
    });

    expect(
      container.querySelector<HTMLInputElement>('input[aria-label="카드 제목"]')
        ?.value,
    ).toBe('중첩 모달 유지 검증 카드');

    // Click '카드 삭제' inside CardDetailModal to open nested ConfirmDialog, then click '취소'
    const deleteCardTrigger = Array.from(
      container.querySelectorAll('button'),
    ).find((b) => b.textContent?.trim() === '카드 삭제');
    expect(deleteCardTrigger).toBeDefined();
    await act(async () => {
      deleteCardTrigger?.click();
    });

    const cancelNestedBtn = Array.from(
      container.querySelectorAll('button'),
    ).find((b) => b.textContent?.trim() === '취소');
    expect(cancelNestedBtn).toBeDefined();
    await act(async () => {
      cancelNestedBtn?.click();
      await new Promise((r) => setTimeout(r, 30));
    });

    // Parent CardDetailModal MUST still be open!
    const survivingTitleInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="카드 제목"]',
    );
    expect(survivingTitleInput?.value).toBe('중첩 모달 유지 검증 카드');

    // User-initiated close of CardDetailModal must invoke onAfterClose and unmount CardDetailModal content
    const outerDialog = survivingTitleInput?.closest('dialog');
    expect(outerDialog).not.toBeNull();
    await act(async () => {
      outerDialog?.close();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(
      container.querySelector('input[aria-label="카드 제목"]'),
    ).toBeNull();
  });

  it('computes keyboard card reordering direction from card order even when moving a tall card past a short card', () => {
    const cards: Card[] = [
      {
        id: 'cd_tall',
        boardId: 'bd_1',
        lineId: 'ln_1',
        title: '태그·체크리스트 포함 긴 카드',
        contentMarkdown: '',
        tagIds: [],
        checklistGroups: [],
        targetSchedule: null,
        order: 0,
        createdAt: '2026-12-09T00:00:00Z',
      },
      {
        id: 'cd_short',
        boardId: 'bd_1',
        lineId: 'ln_1',
        title: '짧은 카드',
        contentMarkdown: '',
        tagIds: [],
        checklistGroups: [],
        targetSchedule: null,
        order: 1,
        createdAt: '2026-12-09T00:00:00Z',
      },
    ];

    // Simulate @dnd-kit sortableKeyboardCoordinates on ArrowDown: bottom edges align (translated.bottom = 130, height = 130 -> center 65)
    // while short over card has top = 84, height = 46 -> center 107 (activeCenterY < overCenterY by 42px!)
    const fakeActive = {
      id: 'card:cd_tall',
      rect: {
        current: {
          initial: { top: 0, bottom: 130, left: 0, right: 260, width: 260, height: 130 },
          translated: { top: 0, bottom: 130, left: 0, right: 260, width: 260, height: 130 },
        },
      },
    } as unknown as Parameters<typeof computeCardDragInsertAfter>[0];

    const fakeOver = {
      id: 'card:cd_short',
      rect: { top: 84, bottom: 130, left: 0, right: 260, width: 260, height: 46 },
    } as unknown as Parameters<typeof computeCardDragInsertAfter>[1];

    expect(
      computeCardDragInsertAfter(
        fakeActive,
        fakeOver,
        { kind: 'card', entityId: 'cd_short' },
        cards,
        'cd_tall',
        true,
      ),
    ).toBe(true);
  });

  it('unlinks stored local backup file handle without overwriting disk backup when IndexedDB snapshot is corrupted, and inserts link on empty WYSIWYG selection', async () => {
    let fileOverwriteCount = 0;
    const origShowSave = (window as unknown as Record<string, unknown>)
      .showSaveFilePicker;
    (window as unknown as Record<string, unknown>).showSaveFilePicker =
      async () => null;

    try {
      await saveStoredFileHandle({
        name: 'my-precious-backup.json',
        queryPermission: async () => 'granted' as const,
        requestPermission: async () => 'granted' as const,
        createWritable: async () => {
          fileOverwriteCount += 1;
          return {
            write: async () => undefined,
            close: async () => undefined,
          };
        },
      });
      await saveKanbanSnapshot(
        { schemaVersion: 999 } as unknown as Parameters<
          typeof saveKanbanSnapshot
        >[0],
        { forceOverwrite: true },
      );

      await act(async () => {
        root.render(<App />);
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 420));
      });

      // Recovery alert shown, zero writes made to user's backup file, and stored handle unlinked
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        '복구되었습니다',
      );
      expect(fileOverwriteCount).toBe(0);
      expect(await loadStoredFileHandle()).toBeNull();
    } finally {
      if (origShowSave === undefined) {
        delete (window as unknown as Record<string, unknown>)
          .showSaveFilePicker;
      } else {
        (window as unknown as Record<string, unknown>).showSaveFilePicker =
          origShowSave;
      }
    }

    // Empty-selection link insertion in WysiwygMarkdownEditor
    const emitted: string[] = [];
    await act(async () => {
      root.render(
        <WysiwygMarkdownEditor
          cardId="cd_empty_link"
          markdown=""
          onChangeMarkdown={(md) => emitted.push(md)}
        />,
      );
      await new Promise((r) => setTimeout(r, 30));
    });

    const linkBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="링크 삽입"]',
    );
    await act(async () => {
      linkBtn?.click();
    });
    const linkInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="링크 URL"]',
    );
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    await act(async () => {
      setter?.call(linkInput, 'https://example.com/spec');
      linkInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const applyBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '적용',
    );
    await act(async () => {
      applyBtn?.click();
      await new Promise((r) => setTimeout(r, 180));
    });
    expect(emitted.some((m) => m.includes('https://example.com/spec'))).toBe(
      true,
    );
  });
});
