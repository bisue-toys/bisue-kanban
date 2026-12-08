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
];

// Strictly permit http://, https://, and mailto: schemes only (blocks javascript:, data:, vbscript:)
const SAFE_EXTERNAL_URI_REGEX = /^(?:https?:\/\/|mailto:)/i;

let turndownInstance: TurndownService | null = null;

function serializeTableElementToGfm(
  tableNode: HTMLTableElement,
  service: TurndownService,
): string {
  const rows = Array.from(tableNode.querySelectorAll('tr'));
  if (rows.length === 0) return '';

  const matrix: string[][] = rows.map((tr) => {
    const cells = Array.from(tr.children).filter(
      (el): el is HTMLTableCellElement =>
        el.nodeName === 'TH' || el.nodeName === 'TD',
    );
    return cells.map((cell) => {
      const innerMd = service
        .turndown(cell.innerHTML)
        .replace(/\r?\n\r?\n+/g, '<br>')
        .replace(/\r?\n/g, ' ')
        .replace(/\|/g, '\\|')
        .trim();
      return innerMd;
    });
  });

  const colCount = matrix.reduce((max, row) => Math.max(max, row.length), 0);
  if (colCount === 0) return '';

  const normalizedRows = matrix.map((row) => {
    const padded = [...row];
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  });

  const headerLine = normalizedRows[0]!;
  const dividerLine = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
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
    // (with nested `<p>` tags inside cells and without `<thead>`) always serializes into valid single-row GFM tables.
    service.addRule('tiptapGfmTable', {
      filter: 'table',
      replacement: (_content, node) =>
        serializeTableElementToGfm(node as HTMLTableElement, service),
    });

    turndownInstance = service;
  }
  return turndownInstance;
}

export function sanitizeHtmlString(dirtyHtml: string): string {
  const cleaned = DOMPurify.sanitize(dirtyHtml, {
    ALLOWED_TAGS: [...ALLOWED_MARKDOWN_HTML_ELEMENTS, '#text'],
    ALLOWED_ATTR: ALLOWED_MARKDOWN_HTML_ATTRIBUTES,
    ALLOWED_URI_REGEXP: SAFE_EXTERNAL_URI_REGEX,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: false,
  });

  return cleaned.replace(
    /<img\b[^>]*\bsrc\s*=\s*["']?\s*data:[^"'>\s]+[^>]*>/gi,
    '',
  );
}

export function markdownToSafeHtml(markdown: string): string {
  const cleanMd = sanitizeImportedMarkdown(markdown);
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
  return sanitizeImportedMarkdown(markdown).trim();
}
