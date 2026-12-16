# 시험 (tests/)

생성기 화면(`authoring/index.html`)을 헤드리스 크롬으로 열어 직접 눌러 보는 시험입니다.

## 처음 한 번
```
cd tests
npm install
npx playwright-core install chromium-headless-shell
```
크롬은 Playwright 의 헤드리스 셸(`%LOCALAPPDATA%\ms-playwright\chromium_headless_shell-*`)을 찾아 씁니다.
다른 크롬을 쓰려면 환경 변수 `EBOOK_CHROME` 에 실행 파일 경로를 넣습니다.

## 돌리기
```
npm test                 # 전부 (약 1분 30초 — 자동 저장 시험이 15초씩 기다림)
npm run test:usability   # 사용성
npm run test:cms         # CMS 코드 먼저 넣기·자동 저장
npm run test:design      # 확대 중 놓기 좌표, Space 끌기, 도구 줄, 쪽 목록
npm run test:ai          # AI 자동 배치 (실제 API 는 부르지 않음 — 가짜 응답)
npm run test:start       # 첫 화면 — PDF·자료 넣기 → 만들기 → 초안, 최근 파일 (시험용 PDF 를 스스로 만듦)
npm run test:preview     # 자료 미리보기 — 속성 패널·교사 화면, 깨진 파일은 「받아서 열기」로
```
스크린샷·임시 파일은 `tests/out/` 에 생깁니다.
