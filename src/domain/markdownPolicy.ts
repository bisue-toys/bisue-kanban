const FORBIDDEN_CONTAINER_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'style',
  'form',
  'svg',
  'math',
  'base',
]);

const FORBIDDEN_VOID_TAGS = new Set([
  'meta',
  'link',
  'input',
  'button',
  'textarea',
  'select',
  'frame',
  'frameset',
]);

const URL_BEARING_ATTRS = new Set([
  'href',
  'src',
  'srcset',
  'action',
  'poster',
  'background',
]);

function tryMatchFencedCodeBlockAtLineStart(
  markdown: string,
  lineStartIdx: number,
): number {
  const len = markdown.length;
  let p = lineStartIdx;
  let indent = 0;
  while (p < len && markdown[p] === ' ' && indent < 3) {
    p += 1;
    indent += 1;
  }
  if (p >= len) return -1;

  const fenceChar = markdown[p]!;
  if (fenceChar !== '`' && fenceChar !== '~') return -1;

  let fenceLen = 0;
  while (p < len && markdown[p] === fenceChar) {
    p += 1;
    fenceLen += 1;
  }
  if (fenceLen < 3) return -1;

  const lineEnd = markdown.indexOf('\n', p);
  const infoSlice =
    lineEnd >= 0 ? markdown.slice(p, lineEnd) : markdown.slice(p);
  // CommonMark §4.5: backtick fence info strings cannot contain backticks
  if (fenceChar === '`' && infoSlice.includes('`')) {
    return -1;
  }
  if (lineEnd < 0) {
    return len;
  }

  let cursor = lineEnd + 1;
  while (cursor < len) {
    const nextNl = markdown.indexOf('\n', cursor);
    const curLineEnd = nextNl >= 0 ? nextNl : len;
    let cp = cursor;
    let cIndent = 0;
    while (cp < curLineEnd && markdown[cp] === ' ' && cIndent < 3) {
      cp += 1;
      cIndent += 1;
    }
    let closeRun = 0;
    while (cp < curLineEnd && markdown[cp] === fenceChar) {
      cp += 1;
      closeRun += 1;
    }
    if (closeRun >= fenceLen) {
      let onlySpace = true;
      while (cp < curLineEnd) {
        const ch = markdown[cp]!;
        if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
          onlySpace = false;
          break;
        }
        cp += 1;
      }
      if (onlySpace) {
        return nextNl >= 0 ? nextNl + 1 : len;
      }
    }
    if (nextNl < 0) break;
    cursor = nextNl + 1;
  }

  return len;
}

function findParagraphBoundaryEnd(markdown: string, fromIdx: number): number {
  const len = markdown.length;
  let cursor = fromIdx;
  while (cursor < len) {
    const nl = markdown.indexOf('\n', cursor);
    if (nl < 0) return len;
    const nextLineStart = nl + 1;
    if (nextLineStart >= len) return len;

    // Stop at blank line (paragraph break) or opening fenced code block
    let p = nextLineStart;
    while (
      p < len &&
      (markdown[p] === ' ' || markdown[p] === '\t' || markdown[p] === '\r')
    ) {
      p += 1;
    }
    if (p >= len || markdown[p] === '\n') {
      return nl;
    }
    if (tryMatchFencedCodeBlockAtLineStart(markdown, nextLineStart) >= 0) {
      return nl;
    }
    cursor = nextLineStart;
  }
  return len;
}

/**
 * CommonMark §4.5 (fenced code blocks) + §6.1 (exact N-backtick inline code spans)
 * linear-time scanner. Prevents mismatched backticks (e.g. `` `` <script>... ` ``)
 * from masquerading as code spans and bypassing Base64 / XSS sanitization.
 */
