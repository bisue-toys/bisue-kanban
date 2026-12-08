import DOMPurify from 'dompurify';
import { marked } from 'marked';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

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

let turndownInstance: TurndownService | null = null;

function getTurndownService(): TurndownService {
  if (!turndownInstance) {
    const service = new TurndownService({
      headingStyle: 'atx',
      codeBlockStyle: 'fenced',
      bulletListMarker: '-',
      emDelimiter: '*',
    });
    service.use(gfm);
    turndownInstance = service;
  }
  return turndownInstance;
}

/**
 * Strips inline Base64 data:image URIs to protect local IndexedDB storage
 * from bloat while keeping external http(s) image links intact (SPEC 1).
 */
export function stripBase64ImagesFromMarkdown(markdown: string): string {
  if (!markdown) return '';
  return markdown.replace(
    /!\[([^\]]*)\]\(\s*data:image\/[^)]+\)/gi,
    '[$1 (로컬 이미지 직접 삽입 제한 - 외부 URL을 사용해 주세요)]',
  );
}

export function sanitizeHtmlString(dirtyHtml: string): string {
  const cleaned = DOMPurify.sanitize(dirtyHtml, {
    ALLOWED_TAGS: [...ALLOWED_MARKDOWN_HTML_ELEMENTS, '#text'],
    ALLOWED_ATTR: ALLOWED_MARKDOWN_HTML_ATTRIBUTES,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: false,
  });

  // Also strip any <img src="data:..."> slipped in via pasted HTML
  return cleaned.replace(
    /<img\b[^>]*\bsrc=["']data:[^"']*["'][^>]*>/gi,
    '',
  );
}

/**
 * Safely renders untrusted HTML into a DOM container using the native Sanitizer API
 * (`Element.prototype.setHTML`) when available, falling back to DOMPurify with
 * matching strict options (modern-web-guidance: sanitize-untrusted-html).
 */
export function safeSetElementHtml(element: HTMLElement, rawHtml: string): void {
  const safePreFiltered = rawHtml.replace(
    /<img\b[^>]*\bsrc=["']data:[^"']*["'][^>]*>/gi,
    '',
  );

  type ElementWithSetHtml = HTMLElement & {
    setHTML?: (
      input: string,
      options?: {
        sanitizer?: { elements?: string[]; attributes?: string[] };
      },
    ) => void;
  };

  const candidate = element as ElementWithSetHtml;
  if ('setHTML' in Element.prototype && typeof candidate.setHTML === 'function') {
    candidate.setHTML(safePreFiltered, {
      sanitizer: {
        elements: ALLOWED_MARKDOWN_HTML_ELEMENTS,
        attributes: ALLOWED_MARKDOWN_HTML_ATTRIBUTES,
      },
    });
    return;
  }

  element.innerHTML = sanitizeHtmlString(safePreFiltered);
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
