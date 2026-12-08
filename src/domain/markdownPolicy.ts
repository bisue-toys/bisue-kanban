/**
 * Strips inline and reference-style Base64 `data:image` URIs to protect local
 * IndexedDB storage from bloat while keeping external http(s) image links intact (SPEC 1).
 */
export function stripBase64ImagesFromMarkdown(markdown: string): string {
  if (!markdown) return '';

  return (
    markdown
      // Standard inline markdown image with optional leading whitespace before data:
      .replace(
        /!\[([^\]]*)\]\(\s*data:image\/[^)]*\)/gi,
        '[$1 (로컬 이미지 직접 삽입 제한 - 외부 URL을 사용해 주세요)]',
      )
      // Reference-style markdown link definitions pointing to data: URIs
      .replace(/^\s*\[[^\]]+\]:\s*data:[^\s]+.*$/gim, '')
      // Raw HTML <img> tags carrying data: src attributes
      .replace(/<img\b[^>]*\bsrc\s*=\s*["']?\s*data:[^"'>\s]+[^>]*>/gi, '')
  );
}

/**
 * Sanitizes markdown imported from external JSON backups (SPEC 1):
 * removes Base64 payloads, active HTML script/embed tags, inline event handlers,
 * and dangerous `javascript:` / `vbscript:` / `data:text/html` links.
 */
export function sanitizeImportedMarkdown(markdown: string): string {
  if (!markdown) return '';

  return stripBase64ImagesFromMarkdown(markdown)
    .replace(
      /<\s*(script|iframe|object|embed|applet|meta|link|style|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
      '',
    )
    .replace(
      /<\s*(script|iframe|object|embed|applet|meta|link|style|form)\b[^>]*\/?\s*>/gi,
      '',
    )
    .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /(!?\[[^\]]*\])\(\s*(?:javascript|vbscript|data):[^)]*\)/gi,
      '$1',
    );
}
