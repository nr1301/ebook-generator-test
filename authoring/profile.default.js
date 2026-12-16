// 「교과 공통(기본)」 교과 설정 — 교과별 규칙이 없어도 어떤 교과서·자료로든 만들 수 있게 (2026-12-16 나리님)
//   버튼 종류 = 파일 종류(확장자) — PPT·문서·PDF·그림·영상·링크·자료
//   버튼 이름 = 파일 이름 속 제목 (「16_탐구 활동지.hwp」 → 16쪽에 「탐구 활동지」 버튼)
// 교과 규칙이 있는 교과는 profile.<교과>.js 로 따로 둔다(예: profile.info1.js 「중학 정보」).
// file:// 에서 fetch 가 막히므로 script 로 싣는다. 먼저 정해 둔 기본 교과가 있으면 그것을 쓴다(시험이 과학2 를 싣는 자리).
window.COMMON_PROFILE =
{
  "schemaVersion": "0.1",
  "profileId": "common",
  "name": "교과 공통(기본)",
  "defaultSize": { "h": 0.028, "w": null, "lockAspect": false },
  "sizePresets": [
    { "id": "s", "label": "작게", "h": 0.021 },
    { "id": "m", "label": "보통", "h": 0.028 },
    { "id": "l", "label": "크게", "h": 0.038 }
  ],
  "themes": [
    { "id": "slides", "label": "PPT",  "color": "#7A3FCB", "onColor": "#FFFFFF" },
    { "id": "doc",    "label": "문서", "color": "#2F55E0", "onColor": "#FFFFFF" },
    { "id": "pdf",    "label": "PDF",  "color": "#B26A05", "onColor": "#FFFFFF" },
    { "id": "visual", "label": "그림", "color": "#0E7490", "onColor": "#FFFFFF" },
    { "id": "media",  "label": "영상", "color": "#C0392B", "onColor": "#FFFFFF" },
    { "id": "link",   "label": "링크", "color": "#1B7F5E", "onColor": "#FFFFFF" },
    { "id": "etc",    "label": "기타", "color": "#5A6472", "onColor": "#FFFFFF" }
  ],
  "buttons": [
    { "id": "slides", "label": "PPT",  "themeId": "slides", "assetKind": "slides",   "fileCode": "PT", "icon": "presentation", "extensions": ["ppt", "pptx", "pps", "ppsx", "odp", "key"] },
    { "id": "doc",    "label": "문서", "themeId": "doc",    "assetKind": "etc",      "icon": "pencil", "extensions": ["hwp", "hwpx", "doc", "docx", "xls", "xlsx", "txt", "odt", "ods"] },
    { "id": "pdf",    "label": "PDF",  "themeId": "pdf",    "assetKind": "etc",      "icon": "file", "extensions": ["pdf"] },
    { "id": "figure", "label": "그림", "themeId": "visual", "assetKind": "image",    "fileCode": "IM", "icon": "image", "defaultDisplay": "icon", "defaultSize": { "h": 0.022, "w": null, "lockAspect": true }, "extensions": ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg"] },
    { "id": "video",  "label": "영상", "themeId": "media",  "assetKind": "video",    "fileCode": "VD", "icon": "play", "extensions": ["mp4", "webm", "mov", "m4v", "avi", "wmv", "mp3", "wav", "m4a"] },
    { "id": "link",   "label": "링크", "themeId": "link",   "assetKind": "external", "fileCode": "EX", "icon": "link", "extensions": ["url", "html", "htm", "webloc", "ent"] },
    { "id": "etc",    "label": "자료", "themeId": "etc",    "assetKind": "etc",      "icon": "file" }
  ],
  "pageTypes": [
    { "id": "plain", "label": "일반 지면", "side": "any", "buttonIds": [] }
  ],
  "globalButtons": []
}
;
window.DEFAULT_PROFILE = window.DEFAULT_PROFILE || window.COMMON_PROFILE;
