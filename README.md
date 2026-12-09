# Kanban Workspace (`bisue-kanban`)

별도의 백엔드 서버나 계정 가입 없이 **브라우저 로컬 저장소(`IndexedDB`)**만으로 동작하는 정적 칸반 워크스페이스 웹 애플리케이션입니다. GitHub Pages 등 정적 호스팅 환경에 그대로 배포해 사용할 수 있으며, 로컬 `.json` 파일 실시간 자동 백업과 멀티 탭 동기화를 지원합니다.

## 주요 기능

- **워크스페이스 · 보드 · 라인 · 카드 계층 관리**
  - 다중 워크스페이스 및 보드 생성·이름 수정·접기/펼치기·삭제
  - 라인(컬럼) 및 카드의 드래그 앤 드롭(`@dnd-kit`, 마우스/터치 및 `Space` 키보드 정렬)
  - 카드 우클릭 컨텍스트 메뉴(상세 열기, 인라인 제목 수정, 복제, 태그 다중 체크, 라인 이동, 보관함 이동, 삭제)
- **대형 위지윅(WYSIWYG) 마크다운 에디터 & 상세 속성**
  - TipTap + `DOMPurify` + `marked` / `turndown` 기반 실시간 마크다운 렌더링(제목, 목록, 인용, 코드블록 언어 태그, GFM 표 행/열 편집 및 정렬, 링크, 외부 이미지 URL)
  - 목표 일정(날짜 하루 / 날짜 구간, 기한 지남·오늘 마감 강조) 및 그룹별 다중 체크리스트 달성률 표시
- **3단계 범위별 태그 시스템**
  - 전역(`global`) · 워크스페이스(`workspace`) · 보드(`board`) 범위별 태그 생성 및 `#HEX` 색상 지정
  - 보드 필터 바: 검색어(제목/마크다운 본문) + 6종 일정 필터 + 다중 태그(`OR` / `AND` 결합) + 간략화 보기 스위치
- **완료 카드 보관함 & 로컬 데이터 보호**
  - 보드별 완료·보관 카드 검색, 원래 라인 복원(라인 삭제 시 첫 라인 자동 복원), 영구 삭제
  - `File System Access API` 기반 로컬 `.json` 파일 실시간 자동 연결 백업 및 수동 JSON 내보내기/가져오기
  - `BroadcastChannel` + `storage` 폴백 기반 멀티 탭 비충돌 병합 동기화 및 초기화 시 로컬 백업 파일 자동 연결 해제 보호
- **첫 방문 온보딩 튜토리얼 & 초기 맞춤 설정 마법사**
  - 더미 데이터 강제 주입 없이 인터랙티브 기능 가이드 후 추천 태그·작업 단계·시작 카드를 직접 고르는 초기 설정 흐름

## 로컬 실행 및 검증 명령어

```bash
# 의존성 설치
npm install

# 개발 서버 실행
npm run dev

# 타입 검사 · 린트 · 단위/통합 테스트 · 프로덕션 빌드
npm run typecheck
npm run lint
npm run test
npm run build
```

## 자동화 테스트 스위트 구성 (`src/**/*.test.{ts,tsx}`)

- `src/App.integration.test.tsx`: `jsdom` + `fake-indexeddb` + `BroadcastChannel` 기반 UI 통합 테스트 (첫 방문 튜토리얼·초기 설정 분리 흐름, 멀티 탭 미저장 오버레이 보존, IndexedDB 오류 경고 및 손상 복구 시 로컬 백업 파일 보호, 모달/팝오버/위지윅 에디터/중첩 다이얼로그 상호작용)
- `src/state/kanbanReducer.test.ts`: 리듀서 액션 전반(태그 유효 범위 필터링, 카드 복제, 보관·라인 삭제 후 복원, 초기 설정 적용, 스냅샷 부분 복구 `salvageKanbanSnapshotFromStorage`) 검증
- `src/domain/kanbanDomain.test.ts`: 태그 스코프·WCAG 4.5:1 명도 대비, 6종 일정·검색 필터, 드래그 앤 드롭 순서 규칙, 초기 워크스페이스 상태 판별 검증
- `src/domain/snapshotMerge.test.ts`: 멀티 탭 동시 쓰기 원자적 병합, 동일 라인 내 순서(`.order`) 이동 시 필드 보존 및 삭제 부활 방지 검증
- `src/infrastructure/htmlSanitizer.test.ts`: TipTap ↔ GFM 마크다운 표·코드블록·외부 이미지 왕복 직렬화, Turndown 이스케이프 검색 정합성, `DOMPurify` XSS 방어 검증
- `src/infrastructure/localFileSync.test.ts`: `File System Access API` 디바운스 자동 기록, 연속 쓰기 드레인 루프, 취소·연결 해제 검증
- `src/domain/urlRouter.test.ts`, `src/domain/tutorialSteps.test.ts`, `src/App.test.ts`: 해시 라우팅, 코치마크 뷰포트 배치, 백업 JSON 스키마·CommonMark 백틱/ReDoS 보안 검증

## 정적 호스팅 배포 (`VITE_BASE_PATH`)

서브 경로(예: `https://<user>.github.io/bisue-kanban/`)에 배포할 때는 `VITE_BASE_PATH` 환경 변수를 지정해 빌드합니다. (`.github/workflows/deploy.yml`에서 자동 설정됨)

```bash
VITE_BASE_PATH=/bisue-kanban/ npm run build
```

## 브라우저 호환성 및 폴백

- **저장소**: `IndexedDB`(`bisue-kanban-db`)를 기본 영구 저장소로 사용하며, 사생활 보호 모드나 용량 초과(`QuotaExceededError`)로 쓰기가 제한될 경우 상단 경고 배너와 모달 상태 배지를 통해 즉시 `JSON 내보내기` 백업을 안내합니다.
- **로컬 파일 자동 연결**: Chromium 계열(`showSaveFilePicker` 지원 브라우저)에서 활성화되며, 미지원 브라우저에서는 수동 `JSON 내보내기 / 가져오기`로 모든 데이터를 동일하게 백업·복원할 수 있습니다.
