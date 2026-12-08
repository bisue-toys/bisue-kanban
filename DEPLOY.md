# GitHub Pages 배포 전략 및 가이드 (`DEPLOY.md`)

## 1. 개요 및 프로젝트 적합성

이 프로젝트는 **별도의 백엔드 서버나 DB 없이 사용자 브라우저 저장소만으로 동작하는 클라이언트 웹 애플리케이션**입니다.

- 서버 런타임(Node.js API 서버, DB 커넥션 등)이 전혀 필요하지 않으므로 **GitHub Pages** 정적 호스팅만으로 무료 HTTPS 적용 및 무중단 서비스 운영이 가능합니다.
- 다만 CSS 프레임워크, 드래그 앤 드롭, 위지윅(WYSIWYG) 마크다운 에디터 등의 라이브러리를 번들링해야 하므로 **소스 코드 브랜치와 빌드 산출물 배포를 분리하는 자동화 파이프라인**이 필요합니다.

---

## 2. 배포 방식 비교 및 최종 권장안

GitHub Pages가 지원하는 3가지 배포 방식을 프로젝트 구조에 비추어 비교한 결과, **방식 A(GitHub Actions 공식 Pages 아티팩트 배포)** 를 권장합니다.

| 비교 항목 | **방식 A: GitHub Actions 공식 아티팩트 배포 (권장)** | 방식 B: `gh-pages` 브랜치 배포 | 방식 C: 기본 브랜치 `/docs` 폴더 배포 |
| :--- | :--- | :--- | :--- |
| **동작 방식** | `master` 푸시 시 CI에서 빌드 후 `dist/` 폴더만 Pages 아티팩트로 업로드하여 직접 배포 | 빌드 산출물을 별도 `gh-pages` 브랜치에 강제 커밋·푸시하여 서빙 | 로컬에서 빌드한 파일들을 `/docs` 폴더에 넣어 소스와 함께 커밋 |
| **저장소 청결도** | **매우 높음** (빌드용 브랜치나 번들 파일 커밋 이력이 저장소에 남지 않음) | 보통 (`gh-pages` 브랜치에 빌드 커밋 누적) | **낮음** (소스 PR/커밋마다 난독화된 JS/CSS 번들 diff 혼입) |
| **기존 폴더 충돌** | 없음 | 없음 | **충돌 발생** (현재 기획·화면안 용도로 `docs/` 폴더를 이미 사용 중) |
| **Jekyll 간섭** | **원천 없음** (아티팩트 배포는 Jekyll 처리를 거치지 않음) | `.nojekyll` 파일 별도 추가 필요 | `.nojekyll` 파일 별도 추가 필요 |
| **안정성·보안** | 빌드·타입체크 성공 시에만 배포되며 공식 OIDC 최소 권한(`pages: write`) 사용 | 별도 브랜치 쓰기 권한 필요 | 개발자 로컬 수동 빌드 누락 시 구버전 배포 위험 |

### 최종 판단 요약
1. **배포 파이프라인**: **`GitHub Actions` + 공식 `actions/deploy-pages`** 방식을 채택합니다.
2. **프론트엔드 번들러 구조**: 서버 사이드 렌더링(SSR)이 불필요한 100% 브라우저 저장소 앱이므로, Next.js Static Export보다 설정이 단순하고 정적 에셋 경로 제어가 명확한 **Vite 기반 정적 SPA 빌드(`dist/` 출력)** 구성을 권장합니다.

---

## 3. 배포 흐름도

```mermaid
flowchart LR
    A["master 브랜치 Push"] --> B["GitHub Actions 실행"]
    B --> C["의존성 설치 및 정적 빌드 (dist/)"]
    C --> D["Pages Artifact 업로드"]
    D --> E["GitHub Pages 환경 배포 (HTTPS)"]
```

---

## 4. GitHub Pages 배포 시 필수 기술 고려사항

실제 개발 및 배포 시 GitHub Pages 환경 특성상 반드시 반영해야 하는 4가지 핵심 사항입니다.

### 4.1 서브패스(`base` 경로) 동적 대응 (`404` 에셋 오류 방지)
- 사용자/조직 루트 사이트(`https://<user>.github.io/`)가 아닌 일반 프로젝트 저장소(`https://<user>.github.io/bisue-kanban/`)로 배포할 경우 URL 경로 앞에 **`/bisue-kanban/`** 서브패스가 붙습니다.
- 번들러의 기본 경로가 `'/'`로 고정되어 있으면 JS/CSS 파일을 도메인 루트에서 찾다가 `404 Not Found`가 발생하므로, 환경변수로 `base` 경로를 주입받도록 구성합니다.

```ts
// vite.config.ts 예시
import { defineConfig } from 'vite';

export default defineConfig({
  // 로컬 개발 시에는 '/', GitHub Actions 빌드 시에는 '/bisue-kanban/' 자동 적용
  base: process.env.VITE_BASE_PATH || '/',
});
```

