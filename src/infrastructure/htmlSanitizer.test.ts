// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { htmlToSafeMarkdown, markdownToSafeHtml } from './htmlSanitizer';

describe('htmlSanitizer (DOM round-trip & XSS defense)', () => {
  it('round-trips TipTap tables with nested <p> inside <th>/<td> without breaking GFM table structure', () => {
    const tiptapTableHtml = [
      '<table><tbody>',
      '<tr><th><p>작업 항목</p></th><th><p>담당 | 상태</p></th></tr>',
      '<tr><td><p>API 설계</p><p>2차 검토</p></td><td><p>완료</p></td></tr>',
      '</tbody></table>',
    ].join('');

    const md = htmlToSafeMarkdown(tiptapTableHtml);
    expect(md).toContain('| 작업 항목 | 담당 \\| 상태 |');
    expect(md).toContain('| --- | --- |');
    expect(md).toContain('| API 설계<br>2차 검토 | 완료 |');

    // Re-parsing back to HTML must produce a valid <table>, never fragmented pipe text
    const reParsedHtml = markdownToSafeHtml(md);
    expect(reParsedHtml).toContain('<table>');
    expect(reParsedHtml).toContain('<th>작업 항목</th>');
    expect(reParsedHtml).toContain('<td>완료</td>');
  });

  it('preserves external https images across markdown <-> HTML round-trips while blocking data: and javascript: URIs', () => {
    const sourceMd = [
      '### 아키텍처 다이어그램',
      '',
      '![시스템 구성도](https://example.com/diagram.png)',
      '',
      '[안전한 링크](https://example.com/docs)',
      '[위험 링크](javascript:alert(1))',
      '![데이터 이미지](data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==)',
      '<script>window.__xss = true;</script>',
      '<img src="https://example.com/ok.png" onerror="alert(1)" />',
    ].join('\n');

    const safeHtml = markdownToSafeHtml(sourceMd);
    expect(safeHtml).toContain('src="https://example.com/diagram.png"');
    expect(safeHtml).toContain('href="https://example.com/docs"');
    expect(safeHtml).not.toContain('javascript:');
    expect(safeHtml).not.toContain('data:image');
    expect(safeHtml).not.toContain('<script');
    expect(safeHtml).not.toContain('onerror');

    const roundTrippedMd = htmlToSafeMarkdown(safeHtml);
    expect(roundTrippedMd).toContain(
      '![시스템 구성도](https://example.com/diagram.png)',
    );
    expect(roundTrippedMd).not.toContain('javascript:');
    expect(roundTrippedMd).not.toContain('data:image');
  });
});
