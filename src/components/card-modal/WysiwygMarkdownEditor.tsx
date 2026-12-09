import { useCallback, useEffect, useRef, useState } from 'react';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Table from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  htmlToSafeMarkdown,
  markdownToSafeHtml,
} from '../../infrastructure/htmlSanitizer';

function buildAlignAttributeExtension() {
  return {
    align: {
      default: null,
      parseHTML: (element: HTMLElement) => {
        const raw =
          element.getAttribute('align') || element.style.textAlign || null;
        const normalized = raw?.trim().toLowerCase();
        return normalized === 'left' ||
          normalized === 'center' ||
          normalized === 'right'
          ? normalized
          : null;
      },
      renderHTML: (attributes: Record<string, unknown>) => {
        const align = attributes.align;
        if (align === 'left' || align === 'center' || align === 'right') {
          return { align, style: `text-align: ${align}` };
        }
        return {};
      },
    },
  };
}

const AlignedTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...buildAlignAttributeExtension(),
    };
  },
});

const AlignedTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...buildAlignAttributeExtension(),
    };
  },
});

export interface WysiwygMarkdownEditorProps {
  readonly cardId: string;
  readonly markdown: string;
  readonly onChangeMarkdown: (nextMarkdown: string) => void;
}

const CODE_LANGUAGE_OPTIONS: readonly {
  readonly value: string;
  readonly label: string;
}[] = [
  { value: '', label: '언어 없음' },
  { value: 'ts', label: 'TypeScript' },
  { value: 'tsx', label: 'TSX' },
  { value: 'js', label: 'JavaScript' },
  { value: 'python', label: 'Python' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'json', label: 'JSON' },
  { value: 'bash', label: 'Bash' },
  { value: 'sql', label: 'SQL' },
];

