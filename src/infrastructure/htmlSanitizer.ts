import DOMPurify from 'dompurify';
import { marked } from 'marked';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import {
  sanitizeImportedMarkdown,
  stripBase64ImagesFromMarkdown,
} from '../domain/markdownPolicy';

export { sanitizeImportedMarkdown, stripBase64ImagesFromMarkdown };

const ALLOWED_MARKDOWN_HTML_ELEMENTS = [
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  's',
  'del',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'code',
  'pre',
  'hr',
  'a',
  'img',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
];

const ALLOWED_MARKDOWN_HTML_ATTRIBUTES = [
  'href',
  'target',
  'rel',
  'src',
  'alt',
  'title',
  'colspan',
  'rowspan',
  'start',
  'class',
  'align',
  'style',
];

// Strictly permit http://, https://, and mailto: schemes only (blocks javascript:, data:, vbscript:)
const SAFE_EXTERNAL_URI_REGEX = /^(?:https?:\/\/|mailto:)/i;
const SAFE_CODE_LANG_CLASS_REGEX = /^language-[a-z0-9_+-]+$/i;
const SAFE_TABLE_ALIGN_VALUES = new Set(['left', 'center', 'right']);
const TABLE_CELL_BR_SENTINEL = 'KBTABLECELLBRTOKEN9X7Z';

let hooksInstalled = false;
let turndownInstance: TurndownService | null = null;

function ensureDomPurifyHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;

  DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
    if (data.attrName === 'class') {
      if (node.nodeName === 'CODE' || node.nodeName === 'PRE') {
        const safeTokens = data.attrValue
          .split(/\s+/)
          .filter((token) => SAFE_CODE_LANG_CLASS_REGEX.test(token));
        if (safeTokens.length > 0) {
          data.attrValue = safeTokens.join(' ');
          return;
        }
      }
      data.keepAttr = false;
      return;
    }

    if (data.attrName === 'align') {
      const normalized = data.attrValue.trim().toLowerCase();
      if (
        (node.nodeName === 'TH' || node.nodeName === 'TD') &&
        SAFE_TABLE_ALIGN_VALUES.has(normalized)
      ) {
        data.attrValue = normalized;
        data.forceKeepAttr = true;
        return;
      }
      data.keepAttr = false;
      return;
    }

    if (data.attrName === 'colspan' || data.attrName === 'rowspan') {
      if (node.nodeName === 'TH' || node.nodeName === 'TD') {
        const span = Number.parseInt(data.attrValue.trim(), 10);
        if (Number.isInteger(span) && span >= 1 && span <= 50) {
          data.attrValue = String(span);
          data.forceKeepAttr = true;
          return;
        }
      }
      data.keepAttr = false;
      return;
    }

    if (data.attrName === 'start') {
      if (node.nodeName === 'OL') {
        const startNum = Number.parseInt(data.attrValue.trim(), 10);
        if (Number.isInteger(startNum) && startNum >= 1 && startNum <= 99999) {
          data.attrValue = String(startNum);
          data.forceKeepAttr = true;
          return;
        }
      }
      data.keepAttr = false;
      return;
    }

    if (data.attrName === 'style') {
      if (node.nodeName === 'TH' || node.nodeName === 'TD') {
        const match = /^\s*text-align\s*:\s*(left|center|right)\s*;?\s*$/i.exec(
          data.attrValue,
        );
        if (match && match[1]) {
          const dir = match[1].toLowerCase();
          data.attrValue = `text-align: ${dir}`;
          return;
        }
      }
      data.keepAttr = false;
    }
  });
}

function readCellAlignment(
  cell: HTMLTableCellElement | undefined,
): 'left' | 'center' | 'right' | null {
  if (!cell) return null;
  const alignAttr = cell.getAttribute('align')?.trim().toLowerCase();
  if (
    alignAttr === 'left' ||
    alignAttr === 'center' ||
    alignAttr === 'right'
  ) {
    return alignAttr;
  }
  const styleAlign = cell.style?.textAlign?.trim().toLowerCase();
  if (
    styleAlign === 'left' ||
    styleAlign === 'center' ||
    styleAlign === 'right'
  ) {
    return styleAlign;
  }
  return null;
}

function formatGfmAlignmentDivider(
  align: 'left' | 'center' | 'right' | null,
): string {
  switch (align) {
    case 'left':
      return ':---';
    case 'center':
      return ':---:';
    case 'right':
      return '---:';
    default:
      return '---';
  }
}

