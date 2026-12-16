# 외부 라이브러리

이 저장소에는 아래 라이브러리가 들어 있습니다. Apache License 2.0 원문은 [licenses/Apache-2.0.txt](licenses/Apache-2.0.txt), 자료 미리보기용 두 묶음에 함께 들어간 라이브러리(MIT·ISC·BSD-3-Clause·0BSD 등)의 원문과 echarts NOTICE 는 [common/vendor/LICENSES-preview.txt](common/vendor/LICENSES-preview.txt) 에 있습니다. hwp.js 만 고쳐서 넣었습니다(아래 표).

| 라이브러리 | 버전 | 파일 | 라이선스 | 출처 |
|---|---|---|---|---|
| PDF.js | 3.11.174 | `authoring/vendor/pdf.min.js`, `authoring/vendor/pdf.worker.min.js` | Apache-2.0 · Copyright Mozilla Foundation | https://github.com/mozilla/pdf.js |
| OpenCV (opencv.js) | 4.12.0 | `authoring/vendor/opencv.js` | Apache-2.0 | https://github.com/opencv/opencv |
| hwp.js (+ pako, cfb) | 0.0.3 | `common/vendor/hwp.min.js` | Apache-2.0 (pako: MIT·Zlib) · **고침**: 압축하지 않고 저장한 한글 파일도 열리게, 압축 풀기에 실패하면 원래 바이트를 씀 | https://github.com/hahnlee/hwp.js |
| pptx-preview (+ jszip, lodash, echarts, zrender, uuid, tslib) | 1.0.7 | `common/vendor/pptx-preview.min.js` | ISC (함께 묶인 것: MIT·Apache-2.0·BSD-3-Clause·0BSD) | https://www.npmjs.com/package/pptx-preview |

시험(`tests/`)에서만 쓰는 playwright-core 는 저장소에 들어 있지 않고 `npm install` 로 받습니다(Apache-2.0).
