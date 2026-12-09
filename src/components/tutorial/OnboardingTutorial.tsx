import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  X,
} from 'lucide-react';
import { sortByOrder } from '../../domain/orderRules';
import { isCardArchived } from '../../domain/types';
import {
  computeCoachmarkPosition,
  TUTORIAL_STEPS,
  type RectBox,
} from '../../domain/tutorialSteps';
import { useKanban } from '../../state/useKanban';

const CARD_WIDTH = 392;
const ESTIMATED_CARD_HEIGHT = 285;

export function OnboardingTutorial() {
  const {
    data,
    activeView,
    activeBoard,
    activeCardId,
    isTutorialOpen,
    openTagManagement,
    returnToBoardView,
    openCardModal,
    closeCardModal,
    ensureSidebarExpanded,
    collapseSidebar,
    dismissTutorial,
  } = useKanban();

  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cardBoxRef = useRef<HTMLDivElement | null>(null);
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasTutorialOpenRef = useRef(false);

  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [measuredCardHeight, setMeasuredCardHeight] = useState(
    ESTIMATED_CARD_HEIGHT,
  );

  // Reset to step 0 each time tutorial opens
  useEffect(() => {
    if (isTutorialOpen) {
      setStepIndex(0);
    }
  }, [isTutorialOpen]);

  const currentStep = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[0]!;
  const isFirstStep = stepIndex === 0;
  const isLastStep = stepIndex === TUTORIAL_STEPS.length - 1;

  // Orchestrate required app scene (expanded sidebar, board vs tag view, sample card modal)
  useEffect(() => {
    if (!isTutorialOpen) return;

    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768;
    const targetsSidebar =
      currentStep.targetSelector === '[data-tour="sidebar-workspaces"]' ||
      currentStep.targetSelector === '[data-tour="sidebar-footer"]';

    if (isNarrow) {
      if (targetsSidebar) {
        ensureSidebarExpanded();
      } else {
        collapseSidebar();
      }
    } else if (currentStep.scene.requireExpandedSidebar) {
      ensureSidebarExpanded();
    }

    if (currentStep.scene.view === 'tags') {
      if (activeView !== 'tags') {
        openTagManagement();
      }
      return;
    }

    if (activeView !== 'board') {
      returnToBoardView();
    }

    if (currentStep.scene.openSampleCardModal) {
      if (!activeCardId && activeBoard) {
        const boardLines = sortByOrder(
          data.lines.filter((l) => l.boardId === activeBoard.id),
        );
        let sampleCardId: string | null = null;
        for (const line of boardLines) {
          const firstInLine = sortByOrder(
            data.cards.filter(
              (c) => c.lineId === line.id && !isCardArchived(c),
            ),
          )[0];
          if (firstInLine) {
            sampleCardId = firstInLine.id;
            break;
          }
        }
        if (sampleCardId) {
          openCardModal(sampleCardId);
        }
      }
    } else if (activeCardId) {
      closeCardModal();
    }
  }, [
    isTutorialOpen,
    currentStep,
    activeView,
    activeBoard,
    activeCardId,
    data.lines,
    data.cards,
    ensureSidebarExpanded,
    collapseSidebar,
    openTagManagement,
    returnToBoardView,
    openCardModal,
    closeCardModal,
  ]);

  // Keep tutorial `<dialog>` mounted and as the topmost modal dialog in the browser top layer
  // even after a previewed lower `<dialog>` (such as CardDetailModal) calls `showModal()`,
  // and cleanly run `dialog.close()` on close/unmount so native focus restoration succeeds.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!isTutorialOpen) {
      wasTutorialOpenRef.current = false;
      if (dialog.open) {
        dialog.close();
      }
      return;
    }

    const justOpened = !wasTutorialOpenRef.current;
    wasTutorialOpenRef.current = true;
    let repromoted = false;

    if (!dialog.open) {
      dialog.showModal();
    } else if (activeCardId) {
      // CardDetailModal just opened via showModal(); re-promote tutorial dialog above it
      dialog.close();
      dialog.showModal();
      repromoted = true;
    }

    if (
      justOpened ||
      (repromoted && !dialog.contains(document.activeElement))
    ) {
      primaryBtnRef.current?.focus();
    }
  }, [isTutorialOpen, activeCardId, activeView]);

  useEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) {
        dialog.close();
      }
    };
  }, []);

  const measureTarget = useCallback(() => {
    if (typeof window === 'undefined') return;
    setViewport({ width: window.innerWidth, height: window.innerHeight });

    if (cardBoxRef.current) {
      const h = cardBoxRef.current.getBoundingClientRect().height;
      if (h > 0) setMeasuredCardHeight(h);
    }

    if (!currentStep.targetSelector) {
      setTargetRect(null);
      return;
    }

    const target = document.querySelector(currentStep.targetSelector);
    if (!target) {
      setTargetRect(null);
      return;
    }

    const rect = target.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setTargetRect(null);
      return;
    }

    const pad = 6;
    setTargetRect({
      top: Math.max(4, rect.top - pad),
      left: Math.max(4, rect.left - pad),
      width: Math.min(window.innerWidth - 8, rect.width + pad * 2),
      height: Math.min(window.innerHeight - 8, rect.height + pad * 2),
    });
  }, [currentStep.targetSelector]);

  useEffect(() => {
    if (!isTutorialOpen) return;

    const timer1 = window.setTimeout(measureTarget, 30);
    const timer2 = window.setTimeout(measureTarget, 140);

    let resizeObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;

    const bindTargetResizeObserver = () => {
      if (typeof ResizeObserver !== 'function' || !currentStep.targetSelector) {
        return;
      }
      const el = document.querySelector(currentStep.targetSelector);
      if (el) {
        resizeObserver?.disconnect();
        resizeObserver = new ResizeObserver(() => {
          measureTarget();
        });
        resizeObserver.observe(el);
      }
    };

    bindTargetResizeObserver();

    if (
      typeof MutationObserver === 'function' &&
      currentStep.targetSelector &&
      typeof document !== 'undefined'
    ) {
      mutationObserver = new MutationObserver(() => {
        bindTargetResizeObserver();
        measureTarget();
      });
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
    }

    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);

    return () => {
      window.clearTimeout(timer1);
      window.clearTimeout(timer2);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [
    isTutorialOpen,
    stepIndex,
    activeView,
    activeCardId,
    currentStep.targetSelector,
    measureTarget,
  ]);

  const handleNext = useCallback(() => {
    if (isLastStep) {
      dismissTutorial();
    } else {
      setStepIndex((idx) => Math.min(TUTORIAL_STEPS.length - 1, idx + 1));
    }
  }, [isLastStep, dismissTutorial]);

  const handlePrev = useCallback(() => {
    setStepIndex((idx) => Math.max(0, idx - 1));
  }, []);

  useEffect(() => {
    if (!isTutorialOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismissTutorial();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft' && !isFirstStep) {
        e.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isTutorialOpen, isFirstStep, handleNext, handlePrev, dismissTutorial]);

  const coachmarkPos = isTutorialOpen
    ? computeCoachmarkPosition(
        targetRect,
        viewport,
        { width: CARD_WIDTH, height: measuredCardHeight },
        currentStep.placement,
      )
    : { top: 16, left: 16 };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={isTutorialOpen ? titleId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        dismissTutorial();
      }}
      className="tutorial-dialog fixed inset-0 z-[9999] m-0 h-screen max-h-none w-screen max-w-none border-0 bg-transparent p-0 text-slate-900 outline-none open:block"
    >
      {isTutorialOpen ? (
        <>
      {/* Dimmed Backdrop / Spotlight Cutout */}
      {targetRect ? (
        <div
          aria-hidden="true"
          style={{
            top: `${targetRect.top}px`,
            left: `${targetRect.left}px`,
            width: `${targetRect.width}px`,
            height: `${targetRect.height}px`,
            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.52)',
          }}
          className="pointer-events-none fixed rounded-xl ring-2 ring-indigo-500 transition-[top,left,width,height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 bg-slate-900/55 backdrop-blur-[1.5px]"
        />
      )}

      {/* Interactive Coachmark Card */}
      <div
        ref={cardBoxRef}
        style={{
          top: `${coachmarkPos.top}px`,
          left: `${coachmarkPos.left}px`,
          width: `min(${CARD_WIDTH}px, calc(100vw - 2rem))`,
        }}
        className="fixed flex max-h-[60svh] flex-col gap-3 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl transition-[top,left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:max-h-none sm:gap-3.5 sm:overflow-visible sm:p-5"
      >
        {/* Top Row: Step Badge + Counter + Skip/Close */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.75 text-[11px] font-bold text-indigo-700">
              <Sparkles className="h-3 w-3" />
              <span>{currentStep.badge}</span>
            </span>
            <span className="text-[11px] font-semibold text-slate-500">
              {stepIndex + 1} / {TUTORIAL_STEPS.length}
            </span>
          </div>

          <button
            type="button"
            onClick={dismissTutorial}
            title="튜토리얼만 건너뛰고 다음으로 이동"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-semibold text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
          >
            <span>튜토리얼 건너뛰기</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Heading, Description & Tips (keyed for smooth step transition) */}
        <div key={currentStep.id} className="kb-surface-enter flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <h2
              id={titleId}
              className="text-[15.5px] leading-snug font-bold tracking-tight text-slate-900"
            >
              {currentStep.title}
            </h2>
            <p className="text-[13px] leading-relaxed text-slate-600">
              {currentStep.description}
            </p>
          </div>

          {/* Tips Box */}
          <ul className="flex flex-col gap-1.5 rounded-xl border border-slate-100 bg-slate-50/90 px-3.25 py-2.5">
            {currentStep.tips.map((tip) => (
              <li
                key={tip}
                className="flex items-start gap-2 text-xs leading-relaxed text-slate-700"
              >
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Footer: Progress Dots + Prev / Next Buttons */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <div
            className="flex items-center gap-0.5"
            aria-label="튜토리얼 진행 단계"
          >
            {TUTORIAL_STEPS.map((step, idx) => (
              <button
                key={step.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                aria-label={`${idx + 1}단계: ${step.title}`}
                aria-current={idx === stepIndex ? 'step' : undefined}
                className="inline-flex min-h-6 min-w-6 items-center justify-center rounded-md"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.75 rounded-full transition-all ${
                    idx === stepIndex
                      ? 'w-5 bg-indigo-600'
                      : 'w-1.75 bg-slate-300 hover:bg-slate-400'
                  }`}
                />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {!isFirstStep ? (
              <button
                type="button"
                onClick={handlePrev}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.25 w-3.25" />
                <span>이전</span>
              </button>
            ) : null}

            <button
              ref={primaryBtnRef}
              type="button"
              data-tour-primary="true"
              onClick={handleNext}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <span>{isLastStep ? '시작하기' : '다음'}</span>
              {!isLastStep ? <ArrowRight className="h-3.25 w-3.25" /> : null}
            </button>
          </div>
        </div>
      </div>
        </>
      ) : null}
    </dialog>
  );
}