export function WysiwygMarkdownEditor({
  cardId,
  markdown,
  onChangeMarkdown,
}: WysiwygMarkdownEditorProps) {
  const lastEmittedMdRef = useRef<string>(markdown);
  const loadedCardIdRef = useRef<string>(cardId);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const linkTriggerRef = useRef<HTMLButtonElement | null>(null);
  const imageTriggerRef = useRef<HTMLButtonElement | null>(null);
  const linkPopoverRef = useRef<HTMLDivElement | null>(null);
  const imagePopoverRef = useRef<HTMLDivElement | null>(null);
  const onChangeMarkdownRef = useRef(onChangeMarkdown);
  onChangeMarkdownRef.current = onChangeMarkdown;
  const debounceTimerRef = useRef<number | null>(null);
  const pendingHtmlCommitRef = useRef<(() => void) | null>(null);

  const flushPendingMarkdown = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (pendingHtmlCommitRef.current) {
      const commitFn = pendingHtmlCommitRef.current;
      pendingHtmlCommitRef.current = null;
      commitFn();
    }
  }, []);

  const [activePopover, setActivePopover] = useState<'link' | 'image' | null>(
    null,
  );
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageAltInput, setImageAltInput] = useState('');
  const [popoverError, setPopoverError] = useState<string | null>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
      }),
      Placeholder.configure({
        placeholder:
          '카드 상세 내용을 작성하세요... (# 제목, - 목록, > 인용, `코드` 등 마크다운 단축 입력 지원)',
      }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        protocols: ['http', 'https', 'mailto'],
        HTMLAttributes: {
          rel: 'noopener noreferrer nofollow',
          target: '_blank',
        },
      }),
      Image.configure({
        inline: false,
        allowBase64: false,
      }),
      Table.configure({
        resizable: false,
      }),
      TableRow,
      AlignedTableHeader,
      AlignedTableCell,
    ],
    content: markdownToSafeHtml(markdown),
    onUpdate: ({ editor: currentEditor }) => {
      const emitCallback = onChangeMarkdownRef.current;
      const commitNow = () => {
        const nextMd = htmlToSafeMarkdown(currentEditor.getHTML());
        lastEmittedMdRef.current = nextMd;
        emitCallback(nextMd);
      };

      pendingHtmlCommitRef.current = commitNow;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        pendingHtmlCommitRef.current = null;
        commitNow();
      }, 150);
    },
    onBlur: () => {
      flushPendingMarkdown();
    },
  });

  // Flush any debounced edits immediately on pagehide or component unmount
  useEffect(() => {
    const handlePageHide = () => {
      flushPendingMarkdown();
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      flushPendingMarkdown();
    };
  }, [flushPendingMarkdown]);

  // Sync editor content when switching cards or receiving multi-tab remote updates
  useEffect(() => {
    if (!editor) return;
    const cardChanged = loadedCardIdRef.current !== cardId;
    if (cardChanged) {
      flushPendingMarkdown();
    } else if (pendingHtmlCommitRef.current !== null) {
      // User has active unsaved keystrokes in flight for this same card; do not overwrite editor DOM
      return;
    }
    const externalContentChanged = markdown !== lastEmittedMdRef.current;

    if (cardChanged || externalContentChanged) {
      loadedCardIdRef.current = cardId;
      lastEmittedMdRef.current = markdown;
      editor.commands.setContent(markdownToSafeHtml(markdown), false);
    }
  }, [cardId, markdown, editor, flushPendingMarkdown]);

  // Close link/image popovers when clicking anywhere outside the active popover and its trigger button
  useEffect(() => {
    if (!activePopover) return;
    const handleOutside = (e: PointerEvent | MouseEvent) => {
      const target = e.target as Node;
      const activeBox =
        activePopover === 'link'
          ? linkPopoverRef.current
          : imagePopoverRef.current;
      const activeTrigger =
        activePopover === 'link'
          ? linkTriggerRef.current
          : imageTriggerRef.current;
      if (
        activeBox &&
        !activeBox.contains(target) &&
        (!activeTrigger || !activeTrigger.contains(target))
      ) {
        setActivePopover(null);
        setPopoverError(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [activePopover]);

  if (!editor) {
    return (
      <div className="flex flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
        에디터를 초기화하는 중...
      </div>
    );
  }

  const dismissPopoverAndRestoreFocus = (kind: 'link' | 'image') => {
    setActivePopover(null);
    setPopoverError(null);
    window.requestAnimationFrame(() => {
      if (kind === 'link') {
        linkTriggerRef.current?.focus();
      } else {
        imageTriggerRef.current?.focus();
      }
    });
  };

  const isValidHttpHostname = (hostname: string): boolean =>
    hostname === 'localhost' ||
    hostname.includes('.') ||
    hostname.startsWith('[');

  const applyLink = () => {
    const trimmed = linkUrlInput.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setActivePopover(null);
      setLinkUrlInput('');
      setPopoverError(null);
      return;
    }

    if (
      /^(javascript|vbscript|data):/i.test(trimmed) ||
      trimmed.startsWith('/') ||
      trimmed.startsWith('#') ||
      (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) &&
        !/^(https?:\/\/|mailto:)/i.test(trimmed))
    ) {
      setPopoverError(
        '외부 링크는 https://, http:// 또는 mailto: 형식만 지원합니다.',
      );
      return;
    }

    const candidateHref = /^(https?:\/\/|mailto:)/i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    if (!/^mailto:[^\s@]+@[^\s@]+$/i.test(candidateHref)) {
      try {
        const parsedUrl = new URL(candidateHref);
        if (
          (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') ||
          !isValidHttpHostname(parsedUrl.hostname)
        ) {
          setPopoverError(
            '유효한 도메인 또는 localhost를 포함한 URL(예: https://example.com)을 입력해 주세요.',
          );
          return;
        }
      } catch {
        setPopoverError(
          '유효한 URL 형식(예: https://example.com)을 입력해 주세요.',
        );
        return;
      }
    }

    if (editor.state.selection.empty && !editor.isActive('link')) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: candidateHref,
          marks: [{ type: 'link', attrs: { href: candidateHref } }],
        })
        .run();
    } else {
      editor
        .chain()
        .focus()
        .extendMarkRange('link')
        .setLink({ href: candidateHref })
        .run();
    }
    setActivePopover(null);
    setLinkUrlInput('');
    setPopoverError(null);
  };

  const applyExternalImage = () => {
    const trimmedUrl = imageUrlInput.trim();
    if (!trimmedUrl) {
      setPopoverError('삽입할 외부 이미지 URL을 입력해 주세요.');
      return;
    }
    if (/^data:/i.test(trimmedUrl)) {
      setPopoverError(
        '브라우저 저장소 보호를 위해 Base64 직접 삽입 대신 외부 이미지 URL(https://...)만 지원합니다.',
      );
      return;
    }
    if (
      trimmedUrl.startsWith('/') ||
      (/^[a-z][a-z0-9+.-]*:/i.test(trimmedUrl) &&
        !/^https?:\/\//i.test(trimmedUrl))
    ) {
      setPopoverError('유효한 http:// 또는 https:// 이미지 URL을 입력해 주세요.');
      return;
    }

    const normalizedSrc = /^https?:\/\//i.test(trimmedUrl)
      ? trimmedUrl
      : `https://${trimmedUrl}`;

    try {
      const parsedImg = new URL(normalizedSrc);
      if (
        (parsedImg.protocol !== 'http:' && parsedImg.protocol !== 'https:') ||
        !isValidHttpHostname(parsedImg.hostname)
      ) {
        setPopoverError('유효한 http:// 또는 https:// 이미지 URL을 입력해 주세요.');
        return;
      }
    } catch {
      setPopoverError('유효한 http:// 또는 https:// 이미지 URL을 입력해 주세요.');
      return;
    }

    editor
      .chain()
      .focus()
      .setImage({
        src: normalizedSrc,
        alt: imageAltInput.trim() || '이미지',
      })
      .run();

    setActivePopover(null);
    setImageUrlInput('');
    setImageAltInput('');
    setPopoverError(null);
  };

  const toolbarBtnClass = (active: boolean) =>
    `rounded-md px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-colors ${
      active
        ? 'bg-indigo-50 text-indigo-700'
        : 'text-slate-700 hover:bg-slate-100'
    }`;

  const isInTable = editor.isActive('table');
  const isH1 = editor.isActive('heading', { level: 1 });
  const isH2 = editor.isActive('heading', { level: 2 });
  const isH3 = editor.isActive('heading', { level: 3 });
  const isBold = editor.isActive('bold');
  const isItalic = editor.isActive('italic');
  const isStrike = editor.isActive('strike');
  const isBullet = editor.isActive('bulletList');
  const isOrdered = editor.isActive('orderedList');
  const isQuote = editor.isActive('blockquote');
  const isInlineCode = editor.isActive('code');
  const isCodeBlock = editor.isActive('codeBlock');
  const isLinkActive = editor.isActive('link');

  return (
    <div className="flex min-h-80 flex-1 flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xs focus-within:border-indigo-400 lg:min-h-0">
      {/* Formatting Toolbar */}
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label="마크다운 서식 도구모음"
        className="relative flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-1 border-b border-slate-200 bg-slate-50 px-2.5 py-1"
      >
        <div className="flex flex-wrap items-center gap-0.5">
          <button
            type="button"
            aria-label="제목 1"
            aria-pressed={isH1}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 1 }).run()
            }
            className={toolbarBtnClass(isH1)}
          >
            H1
          </button>
          <button
            type="button"
            aria-label="제목 2"
            aria-pressed={isH2}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 2 }).run()
            }
            className={toolbarBtnClass(isH2)}
          >
            H2
          </button>
          <button
            type="button"
            aria-label="제목 3"
            aria-pressed={isH3}
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 3 }).run()
            }
            className={toolbarBtnClass(isH3)}
          >
            H3
          </button>

          <span aria-hidden="true" className="mx-1 h-4 w-px bg-slate-200" />

          <button
            type="button"
            aria-label="굵게"
            aria-pressed={isBold}
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={`${toolbarBtnClass(isBold)} font-extrabold`}
          >
            B
          </button>
          <button
            type="button"
            aria-label="기울임꼴"
            aria-pressed={isItalic}
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={`${toolbarBtnClass(isItalic)} italic`}
          >
            I
          </button>
          <button
            type="button"
            aria-label="취소선"
            aria-pressed={isStrike}
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={`${toolbarBtnClass(isStrike)} line-through`}
          >
            S
          </button>

          <span aria-hidden="true" className="mx-1 h-4 w-px bg-slate-200" />

          <button
            type="button"
            aria-label="글머리 기호 목록"
            aria-pressed={isBullet}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={toolbarBtnClass(isBullet)}
          >
            • 목록
          </button>
          <button
            type="button"
            aria-label="번호 매기기 목록"
            aria-pressed={isOrdered}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={toolbarBtnClass(isOrdered)}
          >
            1. 번호
          </button>
          <button
            type="button"
            aria-label="인용구"
            aria-pressed={isQuote}
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            className={toolbarBtnClass(isQuote)}
          >
            ❝ 인용
          </button>

          <span aria-hidden="true" className="mx-1 h-4 w-px bg-slate-200" />

          <button
            type="button"
            aria-label="인라인 코드"
            aria-pressed={isInlineCode}
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={toolbarBtnClass(isInlineCode)}
          >
            &lt;/&gt; 코드
          </button>
          <button
            type="button"
            aria-label="코드 블록"
            aria-pressed={isCodeBlock}
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
            className={toolbarBtnClass(isCodeBlock)}
          >
            코드블록
          </button>
          <button
            type="button"
            aria-label="표 삽입"
            aria-pressed={isInTable}
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
                .run()
            }
            className={toolbarBtnClass(isInTable)}
          >
            표
          </button>
          <button
            ref={linkTriggerRef}
            type="button"
            aria-label="링크 삽입"
            aria-expanded={activePopover === 'link'}
            aria-pressed={isLinkActive}
            onClick={() => {
              const prevHref =
                (editor.getAttributes('link').href as string | undefined) ?? '';
              setLinkUrlInput(prevHref);
              setPopoverError(null);
              setActivePopover((cur) => (cur === 'link' ? null : 'link'));
            }}
            className={toolbarBtnClass(isLinkActive || activePopover === 'link')}
          >
            링크
          </button>
          <button
            ref={imageTriggerRef}
            type="button"
            aria-label="외부 이미지 삽입"
            aria-expanded={activePopover === 'image'}
            onClick={() => {
              setPopoverError(null);
              setActivePopover((cur) => (cur === 'image' ? null : 'image'));
            }}
            className={toolbarBtnClass(activePopover === 'image')}
          >
            이미지
          </button>
        </div>

        {isInTable ? (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              aria-label="열 왼쪽 정렬"
              onClick={() =>
                editor.chain().focus().setCellAttribute('align', 'left').run()
              }
              className="min-h-6 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              좌정렬
            </button>
            <button
              type="button"
              aria-label="열 가운데 정렬"
              onClick={() =>
                editor.chain().focus().setCellAttribute('align', 'center').run()
              }
              className="min-h-6 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              중앙
            </button>
            <button
              type="button"
              aria-label="열 오른쪽 정렬"
              onClick={() =>
                editor.chain().focus().setCellAttribute('align', 'right').run()
              }
              className="min-h-6 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              우정렬
            </button>
            <button
              type="button"
              aria-label="표 행 추가"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className="min-h-6 rounded border border-slate-200 bg-white px-1.75 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              +행
            </button>
            <button
              type="button"
              aria-label="표 행 삭제"
              onClick={() => editor.chain().focus().deleteRow().run()}
              className="min-h-6 rounded border border-slate-200 bg-white px-1.75 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              -행
            </button>
            <button
              type="button"
              aria-label="표 열 추가"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className="min-h-6 rounded border border-slate-200 bg-white px-1.75 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              +열
            </button>
            <button
              type="button"
              aria-label="표 열 삭제"
              onClick={() => editor.chain().focus().deleteColumn().run()}
              className="min-h-6 rounded border border-slate-200 bg-white px-1.75 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              -열
            </button>
            <button
              type="button"
              aria-label="표 삭제"
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="min-h-6 rounded border border-red-200 bg-red-50 px-1.75 py-0.5 text-[10.5px] font-semibold text-red-600 hover:bg-red-100"
            >
              표 삭제
            </button>
          </div>
        ) : isCodeBlock ? (
          <div className="flex items-center gap-1.5">
            <label
              htmlFor={`code-lang-${cardId}`}
              className="text-[10.5px] font-semibold text-slate-500"
            >
              코드 언어
            </label>
            <select
              id={`code-lang-${cardId}`}
              aria-label="코드 블록 언어 선택"
              value={
                ((editor.getAttributes('codeBlock').language as
                  | string
                  | null
                  | undefined) ?? '')
              }
              onChange={(e) => {
                const lang = e.target.value;
                editor
                  .chain()
                  .focus()
                  .updateAttributes('codeBlock', {
                    language: lang || null,
                  })
                  .run();
              }}
              className="min-h-6 rounded border border-slate-200 bg-white px-1.75 py-0.5 text-[10.5px] font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
            >
              {CODE_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value || 'plain'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span className="hidden text-[11px] font-medium text-slate-500 xl:inline">
            Markdown 실시간 렌더링
          </span>
        )}

        {activePopover === 'link' ? (
          <div
            ref={linkPopoverRef}
            onBlur={(e) => {
              if (
                e.relatedTarget !== null &&
                !e.currentTarget.contains(e.relatedTarget as Node) &&
                e.relatedTarget !== linkTriggerRef.current
              ) {
                setActivePopover(null);
                setPopoverError(null);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                dismissPopoverAndRestoreFocus('link');
              }
            }}
            className="kb-popover-left absolute top-10 left-3 z-30 flex max-w-[calc(100%-1.5rem)] flex-col gap-1.5 rounded-lg border border-slate-200 bg-white p-2.5 shadow-lg"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                inputMode="url"
                autoFocus
                aria-label="링크 URL"
                value={linkUrlInput}
                onChange={(e) => {
                  setLinkUrlInput(e.target.value);
                  if (popoverError) setPopoverError(null);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyLink();
                  }
                }}
                placeholder="https://example.com"
                className="w-56 max-w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={applyLink}
                className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                적용
              </button>
              <button
                type="button"
                onClick={() => dismissPopoverAndRestoreFocus('link')}
                className="rounded-md border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                닫기
              </button>
            </div>
            {popoverError ? (
              <p role="alert" className="text-[11px] font-semibold text-red-600">
                {popoverError}
              </p>
            ) : null}
          </div>
        ) : null}

        {activePopover === 'image' ? (
          <div
            ref={imagePopoverRef}
            onBlur={(e) => {
              if (
                e.relatedTarget !== null &&
                !e.currentTarget.contains(e.relatedTarget as Node) &&
                e.relatedTarget !== imageTriggerRef.current
              ) {
                setActivePopover(null);
                setPopoverError(null);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                dismissPopoverAndRestoreFocus('image');
              }
            }}
            className="kb-popover-left absolute top-10 left-3 z-30 flex max-w-[calc(100%-1.5rem)] flex-col gap-1.5 rounded-lg border border-slate-200 bg-white p-2.5 shadow-lg"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                inputMode="url"
                autoFocus
                aria-label="외부 이미지 URL"
                value={imageUrlInput}
                onChange={(e) => {
                  setImageUrlInput(e.target.value);
                  if (popoverError) setPopoverError(null);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyExternalImage();
                  }
                }}
                placeholder="외부 이미지 URL (https://...)"
                className="w-56 max-w-full rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="text"
                aria-label="이미지 대체 텍스트 (선택)"
                value={imageAltInput}
                onChange={(e) => setImageAltInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyExternalImage();
                  }
                }}
                placeholder="설명 (선택)"
                className="w-28 rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={applyExternalImage}
                className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                삽입
              </button>
              <button
                type="button"
                onClick={() => dismissPopoverAndRestoreFocus('image')}
                className="rounded-md border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                닫기
              </button>
            </div>
            {popoverError ? (
              <p role="alert" className="text-[11px] font-semibold text-red-600">
                {popoverError}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Rich WYSIWYG Editing Surface */}
      <div
        onClick={() => {
          if (!editor.isFocused) {
            editor.commands.focus();
          }
        }}
        className="tiptap-editor flex-1 cursor-text overflow-y-auto px-5 py-4"
      >
        <EditorContent editor={editor} className="min-h-full" />
      </div>
    </div>
  );
}