function transformOutsideCodeSegments(
  markdown: string,
  transformPlainSegment: (segment: string) => string,
): string {
  if (!markdown) return '';

  const len = markdown.length;
  let result = '';
  let plainStart = 0;
  let i = 0;
  let cachedParagraphEnd = -1;
  const unmatchedRunsInParagraph = new Set<number>();

  while (i < len) {
    if (i === 0 || markdown[i - 1] === '\n') {
      const fenceEnd = tryMatchFencedCodeBlockAtLineStart(markdown, i);
      if (fenceEnd > i) {
        if (i > plainStart) {
          result += transformPlainSegment(markdown.slice(plainStart, i));
        }
        result += markdown.slice(i, fenceEnd);
        i = fenceEnd;
        plainStart = i;
        cachedParagraphEnd = -1;
        unmatchedRunsInParagraph.clear();
        continue;
      }
    }

    if (markdown[i] === '`') {
      let runLen = 0;
      while (i + runLen < len && markdown[i + runLen] === '`') {
        runLen += 1;
      }

      if (i >= cachedParagraphEnd) {
        cachedParagraphEnd = findParagraphBoundaryEnd(markdown, i);
        unmatchedRunsInParagraph.clear();
      }

      if (unmatchedRunsInParagraph.has(runLen)) {
        i += runLen;
        continue;
      }

      let searchIdx = i + runLen;
      let matchedCloseStart = -1;
      while (searchIdx < cachedParagraphEnd) {
        const nextTick = markdown.indexOf('`', searchIdx);
        if (nextTick < 0 || nextTick >= cachedParagraphEnd) break;
        let closeLen = 0;
        while (
          nextTick + closeLen < cachedParagraphEnd &&
          markdown[nextTick + closeLen] === '`'
        ) {
          closeLen += 1;
        }
        if (closeLen === runLen) {
          matchedCloseStart = nextTick;
          break;
        }
        searchIdx = nextTick + closeLen;
      }

      if (matchedCloseStart >= 0) {
        if (i > plainStart) {
          result += transformPlainSegment(markdown.slice(plainStart, i));
        }
        const spanEnd = matchedCloseStart + runLen;
        result += markdown.slice(i, spanEnd);
        i = spanEnd;
        plainStart = i;
        continue;
      }

      // No exact N-backtick closing run exists in this paragraph: per CommonMark §6.1,
      // these backticks are literal characters, NOT a code span.
      unmatchedRunsInParagraph.add(runLen);
      i += runLen;
      continue;
    }

    i += 1;
  }

  if (plainStart < len) {
    result += transformPlainSegment(markdown.slice(plainStart));
  }

  return result;
}

function decodeHtmlEntitiesForSchemeCheck(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#([0-9]+);?/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;/gi, '')
    .replace(/&newline;/gi, '');
}

function normalizeUriForSchemeCheck(raw: string): string {
  let cleaned = '';
  for (const ch of decodeHtmlEntitiesForSchemeCheck(raw)) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 0x20 || cp === 0x7f) continue;
    cleaned += ch;
  }
  return cleaned.toLowerCase();
}

function isDangerousUriScheme(raw: string): boolean {
  const normalized = normalizeUriForSchemeCheck(raw);
  return (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:') ||
    normalized.startsWith('file:')
  );
}

function isDangerousSrcset(raw: string): boolean {
  return raw
    .split(',')
    .some((candidate) => {
      const firstUrlToken = candidate.trim().split(/\s+/)[0] ?? '';
      return !firstUrlToken || !isAllowedExternalImgSrc(firstUrlToken);
    });
}

function isAllowedExternalImgSrc(raw: string): boolean {
  const normalized = normalizeUriForSchemeCheck(raw);
  return normalized.startsWith('https://') || normalized.startsWith('http://');
}

function isAsciiLetter(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
}

function isTagNameChar(ch: string): boolean {
  return isAsciiLetter(ch) || (ch >= '0' && ch <= '9') || ch === '-';
}

/**
 * Finds the real closing `>` of an HTML tag starting at `startIdx`,
 * ignoring `>` characters inside single- or double-quoted attribute values.
 */
