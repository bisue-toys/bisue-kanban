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
