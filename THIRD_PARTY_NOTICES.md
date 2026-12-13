# 외부 라이브러리

이 저장소에는 아래 라이브러리가 고치지 않은 채로 들어 있습니다. 두 라이브러리 모두 Apache License 2.0을 따르며, 원문은 [licenses/Apache-2.0.txt](licenses/Apache-2.0.txt) 에 있습니다.

| 라이브러리 | 버전 | 파일 | 라이선스 | 출처 |
|---|---|---|---|---|
| PDF.js | 3.11.174 | `authoring/vendor/pdf.min.js`, `authoring/vendor/pdf.worker.min.js` | Apache-2.0 · Copyright Mozilla Foundation | https://github.com/mozilla/pdf.js |
| OpenCV (opencv.js) | 4.12.0 | `authoring/vendor/opencv.js` | Apache-2.0 | https://github.com/opencv/opencv |

시험(`tests/`)에서만 쓰는 playwright-core 는 저장소에 들어 있지 않고 `npm install` 로 받습니다(Apache-2.0).
