const CODE_SEGMENT_REGEX =
  /(^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n {0,3}\2`*~*[ \t]*(?=\n|(?![\s\S]))|(?![\s\S]))|`+[^`\n]+`+)/gm;

function transformOutsideCodeSegments(
  markdown: string,
  transformPlainSegment: (segment: string) => string,
): string {
  if (!markdown) return '';

  let result = '';
  let lastIndex = 0;
  CODE_SEGMENT_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = CODE_SEGMENT_REGEX.exec(markdown)) !== null) {
    if (match.index > lastIndex) {
      result += transformPlainSegment(markdown.slice(lastIndex, match.index));
    }
    // Preserve fenced code blocks and inline code spans verbatim
    result += match[0];
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < markdown.length) {
    result += transformPlainSegment(markdown.slice(lastIndex));
  }

  return result;
}

function stripBase64InNonCodeSegment(segment: string): string {
  return (
    segment
      // Inline markdown images pointing to data: URIs (supporting nested/escaped brackets in alt text and `<data:...>` destinations)
      .replace(
        /!\[((?:\\.|[^[\]]|\[[^\]]*\])*)\]\(\s*<?data:[^)>]+>?(?:\s+["'][^"']*["'])?\s*\)/gi,
        '[$1 (로컬 이미지 직접 삽입 제한 - 외부 URL을 사용해 주세요)]',
      )
      // Non-image markdown links pointing to data: URIs
      .replace(
        /(?<!!)\[((?:\\.|[^[\]]|\[[^\]]*\])*)\]\(\s*<?data:[^)>]+>?(?:\s+["'][^"']*["'])?\s*\)/gi,
        '$1',
      )
      // Reference-style markdown link definitions pointing to data: URIs
      .replace(/^\s*\[[^\]]+\]:\s*<?data:[^\s>]+>?.*$/gim, '')
      // Raw HTML <img> tags carrying data: src attributes
      .replace(
        /<img\b[^>]*\bsrc\s*=\s*(?:"\s*data:[^"]*"|'\s*data:[^']*'|data:[^\s>]+)[^>]*>/gi,
        '',
      )
  );
}

/**
 * Strips inline and reference-style Base64 `data:` URIs outside code blocks to protect local
 * IndexedDB storage from bloat while keeping external http(s) image links and code blocks intact (SPEC 1).
 */
export function stripBase64ImagesFromMarkdown(markdown: string): string {
  if (!markdown) return '';
  return transformOutsideCodeSegments(markdown, stripBase64InNonCodeSegment);
}

function sanitizeHtmlTagsInNonCodeSegment(segment: string): string {
  return (
    stripBase64InNonCodeSegment(segment)
      // Remove dangerous active HTML container blocks outside code spans
      .replace(
        /<\s*(script|iframe|object|embed|applet|meta|link|style|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
        '',
      )
      // Remove dangerous void/unclosed HTML tags outside code spans
      .replace(
        /<\s*(script|iframe|object|embed|applet|meta|link|style|form)\b[^>]*\/?\s*>/gi,
        '',
      )
      // Remove inline `on*=` event handler attributes ONLY inside actual HTML tags (never touching prose like `one = 1` or URLs like `?only=true`)
      .replace(/<([a-z][a-z0-9-]*)\b([^<>]*)>/gi, (_full, tagName: string, attrs: string) => {
        const cleanedAttrs = attrs.replace(
          /\s+\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi,
          '',
        );
        return `<${tagName}${cleanedAttrs}>`;
      })
      // Neutralize dangerous scheme links (`javascript:`, `vbscript:`, `data:`) including `<...>` destinations
      .replace(
        /(!?\[[^\]]*\])\(\s*<?(?:javascript|vbscript|data):[^)>]*>?\s*\)/gi,
        '$1',
      )
      .replace(
        /^\s*\[[^\]]+\]:\s*<?(?:javascript|vbscript|data):[^\s>]+>?.*$/gim,
        '',
      )
  );
}

/**
 * Sanitizes markdown imported from external JSON backups (SPEC 1):
 * preserves fenced/inline code blocks and prose assignments verbatim while stripping Base64 payloads,
 * raw HTML script/embed tags, inline HTML tag event attributes, and dangerous URI schemes.
 */
export function sanitizeImportedMarkdown(markdown: string): string {
  if (!markdown) return '';
  return transformOutsideCodeSegments(markdown, sanitizeHtmlTagsInNonCodeSegment);
}
