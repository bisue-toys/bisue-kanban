import { useEffect, useRef, useState } from 'react';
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

export interface WysiwygMarkdownEditorProps {
  readonly cardId: string;
  readonly markdown: string;
  readonly onChangeMarkdown: (nextMarkdown: string) => void;
}

export function WysiwygMarkdownEditor({
  cardId,
  markdown,
  onChangeMarkdown,
}: WysiwygMarkdownEditorProps) {
  const lastEmittedMdRef = useRef<string>(markdown);
  const loadedCardIdRef = useRef<string>(cardId);

  const [isLinkPopoverOpen, setIsLinkPopoverOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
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
      Table.configure({
        resizable: false,
      }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: markdownToSafeHtml(markdown),
    onUpdate: ({ editor: currentEditor }) => {
      const nextMd = htmlToSafeMarkdown(currentEditor.getHTML());
      lastEmittedMdRef.current = nextMd;
      onChangeMarkdown(nextMd);
    },
  });

  // Sync editor content when switching cards or receiving multi-tab remote updates
  useEffect(() => {
    if (!editor) return;
    const cardChanged = loadedCardIdRef.current !== cardId;
    const externalContentChanged = markdown !== lastEmittedMdRef.current;

    if (cardChanged || externalContentChanged) {
      loadedCardIdRef.current = cardId;
      lastEmittedMdRef.current = markdown;
      editor.commands.setContent(markdownToSafeHtml(markdown), false);
    }
  }, [cardId, markdown, editor]);

  if (!editor) {
    return (
      <div className="flex flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-400">
        에디터를 초기화하는 중...
      </div>
    );
  }

  const applyLink = () => {
    const trimmed = linkUrlInput.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else if (/^(https?:\/\/|mailto:)/i.test(trimmed)) {
      editor
        .chain()
        .focus()
        .extendMarkRange('link')
        .setLink({ href: trimmed })
        .run();
    } else {
      editor
        .chain()
        .focus()
        .extendMarkRange('link')
        .setLink({ href: `https://${trimmed}` })
        .run();
    }
    setIsLinkPopoverOpen(false);
    setLinkUrlInput('');
  };

  const toolbarBtnClass = (active: boolean) =>
    `rounded-md px-2 py-1 text-[11.5px] font-semibold whitespace-nowrap transition-colors ${
      active
        ? 'bg-indigo-50 text-indigo-700'
        : 'text-slate-700 hover:bg-slate-100'
    }`;

  const isInTable = editor.isActive('table');

  return (
    <div className="flex min-h-80 flex-1 flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xs focus-within:border-indigo-400">
      {/* Formatting Toolbar */}
      <div className="relative flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-1 border-b border-slate-200 bg-slate-50 px-2.5 py-1">
        <div className="flex flex-wrap items-center gap-0.5">
          <button
            type="button"
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 1 }).run()
            }
            className={toolbarBtnClass(editor.isActive('heading', { level: 1 }))}
          >
            H1
          </button>
          <button
            type="button"
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 2 }).run()
            }
            className={toolbarBtnClass(editor.isActive('heading', { level: 2 }))}
          >
            H2
          </button>
          <button
            type="button"
            onClick={() =>
              editor.chain().focus().toggleHeading({ level: 3 }).run()
            }
            className={toolbarBtnClass(editor.isActive('heading', { level: 3 }))}
          >
            H3
          </button>

          <span className="mx-1 h-4 w-px bg-slate-200" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={`${toolbarBtnClass(editor.isActive('bold'))} font-extrabold`}
          >
            B
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={`${toolbarBtnClass(editor.isActive('italic'))} italic`}
          >
            I
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={`${toolbarBtnClass(editor.isActive('strike'))} line-through`}
          >
            S
          </button>

          <span className="mx-1 h-4 w-px bg-slate-200" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={toolbarBtnClass(editor.isActive('bulletList'))}
          >
            • 목록
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={toolbarBtnClass(editor.isActive('orderedList'))}
          >
            1. 번호
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            className={toolbarBtnClass(editor.isActive('blockquote'))}
          >
            ❝ 인용
          </button>

          <span className="mx-1 h-4 w-px bg-slate-200" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={toolbarBtnClass(editor.isActive('code'))}
          >
            &lt;/&gt; 코드
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
            className={toolbarBtnClass(editor.isActive('codeBlock'))}
          >
            코드블록
          </button>
          <button
            type="button"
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
            type="button"
            onClick={() => {
              const prevHref =
                (editor.getAttributes('link').href as string | undefined) ?? '';
              setLinkUrlInput(prevHref);
              setIsLinkPopoverOpen((open) => !open);
            }}
            className={toolbarBtnClass(editor.isActive('link'))}
          >
            링크
          </button>
        </div>

        {isInTable ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              +행
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              +열
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-red-600 hover:bg-red-100"
            >
              표 삭제
            </button>
          </div>
        ) : (
          <span className="hidden text-[11px] font-medium text-slate-400 xl:inline">
            Markdown 실시간 렌더링
          </span>
        )}

        {isLinkPopoverOpen ? (
          <div
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setIsLinkPopoverOpen(false);
              }
            }}
            className="kb-popover-left absolute top-10 left-3 z-30 flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
          >
            <input
              type="url"
              autoFocus
              value={linkUrlInput}
              onChange={(e) => setLinkUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyLink();
                }
              }}
              placeholder="https://example.com"
              className="w-56 rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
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
              onClick={() => setIsLinkPopoverOpen(false)}
              className="rounded-md border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              닫기
            </button>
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