### 4.2 SPA 라우팅 전략 (새로고침 시 `404` 방지)
- GitHub Pages는 정적 파일 서버이므로 존재하지 않는 하위 경로(예: `/bisue-kanban/tags`)로 직접 접속하거나 새로고침하면 GitHub 기본 404 페이지를 반환합니다.
- **권장 처리 방식**:
  1. **단일 경로 상태 전환 또는 Hash 라우팅(`#/board/...`, `#/tags`) 사용 (1순위 권장)**: 본 서비스는 좌측 사이드바에서 보드 화면과 태그 관리 화면을 전환하는 단일 워크스페이스 앱이므로, URL 해시 또는 내부 상태 전환을 사용하면 별도 우회 처리 없이 새로고침과 북마크가 100% 정상 동작합니다.
  2. **History API 경로를 꼭 써야 하는 경우**: 빌드 후처리(`postbuild`)에서 `dist/index.html`을 `dist/404.html`로 복사해 두면 GitHub Pages가 404 응답 시 SPA 엔트리를 로드하여 클라이언트 라우터가 정상 처리할 수 있습니다.

### 4.3 `*.github.io` 동일 출처(Same-Origin) 브라우저 저장소 격리 (중요)
- 브라우저의 `IndexedDB`와 `localStorage`는 URL 경로(`/bisue-kanban/`)가 아니라 **Origin(`https://<username>.github.io`) 단위**로 격리됩니다.
- 즉, 같은 GitHub 계정 아래 배포된 **다른 모든 GitHub Pages 프로젝트들과 브라우저 저장소를 공유**하게 됩니다.
- **필수 설계 규칙**:
  1. **네임스페이스 접두사 강제**: `IndexedDB` 데이터베이스 이름과 `localStorage` 키 이름에 반드시 프로젝트 고유 접두사(예: `bisue-kanban-db`, `bisue-kanban:ui-prefs`)를 부여하여 타 프로젝트와의 키 충돌을 방지합니다.
  2. **`IndexedDB` 우선 채택**: `localStorage`의 약 5MB 용량 제한 역시 동일 `*.github.io` 도메인 내 모든 프로젝트가 합산하여 공유하므로, 위지윅 마크다운 본문 등 주요 칸반 데이터는 용량 여유가 큰 **`IndexedDB`** 에 저장하는 것이 안전합니다.

### 4.4 정적 에셋 캐시 무효화
- 번들러의 기본 해시 파일명 출력(`dist/assets/index-[hash].js`, `index-[hash].css`)을 그대로 유지하면 재배포 직후에도 사용자가 이전 캐시 스크립트로 인해 구버전 화면을 보는 문제를 방지할 수 있습니다.

---

## 5. GitHub Actions 워크플로우 구성안

프로젝트 루트에 `.github/workflows/deploy.yml` 파일을 생성하여 아래와 같이 구성합니다. `actions/configure-pages`의 `base_path` 출력을 활용하므로 **저장소 이름이 바뀌거나 추후 커스텀 도메인을 연결하더라도 워크플로우 수정 없이 경로가 자동 계산**됩니다.

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches:
      - master
  workflow_dispatch:

# 공식 GitHub Pages OIDC 배포에 필요한 최소 권한만 부여
permissions:
  contents: read
  pages: write
  id-token: write

# 동시 배포 충돌 방지 (진행 중인 배포는 완료 보장)
concurrency:
  group: "pages"
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm

      - name: Configure GitHub Pages
        id: pages
        uses: actions/configure-pages@v5

      - name: Install dependencies
        run: npm ci

      - name: Build static site
        env:
          # 프로젝트 페이지면 '/<repo-name>/', 루트/커스텀 도메인이면 '/' 자동 주입
          VITE_BASE_PATH: ${{ steps.pages.outputs.base_path }}/
        run: npm run build

      - name: Upload Pages artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: ./dist

  deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v4
```

---

## 6. GitHub 저장소 최초 1회 설정 방법

코드와 워크플로우가 준비된 후 GitHub 웹 저장소에서 아래 설정만 **최초 1회** 변경하면 이후 `master` 브랜치에 푸시할 때마다 자동 배포됩니다.

1. GitHub 저장소 상단 탭에서 **`Settings`** 이동
2. 좌측 사이드 메뉴에서 **`Pages`** 클릭
3. **Build and deployment** 섹션의 **Source** 드롭다운을 기본값(`Deploy from a branch`)에서 **`GitHub Actions`** 로 변경
4. `master` 브랜치에 푸시(또는 `Actions` 탭에서 `Deploy to GitHub Pages` 수동 실행) 후 생성된 `https://bisue-toys.github.io/bisue-kanban/` URL 접속 확인
