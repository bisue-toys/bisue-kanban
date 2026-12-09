// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { matchesSearchQuery } from '../domain/filterRules';
import type { Card } from '../domain/types';
import {
  htmlToSafeMarkdown,
  markdownToSafeHtml,
  sanitizeImportedMarkdown,
} from './htmlSanitizer';

describe('htmlSanitizer (DOM round-trip & XSS defense)', () => {
  it('round-trips TipTap tables with nested <p>, multi-line <br>, and column alignments across multiple consecutive edits', () => {
    const tiptapTableHtml = [
      '<table><tbody>',
      '<tr><th align="left"><p>작업 항목</p></th><th align="center"><p>담당 | 상태</p></th><th align="right"><p>공수</p></th></tr>',
      '<tr><td align="left"><p>API 설계</p><p>2차 검토</p></td><td align="center"><p>완료</p></td><td align="right"><p>3d</p></td></tr>',
      '</tbody></table>',
    ].join('');

    // 1st edit pass
    const md1 = htmlToSafeMarkdown(tiptapTableHtml);
    expect(md1).toContain('| 작업 항목 | 담당 \\| 상태 | 공수 |');
    expect(md1).toContain('| :--- | :---: | ---: |');
    expect(md1).toContain('| API 설계<br>2차 검토 | 완료 | 3d |');

    // Reopen card -> 2nd edit pass (TipTap wraps cell inner content in <p>...<br>...</p>)
    const html2 = markdownToSafeHtml(md1);
    expect(html2).toContain('<table>');
    expect(html2).toContain('<th align="center">');

    const simulatedTiptapSecondEditHtml = html2.replace(
      '<td align="left">API 설계<br>2차 검토</td>',
      '<td align="left"><p>API 설계<br>2차 검토</p></td>',
    );
    const md2 = htmlToSafeMarkdown(simulatedTiptapSecondEditHtml);
    expect(md2).toContain('| :--- | :---: | ---: |');
    expect(md2).toContain('| API 설계<br>2차 검토 | 완료 | 3d |');
  });

  it('preserves prose `on*=`, URL query params `?only=true`, and fenced/inline code blocks with `<script>` and language tags', () => {
    const technicalMd = [
      '설정 변수: one = 1, only = true, onClick = handler',
      '',
      '[API 조회](https://example.com/items?only=true&once=1)',
      '',
      '인라인 코드: `<script>const onClick = 1;</script>` 보존',
      '',
      '```tsx',
      'const onClick = () => console.log("ok");',
      '<script src="https://cdn.example.com/app.js"></script>',
      '```',
    ].join('\n');

    const cleanedImport = sanitizeImportedMarkdown(technicalMd);
    expect(cleanedImport).toContain('one = 1, only = true, onClick = handler');
    expect(cleanedImport).toContain(
      '[API 조회](https://example.com/items?only=true&once=1)',
    );
    expect(cleanedImport).toContain('`<script>const onClick = 1;</script>`');
    expect(cleanedImport).toContain('```tsx');
    expect(cleanedImport).toContain(
      '<script src="https://cdn.example.com/app.js"></script>',
    );

    const html = markdownToSafeHtml(technicalMd);
    expect(html).toContain('class="language-tsx"');
    expect(html).toContain('href="https://example.com/items?only=true&amp;once=1"');

    const roundTripped = htmlToSafeMarkdown(html);
    expect(roundTripped).toContain('one = 1, only = true, onClick = handler');
    expect(roundTripped).toContain(
      '[API 조회](https://example.com/items?only=true&once=1)',
    );
    expect(roundTripped).toContain('```tsx');
    expect(roundTripped).toContain(
      '<script src="https://cdn.example.com/app.js"></script>',
    );
  });

  it('preserves external https images while blocking standard & angle-bracket data: URIs and XSS attributes', () => {
    const sourceMd = [
      '### 아키텍처 다이어그램',
      '',
      '![시스템 구성도](https://example.com/diagram.png)',
      '',
      '[안전한 링크](https://example.com/docs)',
      '[위험 링크](javascript:alert(1))',
      '![데이터 이미지](data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==)',
      '![앵글 브래킷 데이터](<data:image/svg+xml;base64,PHN2Zz4=>)',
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

  it('preserves text following `<GenericType>` angle brackets, h5/h6 headings, and strips bracketed-alt data: URIs', () => {
    const proseWithGenerics = [
      '##### 5단계 하위 제목',
      '###### 6단계 하위 제목',
      '',
      '응답 타입을 Promise<User>로 변경 후 배포합니다.',
      '![캡처 [1]](data:image/png;base64,AAAA)',
      '[첨부 파일](data:application/octet-stream;base64,BBBB)',
    ].join('\n');

    const safeHtml = markdownToSafeHtml(proseWithGenerics);
    expect(safeHtml).toContain('<h5>5단계 하위 제목</h5>');
    expect(safeHtml).toContain('<h6>6단계 하위 제목</h6>');
    expect(safeHtml).toContain('로 변경 후 배포합니다.');
    expect(safeHtml).not.toContain('data:image');
    expect(safeHtml).not.toContain('data:application');

    const roundTripped = htmlToSafeMarkdown(safeHtml);
    expect(roundTripped).toContain('##### 5단계 하위 제목');
    expect(roundTripped).toContain('###### 6단계 하위 제목');
    expect(roundTripped).toContain('로 변경 후 배포합니다.');
    expect(roundTripped).not.toContain('data:image');
    expect(roundTripped).not.toContain('data:application');
  });

  it('matches WYSIWYG Turndown-escaped underscores/brackets/asterisks in Board search and clamps excessive colspan/rowspan', () => {
    const wysiwygMd = htmlToSafeMarkdown(
      '<p>환경변수 user_profile_id 및 [중요] A* 알고리즘 점검</p>',
    );
    const card: Card = {
      id: 'cd_search',
      boardId: 'bd_1',
      lineId: 'ln_1',
      title: '일반 제목',
      contentMarkdown: wysiwygMd,
      tagIds: [],
      checklistGroups: [],
      targetSchedule: null,
      order: 0,
      createdAt: '2026-12-09T00:00:00Z',
    };

    expect(matchesSearchQuery(card, 'user_profile_id')).toBe(true);
    expect(matchesSearchQuery(card, '[중요]')).toBe(true);
    expect(matchesSearchQuery(card, 'A*')).toBe(true);

    const maliciousTable = markdownToSafeHtml(
      '<table><tbody><tr><td colspan="50000" rowspan="50000">폭탄</td><td colspan="2">정상</td></tr></tbody></table>',
    );
    expect(maliciousTable).not.toContain('50000');
    expect(maliciousTable).toContain('colspan="2"');
  });
});