function findHtmlTagEndRespectingQuotes(
  input: string,
  startIdx: number,
): number {
  let quote: '"' | "'" | null = null;
  for (let i = startIdx; i < input.length; i += 1) {
    const ch = input[i]!;
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

interface ParsedHtmlAttr {
  readonly name: string;
  readonly rawValue: string | null;
  readonly quoteChar: '"' | "'";
}

/**
 * Tokenizes HTML attributes inside `<tag ...>`, handling whitespace AND HTML5 `/` attribute
 * separators (e.g. `<img/src=x/onerror=alert(1)>`) as well as `>` inside quoted values.
 */
function parseHtmlTagAttributes(attrSlice: string): {
  readonly attrs: ParsedHtmlAttr[];
  readonly selfClosing: boolean;
} {
  const attrs: ParsedHtmlAttr[] = [];
  let i = 0;
  const len = attrSlice.length;
  let selfClosing = false;

  while (i < len) {
    const ch = attrSlice[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f') {
      i += 1;
      continue;
    }
    if (ch === '/') {
      const rest = attrSlice.slice(i + 1).trim();
      if (rest.length === 0) {
        selfClosing = true;
        break;
      }
      i += 1;
      continue;
    }

    const nameStart = i;
    while (
      i < len &&
      attrSlice[i] !== '=' &&
      attrSlice[i] !== '/' &&
      attrSlice[i] !== ' ' &&
      attrSlice[i] !== '\t' &&
      attrSlice[i] !== '\n' &&
      attrSlice[i] !== '\r' &&
      attrSlice[i] !== '"' &&
      attrSlice[i] !== "'"
    ) {
      i += 1;
    }
    const name = attrSlice.slice(nameStart, i);
    if (!name) {
      i += 1;
      continue;
    }

    while (
      i < len &&
      (attrSlice[i] === ' ' ||
        attrSlice[i] === '\t' ||
        attrSlice[i] === '\n' ||
        attrSlice[i] === '\r')
    ) {
      i += 1;
    }

    let rawValue: string | null = null;
    let quoteChar: '"' | "'" = '"';

    if (i < len && attrSlice[i] === '=') {
      i += 1;
      while (
        i < len &&
        (attrSlice[i] === ' ' ||
          attrSlice[i] === '\t' ||
          attrSlice[i] === '\n' ||
          attrSlice[i] === '\r')
      ) {
        i += 1;
      }

      if (i < len && (attrSlice[i] === '"' || attrSlice[i] === "'")) {
        const q = attrSlice[i] as '"' | "'";
        quoteChar = q;
        i += 1;
        const valStart = i;
        while (i < len && attrSlice[i] !== q) {
          i += 1;
        }
        rawValue = attrSlice.slice(valStart, i);
        if (i < len && attrSlice[i] === q) {
          i += 1;
        }
      } else {
        const valStart = i;
        while (
          i < len &&
          attrSlice[i] !== ' ' &&
          attrSlice[i] !== '\t' &&
          attrSlice[i] !== '\n' &&
          attrSlice[i] !== '\r' &&
          attrSlice[i] !== '/'
        ) {
          i += 1;
        }
        rawValue = attrSlice.slice(valStart, i);
      }
    }

    attrs.push({ name, rawValue, quoteChar });
  }

  return { attrs, selfClosing };
}

function findMatchingClosingTagEnd(
  input: string,
  fromIdx: number,
  lowerTagName: string,
): number {
  let cursor = fromIdx;
  while (cursor < input.length) {
    const lt = input.indexOf('<', cursor);
    if (lt < 0) return input.length;

    if (
      lt + 2 < input.length &&
      input[lt + 1] === '/' &&
      isAsciiLetter(input[lt + 2]!)
    ) {
      let p = lt + 2;
      const nameStart = p;
      while (p < input.length && isTagNameChar(input[p]!)) {
        p += 1;
      }
      const closeName = input.slice(nameStart, p).toLowerCase();
      if (closeName === lowerTagName) {
        const closeGt = input.indexOf('>', p);
        return closeGt >= 0 ? closeGt + 1 : input.length;
      }
    }
    cursor = lt + 1;
  }
  return input.length;
}

function scanAndSanitizeHtmlInSegment(
  input: string,
  mode: 'strip-base64-only' | 'full-xss',
): string {
  let out = '';
  let i = 0;

  while (i < input.length) {
    const lt = input.indexOf('<', i);
    if (lt < 0) {
      out += input.slice(i);
      break;
    }

    if (lt > i) {
      out += input.slice(i, lt);
    }

    // Check for Markdown angle-bracket autolinks like `<javascript:alert(1)>` or `<data:...>`
    const simpleGt = input.indexOf('>', lt + 1);
    if (simpleGt > lt + 1) {
      const insideAngle = input.slice(lt + 1, simpleGt);
      if (
        !/[\s"'<>]/.test(insideAngle) &&
        insideAngle.includes(':') &&
        (mode === 'full-xss'
          ? isDangerousUriScheme(insideAngle)
          : normalizeUriForSchemeCheck(insideAngle).startsWith('data:'))
      ) {
        i = simpleGt + 1;
        continue;
      }
    }

    // Per HTML5 Tag Open state (13.2.5.6), `<` must be immediately followed by an ASCII letter
    // (or `/` + ASCII letter for closing tags); `< b` with whitespace is literal comparison text.
    let p = lt + 1;
    let isClosingTag = false;
    if (p < input.length && input[p] === '/') {
      isClosingTag = true;
      p += 1;
    }

    if (p >= input.length || !isAsciiLetter(input[p]!)) {
      out += '<';
      i = lt + 1;
      continue;
    }

    const nameStart = p;
    while (p < input.length && isTagNameChar(input[p]!)) {
      p += 1;
    }
    const rawTagName = input.slice(nameStart, p);
    const lowerTag = rawTagName.toLowerCase();

    const nextCh = p < input.length ? input[p]! : '';
    const isRealHtmlTagBoundary =
      nextCh === '>' ||
      nextCh === '/' ||
      nextCh === ' ' ||
      nextCh === '\t' ||
      nextCh === '\n' ||
      nextCh === '\r';

    if (!isRealHtmlTagBoundary) {
      // e.g. `<https://example.com>` autolink — preserve verbatim
      out += '<';
      i = lt + 1;
      continue;
    }

    const tagEnd = findHtmlTagEndRespectingQuotes(input, p);
    if (tagEnd < 0) {
      if (
        mode === 'full-xss' &&
        (FORBIDDEN_CONTAINER_TAGS.has(lowerTag) ||
          FORBIDDEN_VOID_TAGS.has(lowerTag))
      ) {
        // Drop unclosed dangerous tag at EOF
        break;
      }
      out += '<';
      i = lt + 1;
      continue;
    }

    if (mode === 'strip-base64-only') {
      if (!isClosingTag && lowerTag === 'img') {
        const { attrs } = parseHtmlTagAttributes(input.slice(p, tagEnd));
        const hasBase64Src = attrs.some((a) => {
          const lowerName = a.name.toLowerCase();
          if (a.rawValue === null) return false;
          if (lowerName === 'src') {
            return normalizeUriForSchemeCheck(a.rawValue).startsWith('data:');
          }
          if (lowerName === 'srcset') {
            return normalizeUriForSchemeCheck(a.rawValue).includes('data:');
          }
          return false;
        });
        if (hasBase64Src) {
          i = tagEnd + 1;
          continue;
        }
      }
      out += input.slice(lt, tagEnd + 1);
      i = tagEnd + 1;
      continue;
    }

    // Full XSS sanitization mode
    if (FORBIDDEN_CONTAINER_TAGS.has(lowerTag)) {
      if (isClosingTag) {
        i = tagEnd + 1;
        continue;
      }
      const { selfClosing } = parseHtmlTagAttributes(input.slice(p, tagEnd));
      i = selfClosing
        ? tagEnd + 1
        : findMatchingClosingTagEnd(input, tagEnd + 1, lowerTag);
      continue;
    }

    if (FORBIDDEN_VOID_TAGS.has(lowerTag)) {
      i = tagEnd + 1;
      continue;
    }

    if (isClosingTag) {
      out += `</${lowerTag}>`;
      i = tagEnd + 1;
      continue;
    }

    const { attrs, selfClosing } = parseHtmlTagAttributes(
      input.slice(p, tagEnd),
    );

    if (lowerTag === 'img') {
      const srcAttr = attrs.find((a) => a.name.toLowerCase() === 'src');
      if (
        !srcAttr ||
        srcAttr.rawValue === null ||
        !isAllowedExternalImgSrc(srcAttr.rawValue)
      ) {
        i = tagEnd + 1;
        continue;
      }
    }

    const keptAttrs: string[] = [];
    for (const attr of attrs) {
      const lowerAttr = attr.name.toLowerCase();
      if (
        lowerAttr.startsWith('on') ||
        lowerAttr === 'srcdoc' ||
        lowerAttr === 'formaction' ||
        lowerAttr === 'xlink:href' ||
        lowerAttr === 'style'
      ) {
        continue;
      }

      if (URL_BEARING_ATTRS.has(lowerAttr)) {
        if (attr.rawValue === null) continue;
        if (lowerAttr === 'srcset') {
          if (isDangerousSrcset(attr.rawValue)) continue;
        } else if (isDangerousUriScheme(attr.rawValue)) {
          continue;
        }
      }

      if (attr.rawValue === null) {
        keptAttrs.push(attr.name);
      } else {
        const escapedVal =
          attr.quoteChar === '"'
            ? attr.rawValue.replace(/"/g, '&quot;')
            : attr.rawValue.replace(/'/g, '&#39;');
        keptAttrs.push(
          `${attr.name}=${attr.quoteChar}${escapedVal}${attr.quoteChar}`,
        );
      }
    }

    const attrSuffix = keptAttrs.length > 0 ? ` ${keptAttrs.join(' ')}` : '';
    const closeSuffix = selfClosing ? ' />' : '>';
    out += `<${rawTagName}${attrSuffix}${closeSuffix}`;
    i = tagEnd + 1;
  }

  return out;
}

function stripBase64InNonCodeSegment(segment: string): string {
  const withoutMdData = segment
    // Inline markdown images pointing to data: URIs (mutually disjoint char classes prevent ReDoS backtracking)
    .replace(
      /!\[((?:\\.|[^[\]\\\n]|\[[^[\]\\\n]*\])*)\]\(\s*<?data:[^)>\n]+>?(?:\s+["'][^"'\n]*["'])?\s*\)/gi,
      '[$1 (로컬 이미지 직접 삽입 제한 - 외부 URL을 사용해 주세요)]',
    )
    // Non-image markdown links pointing to data: URIs
    .replace(
      /(?<!!)\[((?:\\.|[^[\]\\\n]|\[[^[\]\\\n]*\])*)\]\(\s*<?data:[^)>\n]+>?(?:\s+["'][^"'\n]*["'])?\s*\)/gi,
      '$1',
    )
    // Reference-style markdown link definitions pointing to data: URIs
    .replace(/^\s*\[[^\]\n]+\]:\s*<?data:[^\s>]+>?.*$/gim, '');

  return scanAndSanitizeHtmlInSegment(withoutMdData, 'strip-base64-only');
}

/**
 * Strips inline and reference-style Base64 `data:` URIs outside code blocks to protect local
 * IndexedDB storage from bloat while keeping external http(s) image links and code blocks intact (SPEC 1).
 */
export function stripBase64ImagesFromMarkdown(markdown: string): string {
  if (!markdown) return '';
  return transformOutsideCodeSegments(markdown, stripBase64InNonCodeSegment);
}

function sanitizeMarkdownLinksInSegment(segment: string): string {
  return (
    segment
      .replace(
        /(!?\[(?:\\.|[^[\]\\]|\[(?:\\.|[^[\]\\])*\])*\])\(\s*<?((?:[^)\s>()\n]|\([^)\n]*\))+)>?(?:\s+["'][^"'\n]*["'])?\s*\)/g,
        (full, label: string, dest: string) =>
          isDangerousUriScheme(dest) ? label : full,
      )
      .replace(
        /^\s*\[[^\]\n]+\]:\s*<?([^\s>]+)>?.*$/gm,
        (full, dest: string) => (isDangerousUriScheme(dest) ? '' : full),
      )
  );
}

function sanitizeHtmlTagsInNonCodeSegment(segment: string): string {
  const afterBase64 = stripBase64InNonCodeSegment(segment);
  const afterLinks = sanitizeMarkdownLinksInSegment(afterBase64);
  return scanAndSanitizeHtmlInSegment(afterLinks, 'full-xss');
}

/**
 * Sanitizes markdown imported from external JSON backups (SPEC 1):
 * preserves fenced/inline code blocks and prose assignments verbatim while stripping Base64 payloads,
 * raw HTML script/embed tags, slash-delimited or quoted-> event attributes, and dangerous URI schemes.
 */
export function sanitizeImportedMarkdown(markdown: string): string {
  if (!markdown) return '';
  return transformOutsideCodeSegments(markdown, sanitizeHtmlTagsInNonCodeSegment);
}