function serializeTableElementToGfm(
  tableNode: HTMLTableElement,
  service: TurndownService,
): string {
  const rows = Array.from(tableNode.querySelectorAll('tr'));
  if (rows.length === 0) return '';

  const cellElementsPerRow: HTMLTableCellElement[][] = rows.map((tr) =>
    Array.from(tr.children).filter(
      (el): el is HTMLTableCellElement =>
        el.nodeName === 'TH' || el.nodeName === 'TD',
    ),
  );

  const matrix: string[][] = cellElementsPerRow.map((cells) =>
    cells.map((cell) => {
      const cloned = cell.cloneNode(true) as HTMLElement;
      for (const br of Array.from(cloned.querySelectorAll('br'))) {
        br.replaceWith(TABLE_CELL_BR_SENTINEL);
      }

      const innerMd = service
        .turndown(cloned.innerHTML)
        .replace(/\r?\n\r?\n+/g, '<br>')
        .replaceAll(TABLE_CELL_BR_SENTINEL, '<br>')
        .replace(/\r?\n/g, ' ')
        .replace(/\|/g, '\\|')
        .trim();
      return innerMd;
    }),
  );

  const colCount = matrix.reduce((max, row) => Math.max(max, row.length), 0);
  if (colCount === 0) return '';

  const firstRowCells = cellElementsPerRow[0] ?? [];
  const secondRowCells = cellElementsPerRow[1] ?? [];

  const normalizedRows = matrix.map((row) => {
    const padded = [...row];
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  });

  const headerLine = normalizedRows[0]!;
  const dividerCells = Array.from({ length: colCount }, (_, colIdx) => {
    const align =
      readCellAlignment(firstRowCells[colIdx]) ??
      readCellAlignment(secondRowCells[colIdx]);
    return formatGfmAlignmentDivider(align);
  });
  const dividerLine = `| ${dividerCells.join(' | ')} |`;
  const bodyLines = normalizedRows.slice(1);

  return `\n\n${[headerLine, dividerLine, ...bodyLines].join('\n')}\n\n`;
}

function getTurndownService(): TurndownService {
  if (!turndownInstance) {
    const service = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced',
      bulletListMarker: '-',
      emDelimiter: '*',
    });
    service.use(gfm);

    // Override table conversion so TipTap's `<table><tbody><tr><th><p>...</p></th>...`
    // (with nested `<p>` and `<br>` tags inside cells and without `<thead>`) always serializes
    // into valid single-row GFM pipe tables with preserved multi-line `<br>` breaks and alignments.
    service.addRule('tiptapGfmTable', {
      filter: 'table',
      replacement: (_content, node) =>
        serializeTableElementToGfm(node as HTMLTableElement, service),
    });

    turndownInstance = service;
  }
  return turndownInstance;
}

const FORBIDDEN_ACTIVE_HTML_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'meta',
  'link',
  'form',
];

export function sanitizeHtmlString(dirtyHtml: string): string {
  ensureDomPurifyHooks();

  // Keep DOMPurify's default `KEEP_CONTENT: true` so benign disallowed wrapper tags
  // (or prose `<GenericType>` angle brackets parsed as unknown tags) never strip following text,
  // while active script/style/embed elements and their contents remain completely stripped.
  const cleaned = DOMPurify.sanitize(dirtyHtml, {
    ALLOWED_TAGS: [...ALLOWED_MARKDOWN_HTML_ELEMENTS, '#text'],
    ALLOWED_ATTR: ALLOWED_MARKDOWN_HTML_ATTRIBUTES,
    ALLOWED_URI_REGEXP: SAFE_EXTERNAL_URI_REGEX,
    FORBID_TAGS: FORBIDDEN_ACTIVE_HTML_TAGS,
    FORBID_CONTENTS: FORBIDDEN_ACTIVE_HTML_TAGS,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
  });

  return cleaned.replace(
    /<img\b[^>]*\bsrc\s*=\s*["']?\s*data:[^"'>\s]+[^>]*>/gi,
    '',
  );
}

export function markdownToSafeHtml(markdown: string): string {
  const cleanMd = stripBase64ImagesFromMarkdown(markdown);
  if (!cleanMd.trim()) {
    return '<p></p>';
  }
  const rendered = marked.parse(cleanMd, {
    async: false,
    gfm: true,
    breaks: true,
  });
  return sanitizeHtmlString(rendered);
}

export function htmlToSafeMarkdown(html: string): string {
  const sanitized = sanitizeHtmlString(html);
  if (!sanitized.trim()) return '';
  const markdown = getTurndownService().turndown(sanitized);
  return stripBase64ImagesFromMarkdown(markdown).trim();
}
