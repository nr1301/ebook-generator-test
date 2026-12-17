/* =========================================================================
   e-book 저작기 코어 — WBS 2.1 버튼 배치 / 2.2 드래그&드롭 / 2.3 저장·재열기
   schema/ v0.1 (common·book·page·profile) 에 그대로 맞춤.
   - 좌표는 unitCoord 0~1만. 절대 픽셀 저장 없음
   - 크기 상속 3단: profile.defaultSize → button.defaultSize → object.size
   - 펼침 경계 위반은 경고가 아니라 배치 차단
   - 실행취소는 처음부터 스택 방식
   - 코드에 교과 지식 0 — 팔레트·테마·지면유형은 전부 프로파일에서 나온다
   ========================================================================= */
(function () {
"use strict";

const SCHEMA_VERSION = "0.1";
const AUTOSAVE_KEY = "ebook-authoring:autosave:v2";
const UNDO_LIMIT = 60;
const STACK_GAP = 0.006;
const LABEL_MAX = 40;                       // page.schema: label maxLength
const TITLE_MAX = 80;                       // page.schema: title maxLength
/* 자료 이름 — 원래 파일 이름에서 뽑는다 (2026-12-16 나리님: 파일 이름 속 제목을 쓰고, 이름이 코드뿐이면 뺀다)
   「미래엔_정보_개념정리_Ⅰ-1-01. 컴퓨팅 시스템의 구성」 → 컴퓨팅 시스템의 구성 · 「프로젝트보고서_02.맛집지도만들기」 → 맛집지도만들기
   「수행평가 활동지_Ⅴ단원_디지털 윤리 토의」 → 디지털 윤리 토의 · 「…_스마트 교실_자동 출석부 만들기」 → 스마트 교실: 자동 출석부 만들기(파일 이름엔 「:」을 못 써서 _)
   「MINani10100」(코드) · 「[미래엔] 중학교 정보 1-1-1단원」「…_1단원28쪽」(단원·쪽만) · 버튼 이름과 같은 것 → 없음 */
function titleFromName(name, label) {
  const s = String(name || "").replace(/\.[^.]+$/, "").trim();
  if (!s || /^[A-Za-z]+[\d_-]*\d$/.test(s)) return null;
  const m = s.match(/(?:^|[_\s])(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ\dA-Za-z]+-)*\d+\.\s*(.+)$/);
  const t = (m ? m[1] : s.split("_").pop()).replace(/\s*_\s*/g, ": ").replace(/\s+/g, " ").trim();
  if (!/[가-힣]{2}/.test(t) || /단원|\d+쪽|개정|이미지\s*\d*$|문제은행|^\[/.test(t)) return null;
  const z = v => String(v || "").replace(/[\s·:\-_.()]/g, "");
  if (z(t) === z(label) || z(t) === z((label || "").replace(/\s*\d+$/, ""))) return null;
  return t.slice(0, TITLE_MAX);
}

/* 파일명 규약: {차시|인쇄쪽}_{자료코드}_{이름}[_@{contentSeq}].{확장자} */
const CODE_LABEL = { TG: "지도안", PT: "수업PPT", WS: "활동지", VD: "영상", IM: "이미지", AN: "예시답·풀이", EX: "외부도구" };

/* 아이콘 — 프로파일의 icon 이름으로 찾는다. 없으면 file */
const ICONS = {
  clipboard: "M9 3h6v3H9zM7 5H5v16h14V5h-2M9 11h6M9 15h6",
  presentation: "M3 4h18M4 4v9h16V4M9 21l3-4 3 4",
  pencil: "M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z",
  play: "M8 5l11 7-11 7z",
  check: "M4 13l5 5L20 7",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  image: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6",
  link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  file: "M14 3H7v18h12V8zM14 3v5h5"
};
function iconSvg(name) {
  const d = ICONS[name] || ICONS.file;
  return `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}

/* ---------------------------------------------------------------- 상태 */
const S = {
  profile: null,
  book: null,
  pages: {},          // { [index]: page.schema 객체 }
  bgUrls: {},         // { [index]: objectURL }  — 저장 대상 아님
  bgFiles: {},        // { [index]: File } — 「미리보기」로 넘길 원본 (저장 안 함)
  pageText: {},       // { [index]: words[] | File(text/{k}.json) } — 쪽 찾기(draft-guess.js)용 지면 글자 (저장 안 함)
  assetBase: null,   // 주소로 연 프로젝트의 자료 폴더 주소 — 자료를 열 때 여기서 읽는다 (openFromUrl)
  assetFiles: {},     // { [asset.path]: File } — 끌어다 놓은 자료 원본 (세션 동안만)
  spread: 0,
  selId: null,
  selG: null,         // 선택한 전역 버튼 { gid, page }
  undo: [], redo: [],
  dirty: false,
  unsaved: false      // 파일에 아직 저장하지 않은 변경이 있다 (닫을 때 묻는다)
};

/* ---------------------------------------------------------------- 유틸 */
const $  = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const clone = o => JSON.parse(JSON.stringify(o));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const objId = () => "obj-" + Array.from({ length: 8 }, () =>
  "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");
const stackId = () => "stk-" + Math.random().toString(36).slice(2, 8);
const nowIso = () => new Date().toISOString();
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

/* 알림 — 긴 문장은 읽을 시간만큼 오래 둔다(글자당 0.09초, 2.4~10초). 누르면 바로 닫힌다 */
function toast(msg, isErr) {
  const el = document.createElement("div");
  el.className = "toast" + (isErr ? " err" : "");
  el.textContent = msg;
  el.title = "누르면 닫힙니다";
  el.onclick = () => el.remove();
  document.body.appendChild(el);
  setTimeout(() => el.remove(), Math.min(10000, Math.max(2400, String(msg).length * 90)));
}
function setStatus(msg, cls) {
  const el = $("#status");
  el.textContent = msg;
  el.title = msg;   // 좁은 화면에서 잘려도 마우스를 올리면 전체 문장
  el.className = "status" + (cls ? " " + cls : "");
}

/* ---------------------------------------------------------------- 프로파일 조회 */
const btnDef = id => (S.profile.buttons || []).find(b => b.id === id) || null;
const thm = id => (S.profile.themes || []).find(t => t.id === id) || { id, label: id, color: "#5A6472", onColor: "#fff" };
const themeOf = o => thm((btnDef(o.buttonId) || {}).themeId);
const pageTypeDef = id => (S.profile.pageTypes || []).find(p => p.id === id) || null;
const presets = () => S.profile.sizePresets || [];

/* v0.9 자리 잡기용 — 버튼이 지면에서 차지하는 크기(0~1)를 실제로 그려서 잰다 */
function measureEl(el, pageIdx) {
  let box = document.getElementById("measure-box");
  if (!box) {
    box = document.createElement("div"); box.id = "measure-box"; box.className = "page";
    box.style.cssText = "position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none";
    box.innerHTML = `<div class="layer"></div>`; document.body.appendChild(box);
  }
  const H = 1000, W = Math.round(H * pageAspect(pageIdx));
  box.style.width = W + "px"; box.style.height = H + "px";
  el.style.left = "0"; el.style.top = "0";
  box.firstChild.appendChild(el);
  const r = [el.offsetWidth / W, el.offsetHeight / H];
  el.remove();
  return r;
}
function measureObj(o, pageIdx) { return measureEl(objEl(o, pageIdx, 1000), pageIdx); }
function occupiedRects(pageIdx, except) {     // 이 쪽에 이미 있는 버튼(전역 포함)의 자리 [x0,y0,x1,y1]
  const out = [];
  S.pages[pageIdx].objects.forEach(o => { if (except && except.has(o)) return; const [w, h] = measureObj(o, pageIdx); out.push([o.at.x, o.at.y, o.at.x + w, o.at.y + h]); });
  globalsFor(pageIdx).filter(gb => !gHidden(pageIdx, gb)).forEach(gb => { const [w, h] = measureEl(globalEl(gb, 1000, pageIdx), pageIdx); out.push([gb.at.x, gb.at.y, gb.at.x + w, gb.at.y + h]); });
  return out;
}

/* 화면에 그리는 버튼 크기·색 (2026-12-16 나리님: 버튼이 작고 어두워 눈에 안 띔)
   저장하는 높이(size.h)는 그대로 두고 그릴 때만 키운다 — 글자 있는 버튼 1.3배, 글자 없는 아이콘 1.5배.
   교사 화면(viewer.js)도 같은 값을 쓴다. 색은 테마 색에 흰색을 섞어 밝게 + 흰 테두리 */
const BTN_SCALE = { icon: 1.5, other: 1.3, image: 1.0 };
const btnScale = disp => disp === "icon" ? BTN_SCALE.icon : disp === "image" ? BTN_SCALE.image : BTN_SCALE.other;
const btnColor = c => `color-mix(in srgb, ${c} 62%, white)`;
/* 크기 상속 3단 */
function effSize(o) {
  const d = btnDef(o.buttonId) || {};
  return Object.assign({ h: 0.028, w: null, lockAspect: false },
    S.profile.defaultSize || {}, d.defaultSize || {}, o.size || {});
}
function effDisplay(o) {
  if (o.display) return o.display;
  const d = btnDef(o.buttonId) || {};
  return d.defaultDisplay || (d.image ? "image" : "pill");
}

/* ---------------------------------------------------------------- 프로젝트 */
function blankPage(index) {
  return {
    schemaVersion: SCHEMA_VERSION,
    index,
    printedPage: index + (S.book ? S.book.pageNumbering.offset : 0),
    pageTypeId: null,
    objects: [],
    authoring: { updatedAt: nowIso(), reviewed: false }
  };
}
function newProject(opt) {
  saveHandle = null;   // 새 프로젝트는 저장할 파일을 새로 고른다
  S.profile = opt.profile || clone(window.DEFAULT_PROFILE);
  ensureGlobalIds(S.profile);
  S.book = {
    schemaVersion: SCHEMA_VERSION,
    bookId: opt.bookId || "untitled-book",
    title: opt.title || "새 이북",
    subject: opt.subject || "",
    grade: opt.grade || "",
    pageCount: opt.pageCount || 40,
    profileId: S.profile.profileId,
    pageNumbering: { offset: opt.offset == null ? 0 : opt.offset },
    spread: { mode: "spread", firstPageAlone: opt.firstPageAlone == null ? true : !!opt.firstPageAlone },
    master: { format: "webp", baseQuality: 72, baseLongEdge: 3000, thumbQuality: 60, thumbLongEdge: 240, targetBytes: 286720, maxBytes: 460800 },
    units: clone(opt.units || []),
    pages: [],
    authoring: { createdAt: nowIso(), updatedAt: nowIso(), sourcePdf: opt.sourcePdf || "" }
  };
  if (!S.book.subject) delete S.book.subject;
  if (!S.book.grade) delete S.book.grade;
  S.pages = {};
  for (let i = 1; i <= S.book.pageCount; i++) S.pages[i] = blankPage(i);
  S.bgUrls = {}; S.bgFiles = {}; S.pageText = {}; S.spread = 0; S.selId = null; S.undo = []; S.redo = []; S.dirty = false; S.unsaved = false;
}

/* book.pages[] 는 목차 캐시 — 저장 직전에 다시 만든다 (validate 의 objectCount 무결성).
   book.schema 가 항목마다 master(마스터 이미지 해시)를 요구하므로, 배경이 붙은 지면만 올라간다.
   → 배경 파이프라인(1.x)이 저작보다 먼저다. 배경 없이 배치한 지면은 검증 패널이 경고한다. */
function rebuildBookPages() {
  const prevAll = S.book.pages || [];
  S.book.pages = Object.values(S.pages)
    .sort((a, b) => a.index - b.index)
    .map(p => {
      const prev = prevAll.find(e => e.index === p.index);
      if (!prev || !prev.master) return null;
      const e = {
        index: p.index,
        printedPage: p.printedPage,
        master: prev.master,
        pageTypeId: p.pageTypeId,
        objectCount: p.objects.length
      };
      if (prev.aspect) e.aspect = prev.aspect;
      if (prev.unitId) e.unitId = prev.unitId;
      return e;
    })
    .filter(Boolean);
}
function bookPageEntry(index) { return (S.book.pages || []).find(p => p.index === index); }
function setBookPageEntry(index, patch) {
  let e = bookPageEntry(index);
  if (!e) { e = { index, printedPage: index + S.book.pageNumbering.offset, pageTypeId: null, objectCount: 0 }; S.book.pages.push(e); }
  Object.assign(e, patch);
}
function pageAspect(index) {
  const e = bookPageEntry(index);
  return (e && e.aspect) || 0.764;
}

/* ---------------------------------------------------------------- 펼침 */
function spreadPages() { return spreadPagesOf(S.spread); }
function spreadPagesOf(sp) {    // 2026-12-06 쪽 목록이 펼침마다 부른다
  const n = S.book.pageCount;
  if (S.book.spread.firstPageAlone) {
    if (sp === 0) return [null, n >= 1 ? 1 : null];
    const l = sp * 2, r = l + 1;
    return [l <= n ? l : null, r <= n ? r : null];
  }
  const l = sp * 2 + 1, r = l + 1;
  return [l <= n ? l : null, r <= n ? r : null];
}
function spreadCount() {
  const n = S.book.pageCount;
  return S.book.spread.firstPageAlone ? Math.floor(n / 2) + 1 : Math.ceil(n / 2);
}
function goToPage(idx) {
  S.spread = S.book.spread.firstPageAlone
    ? (idx <= 1 ? 0 : Math.floor(idx / 2))
    : Math.floor((idx - 1) / 2);
}

/* ---------------------------------------------------------------- 편집 신호 (측정 모듈 등 바깥에서 구독) */
const editListeners = [];
function notify(label) { editListeners.forEach(f => { try { f(label); } catch (_) { /* 구독자 오류는 무시 */ } }); }

/* ---------------------------------------------------------------- 실행취소 스택 */
function pushUndo(label) {
  notify(label);
  S.undo.push(snapNow(label));
  if (S.undo.length > UNDO_LIMIT) S.undo.shift();
  S.redo.length = 0;
  S.dirty = S.unsaved = true;
  refreshUndoUI();
}
function snapNow(label) { return { label, pages: clone(S.pages), book: clone(S.book), sel: S.selId, selG: clone(S.selG), gbs: clone(S.profile.globalButtons || []) }; }
function applySnap(s) {
  S.pages = clone(s.pages); S.book = clone(s.book); S.selId = s.sel; S.selG = clone(s.selG || null);
  if (s.gbs) S.profile.globalButtons = clone(s.gbs);
  if (S.selG && !gbById(S.selG.gid)) S.selG = null;
}
function undo() {
  if (!S.undo.length) return;
  const s = S.undo.pop(); S.redo.push(snapNow(s.label)); applySnap(s); S.dirty = S.unsaved = true;
  notify("실행취소");
  renderAll(); setStatus("실행취소: " + s.label);
}
function redo() {
  if (!S.redo.length) return;
  const s = S.redo.pop(); S.undo.push(snapNow(s.label)); applySnap(s); S.dirty = S.unsaved = true;
  notify("다시실행");
  renderAll(); setStatus("다시실행: " + s.label);
}
function refreshUndoUI() {
  $("#btn-undo").disabled = !S.undo.length;
  $("#btn-redo").disabled = !S.redo.length;
}

/* ---------------------------------------------------------------- 객체 */
function makeObject(buttonId, x, y, extra) {
  const d = btnDef(buttonId) || { id: "etc", label: "자료", assetKind: "etc" };
  const o = {
    id: objId(),
    kind: "button",
    at: { x, y },
    target: d.defaultTarget || "teacher",
    buttonId: d.id,
    label: (d.label || "").slice(0, LABEL_MAX),
    assetKind: d.assetKind,
    action: "open"
  };
  return Object.assign(o, extra || {});
}
function findObj(id) {
  for (const k of Object.keys(S.pages)) {
    const o = S.pages[k].objects.find(x => x.id === id);
    if (o) return o;
  }
  return null;
}
function findPageOf(id) {
  for (const k of Object.keys(S.pages)) if (S.pages[k].objects.some(x => x.id === id)) return +k;
  return null;
}
function touch(index) {
  S.pages[index].authoring = S.pages[index].authoring || {};
  S.pages[index].authoring.updatedAt = nowIso();
  S.book.authoring.updatedAt = nowIso();
}

/* ---------------------------------------------------------------- 렌더 */
function renderAll() {
  renderPalette();
  renderSpread();
  renderInspector();
  renderValidate();
  renderSpreadList();
  refreshUndoUI();
  const [L, R] = spreadPages();
  const pp = [L, R].filter(Boolean).map(i => S.pages[i].printedPage);
  $("#spread-label").textContent = `${pp.join("–") || "—"}쪽 · 펼침 ${S.spread + 1} / ${spreadCount()}`;
  const off = S.book.pageNumbering.offset;
  $("#page-size-note").textContent = `${S.book.title} · ${1 + off}–${S.book.pageCount + off}쪽 (${S.book.pageCount}장)`;
}

function renderPalette() {
  $("#profile-name").textContent = S.profile ? "· " + S.profile.name : "";
  hidePalPreview();   // 목록을 다시 그리면 마우스가 올라가 있던 항목이 사라져 mouseleave 가 오지 않는다
  const wrap = $("#palette-list"); wrap.innerHTML = "";
  const q = normName(($("#pal-search") || {}).value || "");
  (S.profile.themes || []).forEach(t => {
    const list = (S.profile.buttons || []).filter(b => b.themeId === t.id && (!q || normName(b.label).includes(q)));
    if (!list.length) return;
    const g = document.createElement("div"); g.className = "pal-group";
    g.innerHTML = `<h4>${escapeHtml(t.label)}</h4>`;
    list.forEach(b => g.appendChild(palItem(b, t, true)));
    wrap.appendChild(g);
  });
  const gl = $("#global-list"); gl.innerHTML = "";
  (S.profile.globalButtons || []).forEach(gb => {
    const d = btnDef(gb.buttonId) || { icon: "file", themeId: "etc" };
    const it = palItem({ id: gb.buttonId, label: gb.label || d.label, icon: d.icon }, thm(d.themeId), false);
    const st = gStats(gb);
    it.title = `공통 버튼 · ${st.shown}쪽에 표시 · 연결 ${st.linked}/${st.shown} — 눌러서 선택`;
    it.onclick = () => { const [L, R] = spreadPages(); S.selId = null; S.selG = { gid: gb.id, page: L || R || 1 }; renderAll(); };
    if (st.linked < st.shown) it.insertAdjacentHTML("beforeend", `<span class="pcount">${st.linked}/${st.shown}</span>`);
    gl.appendChild(it);
  });
  if (q && !wrap.children.length) wrap.innerHTML = `<div class="hint">「${escapeHtml($("#pal-search").value)}」 버튼이 없습니다</div>`;
  if (!(S.profile.globalButtons || []).length) gl.innerHTML = `<div class="hint">없음 — 지면의 버튼을 고른 뒤 속성 패널의 「모든 쪽에 같은 자리로」를 누르세요</div>`;
}
/* 2026-12-06 목록은 작은 색 네모 + 이름. 지면에 놓았을 때 모양은 마우스를 올리면(미리보기),
   끄는 동안(손에 들린 모양) 지금 확대 비율의 실제 알약으로 보여 준다 */
function palItem(def, t, draggable) {
  const el = document.createElement("div");
  el.className = "pal-item";
  el.innerHTML = `<span class="sw" style="background:${t.color};color:${t.onColor || "#fff"}">${iconSvg(def.icon)}</span><span class="nm">${escapeHtml(def.label)}</span>`;
  if (draggable) {
    el.draggable = true;
    el.addEventListener("mouseenter", () => showPalPreview(el, def));
    el.addEventListener("mouseleave", hidePalPreview);
    el.addEventListener("dragstart", e => {
      hidePalPreview();
      e.dataTransfer.setData("text/ebook-button", def.id);
      e.dataTransfer.effectAllowed = "copy";
      const g = realPill(def), box = $("#pal-ghost");
      box.innerHTML = ""; box.appendChild(g);
      e.dataTransfer.setDragImage(g, g.offsetWidth / 2, g.offsetHeight / 2);
    });
  } else {
    el.title = "공통 버튼 — 모든 쪽의 같은 자리에 뜹니다";
  }
  return el;
}

/* 지면에 놓았을 때와 같은 알약 — objEl 로 그리되 자료 표시(미연결 등)는 뺀다 */
function realPill(def) {
  const o = { id: "pal-pv", kind: "button", at: { x: 0, y: 0 }, target: "teacher", buttonId: def.id, label: def.label };
  const el = objEl(o, 0, pageGeom().h);
  el.classList.remove("t-undefined"); el.querySelectorAll(".badge").forEach(b => b.remove());
  el.style.position = "relative"; el.style.left = el.style.top = "0";
  return el;
}
function showPalPreview(item, def) {
  let pv = $("#pal-pv");
  if (!pv) { pv = document.createElement("div"); pv.id = "pal-pv"; document.body.appendChild(pv); }
  const sz = effSize({ buttonId: def.id }), pre = presetOf(sz.h);
  pv.innerHTML = `<div class="t">지면에 놓으면 이렇게 보입니다</div><div class="stage"></div>
    <div class="m">크기 「${pre ? escapeHtml(pre.label) : "기본"}」 · 지금 확대 ${Math.round(zoom * 100)}% 기준${def.fileCode ? ` · 파일 이름 코드 ${escapeHtml(def.fileCode)}` : ""}</div>`;
  $(".stage", pv).appendChild(realPill(def));
  const r = item.getBoundingClientRect();
  pv.style.left = (r.right + 10) + "px";
  pv.style.top = Math.max(8, Math.min(window.innerHeight - 140, r.top - 30)) + "px";
  pv.hidden = false;
}
function hidePalPreview() { const pv = $("#pal-pv"); if (pv) pv.hidden = true; }

/* ---------------------------------------------------------------- 2026-12-06 쪽 목록 (왼쪽 「쪽」 탭) */
let lastIssues = [];   // renderValidate 가 채운다 — 쪽마다 「남은 일」 수
function renderSpreadList() {
  const box = $("#spread-list");
  if (!box || !$("#pane-pages").classList.contains("on")) return;   // 보일 때만 그린다
  const left = {};
  lastIssues.forEach(i => { if (!i.internal && i.page != null) left[i.page] = (left[i.page] || 0) + 1; });
  let total = 0, html = "";
  for (let sp = 0; sp < spreadCount(); sp++) {
    const ps = spreadPagesOf(sp);
    const nBtn = ps.reduce((a, i) => a + (i ? S.pages[i].objects.length + globalsFor(i).filter(gb => !gHidden(i, gb)).length : 0), 0);
    const nLeft = ps.reduce((a, i) => a + (i ? left[i] || 0 : 0), 0);
    total += nLeft;
    const th = i => i == null ? `<div class="th none"></div>`
      : `<div class="th" style="aspect-ratio:${pageAspect(i)};${S.bgUrls[i] ? `background-image:url('${S.bgUrls[i]}')` : ""}">${S.bgUrls[i] ? "" : "<i></i><i></i><i></i>"}</div>`;
    html += `<div class="sp${sp === S.spread ? " on" : ""}" data-sp="${sp}"><div class="thumbs">${th(ps[0])}${th(ps[1])}</div>
      <div class="meta"><b>${ps.filter(Boolean).map(i => S.pages[i].printedPage).join("–")}쪽</b>
      <span class="st">버튼 ${nBtn} · ${nLeft ? `<span class="e">남은 일 ${nLeft}</span>` : nBtn ? `<span class="k">✓ 끝남</span>` : "비어 있음"}</span></div></div>`;
  }
  box.innerHTML = `<div class="sec">펼침 ${spreadCount()}개 <span class="hint">${total ? "남은 일 " + total : "남은 일 없음"}</span></div>` + html;
  $$(".sp", box).forEach(el => el.onclick = () => { S.spread = +el.dataset.sp; S.selId = null; S.selG = null; renderAll(); notify("펼침 이동"); });
  const on = $(".sp.on", box); if (on) on.scrollIntoView({ block: "nearest" });
}
function showPane(name) {
  $$("#rail .ri[data-pane]").forEach(b => b.classList.toggle("on", b.dataset.pane === name));
  $$("#palette .pane").forEach(p => p.classList.toggle("on", p.id === "pane-" + name));
  renderSpreadList();
}

/* ---------------------------------------------------------------- 2026-12-06 확대·축소
   zoom 은 「화면에 맞춤」 크기에 곱하는 배율(1 = 100%). 지면을 그 크기(px)로 다시 그릴 뿐이라
   버튼 자리(0~1 비율)·끌어 놓기 좌표 계산은 그대로다. 저장하지 않는다 */
let zoom = 1;
const ZOOM_MIN = 0.5, ZOOM_MAX = 4;
function setZoom(v, cx, cy) {
  const st = $("#stage"), old = zoom;
  zoom = clamp(Math.round(v * 100) / 100, ZOOM_MIN, ZOOM_MAX);
  const r = st.getBoundingClientRect();
  const ax = cx == null ? st.clientWidth / 2 : cx - r.left, ay = cy == null ? st.clientHeight / 2 : cy - r.top;
  const px = st.scrollLeft + ax, py = st.scrollTop + ay;
  renderSpread();
  const k = zoom / old;   // 마우스가 가리키던 곳이 그 자리에 남도록
  st.scrollLeft = px * k - ax; st.scrollTop = py * k - ay;
  $("#zoom-val").textContent = Math.round(zoom * 100) + "%";
  $("#zoom-range").value = Math.round(zoom * 100);
}

/* ---------------------------------------------------------------- 2026-12-06 고른 버튼 위 도구 줄 */
function hideCtx() { const c = $("#ctx"); if (c) c.remove(); }
function renderCtx() {
  hideCtx();
  if (!S.selId) return;
  const el = $(`#spread .obj[data-id="${S.selId}"]`); if (!el) return;
  const o = findObj(S.selId); if (!o) return;
  const st = $("#stage").getBoundingClientRect(), r = el.getBoundingClientRect();
  if (r.bottom < st.top || r.top > st.bottom || r.right < st.left || r.left > st.right) return;   // 화면 밖
  const pre = presetOf(effSize(o).h);
  const aiKey = aiMarkOf(findPageOf(o.id), o.id) ? o.id : null;
  const c = document.createElement("div"); c.id = "ctx";
  c.innerHTML = (aiKey ? `<button data-a="adopt" class="ai" title="AI 가 고른 쪽·버튼이 맞으면 채택합니다 — 채택해야 배포용으로 내보낼 수 있습니다">✓ 채택</button><i></i>` : "") + presets().map(p => `<button class="${pre && pre.id === p.id ? "on" : ""}" data-h="${p.h}" title="크기 ${escapeHtml(p.label)} ( [ ] 로 한 단계 )">${escapeHtml(p.label)}</button>`).join("") +
    `<i></i><button data-a="file" title="자료 파일을 골라 이 버튼에 연결합니다">📎 파일 고르기</button>` +
    `<button data-a="global" title="모든 쪽의 같은 자리에 뜨게 합니다">모든 쪽에</button><i></i>` +
    `<button data-a="del" class="danger" title="Delete">삭제</button>`;
  document.body.appendChild(c);
  const above = r.top - c.offsetHeight - 10 > st.top;
  c.style.left = clamp(r.left + r.width / 2 - c.offsetWidth / 2, st.left + 4, st.right - c.offsetWidth - 4) + "px";
  c.style.top = (above ? r.top - c.offsetHeight - 10 : r.bottom + 12) + "px";
  c.addEventListener("pointerdown", e => e.stopPropagation());
  $$("button", c).forEach(b => b.onclick = () => {
    if (b.dataset.h) {
      pushUndo("크기 프리셋");
      const x = findObj(S.selId);
      x.size = Object.assign({ w: null }, x.size, { h: +b.dataset.h }); syncStackSize(x);
      touch(findPageOf(x.id)); renderAll();
    } else if (b.dataset.a === "file") { const f = $("#f-file"); if (f) f.click(); }
    else if (b.dataset.a === "global") promoteToGlobal(findObj(S.selId));
    else if (b.dataset.a === "del") deleteSelected();
    else if (b.dataset.a === "adopt") aiAdopt(findPageOf(S.selId), S.selId);
  });
}

function pageGeom() {
  const stage = $("#stage");
  const [L, R] = spreadPages();
  const arL = pageAspect(L || R || 1), arR = pageAspect(R || L || 1);
  /* 2026-12-13 — 둘레 여백은 CSS 값을 읽는다. 디자인 개편 때 padding 24→32px 로 바뀌었는데 48(24×2)을 빼고 있어
     「화면에 맞춤」이 16px 넘쳐 늘 가로 스크롤(→ 세로 스크롤까지)이 생겼다. 쪽 사이 2px·위아래 1px 씩 덜 쓴다 */
  const cs = getComputedStyle(stage);
  const padW = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + 2;
  const padH = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + 2;
  const availW = Math.max(200, stage.clientWidth - padW), availH = Math.max(200, stage.clientHeight - padH);
  let h = availH;
  if (h * (arL + arR) + 2 > availW) h = (availW - 2) / (arL + arR);
  h *= zoom;   // 2026-12-06 확대·축소
  return { h: Math.floor(h), wL: Math.floor(h * arL), wR: Math.floor(h * arR) };
}

function renderSpread() {
  const [L, R] = spreadPages();
  const g = pageGeom();
  const grid = $("#chk-grid").checked, safe = $("#chk-safe").checked;
  $$("#spread .page").forEach((pEl, i) => {
    const idx = i === 0 ? L : R;
    pEl.style.width = (i === 0 ? g.wL : g.wR) + "px";
    pEl.style.height = g.h + "px";
    pEl.dataset.page = idx == null ? "" : idx;
    pEl.classList.toggle("dim", idx == null);
    pEl.classList.toggle("grid", grid && idx != null);
    pEl.classList.toggle("safe", safe && idx != null);
    const bg = $(".page-bg", pEl);
    const url = idx != null && S.bgUrls[idx];
    bg.style.backgroundImage = url ? `url("${url}")` : "";
    bg.classList.toggle("empty", !url && idx != null);
    const pt = idx != null && S.pages[idx].pageTypeId ? pageTypeDef(S.pages[idx].pageTypeId) : null;
    $(".page-no", pEl).textContent = idx == null ? ""
      : `${S.pages[idx].printedPage}쪽${pt ? " · " + pt.label : ""}`;
    const layer = $(".layer", pEl); layer.innerHTML = "";
    if (idx == null) return;
    layoutStacks(idx);
    S.pages[idx].objects.forEach(o => layer.appendChild(objEl(o, idx, g.h)));
    globalsFor(idx).forEach(gb => layer.appendChild(globalEl(gb, g.h, idx)));
  });
  markOverflow();
  renderCtx();
  $("#nav-prev").disabled = S.spread === 0;
  $("#nav-next").disabled = S.spread >= spreadCount() - 1;
  renderPageTypeBar();
}

function objEl(o, pageIdx, pageH) {
  const sz = effSize(o), disp = effDisplay(o), t = themeOf(o), d = btnDef(o.buttonId) || {};
  const el = document.createElement("div");
  el.className = "obj d-" + disp + (o.id === S.selId ? " sel" : "") + (o.target !== "teacher" ? " t-" + o.target : "");
  el.dataset.id = o.id; el.dataset.page = pageIdx;
  const hpx = sz.h * btnScale(disp) * pageH;
  el.style.left = (o.at.x * 100) + "%";
  el.style.top = (o.at.y * 100) + "%";
  el.style.height = hpx + "px";
  el.style.fontSize = (hpx * 0.44) + "px";
  const isImg = disp === "image" && d.image;
  if (isImg) {
    el.classList.add("img");
    el.style.width = (hpx * (d.imageAspect || 1)) + "px";
  } else {
    el.style.background = btnColor(t.color); el.style.color = t.onColor || "#fff";
    if (disp === "icon") el.style.width = hpx + "px";
    if (sz.w != null) { el.style.width = (sz.w * 100) + "%"; el.classList.add("wrap"); el.style.height = "auto"; }
  }
  el.innerHTML =
    (isImg
      ? `<img class="bimg" src="${d.image}" alt="${escapeHtml(o.label || d.label || "")}" draggable="false">`
      : (disp === "label" ? "" : iconSvg(d.icon)) +
        (disp === "icon" ? "" : `<span class="lbl">${escapeHtml(o.label || d.label || "")}</span>`)) +
    (o.asset && o.asset.cmsCode ? `<span class="badge">CMS</span>` : "") +
    (!o.asset ? `<span class="badge warn">미연결</span>` : !o.asset.path ? `<span class="badge warn">파일 필요</span>` : "");
  const ai = aiMarkOf(pageIdx, o.id);
  if (ai) { el.classList.add("ai"); el.insertAdjacentHTML("beforeend", `<span class="aitag">AI</span>`); }
  if (o.asset) el.title = (o.asset.path || "오프라인용 파일 없음 — 「파일 고르기」로 붙이세요") + (o.asset.cmsCode ? ` · @${o.asset.cmsCode}` : "");
  el.addEventListener("pointerdown", startMove);
  if (o.id === S.selId) addHandles(el, o, disp, sz);
  return el;
}
/* ---------------------------------------------------------------- 3.3 전역 버튼
   선언(위치·종류·크기·표시 범위·공통 자료)은 프로파일 globalButtons 에 한 번만,
   쪽마다 다른 것(자료·숨김)은 지면 page.globals[gid] 에만 둔다 — 250쪽에 같은 버튼을 250번 저장하지 않는다 */
function slugId(v) { return String(v || "g").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "g"; }
function ensureGlobalIds(prof) {
  const used = new Set();
  (prof.globalButtons || []).forEach((gb, i) => {
    let id = gb.id && !used.has(gb.id) ? gb.id : `g-${slugId(gb.buttonId)}-${i + 1}`;
    while (used.has(id)) id += "x";
    gb.id = id; used.add(id);
  });
}
const gbById = gid => (S.profile.globalButtons || []).find(g => g.id === gid) || null;
function gShows(gb, pageIdx) {
  const ptId = S.pages[pageIdx] && S.pages[pageIdx].pageTypeId;
  return gb.showOn === "all" || gb.showOn == null || (Array.isArray(gb.showOn) && !!ptId && gb.showOn.includes(ptId));
}
function globalsFor(pageIdx) { return (S.profile.globalButtons || []).filter(gb => gShows(gb, pageIdx)); }
function gLink(pageIdx, gid) { const p = S.pages[pageIdx]; return (p && p.globals && p.globals[gid]) || null; }
function gSetLink(pageIdx, gid, patch) {
  const p = S.pages[pageIdx];
  p.globals = p.globals || {};
  const cur = Object.assign({}, p.globals[gid] || {}, patch);
  Object.keys(cur).forEach(k => { if (cur[k] == null || cur[k] === false) delete cur[k]; });
  if (Object.keys(cur).length) p.globals[gid] = cur; else delete p.globals[gid];
  if (!Object.keys(p.globals).length) delete p.globals;
}
function gAsset(pageIdx, gb) { const l = gLink(pageIdx, gb.id); return (l && l.asset) || gb.asset || null; }
function gHidden(pageIdx, gb) { const l = gLink(pageIdx, gb.id); return !!(l && l.hidden); }
function gSize(gb) { const d = btnDef(gb.buttonId) || {}; return Object.assign({ h: 0.024, w: null }, S.profile.defaultSize || {}, d.defaultSize || {}, gb.size || {}); }
/* 이 쪽에서 실제로 보여야 할 버튼 전부 (뷰어·배포 빌드가 그대로 쓸 해석 규칙) */
function resolvePageButtons(pageIdx) {
  const p = S.pages[pageIdx]; if (!p) return [];
  const own = p.objects.map(o => Object.assign({ source: "page" }, clone(o)));
  const gl = globalsFor(pageIdx).filter(gb => !gHidden(pageIdx, gb)).map(gb => {
    const d = btnDef(gb.buttonId) || {};
    const r = { source: "global", globalId: gb.id, kind: "button", buttonId: gb.buttonId, label: gb.label || d.label || "",
      at: clone(gb.at), size: gSize(gb), display: gb.display || d.defaultDisplay || "pill", target: "teacher", action: "open" };
    const a = gAsset(pageIdx, gb); if (a) r.asset = clone(a);
    return r;
  });
  return own.concat(gl);
}
function globalEl(gb, pageH, pageIdx) {
  const d = btnDef(gb.buttonId) || {};
  const t = thm(d.themeId);
  const sz = gSize(gb);
  const disp = gb.display || d.defaultDisplay || "pill";
  const hidden = gHidden(pageIdx, gb), asset = gAsset(pageIdx, gb);
  const el = document.createElement("div");
  el.className = "obj global d-" + disp + (hidden ? " off" : "") +
    (S.selG && S.selG.gid === gb.id ? " sel" : "");
  el.dataset.gid = gb.id; el.dataset.page = pageIdx;
  const hpx = sz.h * btnScale(disp) * pageH;
  el.style.left = (gb.at.x * 100) + "%"; el.style.top = (gb.at.y * 100) + "%";
  el.style.height = hpx + "px"; el.style.fontSize = (hpx * 0.44) + "px";
  const isImg = disp === "image" && d.image;
  if (isImg) {
    el.classList.add("img");
    el.style.width = (hpx * (d.imageAspect || 1)) + "px";
  } else {
    el.style.background = btnColor(t.color); el.style.color = t.onColor || "#fff";
    if (disp === "icon") el.style.width = hpx + "px";
    if (sz.w != null) { el.style.width = (sz.w * 100) + "%"; el.classList.add("wrap"); el.style.height = "auto"; }
  }
  el.innerHTML = (isImg
      ? `<img class="bimg" src="${d.image}" alt="${escapeHtml(gb.label || d.label || "")}" draggable="false">`
      : (disp === "label" ? "" : iconSvg(d.icon)) +
        (disp === "icon" ? "" : `<span class="lbl">${escapeHtml(gb.label || d.label || "")}</span>`)) +
    `<span class="gtag" title="공통 버튼">공통</span>` +
    (hidden ? "" : !asset ? `<span class="badge warn">미연결</span>` : !asset.path ? `<span class="badge warn">파일 필요</span>` : asset.cmsCode ? `<span class="badge">CMS</span>` : "");
  el.title = hidden ? "공통 버튼 — 이 쪽에서는 숨김" : "공통 버튼 — 모든 쪽에서 같은 자리입니다. 자료 파일을 여기 놓으면 이 쪽에만 연결됩니다";
  const ai = aiMarkOf(pageIdx, "g:" + gb.id);
  if (ai) { el.classList.add("ai"); el.insertAdjacentHTML("beforeend", `<span class="aitag">AI</span>`); el.title = `AI 제안 — ${ai.reason}`; }
  el.addEventListener("pointerdown", startGlobalMove);
  return el;
}
let gdrag = null;
/* 지면 버튼을 누르면 입력 칸(쪽 번호 등)에 남은 커서를 뺀다 — 안 빼면 Delete·화살표가 버튼이 아니라 그 칸으로 간다
   (2026-12-16 시연 점검: 「쪽 번호」에 9 → Enter → 아이콘 누르고 Delete 가 안 먹음) */
function blurField() {
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur();
}
function startGlobalMove(e) {
  if (e.button !== 0) return;
  const el = e.currentTarget, gb = gbById(el.dataset.gid); if (!gb) return;
  e.preventDefault(); e.stopPropagation(); blurField();
  S.selId = null; S.selG = { gid: gb.id, page: +el.dataset.page };
  const pEl = el.closest(".page"), r = pEl.getBoundingClientRect();
  gdrag = { gid: gb.id, rect: r, moved: false,
    ox: (e.clientX - r.left) / r.width - gb.at.x, oy: (e.clientY - r.top) / r.height - gb.at.y,
    wU: el.offsetWidth / pEl.clientWidth, hU: el.offsetHeight / pEl.clientHeight, before: snapNow("전역 이동") };
  window.addEventListener("pointermove", onGlobalMove);
  window.addEventListener("pointerup", endGlobalMove);
  renderAll();
}
function onGlobalMove(e) {
  if (!gdrag) return;
  const gb = gbById(gdrag.gid); if (!gb) return;
  gb.at = { x: clamp((e.clientX - gdrag.rect.left) / gdrag.rect.width - gdrag.ox, 0, 1 - gdrag.wU),
            y: clamp((e.clientY - gdrag.rect.top) / gdrag.rect.height - gdrag.oy, 0, 1 - gdrag.hU) };
  gdrag.moved = true;
  $$(`#spread .obj.global[data-gid="${gb.id}"]`).forEach(x => { x.style.left = (gb.at.x * 100) + "%"; x.style.top = (gb.at.y * 100) + "%"; });
}
function endGlobalMove() {
  window.removeEventListener("pointermove", onGlobalMove);
  window.removeEventListener("pointerup", endGlobalMove);
  const d = gdrag; gdrag = null; if (!d) return;
  if (d.moved) {
    const gb = gbById(d.gid);
    gb.at = { x: +gb.at.x.toFixed(4), y: +gb.at.y.toFixed(4) };
    notify("전역 이동");
    S.undo.push(d.before); if (S.undo.length > UNDO_LIMIT) S.undo.shift();
    S.redo.length = 0; S.dirty = S.unsaved = true; S.book.authoring.updatedAt = nowIso();
    setStatus("공통 버튼을 옮겼습니다 — 모든 쪽에 같이 적용됩니다", "ok");
  }
  renderAll();
}
/* 파일 한 개 → 이 쪽의 전역 버튼에 연결 */
function linkGlobalFile(gid, pageIdx, file) {
  const p = parseFileName(file.name);
  const asset = { path: `docs/${unitOf(pageIdx)}/${file.name}`, bytes: file.size };
  if (p.cmsCode) asset.cmsCode = p.cmsCode;
  S.assetFiles[asset.path] = file;
  gSetLink(pageIdx, gid, { asset: keepCms((gLink(pageIdx, gid) || {}).asset, asset), hidden: null });
}
/* 파일 여러 개 → 파일명 앞 쪽번호대로 쪽마다 연결 ({쪽}_{코드}_{이름}) */
function bulkLinkGlobal(gid, files) {
  const gb = gbById(gid); if (!gb) return;
  const fc = (btnDef(gb.buttonId) || {}).fileCode;
  const off = S.book.pageNumbering.offset;
  const done = [], skip = [];
  const plan = [];
  Array.from(files).forEach(f => {
    const p = parseFileName(f.name);
    const printed = parseInt(p.slot != null ? p.slot : (f.name.match(/^(\d{1,4})[_\s-]/) || [])[1], 10);
    const idx = printed - off;
    if (!Number.isFinite(printed) || !S.pages[idx]) { skip.push(`${f.name} (쪽번호 없음·범위 밖)`); return; }
    if (p.ok && fc && p.code !== fc) { skip.push(`${f.name} (자료 코드가 ${fc}가 아님)`); return; }
    if (!gShows(gb, idx)) { skip.push(`${f.name} (${printed}쪽은 표시 범위 밖)`); return; }
    plan.push([idx, f, printed]);
  });
  if (!plan.length) { toast(`연결할 파일이 없습니다 — ${skip.length}개를 건너뛰었습니다. 파일 이름이 「16_${fc || "PT"}_이름」처럼 쪽번호와 자료 코드로 시작하는지 확인하세요`, true); return; }
  pushUndo("전역 한꺼번에 연결");
  plan.forEach(([idx, f, printed]) => { linkGlobalFile(gid, idx, f); done.push(printed); });
  renderAll();
  setStatus(`공통 버튼 「${gb.label || gb.buttonId}」 ${done.length}쪽 연결${skip.length ? ` · ${skip.length}개 건너뜀` : ""}`, skip.length ? "warn" : "ok");
  if (skip.length) toast(`건너뜀: ${skip.slice(0, 3).join(" / ")}${skip.length > 3 ? ` 외 ${skip.length - 3}` : ""}`, true);
}
function promoteToGlobal(o) {
  const pi = findPageOf(o.id);
  pushUndo("전역 버튼으로");
  const prof = S.profile; prof.globalButtons = prof.globalButtons || [];
  /* 라벨은 버튼 종류 이름으로 — 쪽마다 자료(파일 이름)가 다르므로 첫 파일 이름을 전 쪽에 쓰면 틀린다 */
  const gb = { id: "", buttonId: o.buttonId, label: (btnDef(o.buttonId) || {}).label || o.label, at: clone(o.at), showOn: "all" };
  if (o.size) gb.size = clone(o.size);
  if (o.display) gb.display = o.display;
  let n = prof.globalButtons.length + 1, id;
  do { id = `g-${slugId(o.buttonId)}-${n++}`; } while (gbById(id));
  gb.id = id;
  prof.globalButtons.push(gb);
  if (o.asset) gSetLink(pi, id, { asset: clone(o.asset) });
  leaveStack(o, pi);
  S.pages[pi].objects = S.pages[pi].objects.filter(x => x.id !== o.id);
  S.selId = null; S.selG = { gid: id, page: pi };
  touch(pi); renderAll();
  setStatus(`「${gb.label}」을 공통 버튼으로 바꿨습니다 — 모든 쪽의 같은 자리에 뜹니다. 쪽마다 자료를 연결하세요`, "ok");
}
function removeGlobal(gid) {
  const gb = gbById(gid); if (!gb) return;
  pushUndo("전역 해제");
  S.profile.globalButtons = S.profile.globalButtons.filter(g => g.id !== gid);
  Object.values(S.pages).forEach(p => { if (p.globals) { delete p.globals[gid]; if (!Object.keys(p.globals).length) delete p.globals; } });
  S.selG = null; renderAll();
  setStatus(`「${gb.label || gb.buttonId}」 공통 버튼을 해제했습니다 — 쪽마다 연결도 함께 지웠습니다 (실행취소로 되돌릴 수 있습니다)`, "ok");
}
function gStats(gb) {
  let shown = 0, linked = 0, hidden = 0;
  Object.keys(S.pages).forEach(k => {
    const i = +k; if (!gShows(gb, i)) return;
    if (gHidden(i, gb)) { hidden++; return; }
    shown++; const a = gAsset(i, gb); if (a && a.path) linked++;
  });
  return { shown, linked, hidden };
}

function markOverflow() {
  $$("#spread .obj:not(.global)").forEach(el => {
    const pEl = el.closest(".page");
    const o = findObj(el.dataset.id); if (!o) return;
    const wU = el.offsetWidth / pEl.clientWidth, hU = el.offsetHeight / pEl.clientHeight;
    el.classList.toggle("bad",
      o.at.x < -1e-6 || o.at.y < -1e-6 || o.at.x + wU > 1 + 1e-6 || o.at.y + hU > 1 + 1e-6);
  });
}

/* ---------------------------------------------------------------- 지면유형 바 */
function renderPageTypeBar() {
  const bar = $("#pagetype-bar");
  const [L, R] = spreadPages();
  bar.innerHTML = "";
  [L, R].forEach(idx => {
    if (idx == null) return;
    const cur = S.pages[idx].pageTypeId;
    const wrap = document.createElement("div");
    wrap.className = "pt-item";
    wrap.innerHTML = `<span class="muted">${S.pages[idx].printedPage}쪽</span>`;
    const sel = document.createElement("select");
    sel.innerHTML = `<option value="">(유형 없음)</option>` +
      (S.profile.pageTypes || []).map(p =>
        `<option value="${p.id}" ${p.id === cur ? "selected" : ""}>${escapeHtml(p.label)}</option>`).join("");
    sel.onchange = () => {
      pushUndo("지면유형 변경");
      S.pages[idx].pageTypeId = sel.value || null;
      setBookPageEntry(idx, { pageTypeId: sel.value || null });
      touch(idx); renderAll();
    };
    wrap.appendChild(sel);
    const btn = document.createElement("button");
    btn.className = "t"; btn.innerHTML = `<span class="w">버튼 </span>세트 놓기`;   // 좁은 화면에서는 「세트 놓기」만 (style.css)
    btn.disabled = !cur;
    btn.title = "이 유형에 늘 붙는 버튼들을 지면 왼쪽 위에 빈 버튼으로 미리 놓습니다. 파일을 버튼 위에 놓으면 연결됩니다";
    btn.onclick = () => applyPageType(idx);
    wrap.appendChild(btn);
    bar.appendChild(wrap);
  });
}
function applyPageType(idx) {
  const pt = pageTypeDef(S.pages[idx].pageTypeId);
  if (!pt || !pt.buttonIds.length) return;
  pushUndo("지면유형 버튼 세트");
  const sid = stackId();
  const base = S.profile.defaultSize || { h: 0.028, w: null };
  let y = 0.08;
  pt.buttonIds.forEach((bid, i) => {
    if (!btnDef(bid)) return;
    const o = makeObject(bid, 0.07, y, { stackId: sid, stackOrder: i, size: clone(base) });
    S.pages[idx].objects.push(o);
    y += (base.h || 0.028) * btnScale(effDisplay(o)) + STACK_GAP;
  });
  touch(idx); renderAll();
  setStatus(`${pt.label} 버튼 ${pt.buttonIds.length}개를 놓았습니다 — 파일을 버튼 위에 놓거나 「자료 폴더 지정하기」로 채우세요`, "ok");
}

/* ---------------------------------------------------------------- 스택 */
function layoutStacks(pageIdx) {
  const stacks = {};
  S.pages[pageIdx].objects.forEach(o => { if (o.stackId) (stacks[o.stackId] = stacks[o.stackId] || []).push(o); });
  Object.values(stacks).forEach(list => {
    list.sort((a, b) => (a.stackOrder || 0) - (b.stackOrder || 0));
    list.forEach((o, i) => { o.stackOrder = i; });
    const a = list[0];
    let y = a.at.y;
    list.forEach(o => { o.at.x = a.at.x; o.at.y = y; y += effSize(o).h * btnScale(effDisplay(o)) + STACK_GAP; });   // 그리는 크기(btnScale)로 쌓는다
  });
}
/* validate.mjs 는 같은 스택의 size 를 JSON 동일성으로 본다 → 합류 시 앵커 크기로 맞춘다 */
function joinStack(anchor, mover) {
  const sid = anchor.stackId || stackId();
  anchor.stackId = sid;
  if (anchor.stackOrder == null) anchor.stackOrder = 0;
  mover.stackId = sid;
  mover.stackOrder = 999;
  mover.size = anchor.size ? clone(anchor.size) : clone(effSize(anchor));
  if (!anchor.size) anchor.size = clone(effSize(anchor));
}
function leaveStack(o, pageIdx) {
  if (!o || !o.stackId) return;
  const sid = o.stackId;
  delete o.stackId; delete o.stackOrder;
  const rest = S.pages[pageIdx].objects.filter(x => x.stackId === sid);
  if (rest.length === 1) { delete rest[0].stackId; delete rest[0].stackOrder; }
}

/* ---------------------------------------------------------------- 배치 */
function setupPageDrops() {
  $$("#spread .page").forEach(pEl => {
    pEl.addEventListener("dragover", e => {
      if (!pEl.dataset.page) return;
      const ty = Array.from(e.dataTransfer.types);
      if (!ty.includes("text/ebook-button") && !ty.includes("Files")) return;
      e.preventDefault(); e.dataTransfer.dropEffect = "copy";
      pEl.classList.add("drop-ok");
    });
    pEl.addEventListener("dragleave", () => pEl.classList.remove("drop-ok"));
    pEl.addEventListener("drop", e => {
      pEl.classList.remove("drop-ok");
      e.preventDefault();
      const idx = +pEl.dataset.page;
      if (!idx) { toast("이 자리는 쪽이 없는 빈칸입니다. 옆 쪽 지면 위에 놓으세요", true); return; }
      const r = pEl.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      const files0 = Array.from(e.dataTransfer.files || []);
      const gHit = files0.length && document.elementsFromPoint(e.clientX, e.clientY).find(x => x.classList && x.classList.contains("global") && +x.dataset.page === idx);
      if (gHit) {
        const gb = gbById(gHit.dataset.gid);
        pushUndo("전역 자료 연결");
        linkGlobalFile(gb.id, idx, files0[0]);
        S.selId = null; S.selG = { gid: gb.id, page: idx };
        touch(idx); renderAll();
        setStatus(`${S.pages[idx].printedPage}쪽 공통 버튼 「${gb.label || gb.buttonId}」 ← ${files0[0].name}`, "ok");
        if (files0.length > 1) toast("공통 버튼에는 한 쪽에 파일 하나만 연결됩니다. 첫 파일만 연결했습니다. 나머지는 지면의 빈 곳에 놓으세요", true);
        return;
      }
      const bid = e.dataTransfer.getData("text/ebook-button");
      if (bid) return placeButton(bid, idx, x, y, null);
      const files = Array.from(e.dataTransfer.files || []);
      /* v0.8 — 파일 하나를 빈 버튼(세트로 미리 놓은 것 등) 위에 놓으면 그 버튼에 연결. 새 버튼을 만들지 않는다 */
      const hit0 = files.length === 1 ? hitObject(idx, x, y) : null;
      if (hit0 && !(hit0.asset && hit0.asset.path)) return linkFileToObject(hit0, idx, files[0]);
      if (files.length) dropFiles(files, idx, x, y);
    });
  });
}

function measure(o, pageIdx) {
  const pEl = $$("#spread .page").find(p => +p.dataset.page === pageIdx);
  if (!pEl) return { w: 0.2, h: 0.03 };
  const probe = objEl(o, pageIdx, pEl.clientHeight);
  probe.style.visibility = "hidden"; probe.style.left = "0"; probe.style.top = "0";
  $(".layer", pEl).appendChild(probe);
  const r = { w: probe.offsetWidth / pEl.clientWidth, h: probe.offsetHeight / pEl.clientHeight };
  probe.remove();
  return r;
}

function placeButton(buttonId, pageIdx, x, y, extra) {
  const o = makeObject(buttonId, x, y, extra);
  const m = measure(o, pageIdx);
  o.at.x = x - m.w / 2; o.at.y = y - m.h / 2;
  if (m.w > 1 || m.h > 1) { toast("버튼이 지면보다 커서 놓을 수 없습니다. 지면 이미지가 제대로 붙었는지 확인하세요 — 「지면 폴더 불러오기」로 다시 붙이면 됩니다", true); return null; }
  if (o.at.x < 0 || o.at.y < 0 || o.at.x + m.w > 1 || o.at.y + m.h > 1) {
    toast("버튼이 지면 밖으로 나가서 놓을 수 없습니다. 지면 가장자리에서 조금 안쪽에 놓으세요", true); return null;
  }
  const hit = hitObject(pageIdx, x, y);
  pushUndo("버튼 배치");
  S.pages[pageIdx].objects.push(o);
  if (hit) joinStack(hit, o);
  S.selId = o.id; S.selG = null;
  touch(pageIdx);
  renderAll();
  setStatus(`놓음: ${o.label}${hit ? " (묶음에 합류)" : ""}`, "ok");
  return o;
}
function hitObject(pageIdx, x, y, exceptId) {
  const pEl = $$("#spread .page").find(p => +p.dataset.page === pageIdx);
  if (!pEl) return null;
  for (const o of S.pages[pageIdx].objects) {
    if (o.id === exceptId) continue;
    const el = $(`.obj[data-id="${o.id}"]`, pEl);
    if (!el) continue;
    const w = el.offsetWidth / pEl.clientWidth, h = el.offsetHeight / pEl.clientHeight;
    if (x >= o.at.x && x <= o.at.x + w && y >= o.at.y && y <= o.at.y + h) return o;
  }
  return null;
}

/* ---------------------------------------------------------------- 3.1 크기 핸들 */
/* 모서리(se) = 비율 유지 확대·축소 (프리셋 근처에서 자석, Alt = 자석 끔)
   오른쪽 변(e) = 고정폭. 더블클릭 = 자동폭. lockAspect·아이콘형에는 없음
   스택은 함께 바뀌고(syncStackSize), 지면 밖으로는 키울 수 없다(펼침 경계 차단) */
const H_MIN = 0.01, H_MAX = 0.3, W_MIN = 0.03, SNAP = 0.12;
function addHandles(el, o, disp, sz) {
  const se = document.createElement("span");
  se.className = "hdl se"; se.title = "끌어서 크기 조정 (Alt: 자석 끄기)";
  se.addEventListener("pointerdown", e => startResize(e, "se"));
  el.appendChild(se);
  if (disp !== "icon" && !sz.lockAspect) {
    const eh = document.createElement("span");
    eh.className = "hdl e"; eh.title = "끌어서 폭 고정 · 더블클릭하면 자동 폭";
    eh.addEventListener("pointerdown", e => startResize(e, "e"));
    eh.addEventListener("dblclick", e => e.stopPropagation());   // 더블클릭 판정은 endResize 에서 (클릭마다 다시 그려져 dblclick 이 안 옴)
    el.appendChild(eh);
  }
}
function stackMembers(o, pageIdx) {
  return o.stackId ? S.pages[pageIdx].objects.filter(x => x.stackId === o.stackId) : [o];
}
function presetOf(h) { return presets().find(p => Math.abs(p.h - h) < 1e-6) || null; }
let rs = null, lastETap = null;
function startResize(e, kind) {
  if (e.button !== 0) return;
  e.stopPropagation(); e.preventDefault();
  const el = e.currentTarget.parentElement;
  const o = findObj(el.dataset.id); if (!o) return;
  const pageIdx = +el.dataset.page, pEl = el.closest(".page");
  const pw = pEl.clientWidth, ph = pEl.clientHeight;
  const mem = stackMembers(o, pageIdx);
  let mw = 0, mh = 0, top = 1;
  mem.forEach(m => {
    const me = $(`.obj[data-id="${m.id}"]`, pEl); if (!me) return;
    mw = Math.max(mw, me.offsetWidth / pw); mh = Math.max(mh, me.offsetHeight / ph);
    top = Math.min(top, m.at.y);
  });
  rs = {
    id: o.id, pageIdx, kind, rect: pEl.getBoundingClientRect(),
    x0: o.at.x, y0: o.at.y, wU0: el.offsetWidth / pw, hU0: el.offsetHeight / ph,
    s0: clone(effSize(o)), n: mem.length, mw, mh, top,
    before: snapNow(kind === "e" ? "폭 조정" : "크기 조정"), changed: false
  };
  window.addEventListener("pointermove", onResize);
  window.addEventListener("pointerup", endResize);
  window.addEventListener("pointercancel", endResize);
  document.body.classList.add(kind === "e" ? "rs-e" : "rs-se"); hideCtx();
}
function onResize(e) {
  if (!rs) return;
  const o = findObj(rs.id); if (!o) return;
  const px = (e.clientX - rs.rect.left) / rs.rect.width, py = (e.clientY - rs.rect.top) / rs.rect.height;
  const s0 = rs.s0;
  let h = s0.h, w = s0.w, snapped = null;
  if (rs.kind === "se") {
    let f = ((px - rs.x0) / rs.wU0 + (py - rs.y0) / rs.hU0) / 2;
    const fMax = Math.min(H_MAX / s0.h,
      (1 - rs.x0) / rs.mw,
      (1 - rs.top - (rs.n - 1) * STACK_GAP) / (rs.n * rs.mh));
    f = clamp(f, H_MIN / s0.h, Math.max(H_MIN / s0.h, fMax));
    h = s0.h * f;
    if (s0.w != null) w = Math.min(1 - rs.x0, s0.w * f);
    if (!e.altKey && s0.w == null) {
      const near = presets().find(p => Math.abs(p.h - h) <= p.h * SNAP && p.h / s0.h <= fMax + 1e-9);
      if (near) { h = near.h; snapped = near; }
    }
  } else {
    w = clamp(px - rs.x0, W_MIN, 1 - rs.x0);
  }
  o.size = { h: +h.toFixed(4), w: w == null ? null : +w.toFixed(4), lockAspect: !!s0.lockAspect };
  syncStackSize(o);
  rs.changed = true;
  renderSpread();
  showSizeTip(o, snapped);
}
function showSizeTip(o, snapped) {
  const pEl = $$("#spread .page").find(p => +p.dataset.page === rs.pageIdx); if (!pEl) return;
  const sz = effSize(o), pre = snapped || presetOf(sz.h);
  const tip = document.createElement("div");
  tip.className = "size-tip";
  tip.textContent = `높이 ${(sz.h * 100).toFixed(1)}%` + (pre ? ` · ${pre.label}` : "") +
    (sz.w == null ? " · 폭 자동" : ` · 폭 ${(sz.w * 100).toFixed(0)}%`) +
    (rs.n > 1 ? ` · 묶음 ${rs.n}개 함께` : "");
  /* 스택 전체 아래에 띄운다 (위에 두면 스택 윗 버튼을 가림). 지면 아래 끝이면 위로 */
  let bottom = 0, top = 1;
  stackMembers(o, rs.pageIdx).forEach(m => {
    const me = $(`.obj[data-id="${m.id}"]`, pEl); if (!me) return;
    bottom = Math.max(bottom, m.at.y + me.offsetHeight / pEl.clientHeight);
    top = Math.min(top, m.at.y);
  });
  tip.style.left = (o.at.x * 100) + "%";
  tip.style.top = bottom < 0.94 ? `calc(${bottom * 100}% + 10px)` : `calc(${top * 100}% - 30px)`;
  $(".layer", pEl).appendChild(tip);
}
function endResize() {
  if (!rs) return;
  const d = rs; rs = null;
  window.removeEventListener("pointermove", onResize);
  window.removeEventListener("pointerup", endResize);
  window.removeEventListener("pointercancel", endResize);
  document.body.classList.remove("rs-e", "rs-se");
  if (!d.changed && d.kind === "e") {
    const now = performance.now();
    if (lastETap && lastETap.id === d.id && now - lastETap.t < 450) { lastETap = null; setAutoWidth(); return; }
    lastETap = { id: d.id, t: now };
  }
  if (d.changed) {
    lastETap = null;
    const o = findObj(d.id);
    if (o && JSON.stringify(effSize(o)) !== JSON.stringify(Object.assign({}, d.s0, { lockAspect: !!d.s0.lockAspect }))) {
      notify(d.kind === "e" ? "폭 조정" : "크기 조정");
      S.undo.push(d.before); if (S.undo.length > UNDO_LIMIT) S.undo.shift();
      S.redo.length = 0; S.dirty = S.unsaved = true;
      touch(d.pageIdx);
      const sz = effSize(o), pre = presetOf(sz.h);
      setStatus(`${d.kind === "e" ? "폭" : "크기"}: 높이 ${(sz.h * 100).toFixed(1)}%${pre ? " (" + pre.label + ")" : ""}${sz.w == null ? "" : " · 폭 " + (sz.w * 100).toFixed(0) + "%"}${d.n > 1 ? ` · 묶음 ${d.n}개` : ""}`, "ok");
    }
  }
  renderAll();
}
function setAutoWidth() {
  const o = S.selId && findObj(S.selId); if (!o) return;
  if (effSize(o).w == null) return;
  pushUndo("자동 폭");
  o.size = Object.assign({}, effSize(o), { w: null });
  syncStackSize(o); touch(findPageOf(o.id)); renderAll();
  setStatus("폭: 라벨 길이에 맞춤", "ok");
}
/* [ ] = 프리셋 한 단계. 지면 밖으로 나가면 되돌린다 */
function stepPreset(dir) {
  const o = S.selId && findObj(S.selId); if (!o) return;
  const list = presets().slice().sort((a, b) => a.h - b.h); if (!list.length) return;
  const h = effSize(o).h;
  let i = list.findIndex(p => Math.abs(p.h - h) < 1e-6);
  if (i < 0) i = dir > 0 ? list.findIndex(p => p.h > h) : list.map(p => p.h < h).lastIndexOf(true);
  else i += dir;
  if (i < 0 || i >= list.length) { setStatus(dir > 0 ? "가장 큰 크기입니다" : "가장 작은 크기입니다"); return; }
  const pi = findPageOf(o.id);
  pushUndo("크기 단계");
  const f = list[i].h / h, cur = effSize(o);
  o.size = { h: list[i].h, w: cur.w == null ? null : +Math.min(1, cur.w * f).toFixed(4), lockAspect: !!cur.lockAspect };
  syncStackSize(o); renderAll();
  const bad = stackMembers(o, pi).some(m => { const el = $(`#spread .obj[data-id="${m.id}"]`); return el && el.classList.contains("bad"); });
  if (bad) { undo(); S.redo.length = 0; refreshUndoUI(); toast("더 키우면 지면 밖으로 나갑니다. 버튼을 안쪽으로 옮긴 뒤 키우세요", true); return; }
  touch(pi); setStatus(`크기: ${list[i].label}`, "ok");
}

/* ---------------------------------------------------------------- 이동 */
let drag = null;
function startMove(e) {
  if (e.button !== 0) return;
  const el = e.currentTarget;
  if (el.classList.contains("global")) return;
  const id = el.dataset.id, pageIdx = +el.dataset.page, o = findObj(id);
  if (!o) return;
  blurField();
  S.selId = id; S.selG = null; hideCtx();
  $$("#spread .obj").forEach(x => x.classList.toggle("sel", x.dataset.id === id));
  renderInspector();
  const pEl = el.closest(".page"), r = pEl.getBoundingClientRect();
  drag = {
    id, pageIdx, el, rect: r, moved: false,
    ox: (e.clientX - r.left) / r.width - o.at.x,
    oy: (e.clientY - r.top) / r.height - o.at.y,
    wU: el.offsetWidth / pEl.clientWidth,
    hU: el.offsetHeight / pEl.clientHeight,
    start: clone(o.at), before: snapNow("이동")
  };
  el.setPointerCapture(e.pointerId);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", endMove);
  el.addEventListener("pointercancel", endMove);
  e.preventDefault();
}
function onMove(e) {
  if (!drag) return;
  const o = findObj(drag.id); if (!o) return;
  /* 펼침 경계 밖으로는 나가지 못한다 */
  o.at.x = clamp((e.clientX - drag.rect.left) / drag.rect.width - drag.ox, 0, 1 - drag.wU);
  o.at.y = clamp((e.clientY - drag.rect.top) / drag.rect.height - drag.oy, 0, 1 - drag.hU);
  drag.moved = true;
  if (o.stackId) layoutStacks(drag.pageIdx);
  $$(`#spread .page[data-page="${drag.pageIdx}"] .obj:not(.global)`).forEach(el => {
    const oo = findObj(el.dataset.id); if (!oo) return;
    el.style.left = (oo.at.x * 100) + "%"; el.style.top = (oo.at.y * 100) + "%";
  });
}
function endMove(e) {
  if (!drag) return;
  const d = drag; drag = null;
  d.el.removeEventListener("pointermove", onMove);
  d.el.removeEventListener("pointerup", endMove);
  d.el.removeEventListener("pointercancel", endMove);
  const o = findObj(d.id);
  if (!o || !d.moved) { renderAll(); return; }
  const end = clone(o.at);
  notify("이동");
  S.undo.push(d.before); if (S.undo.length > UNDO_LIMIT) S.undo.shift();
  S.redo.length = 0; S.dirty = S.unsaved = true;
  o.at = end;
  const hit = hitObject(d.pageIdx, o.at.x + d.wU / 2, o.at.y + d.hU / 2, d.id);
  if (hit) { leaveStack(o, d.pageIdx); joinStack(hit, o); setStatus("묶음에 합류했습니다", "ok"); }
  else if (o.stackId) {
    const mate = S.pages[d.pageIdx].objects.find(x => x.stackId === o.stackId && x.id !== o.id);
    if (mate && Math.abs(o.at.x - mate.at.x) > 0.04) { leaveStack(o, d.pageIdx); setStatus("묶음에서 빠졌습니다"); }
  }
  touch(d.pageIdx);
  renderAll();
}

/* ---------------------------------------------------------------- 파일 드롭 → 자료 연결 */
function parseFileName(name) {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  let cmsCode = null;
  const body = stem.replace(/_@(\d{1,12})$/, (m, g) => { cmsCode = g; return ""; });
  const parts = body.split("_");
  if (parts.length >= 3 && CODE_LABEL[parts[1]])
    return { ok: true, slot: parts[0], code: parts[1], title: parts.slice(2).join("_"), cmsCode, ext, name };
  return { ok: false, slot: null, code: null, title: stem, cmsCode, ext, name };
}
function unitOf(pageIdx) {
  const u = (S.book.units || []).find(u => pageIdx >= u.fromIndex && pageIdx <= u.toIndex);
  return u ? u.id : "common";
}
function candidatesForCode(code) { return (S.profile.buttons || []).filter(b => b.fileCode === code); }
const etcId = () => (btnDef("etc") ? "etc" : (S.profile.buttons[0] || {}).id);

/* v0.8 — 자료코드가 여러 버튼에 걸리면 먼저 「파일 이름 = 버튼 이름」으로 고른다.
   16_TG_학습 지도안.hwp → 학습 지도안. 이름으로 안 갈릴 때만 선택 창을 띄운다 */
function normName(s) { return String(s || "").replace(/[\s_\-·.()]/g, "").toLowerCase(); }
function matchByName(cands, title) {
  const t = normName(title);
  if (!t) return null;
  const exact = cands.filter(c => normName(c.label) === t);
  if (exact.length === 1) return exact[0].id;
  const part = cands.filter(c => { const l = normName(c.label); return l && (t.includes(l) || l.includes(t)); });
  if (part.length === 1) return part[0].id;
  /* 「실험 영상_과정」처럼 한쪽이 다른 쪽을 품는 경우가 여럿이면 가장 긴 이름이 이긴다 */
  if (part.length > 1) {
    part.sort((a, b) => normName(b.label).length - normName(a.label).length);
    if (normName(part[0].label).length > normName(part[1].label).length && t.includes(normName(part[0].label))) return part[0].id;
  }
  return null;
}
/* askCache: 같은 이름을 여러 번 물어보지 않도록 (초안 만들기에서 「도움 영상」이 두 쪽에 있을 때 등) */
/* 자료코드로 못 고르면 확장자로 — 교과 설정의 buttons[].extensions (「교과 공통(기본)」, 2026-12-16). 없으면 「자료」 */
function byExtension(ext) {
  const e = String(ext || "").toLowerCase();
  const b = e && (S.profile.buttons || []).find(b => (b.extensions || []).includes(e));
  return b ? b.id : etcId();
}
async function resolveButton(p, askCache) {
  if (!p.ok) return byExtension(p.ext);
  const c = candidatesForCode(p.code);
  if (c.length === 0) return byExtension(p.ext);
  if (c.length === 1) return c[0].id;
  const byName = matchByName(c, p.title);
  if (byName) return byName;
  const key = p.code + "|" + normName(p.title);
  if (askCache && key in askCache) return askCache[key];
  const bid = await chooseButton(c, p);
  if (askCache) askCache[key] = bid;
  return bid;
}

/* CMS 코드를 먼저 넣은 자료에 파일을 붙일 때 그 코드를 지킨다. 파일 이름에 코드(_@123)가 있으면 그쪽이 우선 */
function keepCms(old, asset) {
  if (old && old.cmsCode && !asset.cmsCode) asset.cmsCode = old.cmsCode;
  return asset;
}
function linkFileToObject(o, pageIdx, f) {
  const p = parseFileName(f.name);
  const asset = { path: `docs/${unitOf(pageIdx)}/${f.name}`, bytes: f.size };
  if (p.cmsCode) asset.cmsCode = p.cmsCode;
  pushUndo("자료 연결");
  S.assetFiles[asset.path] = f;
  o.asset = keepCms(o.asset, asset);
  o.label = (p.ok ? p.title : f.name.replace(/\.[^.]+$/, "")).slice(0, LABEL_MAX);
  { const t = titleFromName(f.name, o.label); if (t) o.title = t; else delete o.title; }
  S.selId = o.id; S.selG = null;
  touch(pageIdx); renderAll();
  setStatus(`「${(btnDef(o.buttonId) || {}).label || o.label}」에 연결 ← ${f.name}`, "ok");
}

async function dropFiles(files, pageIdx, x, y) {
  let dx = x, dy = y, n = 0;
  let sid = null;
  const ask = {};
  for (const f of files) {
    const p = parseFileName(f.name);
    const bid = await resolveButton(p, ask);
    if (bid == null) continue;
    const d = btnDef(bid) || {};
    const asset = { path: `docs/${unitOf(pageIdx)}/${f.name}`, bytes: f.size };
    S.assetFiles[asset.path] = f;
    if (p.cmsCode) asset.cmsCode = p.cmsCode;
    const o = placeButton(bid, pageIdx, dx, dy, {
      label: (p.ok ? p.title : p.name).slice(0, LABEL_MAX),
      assetKind: d.assetKind || "etc",
      asset
    });
    if (!o) continue;
    { const t = titleFromName(f.name, o.label); if (t) o.title = t; }
    n++;
    /* 여러 파일을 한 번에 끌어놓으면 같은 stackId (스키마 주석대로) */
    if (files.length > 1) {
      if (!sid) { sid = stackId(); o.stackId = sid; o.stackOrder = 0; o.size = clone(effSize(o)); }
      else {
        const anchor = S.pages[pageIdx].objects.find(z => z.stackId === sid);
        if (anchor) joinStack(anchor, o);
      }
      layoutStacks(pageIdx);
    } else {
      dy += 0.04; if (dy > 0.94) { dy = y; dx += 0.14; }
    }
  }
  if (n) { touch(pageIdx); renderAll(); setStatus(`자료 ${n}개 연결`, "ok"); }
}

function chooseButton(cands, parsed) {
  return new Promise(resolve => {
    const back = document.createElement("div");
    back.className = "modal-back";
    back.innerHTML = `
      <div class="modal">
        <h3>자료 종류 선택</h3>
        <p><b>${escapeHtml(parsed.name)}</b><br>
        코드 <b>${parsed.code}</b>(${CODE_LABEL[parsed.code]})가 여러 버튼에 걸려 있습니다. 어느 것인가요?</p>
        <div class="opts"></div>
        <div class="foot"><button class="t" data-cancel>취소</button></div>
      </div>`;
    const opts = $(".opts", back);
    cands.forEach(c => {
      const t = thm(c.themeId);
      const b = document.createElement("button");
      b.className = "t";
      b.innerHTML = `<span class="dot" style="background:${t.color}"></span>${escapeHtml(c.label)}`;
      b.onclick = () => { back.remove(); resolve(c.id); };
      opts.appendChild(b);
    });
    $("[data-cancel]", back).onclick = () => { back.remove(); resolve(null); };
    $("#modal-root").appendChild(back);
    opts.firstChild && opts.firstChild.focus();
  });
}

/* 고른 파일을 이 브라우저가 읽을 수 있는지 (2026-12-17) — 이 회사 PC 는 크롬·엣지 모두 보안 프로그램이
   브라우저의 파일 읽기를 막는다(NotReadableError). 브라우저 문제가 아니므로 「크롬으로」가 아니라 이 PC 안
   서버(127.0.0.1)로 열라고 안내한다. 이름만 보고 넘어가면 한참 뒤(변환·열기)에야 오류가 나므로, 고를 때 읽어 본다.
   보안 프로그램이 한 가지 읽기 방법만 막기도 해서 readBytes 는 arrayBuffer → FileReader 로 차례로 시도한다 */
const UNREADABLE = "이 브라우저가 고른 파일의 내용을 읽지 못합니다 — 회사 보안 프로그램이 브라우저의 파일 읽기를 막는 것일 수 있습니다(크롬·엣지 모두). 이때는 이 PC 안 서버(127.0.0.1)로 생성기를 여세요: 시연용은 「2. 생성기 열기 (고르기 창이 막힐 때)」 실행 파일을, 그 밖에는 개발 담당에게 서버로 여는 방법을 문의하세요.";
async function readBytes(f) {
  try { return new Uint8Array(await f.arrayBuffer()); } catch (_) { /* 다음 방법으로 */ }
  try {
    return await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(new Uint8Array(r.result));
      r.onerror = () => rej(r.error || new Error("read"));
      r.readAsArrayBuffer(f);
    });
  } catch (_) { return null; }
}
async function canRead(f) { return (await readBytes(f.slice(0, 1 << 16))) != null; }
async function readableOrWarn(f) { if (await canRead(f)) return true; toast(UNREADABLE, true); return false; }

/* 폴더에서 교과서 PDF 고르기 (2026-12-17) — 회사 PC 보안으로 크롬에서 PDF 파일 고르기가 막히고 폴더 고르기만 된다.
   폴더 안(하위 폴더 포함)의 PDF 가 하나면 바로, 여러 개면 고르는 창(큰 파일부터). 없으면 알리고 null */
async function choosePdf(files) {
  const f = await choosePdfName(files);
  if (!f) return null;
  const why = await pdfProblem(f);
  if (why) { toast(why, true); return null; }
  return f;
}
/* 고른 PDF 를 열 수 있는지 앞부분만 보고 판단 — 못 열면 까닭(문장), 열 수 있으면 null (2026-12-17)
   문서 보안 프로그램(DRM)이 걸린 파일은 디스크에 암호화되어 있어 브라우저엔 「%PDF」 로 시작하지 않는 내용이 보인다 */
async function pdfProblem(f) {
  const head = await readBytes(f.slice(0, 1 << 16));
  if (!head) return UNREADABLE;
  const s = String.fromCharCode.apply(null, head.slice(0, 1024));
  if (!s.includes("%PDF")) return `「${f.name}」 파일은 열 수 있는 PDF가 아닙니다. 문서 보안 프로그램으로 잠긴(암호화된) 파일이면 보안을 푼 PDF로 다시 저장해 고르세요.`;
  return null;
}
/* PDF 를 열다 실패했을 때 까닭 — pdf.js 오류 이름으로 (2026-12-17) */
function pdfOpenError(e, name) {
  const n = e && e.name;
  if (n === "NotReadableError") return UNREADABLE;
  if (n === "PasswordException") return `「${name}」 파일에 암호가 걸려 있어 열지 못했습니다. 암호를 푼 PDF로 다시 저장해 고르세요.`;
  if (n === "InvalidPDFException") return `「${name}」 파일을 PDF로 읽지 못했습니다. 문서 보안 프로그램으로 잠긴 파일이거나 손상된 파일일 수 있습니다.`;
  return `「${name}」 파일을 열지 못했습니다 — ${e && e.message || e}`;
}
function choosePdfName(files) {
  const pdfs = Array.from(files || []).filter(f => /\.pdf$/i.test(f.name) && !DRAFT_SKIP.test(f.name))
    .sort((a, b) => b.size - a.size);
  if (!pdfs.length) { toast("고른 폴더에 PDF 파일이 없습니다. 교과서 PDF가 든 폴더를 골라 주세요.", true); return Promise.resolve(null); }
  if (pdfs.length === 1) return Promise.resolve(pdfs[0]);
  return new Promise(resolve => {
    const back = document.createElement("div");
    back.className = "modal-back";
    back.innerHTML = `
      <div class="modal">
        <h3>교과서 PDF 고르기</h3>
        <p>폴더에 PDF가 ${pdfs.length}개 있습니다. 교과서 PDF를 골라 주세요.</p>
        <div class="opts"></div>
        <div class="foot"><button class="t" data-cancel>취소</button></div>
      </div>`;
    const opts = $(".opts", back);
    opts.style.cssText = "max-height:50vh;overflow-y:auto";
    pdfs.forEach(f => {
      const b = document.createElement("button");
      b.className = "t"; b.dataset.pdf = f.name;
      const dir = (f.webkitRelativePath || "").split("/").slice(1, -1).join("/");
      b.innerHTML = `<b>${escapeHtml(f.name)}</b> <span class="muted">${(f.size / 1048576).toFixed(1)}MB${dir ? " · " + escapeHtml(dir) : ""}</span>`;
      b.onclick = () => { back.remove(); resolve(f); };
      opts.appendChild(b);
    });
    $("[data-cancel]", back).onclick = () => { back.remove(); resolve(null); };
    $("#modal-root").appendChild(back);
    opts.firstChild.focus();
  });
}

/* ---------------------------------------------------------------- v0.8 자료 폴더 지정하기
   쪽은 파일명 앞 숫자(교과서 쪽번호)가 정하고, 버튼 종류는 자료코드 + 이름이 정한다.
   ① 그 쪽에 같은 종류의 전역 버튼이 있으면 → 그 쪽 연결만 채운다
   ② 같은 종류의 빈 버튼(「버튼 세트 놓기」로 놓은 것)이 있으면 → 거기에 연결
   ③ 없으면 → 그 쪽 스택에 새로 쌓는다 (스택이 없으면 왼쪽 위에 새 스택)
   쪽번호가 없거나 책에 없는 쪽이면 배치하지 않고 결과 창에 이유와 함께 남긴다.
   한 번 실행 = 실행취소 1단계. 기존 버튼은 지우거나 옮기지 않는다 */
const DRAFT_SKIP = /^(\.|~\$|desktop\.ini$|thumbs\.db$)/i;
function draftPrinted(name, p) {
  const m = String(p.ok ? p.slot : name).match(p.ok ? /^(\d{1,4})$/ : /^(\d{1,4})[_\s-]/);
  return m ? +m[1] : null;
}
/* AI 자동 배치(ai-place.js)에 넘길 수 있는 「남은 파일」 이유 — 쪽을 몰라서 못 붙인 것만 */
const AI_ELIGIBLE = ["파일 이름 앞에 쪽번호가 없습니다", "쪽 찾기를 그만두었습니다", "쪽을 정하지 않았습니다"];
function draftCtx() {
  const ctx = { ask: {}, skipped: [], plan: [], dup: 0, left: [] };
  ctx.skip = (f, why) => { ctx.skipped.push([f.name, why]); if (AI_ELIGIBLE.includes(why)) ctx.left.push(f); };
  return ctx;
}
/* vname = 규칙 이름 (쪽 찾기·AI 로 붙인 이름이면 원래 이름과 다르다). 자산 경로·버튼 이름은 vname 으로.
   ai = { bid, reason, confidence, model } 이면 버튼을 묻지 않고 AI 가 고른 버튼을 쓴다 */
async function draftTake(ctx, f, vname, src, box, ai) {
  const off = S.book.pageNumbering.offset;
  const p = parseFileName(vname);
  const printed = draftPrinted(vname, p);
  const idx = printed - off;
  if (!S.pages[idx]) { ctx.skip(f, `${printed}쪽은 이 이북에 없습니다`); return; }
  const dpath = `docs/${unitOf(idx)}/${vname}`;
  if (draftHasFile(idx, dpath)) {
    if (!src) { S.assetFiles[dpath] = f; ctx.dup++; return; }   // 다시 돌릴 때 묻지도 않고 건너뜀 (저장본을 연 뒤엔 원본만 다시 이어 줌)
    return draftTake(ctx, f, vname.replace(/(\.[^.]+)?$/, " (2)$1"), src, box, ai);   // 쪽 찾기로 지은 이름이 겹치면 번호를 붙인다
  }
  const bid = ai ? ai.bid : await resolveButton(p, ctx.ask);
  if (bid == null) { ctx.skip(f, "자료 종류를 고르지 않았습니다"); return; }
  ctx.plan.push({ f, p, idx, printed, bid, vname, src, box, ai: ai || null });
}
/* 내용이 똑같은 파일(이름만 다른 사본)은 처음 것만 — 나머지는 결과 창 「붙이지 않은 파일」에 이유와 함께.
   쪽번호 없는 파일(쪽 찾기로 가는 것)에만 쓴다 — 이름에 쪽이 있으면 같은 그림을 두 쪽에 일부러 넣었을 수 있다.
   (2026-12-15 정보1: 띄어쓰기만 다른 사본 6쌍이 같은 쪽에 버튼 두 개씩 생겼다) */
async function dropSameContent(files, ctx) {
  const bySize = new Map();
  for (const f of files) if (f.size > 0) { if (!bySize.has(f.size)) bySize.set(f.size, []); bySize.get(f.size).push(f); }
  const drop = new Set();
  const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
  for (const g of bySize.values()) {
    if (g.length < 2) continue;
    const bufs = await Promise.all(g.map(f => f.arrayBuffer().then(b => new Uint8Array(b), () => null)));
    for (let i = 0; i < g.length; i++) {
      if (drop.has(g[i]) || !bufs[i]) continue;
      for (let j = i + 1; j < g.length; j++) {
        if (drop.has(g[j]) || !bufs[j] || !same(bufs[i], bufs[j])) continue;
        drop.add(g[j]); ctx.skip(g[j], `내용이 같은 파일이 이미 있습니다 — 「${g[i].name}」만 붙입니다`);
      }
    }
  }
  return files.filter(f => !drop.has(f));
}
async function draftFromFolder(fileList) {
  if (!S.book) return;
  const files = Array.from(fileList || []).filter(f => !DRAFT_SKIP.test(f.name));
  if (!files.length) { toast("폴더에 자료 파일이 없습니다", true); return; }
  const ctx = draftCtx();
  files.sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }));
  const unnamed = [];
  for (const f of files) {
    const p = parseFileName(f.name);
    if (draftPrinted(f.name, p) != null) { await draftTake(ctx, f, f.name, null); continue; }
    const back = findBySource(f);
    if (back) { S.assetFiles[back] = f; ctx.dup++; continue; }               // 전에 쪽을 찾아 붙인 파일 — 원본만 다시 잇는다
    if (window.EbookDraftGuess) { unnamed.push(f); continue; }
    ctx.skip(f, "파일 이름 앞에 쪽번호가 없습니다");
  }
  /* 쪽번호 없는 파일 → 쪽 찾기 (draft-guess.js, 옵션 모듈). 지우면 위의 「쪽번호가 없어요」로 남는다 */
  if (unnamed.length) {
    const kept = await dropSameContent(unnamed, ctx);
    unnamed.length = 0; unnamed.push(...kept);
  }
  if (unnamed.length) {
    const got = await window.EbookDraftGuess.run(unnamed, __ebookCore);
    if (!got) unnamed.forEach(f => ctx.skip(f, "쪽 찾기를 그만두었습니다"));
    else for (const g of got) {
      if (!g.name) ctx.skip(g.file, "쪽을 정하지 않았습니다");
      else await draftTake(ctx, g.file, g.name, g.file.name, g.box, g.ai || null);   // g.ai: 표에서 「AI로 정하기」로 고른 버튼
    }
  }
  await placePlan(ctx, "초안 만들기");
}
/* 계획대로 붙인다 — 초안 만들기와 AI 자동 배치가 같이 쓴다. 한 번 = 실행취소 1단계 */
async function placePlan(ctx, label) {
  const { plan, skipped } = ctx;
  if (!plan.length) return showDraftResult({ placed: 0, filled: 0, globals: 0, dup: ctx.dup, pages: [], left: ctx.left, ai: 0 }, skipped);
  const order = id => (S.profile.buttons || []).findIndex(b => b.id === id);
  pushUndo(label);
  const r = { placed: 0, filled: 0, globals: 0, dup: ctx.dup, pages: new Set(), guessed: plan.filter(x => x.src && !aiMarked(x.ai)).length, ai: plan.filter(x => aiMarked(x.ai)).length, left: ctx.left };
  const fresh = {}, hints = [];
  plan.sort((a, b) => a.idx - b.idx || order(a.bid) - order(b.bid));
  plan.forEach(({ f, p, idx, bid, vname, src, box, ai }) => {
    const page = S.pages[idx];
    const path = `docs/${unitOf(idx)}/${vname}`;
    const asset = { path, bytes: f.size };
    if (p.cmsCode) asset.cmsCode = p.cmsCode;
    if (src) asset.sourceName = src;
    const label = (p.ok ? p.title : vname.replace(/\.[^.]+$/, "").replace(/^\d{1,4}[_\s-]+/, "")).slice(0, LABEL_MAX);
    // ① 전역 버튼
    const gb = globalsFor(idx).find(g => g.buttonId === bid && !gHidden(idx, g));
    if (gb) {
      const l = gLink(idx, gb.id);
      if (l && l.asset && l.asset.path) { skipped.push([f.name, `${page.printedPage}쪽 공통 버튼에 이미 다른 자료가 있습니다`]); return; }
      S.assetFiles[path] = f;
      gSetLink(idx, gb.id, { asset: keepCms(l && l.asset, asset), hidden: null });
      if (aiMarked(ai)) aiMark(idx, "g:" + gb.id, ai, f.name);
      r.globals++; r.pages.add(idx); return;
    }
    // 같은 파일이 이미 붙어 있으면 건너뜀 (다시 돌려도 안전하게)
    S.assetFiles[path] = f;
    // ② 같은 종류의 빈 버튼
    const empty = page.objects.find(o => o.buttonId === bid && !(o.asset && o.asset.path));
    if (empty) {
      empty.asset = keepCms(empty.asset, asset); empty.label = label;
      { const t = titleFromName(src || f.name, label); if (t) empty.title = t; else delete empty.title; }
      if (aiMarked(ai)) aiMark(idx, empty.id, ai, f.name);
      r.filled++; r.pages.add(idx); return;
    }
    // ③ 새 버튼
    const d = btnDef(bid) || {};
    const o = makeObject(bid, 0.07, 0.08, { label, assetKind: d.assetKind || "etc", asset });
    { const t = titleFromName(src || f.name, label); if (t) o.title = t; }
    if (aiMarked(ai)) aiMark(idx, o.id, ai, f.name);
    (fresh[idx] = fresh[idx] || []).push(o);
    hints.push({ o, idx, file: f, box: box || null });
  });
  /* v0.9 자리 잡기 (auto-place.js, 옵션 모듈) — 새로 놓는 버튼만. 기존·전역·빈 버튼은 건드리지 않는다.
     모듈이 없거나 실패하면 예전처럼 왼쪽 위에 쌓는다 */
  if (window.EbookAutoPlace && Object.keys(fresh).length) {
    Object.entries(fresh).forEach(([k, list]) => list.forEach(o => S.pages[+k].objects.push(o)));
    try {
      r.auto = await window.EbookAutoPlace.place(hints, __ebookCore);
      Object.keys(fresh).forEach(k => r.pages.add(+k));
      r.placed += hints.length;
    } catch (e) {
      console.error(e);
      Object.entries(fresh).forEach(([k, list]) => { const pg = S.pages[+k]; pg.objects = pg.objects.filter(o => !list.includes(o)); });
      r.auto = null;
    }
  }
  if (!r.auto) Object.entries(fresh).forEach(([k, list]) => {
    const idx = +k, page = S.pages[idx];
    let anchor = page.objects.find(o => o.stackId) || null;
    list.forEach(o => {
      page.objects.push(o);
      if (anchor) joinStack(anchor, o);
      else { o.stackId = stackId(); o.stackOrder = 0; o.size = clone(effSize(o)); anchor = o; }
      r.placed++;
    });
    if (list.length === 1 && anchor === list[0]) { delete anchor.stackId; delete anchor.stackOrder; }
    layoutStacks(idx);
    r.pages.add(idx);
  });
  r.pages.forEach(touch);
  const pages = Array.from(r.pages).sort((a, b) => a - b);
  if (pages.length) goToPage(pages[0]);
  S.selId = null; S.selG = null;
  renderAll();
  notify(label);
  showDraftResult(Object.assign(r, { pages }), skipped);
}

/* ---------------------------------------------------------------- AI 자동 배치 표시
   AI 가 붙인 버튼은 page.authoring.ai[객체 id | "g:"+전역id] = { reason, confidence, file, model } 로 표시해 둔다.
   사람이 「채택」하면 표시를 지운다. 표시가 남아 있으면 검증 오류 → 배포용 내보내기가 막힌다.
   (authoring 은 스키마에서 additionalProperties: true — 스키마 변경 없음. 내보낼 때는 뺀다) */
/* ai.mark === false — AI 가 골랐지만 쪽 찾기 표에서 사람이 고쳐 확정한 것: 버튼만 쓰고 AI 표시(채택 대기)는 달지 않는다 */
function aiMarked(ai) { return !!ai && ai.mark !== false; }
function aiMark(idx, key, ai, fileName) {
  const a = (S.pages[idx].authoring = S.pages[idx].authoring || {});
  a.ai = a.ai || {};
  a.ai[key] = { reason: String(ai.reason || "").slice(0, 200), confidence: ai.confidence || "medium", file: fileName, model: ai.model || "" };
}
function aiMarkOf(idx, key) { const p = S.pages[idx]; return (p && p.authoring && p.authoring.ai && p.authoring.ai[key]) || null; }
function aiDrop(idx, key) {
  const a = S.pages[idx] && S.pages[idx].authoring;
  if (!a || !a.ai || !a.ai[key]) return false;
  delete a.ai[key];
  if (!Object.keys(a.ai).length) delete a.ai;
  return true;
}
function aiPending() {
  const out = [];
  for (const [i, page] of Object.entries(S.pages || {}))
    for (const [key, m] of Object.entries((page.authoring && page.authoring.ai) || {})) {
      const live = key.startsWith("g:") ? !!(page.globals && page.globals[key.slice(2)] && page.globals[key.slice(2)].asset) : page.objects.some(o => o.id === key);
      if (live) out.push({ idx: +i, key, m });
    }
  return out.sort((a, b) => a.idx - b.idx);
}
function aiAdopt(idx, key) {
  if (!aiMarkOf(idx, key)) return;
  pushUndo("AI 제안 채택");
  aiDrop(idx, key); touch(idx);
  renderAll(); notify("AI 제안 채택");
}
function aiAdoptAll() {
  const list = aiPending();
  if (!list.length) return;
  pushUndo(`AI 제안 ${list.length}개 모두 채택`);
  list.forEach(({ idx, key }) => { aiDrop(idx, key); touch(idx); });
  renderAll(); notify("AI 제안 모두 채택");
  setStatus(`AI 제안 ${list.length}개를 채택했습니다`, "ok");
}
/* ai-place.js 가 돌려준 결과를 붙인다. items: [{ file, printed, bid, reason, confidence, model }]
   파일 이름 앞에 쪽번호(와 자료코드)를 붙인 이름으로 초안 만들기와 똑같이 처리한다 */
async function placeAiResults(items, extraSkipped) {
  const ctx = draftCtx();
  (extraSkipped || []).forEach(x => ctx.skipped.push(x));   // AI 도 못 붙인 파일 — 결과 창에 같이 보인다
  for (const it of items) {
    const f = it.file;
    const def = btnDef(it.bid);
    if (!def) { ctx.skipped.push([f.name, `AI 가 고른 버튼(${it.bid})이 프로파일에 없습니다`]); continue; }
    const dot = f.name.lastIndexOf(".");
    const stem = dot > 0 ? f.name.slice(0, dot) : f.name, ext = dot > 0 ? f.name.slice(dot) : "";
    const vname = def.fileCode && CODE_LABEL[def.fileCode] ? `${it.printed}_${def.fileCode}_${stem}${ext}` : `${it.printed}_${stem}${ext}`;
    await draftTake(ctx, f, vname, f.name, null, it);
  }
  await placePlan(ctx, "AI 자동 배치");
  return ctx;
}
function findBySource(f) {
  for (const page of Object.values(S.pages)) {
    for (const o of page.objects) if (o.asset && o.asset.sourceName === f.name && o.asset.bytes === f.size) return o.asset.path;
    for (const l of Object.values(page.globals || {})) if (l && l.asset && l.asset.sourceName === f.name && l.asset.bytes === f.size) return l.asset.path;
  }
  return null;
}
function draftHasFile(idx, path) {
  const page = S.pages[idx];
  if (page.objects.some(o => o.asset && o.asset.path === path)) return true;
  return Object.values(page.globals || {}).some(l => l && l.asset && l.asset.path === path);
}
/* 같은 이유가 여럿이면 한 줄로 묶고 파일 이름은 접어 둔다 (링크 48개가 창을 덮지 않게) */
function skipGroups(skipped) {
  const by = {};
  skipped.forEach(([f, why]) => (by[why] = by[why] || []).push(f));
  return Object.entries(by).map(([why, fs]) => fs.length <= 3
    ? fs.map(f => `<div><b>${escapeHtml(f)}</b><span>${escapeHtml(why)}</span></div>`).join("")
    : `<details><summary><b>${fs.length}개</b> <span>${escapeHtml(why)}</span></summary><div class="muted">${fs.map(escapeHtml).join(", ")}</div></details>`).join("");
}
function showDraftResult(r, skipped) {
  const n = r.placed + r.filled + r.globals;
  const ps = r.pages.map(i => S.pages[i].printedPage);
  setStatus(n ? `초안: 버튼 ${n}개 · ${ps.length}쪽${skipped.length ? ` · ${skipped.length}개 남김` : ""}` : "초안: 배치한 버튼 없음", skipped.length ? "warn" : "ok");
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `
    <div class="modal draft-result">
      <h3>${n ? "초안을 만들었습니다" : (r.dup ? "자료 원본을 다시 연결했습니다" : "새로 붙일 파일이 없습니다")}</h3>
      ${n ? `<p class="big"><b>버튼 ${n}개</b>를 <b>${ps.length}쪽</b>에 붙였습니다 <span class="muted">(${ps[0]}–${ps[ps.length - 1]}쪽)</span></p>` : ""}
      <ul class="draft-sum">
        ${r.placed ? `<li>새로 놓음 ${r.placed}개</li>` : ""}
        ${r.filled ? `<li>미리 놓은 빈 버튼에 연결 ${r.filled}개</li>` : ""}
        ${r.globals ? `<li>공통 버튼에 연결 ${r.globals}쪽</li>` : ""}
        ${r.dup ? `<li>이미 붙어 있어서 원본 파일만 다시 연결 ${r.dup}개</li>` : ""}
      </ul>
      ${r.guessed ? `<p class="muted">그중 ${r.guessed}개는 쪽번호 없는 파일이라 내용·그림으로 쪽을 찾아 붙였습니다.</p>` : ""}
      ${r.ai ? `<p class="muted">그중 ${r.ai}개는 AI 가 쪽과 버튼 종류를 골랐습니다. 점선 테두리와 「AI」 표시가 붙어 있습니다 — 확인하고 「채택」해야 배포용으로 내보낼 수 있습니다.</p>` : ""}
      ${skipped.length ? `<h4>붙이지 않은 파일 ${skipped.length}개</h4>
        <div class="draft-skip">${skipGroups(skipped)}</div>
        <p class="muted">지면 위로 직접 끌어다 놓거나, 다시 해 보세요. 다시 해도 이미 붙은 파일은 건너뜁니다.</p>` : ""}
      ${n && r.auto ? `<p class="muted">새 버튼 ${r.auto.total}개의 자리를 잡아 두었습니다${r.auto.figure ? ` (그림 옆 ${r.auto.figure} · 제목 옆 ${r.auto.text} · 여백 ${r.auto.margin})` : ""}. 쪽마다 훑어보고 어색한 것만 옮기세요. 마음에 안 들면 실행취소 한 번으로 전부 되돌아갑니다.</p>` : ""}
      ${n && !r.auto ? `<p class="muted">위치는 지면 왼쪽 위에 쌓아 두었습니다. 쪽마다 확인하면서 옮겨 주세요. 마음에 안 들면 실행취소 한 번으로 전부 되돌아갑니다.</p>` : ""}
      <div class="foot"><button class="t primary" data-ok>확인</button></div>
    </div>`;
  $("[data-ok]", back).onclick = () => back.remove();
  $("#modal-root").appendChild(back);
  /* AI 자동 배치 (ai-place.js, 옵션 모듈) — 쪽을 몰라서 못 붙인 파일에만 「AI 로 붙이기」 버튼을 단다 */
  if (window.EbookAI && r.left && r.left.length) { try { window.EbookAI.decorateDraftResult(back, r.left); } catch (e) { console.error(e); } }
  $("[data-ok]", back).focus();
}

/* 창 전체 드래그 베일 */
let veilN = 0;
window.addEventListener("dragenter", e => {
  if (Array.from(e.dataTransfer.types).includes("Files")) { veilN++; $("#drop-veil").hidden = false; }
});
window.addEventListener("dragleave", () => { if (--veilN <= 0) { veilN = 0; $("#drop-veil").hidden = true; } });
window.addEventListener("drop", () => { veilN = 0; $("#drop-veil").hidden = true; });
window.addEventListener("dragover", e => e.preventDefault());

/* ---------------------------------------------------------------- 4.2 CMS 코드 입력
   숫자만 넣어도, 뷰어 주소를 통째로 붙여넣어도 contentSeq 만 뽑는다. 입력하면 칸 아래에 CMS 제목을 보여준다
   (권당 수백 개를 손으로 넣으므로 잘못 붙여넣기를 그 자리에서 잡는 게 목적). 제목 조회는 어댑터 뒤 — 지금은 개발용 */
const cmsTitleCache = {};
function normCms(el) {
  const raw = el.value.trim();
  if (!raw) return "";
  const seq = window.MteacherAdapter ? window.MteacherAdapter.extractSeq(raw) : (/^\d{1,12}$/.test(raw) ? raw : null);
  if (!seq) { toast("CMS 코드를 찾지 못했습니다 — 숫자나 엠티처 뷰어 주소를 넣으세요", true); return null; }
  if (seq !== raw) setStatus(`주소에서 CMS 코드 ${seq} 를 뽑았습니다`, "ok");
  el.value = seq;
  return seq;
}
function looseName(s) { return String(s || "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/^[0-9]+_[A-Z]{2}_/, "").replace(/[\s_\-·.()]/g, "").toLowerCase(); }
function showCmsTitle(inputId, seq, fileName) {
  const inp = $("#" + inputId); if (!inp) return;
  const row = inp.closest(".row");
  let el = row.nextElementSibling && row.nextElementSibling.classList.contains("cms-title") ? row.nextElementSibling : null;
  if (!seq) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement("div"); el.className = "kv cms-title"; row.insertAdjacentElement("afterend", el); }
  const paint = r => {
    if (!r.title) { el.innerHTML = `<span class="muted">${escapeHtml(r.reason || "제목 확인 불가")}</span>`; return; }
    const a = looseName(r.title), b = looseName(fileName);
    const off = b && a && !a.includes(b) && !b.includes(a);
    el.innerHTML = `CMS: <b>${escapeHtml(r.title)}</b>` + (off ? `<br><span class="cms-warn">파일 이름과 많이 다릅니다 — 코드를 잘못 붙여넣지 않았는지 확인하세요</span>` : "");
  };
  if (cmsTitleCache[seq]) return paint(cmsTitleCache[seq]);
  el.innerHTML = `<span class="muted">CMS 제목 확인 중…</span>`;
  if (!window.MteacherAdapter) return paint({ title: null, reason: "어댑터 없음" });
  window.MteacherAdapter.lookupTitle(seq).then(r => { cmsTitleCache[seq] = r; if (document.body.contains(el)) paint(r); });
}

/* ---------------------------------------------------------------- 속성 패널 */
function renderGlobalInspector() {
  const gb = gbById(S.selG.gid), pi = S.selG.page;
  const body = $("#insp-body");
  $("#insp-empty").hidden = true; body.hidden = false;
  const d = btnDef(gb.buttonId) || {}, t = thm(d.themeId), sz = gSize(gb);
  const pre = presets().find(p => Math.abs(p.h - sz.h) < 1e-6);
  const st = gStats(gb), link = gLink(pi, gb.id) || {}, pa = link.asset || null;
  const types = Array.isArray(gb.showOn) ? gb.showOn : null;
  const printed = S.pages[pi] ? S.pages[pi].printedPage : pi;
  const shownHere = gShows(gb, pi);
  body.innerHTML = `
    <div class="insp-head">
      <span class="chip" style="background:${t.color};color:${t.onColor || "#fff"}">${escapeHtml(d.label || gb.buttonId)}</span>
      <span class="muted">공통 버튼 · ${st.shown}쪽에 표시 · 연결 ${st.linked}/${st.shown}${st.hidden ? ` · 숨김 ${st.hidden}` : ""}</span>
    </div>
    ${aiCardHtml(aiMarkOf(pi, "g:" + gb.id))}
    <div class="gsec">모든 지면 공통 <span class="muted">— 바꾸면 모든 쪽에 적용</span></div>
    <div class="row"><label>버튼 이름</label><input type="text" id="g-label" maxlength="${LABEL_MAX}" value="${escapeHtml(gb.label || d.label || "")}"></div>
    <div class="row"><label>종류</label><select id="g-btn">
      ${(S.profile.buttons || []).map(b => `<option value="${b.id}" ${b.id === gb.buttonId ? "selected" : ""}>${escapeHtml(b.label)}</option>`).join("")}
    </select></div>
    <div class="row"><label>크기</label><div class="seg" id="g-preset">
      ${presets().map(p => `<button data-h="${p.h}" class="${pre && pre.id === p.id ? "on" : ""}">${escapeHtml(p.label)}</button>`).join("")}
    </div></div>
    <div class="row"><label>띄울 지면</label><div class="seg" id="g-scope">
      <button data-v="all" class="${types ? "" : "on"}">모든 지면</button><button data-v="types" class="${types ? "on" : ""}">유형 골라서</button>
    </div></div>
    ${types ? `<div class="gtypes">${(S.profile.pageTypes || []).map(p =>
      `<label class="chk"><input type="checkbox" data-pt="${p.id}" ${types.includes(p.id) ? "checked" : ""}> ${escapeHtml(p.label)}</label>`).join("")}</div>` : ""}
    <div class="row"><label>공통 자료</label><input type="text" id="g-apath" value="${gb.asset ? escapeHtml(gb.asset.path || "") : ""}" placeholder="모든 쪽이 같은 자료일 때만"></div>
    <div class="row"><label>공통 CMS</label><input type="text" id="g-acms" value="${gb.asset && gb.asset.cmsCode ? gb.asset.cmsCode : ""}" placeholder="숫자 또는 뷰어 주소"></div>

    <div class="gsec">${printed}쪽만 <span class="muted">— 이 쪽에만 적용${shownHere ? "" : " · 지금 이 쪽은 띄울 지면이 아닙니다"}</span></div>
    <div class="row"><label>자료 경로</label><input type="text" id="g-path" value="${pa ? escapeHtml(pa.path || "") : ""}" placeholder="${gb.asset ? "비우면 공통 자료" : "파일을 버튼 위에 놓아도 됩니다"}">
      <label class="t sm file" title="자료 파일을 골라 이 쪽에만 연결합니다">파일 고르기<input type="file" id="g-file" hidden></label></div>
    <div class="row"><label>CMS 코드</label><input type="text" id="g-cms" value="${pa && pa.cmsCode ? pa.cmsCode : ""}" placeholder="숫자 또는 뷰어 주소"></div>
    <div class="row"><label>이 쪽</label><label class="chk"><input type="checkbox" id="g-hide" ${link.hidden ? "checked" : ""}> 이 쪽에서 숨기기</label></div>

    <div class="gsec">쪽마다 한꺼번에</div>
    <label class="t file sm gbulk">파일 여러 개로 쪽마다 연결<input type="file" id="g-bulk" multiple hidden></label>
    <div class="kv">예) <b>16</b>_PT_밀도 수업.pptx → 16쪽. 파일 이름의 자료 코드가 ${d.fileCode ? `<b>${d.fileCode}</b>인` : "맞는"} 파일만 받습니다</div>
    <div class="row danger-row"><button class="t danger" id="g-del">공통 버튼 해제</button></div>`;

  const shared = (label, fn) => { pushUndo(label); fn(gbById(S.selG.gid)); S.book.authoring.updatedAt = nowIso(); renderAll(); };
  const here = (label, fn) => { pushUndo(label); fn(); touch(S.selG.page); renderAll(); };
  bindAiCard(pi, "g:" + gb.id);
  $("#g-label").onchange = e => shared("전역 라벨", g => { g.label = e.target.value.slice(0, LABEL_MAX); });
  $("#g-btn").onchange = e => shared("전역 버튼 종류", g => { g.buttonId = e.target.value; });
  $$("#g-preset button").forEach(b => b.onclick = () => shared("전역 크기", g => { g.size = Object.assign({ w: null }, g.size, { h: +b.dataset.h }); }));
  $$("#g-scope button").forEach(b => b.onclick = () => shared("전역 표시 범위", g => {
    g.showOn = b.dataset.v === "all" ? "all" : (Array.isArray(g.showOn) ? g.showOn : []);
  }));
  $$(".gtypes input").forEach(c => c.onchange = () => shared("전역 표시 범위", g => {
    const set = new Set(Array.isArray(g.showOn) ? g.showOn : []);
    c.checked ? set.add(c.dataset.pt) : set.delete(c.dataset.pt);
    g.showOn = Array.from(set);
  }));
  $("#g-apath").onchange = e => shared("전역 공통 자료", g => {
    const v = e.target.value.trim();
    if (!v) { if (g.asset && g.asset.cmsCode) delete g.asset.path; else delete g.asset; }
    else g.asset = Object.assign({}, g.asset, { path: v });
  });
  $("#g-acms").onchange = e => {
    const v = normCms(e.target); if (v === null) return;
    shared("전역 공통 CMS", g => {
      if (v) g.asset = Object.assign({}, g.asset, { cmsCode: v });
      else if (g.asset) { delete g.asset.cmsCode; if (!g.asset.path) delete g.asset; }
    });
  };
  $("#g-path").onchange = e => here("전역 쪽 자료", () => {
    const v = e.target.value.trim(), cur = gLink(pi, gb.id) || {};
    gSetLink(pi, gb.id, { asset: v ? Object.assign({}, cur.asset, { path: v }) : cur.asset && cur.asset.cmsCode ? { cmsCode: cur.asset.cmsCode } : null });
  });
  $("#g-cms").onchange = e => {
    const v = normCms(e.target); if (v === null) return;
    const cur = gLink(pi, gb.id) || {};
    here("전역 쪽 CMS", () => {
      const a = Object.assign({}, cur.asset); if (v) a.cmsCode = v; else delete a.cmsCode;
      gSetLink(pi, gb.id, { asset: a.path || a.cmsCode ? a : null });
    });
  };
  if (gb.asset && gb.asset.cmsCode) showCmsTitle("g-acms", gb.asset.cmsCode, (gb.asset.path || "").split("/").pop());
  if (pa && pa.cmsCode) showCmsTitle("g-cms", pa.cmsCode, (pa.path || "").split("/").pop());
  $("#g-hide").onchange = e => here(e.target.checked ? "전역 이 쪽 숨김" : "전역 이 쪽 보임", () => gSetLink(pi, gb.id, { hidden: e.target.checked || null }));
  $("#g-file").onchange = e => {   // 16 — 이 쪽 자료를 파일 고르기 창으로 연결
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    pushUndo("전역 자료 연결");
    linkGlobalFile(gb.id, pi, f);
    touch(pi); renderAll();
    setStatus(`${printed}쪽 공통 버튼 「${gb.label || d.label}」 ← ${f.name}`, "ok");
  };
  $("#g-bulk").onchange = e => { if (e.target.files.length) bulkLinkGlobal(gb.id, e.target.files); e.target.value = ""; };
  $("#g-del").onclick = () => {
    const n = gStats(gb).linked;
    if (n && !confirm(`「${gb.label || d.label}」 공통 버튼을 해제하면 ${n}쪽의 연결도 함께 지워집니다. 계속할까요? (실행취소로 되돌릴 수 있습니다)`)) return;
    removeGlobal(gb.id);
  };
}

let inspAdvOpen = false;   // 「세부 설정」 펼침 상태 — 다시 그려도 유지
/* AI 가 붙인 버튼이면 속성 맨 위에 이유와 「채택」을 보인다 */
function aiCardHtml(m) {
  if (!m) return "";
  const conf = { high: "높음", medium: "보통", low: "낮음" }[m.confidence] || m.confidence;
  return `<div class="card ai-card"><div class="ch">AI 제안 <span class="muted">· 확신 ${escapeHtml(conf)}</span></div><div class="cb">
    <div class="kv">${escapeHtml(m.reason || "")}</div>
    <div class="kv muted">원래 파일: ${escapeHtml(m.file || "")}</div>
    <div class="row"><button class="t sm primary" id="ai-adopt" title="쪽과 버튼 종류가 맞으면 채택합니다 — 채택해야 배포용으로 내보낼 수 있습니다">✓ 채택</button>
      <span class="kv">틀리면 옮기거나 종류를 바꾼 뒤 채택, 아니면 삭제</span></div>
  </div></div>`;
}
function bindAiCard(idx, key) { const b = $("#ai-adopt"); if (b) b.onclick = () => aiAdopt(idx, key); }
function renderInspector() {
  if (!S.selId && S.selG && gbById(S.selG.gid)) return renderGlobalInspector();
  const o = S.selId ? findObj(S.selId) : null;
  $("#insp-empty").hidden = !!o;
  const body = $("#insp-body");
  body.hidden = !o;
  if (!o) return;
  const pageIdx = findPageOf(o.id), d = btnDef(o.buttonId) || {}, t = themeOf(o);
  const sz = effSize(o), disp = effDisplay(o);
  const pre = presets().find(p => Math.abs(p.h - sz.h) < 1e-6);
  const fname = o.asset && o.asset.path ? o.asset.path.split("/").pop() : "";
  const pg = S.pages[pageIdx];
  /* v0.8 — 늘 쓰는 칸(라벨·종류·크기·자료·CMS 코드)만 위에, 나머지는 「세부 설정」에 접어 둔다 */
  body.innerHTML = `
    <div class="insp-head">
      <span class="chip" style="background:${t.color};color:${t.onColor || "#fff"}">${escapeHtml(d.label || o.buttonId || "기타")}</span>
      <span class="muted">${pg ? pg.printedPage + "쪽" : ""}</span>
    </div>
    ${aiCardHtml(aiMarkOf(pageIdx, o.id))}
    <div class="card"><div class="ch">버튼</div><div class="cb">
    <div class="row"><label>버튼 이름</label><input type="text" id="f-label" maxlength="${LABEL_MAX}" value="${escapeHtml(o.label || "")}"></div>
    <div class="row"><label>자료 이름</label><input type="text" id="f-title" maxlength="${TITLE_MAX}" value="${escapeHtml(o.title || "")}" placeholder="교사 화면 자료 창 제목에 붙음 (없어도 됨)"></div>
    <div class="row"><label>종류</label><select id="f-btn">
      ${(S.profile.buttons || []).map(b => `<option value="${b.id}" ${b.id === o.buttonId ? "selected" : ""}>${escapeHtml(b.label)}</option>`).join("")}
    </select></div>
    </div></div>
    <div class="card"><div class="ch">크기</div><div class="cb">
    <div class="row"><label>크기</label><div class="seg" id="f-preset">
      ${presets().map(p => `<button data-h="${p.h}" class="${pre && pre.id === p.id ? "on" : ""}">${escapeHtml(p.label)}</button>`).join("")}
    </div></div>
    <div class="kv">지면 위 □ 모서리를 끌면 크기 · <b>[</b> <b>]</b> 한 단계${o.stackId ? " · 함께 쌓인 버튼도 같이 바뀜" : ""}</div>
    </div></div>
    <div class="card"><div class="ch">자료</div><div class="cb">
    <div class="row"><label>자료</label><span class="fileval ${fname ? "" : "none"}" title="${escapeHtml(fname || (o.asset && o.asset.cmsCode ? "CMS 코드만 있습니다. 인터넷이 없을 때 열 오프라인용 파일을 「파일 고르기」로 붙이세요" : "「파일 고르기」를 누르거나 파일을 버튼 위에 놓으세요"))}">${fname ? escapeHtml(fname) : o.asset && o.asset.cmsCode ? "파일 필요" : "아직 없음"}</span>
      <label class="t sm file" title="자료 파일을 골라 이 버튼에 연결합니다">파일 고르기<input type="file" id="f-file" hidden></label></div>
    ${fname && window.EbookDocPreview ? `<div class="row"><label></label><button class="t sm" id="f-preview" title="이 버튼에 붙은 자료를 열어 봅니다">👁 자료 미리보기</button></div>` : ""}
    <div class="row"><label>CMS 코드</label><input type="text" id="f-cms" pattern="[0-9]*" value="${o.asset && o.asset.cmsCode ? o.asset.cmsCode : ""}" placeholder="숫자 또는 뷰어 주소 · 파일보다 먼저 넣어도 됩니다"></div>
    </div></div>
    <details class="adv" id="f-adv" ${inspAdvOpen ? "open" : ""}>
      <summary>세부 설정</summary>
      <div class="row"><label>표시</label><div class="seg" id="f-display">
        ${[["pill", "아이콘+이름"], ["icon", "아이콘만"], ["label", "이름만"]].map(([v, n]) =>
          `<button data-v="${v}" class="${v === disp ? "on" : ""}">${n}</button>`).join("")}
      </div></div>
      <div class="row"><label>높이</label><input type="number" id="f-h" step="0.001" min="0.008" max="0.3" value="${sz.h.toFixed(3)}"></div>
      <div class="row"><label>고정폭</label><input type="number" id="f-w" step="0.01" min="0.03" max="1" placeholder="자동(라벨 길이)" value="${sz.w == null ? "" : sz.w}">
        ${sz.w == null ? "" : `<button class="t sm" id="f-wauto" title="라벨 길이에 맞춤">자동</button>`}</div>
      <div class="row"><label>비율 고정</label><label class="chk"><input type="checkbox" id="f-lock" ${sz.lockAspect ? "checked" : ""}> 폭만 따로 바꾸지 않기</label></div>
      <div class="row"><label>대상</label><div class="seg" id="f-target">
        ${[["teacher", "교사"], ["student", "학생"], ["both", "모두"]].map(([v, n]) =>
          `<button data-v="${v}" class="${v === o.target ? "on" : ""}">${n}</button>`).join("")}
      </div></div>
      <div class="row"><label>동작</label><div class="seg" id="f-action">
        ${[["open", "열기"], ["download", "받기"], ["external", "외부 링크"]].map(([v, n]) =>
          `<button data-v="${v}" class="${v === (o.action || "open") ? "on" : ""}">${n}</button>`).join("")}
      </div></div>
      <div class="row"><label>파일 경로</label><input type="text" id="f-path" value="${o.asset ? escapeHtml(o.asset.path || "") : ""}" placeholder="보통은 「파일 고르기」로 넣습니다"></div>
      <div class="row"><label>메모</label><input type="text" id="f-note" value="${o.note ? escapeHtml(o.note) : ""}" placeholder="배포할 때는 빠짐"></div>
    </details>
    <div class="row danger-row">
      ${o.stackId ? `<button class="t" id="f-unstack" title="함께 쌓인 묶음에서 이 버튼만 떼어 냅니다">묶음에서 빼기</button>` : ""}
      <button class="t" id="f-global" title="공통 버튼으로 바꿔 모든 쪽의 같은 자리에 뜨게 합니다. 쪽마다 자료만 따로 연결합니다">모든 쪽에 같은 자리로</button>
      <button class="t danger" id="f-del">삭제</button>
    </div>`;
  $("#f-adv").ontoggle = e => { inspAdvOpen = e.target.open; };
  bindAiCard(pageIdx, o.id);

  const commit = (label, fn) => {
    pushUndo(label);
    const o2 = findObj(S.selId);
    fn(o2);
    touch(findPageOf(S.selId));
    renderAll();
  };
  $("#f-label").onchange = e => commit("라벨 변경", x => x.label = e.target.value.slice(0, LABEL_MAX));
  $("#f-title").onchange = e => commit("자료 이름 변경", x => { const v = e.target.value.trim().slice(0, TITLE_MAX); if (v) x.title = v; else delete x.title; });
  $("#f-btn").onchange = e => commit("버튼 변경", x => {
    x.buttonId = e.target.value;
    const nd = btnDef(x.buttonId) || {};
    x.assetKind = nd.assetKind || x.assetKind;
    if (!x.asset) x.label = (nd.label || "").slice(0, LABEL_MAX);
  });
  $$("#f-display button").forEach(b => b.onclick = () => commit("표시 변경", x => x.display = b.dataset.v));
  $$("#f-preset button").forEach(b => b.onclick = () => commit("크기 프리셋", x => {
    x.size = Object.assign({ w: null }, x.size, { h: +b.dataset.h });
    syncStackSize(x);
  }));
  $("#f-h").onchange = e => commit("높이 변경", x => {
    x.size = Object.assign({ w: null }, x.size, { h: +e.target.value }); syncStackSize(x);
  });
  $("#f-w").onchange = e => commit("폭 변경", x => {
    const v = e.target.value.trim();
    x.size = Object.assign({ h: effSize(x).h }, x.size, { w: v === "" ? null : +v }); syncStackSize(x);
  });
  const wa = $("#f-wauto"); if (wa) wa.onclick = setAutoWidth;
  $("#f-lock").onchange = e => commit("비율 고정", x => {
    x.size = Object.assign({}, effSize(x), { lockAspect: e.target.checked }); syncStackSize(x);
  });
  $$("#f-target button").forEach(b => b.onclick = () => commit("대상 변경", x => x.target = b.dataset.v));
  $$("#f-action button").forEach(b => b.onclick = () => commit("동작 변경", x => x.action = b.dataset.v));
  $("#f-path").onchange = e => commit("자료 경로", x => {
    const v = e.target.value.trim();
    if (!v) { if (x.asset && x.asset.cmsCode) delete x.asset.path; else delete x.asset; return; }
    x.asset = Object.assign({}, x.asset, { path: v });
  });
  $("#f-cms").onchange = e => {
    const v = normCms(e.target); if (v === null) return;
    /* CMS 코드를 파일보다 먼저 넣을 수 있다 — 온라인이면 CMS, 아니면 내장본. 내장본 파일은 배포 전에 붙인다 */
    commit("CMS 코드", x => {
      if (v) x.asset = Object.assign({}, x.asset, { cmsCode: v });
      else if (x.asset) { delete x.asset.cmsCode; if (!x.asset.path) delete x.asset; }
    });
    const now = findObj(S.selId);
    if (v && now && now.asset && !now.asset.path) setStatus("CMS 코드를 넣었습니다 — 인터넷이 없을 때 열 오프라인용 파일을 「파일 고르기」로 붙이세요", "warn");
  };
  const pv = $("#f-preview");
  if (pv) pv.onclick = () => previewAsset(o.label || (btnDef(o.buttonId) || {}).label || "자료", o.asset);
  $("#f-file").onchange = e => {   // 16 — 끌어 놓기 대신 파일 고르기 창으로 연결
    const f = e.target.files[0]; e.target.value = "";
    if (f) linkFileToObject(findObj(S.selId), findPageOf(S.selId), f);
  };
  if (o.asset && o.asset.cmsCode) showCmsTitle("f-cms", o.asset.cmsCode, (o.asset.path || "").split("/").pop());
  $("#f-note").onchange = e => commit("메모", x => {
    const v = e.target.value.trim(); if (v) x.note = v; else delete x.note;
  });
  const un = $("#f-unstack");
  if (un) un.onclick = () => commit("스택 빼기", x => { leaveStack(x, findPageOf(x.id)); x.at.x += 0.03; });
  $("#f-del").onclick = () => deleteSelected();
  $("#f-global").onclick = () => promoteToGlobal(findObj(S.selId));
}
/* 2026-12-13 속성 패널 「자료 미리보기」 — common/doc-preview.js. 한글·PPT 는 빠른 미리보기(모양이 다를 수 있음) */
async function previewAsset(label, asset) {
  const path = asset && asset.path;
  let f = path && S.assetFiles[path];
  if (!f && path && S.assetBase) {     // 주소로 연 프로젝트 — 자료는 열 때 서버에서 읽는다
    const r = await fetch(S.assetBase + path.split("/").map(encodeURIComponent).join("/")).catch(() => null);
    if (r && r.ok) f = new File([await r.blob()], path.split("/").pop(), { type: r.headers.get("content-type") || "" });
  }
  const name = path ? path.split("/").pop() : "";
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal dp-modal"><div class="dp-head"><h3>${escapeHtml(label)}</h3><span class="muted dp-name">${escapeHtml(name)}</span><span style="flex:1"></span><button class="t" data-x>닫기</button></div>
    <p class="dp-note" hidden></p><div class="dp-body"></div></div>`;
  $("#modal-root").appendChild(back);
  const close = () => { back.remove(); document.removeEventListener("keydown", esc); };
  const esc = e => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", esc);
  $("[data-x]", back).onclick = close;
  back.addEventListener("pointerdown", e => { if (e.target === back) close(); });
  const body = $(".dp-body", back), note = $(".dp-note", back);
  if (!f) { body.innerHTML = `<div class="dp-msg">자료 원본이 이번 작업에 불려 있지 않습니다.<br>「자료 폴더 지정하기」로 같은 폴더를 한 번 더 고르면 열어 볼 수 있습니다.</div>`; return; }
  body.innerHTML = `<div class="dp-msg">여는 중…</div>`;
  const r = await window.EbookDocPreview.render(body, f, name);
  if (!r.ok) { body.innerHTML = `<div class="dp-msg">${escapeHtml(r.error || "미리보기를 하지 못했습니다")}<br>원본 파일을 직접 열어 확인하세요.</div>`; return; }
  if (r.quick) { note.textContent = r.note; note.hidden = false; }
}
/* 같은 스택은 size 가 JSON 수준에서 같아야 한다 (validate.mjs) */
function syncStackSize(o) {
  if (!o.stackId) return;
  const pi = findPageOf(o.id);
  S.pages[pi].objects.forEach(x => { if (x.stackId === o.stackId) x.size = clone(o.size); });
}
function deleteSelected() {
  if (!S.selId) return;
  const pi = findPageOf(S.selId);
  pushUndo("삭제");
  leaveStack(findObj(S.selId), pi);
  S.pages[pi].objects = S.pages[pi].objects.filter(x => x.id !== S.selId);
  aiDrop(pi, S.selId);
  S.selId = null; touch(pi); renderAll();
}

/* ---------------------------------------------------------------- 검증 */
function validateProject() {
  const out = [];
  const buttonIds = new Set((S.profile.buttons || []).map(b => b.id));
  const ptIds = new Set((S.profile.pageTypes || []).map(p => p.id));
  Object.values(S.pages).forEach(p => {
    if (p.printedPage !== p.index + S.book.pageNumbering.offset)
      out.push({ lv: "err", internal: true, page: p.index, msg: `[지면 ${p.index}] 인쇄 쪽번호 불일치` });
    if (p.pageTypeId && !ptIds.has(p.pageTypeId))
      out.push({ lv: "err", internal: true, page: p.index, msg: `[지면 ${p.index}] 지면유형 '${p.pageTypeId}' 가 프로파일에 없음` });
    const be = bookPageEntry(p.index);
    if (p.objects.length && !(be && be.master))
      out.push({ lv: "warn", page: p.index, msg: `[${p.printedPage}쪽] 지면 이미지가 없습니다 — 「지면 폴더 불러오기」로 붙이세요` });
    const stacks = {};
    p.objects.forEach(o => {
      if (!o.asset || !o.asset.path)
        out.push({ lv: "err", page: p.index, id: o.id, msg: o.asset && o.asset.cmsCode
          ? `[${p.printedPage}쪽] "${o.label}" 오프라인용 파일이 없습니다 — CMS 코드는 들어 있으니 같은 자료 파일을 「파일 고르기」로 붙이세요`
          : `[${p.printedPage}쪽] "${o.label}" 자료가 없습니다 — 「파일 고르기」를 누르거나 파일을 버튼 위에 놓으세요` });
      if (o.buttonId && !buttonIds.has(o.buttonId))
        out.push({ lv: "err", internal: true, page: p.index, id: o.id, msg: `[${p.printedPage}쪽] buttonId '${o.buttonId}' 가 프로파일에 없음` });
      if (o.asset && o.asset.cmsCode && !/^[0-9]{1,12}$/.test(o.asset.cmsCode))
        out.push({ lv: "warn", page: p.index, id: o.id, msg: `[${p.printedPage}쪽] "${o.label}" CMS 코드가 숫자가 아닙니다 — 숫자만 넣거나 비워 두세요` });
      if ((o.label || "").length > LABEL_MAX)
        out.push({ lv: "err", page: p.index, id: o.id, msg: `[${p.printedPage}쪽] 버튼 이름이 ${LABEL_MAX}자를 넘습니다 — 줄여 주세요` });
      if (o.stackId) (stacks[o.stackId] = stacks[o.stackId] || []).push(o);
    });
    Object.entries(stacks).forEach(([sid, list]) => {
      if (new Set(list.map(o => JSON.stringify(o.size || null))).size > 1)
        out.push({ lv: "err", internal: true, page: p.index, id: list[0].id, msg: `[${p.printedPage}쪽] 스택 ${sid} 안의 버튼 크기가 서로 다름` });
    });
  });
  (S.profile.globalButtons || []).forEach(gb => {
    const name = gb.label || (btnDef(gb.buttonId) || {}).label || gb.buttonId;
    if (!btnDef(gb.buttonId)) out.push({ lv: "err", internal: true, gid: gb.id, page: 1, msg: `전역 「${name}」 buttonId '${gb.buttonId}' 가 프로파일에 없음` });
    const miss = [];
    Object.keys(S.pages).map(Number).sort((a, b) => a - b).forEach(i => {
      const a = gAsset(i, gb);
      if (gShows(gb, i) && !gHidden(i, gb) && !(a && a.path)) miss.push(i);
    });
    if (miss.length) {
      const ps = miss.map(i => S.pages[i].printedPage);
      out.push({ lv: "err", gid: gb.id, page: miss[0],
        msg: `공통 버튼 「${name}」 파일이 없는 쪽 ${miss.length}곳 (${ps.slice(0, 6).join(", ")}${ps.length > 6 ? " …" : ""}) — 쪽마다 파일을 연결하거나 그 쪽에서 숨기세요` });
    }
    Object.keys(S.pages).forEach(k => {
      const l = gLink(+k, gb.id);
      if (l && l.asset && l.asset.cmsCode && !/^[0-9]{1,12}$/.test(l.asset.cmsCode))
        out.push({ lv: "warn", gid: gb.id, page: +k, msg: `[${S.pages[k].printedPage}쪽] 공통 버튼 「${name}」 CMS 코드가 숫자가 아닙니다 — 숫자만 넣으세요` });
    });
  });
  aiPending().forEach(({ idx, key }) => {
    const p = S.pages[idx], g = key.startsWith("g:") ? key.slice(2) : null;
    const gb = g ? gbById(g) || {} : null;
    const name = g ? `공통 버튼 「${gb.label || (btnDef(gb.buttonId) || {}).label || ""}」` : `"${(findObj(key) || {}).label || ""}"`;
    out.push({ lv: "err", ai: true, page: idx, id: g ? null : key, gid: g, msg: `[${p.printedPage}쪽] AI 가 붙인 ${name} 을(를) 아직 확인하지 않았습니다 — 맞으면 「채택」, 틀리면 옮기거나 삭제하세요` });
  });
  $$("#spread .obj.bad").forEach(el => {
    const o = findObj(el.dataset.id); if (!o) return;
    out.push({ lv: "err", page: +el.dataset.page, id: o.id, msg: `[${(S.pages[+el.dataset.page] || {}).printedPage}쪽] "${o.label}" 지면 밖으로 나갔습니다 — 안쪽으로 옮겨 주세요` });
  });
  return out;
}
function renderValidate() {
  const all = validateProject();
  /* v0.8 — 작업자가 손댈 수 없는 내부 점검(쪽번호 공식·프로파일 참조·스택 크기)은 한 줄로 묶는다.
     저장 파일 검증(validate-project.mjs)은 그대로 전부 본다 */
  const internal = all.filter(i => i.internal);
  const items = all.filter(i => !i.internal);
  if (internal.length) items.push({ lv: "warn", internal: true, page: internal[0].page, id: internal[0].id, gid: internal[0].gid,
    msg: `내부 점검 ${internal.length}건 — 작업은 계속해도 됩니다. 저장 파일을 개발 담당에게 보내 주세요`, title: internal.map(i => i.msg).join("\n") });
  const box = $("#validate");
  const errs = items.filter(i => i.lv === "err").length;
  lastIssues = all;
  $("#validate-sum").textContent = items.length ? `오류 ${errs} · 경고 ${items.length - errs}` : "";
  const bd = $("#rail-bd"); bd.hidden = !items.length; bd.textContent = items.length > 99 ? "99+" : items.length;
  if (!items.length) { box.innerHTML = `<div class="v-ok">문제 없음 — 배포할 수 있습니다</div>`; return; }
  box.innerHTML = "";
  const nAi = items.filter(i => i.ai).length;
  if (nAi) {
    const b = document.createElement("button");
    b.className = "t sm ai-all"; b.id = "ai-adopt-all";
    b.textContent = `AI 제안 ${nAi}개 모두 채택`;
    b.title = "AI 가 붙인 버튼을 쪽마다 훑어본 뒤에 누르세요. 실행취소로 되돌릴 수 있습니다";
    b.onclick = aiAdoptAll;
    box.appendChild(b);
  }
  items.slice(0, 80).forEach(it => {
    const el = document.createElement("div");
    el.className = "v-item " + it.lv + (it.internal ? " internal" : "");
    el.textContent = it.msg;
    if (it.title) el.title = it.title;
    el.onclick = () => {
      goToPage(it.page); S.selId = it.id || null;
      S.selG = it.gid ? { gid: it.gid, page: it.page } : null;
      renderAll();
    };
    box.appendChild(el);
  });
  if (items.length > 80) box.insertAdjacentHTML("beforeend", `<div class="hint">외 ${items.length - 80}건</div>`);
}

/* ---------------------------------------------------------------- 저장·재열기 */
function pagesForSave() {
  return Object.values(S.pages)
    .filter(p => p.objects.length || p.pageTypeId || (p.globals && Object.keys(p.globals).length))
    .sort((a, b) => a.index - b.index)
    .map(p => {
      const c = clone(p);
      c.objects = c.objects.map(o => {
        const q = clone(o);
        if (q.stackId == null) { delete q.stackId; delete q.stackOrder; }
        if (!q.asset) delete q.asset;       // 미연결 객체는 asset 없이 나간다 (schema 상 배포 불가 = 의도)
        return q;
      });
      return c;
    });
}
function serialize() {
  rebuildBookPages();
  return {
    format: "ebook-authoring-project",
    schemaVersion: SCHEMA_VERSION,
    savedAt: nowIso(),
    book: clone(S.book),
    profile: clone(S.profile),
    pages: pagesForSave()
  };
}
function deserialize(data) {
  if (!data || !data.book || !data.profile) throw new Error("프로젝트 파일이 아닙니다");
  if (data.schemaVersion !== SCHEMA_VERSION) toast("예전 버전에서 저장한 파일입니다. 열 수는 있지만 맞지 않는 곳이 있으면 검증 패널에 표시됩니다");
  S.profile = data.profile;
  ensureGlobalIds(S.profile); S.selG = null;
  S.book = data.book;
  S.pages = {};
  for (let i = 1; i <= S.book.pageCount; i++) S.pages[i] = blankPage(i);
  (data.pages || []).forEach(p => { if (S.pages[p.index]) S.pages[p.index] = p; });
  S.bgUrls = {}; S.bgFiles = {}; S.pageText = {}; S.spread = 0; S.selId = null; S.undo = []; S.redo = []; S.dirty = false; S.unsaved = false;
}
function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
/* 저장 — 크롬·엣지는 처음 한 번만 저장할 파일을 고르고, 다음부터는 같은 파일에 덮어쓴다(다운로드 폴더에 (1)(2)가 쌓이지 않게).
   「열기」로 연 파일이면 그 파일에 덮어쓴다. 폴더 저장을 못 쓰는 브라우저는 예전처럼 내려받는다. 반환 = 저장했는지 */
let saveHandle = null;
let fileWritable = false;   // 이 파일에 한 번 써 봤다 = 권한이 있다 → 자동 저장도 이 파일로
async function writeHandle(text) {
  const w = await saveHandle.createWritable();
  await w.write(text); await w.close();
}
async function saveProject() {
  const d = serialize();
  const text = JSON.stringify(d, null, 2);
  const name = (S.book.bookId || "book") + ".ebproj.json";
  autosave();
  if (typeof window.showSaveFilePicker === "function") {
    try {
      if (!saveHandle) saveHandle = await window.showSaveFilePicker({
        id: "ebook-project", suggestedName: name,
        types: [{ description: "이북 프로젝트", accept: { "application/json": [".json"] } }]
      });
      await writeHandle(text);
      fileWritable = true;
      S.dirty = S.unsaved = false;
      noteRecent(saveHandle);
      setStatus(`저장했습니다 — ${saveHandle.name} (${new Date().toTimeString().slice(0, 5)})`, "ok");
      return true;
    } catch (e) {
      if (e && e.name === "AbortError") { setStatus("저장을 취소했습니다", "warn"); return false; }
      saveHandle = null; fileWritable = false;   // 쓰기 권한이 없거나 파일이 옮겨졌다 → 아래 내려받기로
    }
  }
  download(name, text);
  S.dirty = S.unsaved = false;
  setStatus("저장했습니다 — 내려받은 파일을 확인하세요", "ok");
  return true;
}
/* 열기 — 크롬·엣지는 고른 파일을 기억해 두었다가 「저장」 때 그 파일에 덮어쓴다 */
/* 회사 보안 정책 등으로 새 고르기 창이 막히면, 막힌 뒤 곧바로 띄우는 예전 창도 브라우저가 조용히 막는다(사용자 클릭이 이미 쓰임)
   → 알리고, 다음 「열기」부터는 예전 방식 창을 바로 띄운다 (2026-12-14, 회사 PC 엣지) */
let pickerBlocked = false;
async function openProject() {
  if (pickerBlocked || typeof window.showOpenFilePicker !== "function") { $("#in-open").click(); return; }
  let h;
  try {
    [h] = await window.showOpenFilePicker({ id: "ebook-project", types: [{ description: "이북 프로젝트", accept: { "application/json": [".json"] } }] });
  } catch (e) {
    if (e && e.name === "AbortError") return;
    pickerBlocked = true;
    toast(`파일 고르기 창이 열리지 않았습니다(${e && e.name || "오류"}: ${e && e.message || e}). 같은 버튼을 한 번 더 누르면 다른 방식으로 고릅니다`, true);
    return;
  }
  let text;
  try { text = await (await h.getFile()).text(); }
  catch (e) { toast(`「${h.name}」 파일을 읽지 못했습니다 — ${e && e.message || e}. 회사 보안 프로그램이 브라우저의 파일 읽기를 막는지 확인하세요`, true); return; }
  if (openProjectText(text)) { saveHandle = h; noteRecent(h); }
}
/* 첫 화면 「최근 파일」 — 기억해 둔 파일을 고르기 창 없이 연다. 반환 = 열었는지 */
async function openHandle(h) {
  let text;
  try { text = await (await h.getFile()).text(); }
  catch (e) {
    toast(e && e.name === "NotFoundError" ? `「${h.name}」 파일을 찾지 못했습니다. 옮기거나 지웠다면 「다른 파일 열기」로 고르세요` : `「${h.name}」 파일을 열지 못했습니다 — ${e && e.message ? e.message : e}`, true);
    return false;
  }
  if (!openProjectText(text)) return false;
  saveHandle = h; fileWritable = false; noteRecent(h);
  return true;
}
/* 저장·열기 때마다 첫 화면의 최근 파일 목록을 갱신 (start.js 가 없으면 아무 일 없음) */
function noteRecent(h) {
  if (!h || !window.EbookStart) return;
  window.EbookStart.remember(h, { title: S.book.title, bookId: S.book.bookId, profileName: S.profile.name || S.profile.profileId, pageCount: S.book.pageCount, savedAt: nowIso() });
}
/* 14 — 열지 못할 때 원인과 해결 방법을 알려 준다. 실패해도 지금 작업은 그대로 둔다 */
function openProjectText(t) {
  const keep = " 지금 작업은 그대로입니다.";
  let data;
  try { data = JSON.parse(t); }
  catch (_) { toast("파일을 읽지 못했습니다. 이북 생성기에서 「저장」으로 만든 .ebproj.json 파일인지 확인하세요. 저장 도중 끊겨 파일이 깨졌다면 다른 저장본을 여세요." + keep, true); return false; }
  if (!data || !data.book || !data.profile) {
    const why = data && data.bookId && data.pages ? "「배포용 파일로 내보내기」로 만든 book.json 입니다"
      : data && data.buttons && data.themes ? "교재 설정 파일입니다 (더보기 → 교재 설정 바꾸기에서 씁니다)"
      : "이북 프로젝트 파일이 아닙니다";
    toast(`열 수 없습니다 — ${why}. 「저장」으로 만든 .ebproj.json 파일을 골라 주세요.` + keep, true);
    return false;
  }
  const backup = serialize(), keepS = { bgUrls: S.bgUrls, bgFiles: S.bgFiles, pageText: S.pageText, undo: S.undo, redo: S.redo, spread: S.spread };
  try { deserialize(data); }
  catch (err) {
    deserialize(backup); Object.assign(S, keepS);   // 지면 이미지·실행취소까지 그대로 되돌린다
    toast(`파일 내용 일부가 맞지 않아 열지 못했습니다 (${err.message}). 다른 저장본을 열거나, 이 파일을 개발 담당에게 보내 주세요.` + keep, true);
    return false;
  }
  renderAll();
  setStatus("열기 완료 — 「지면 폴더 불러오기」로 지면 이미지를 다시 붙이세요", "ok");
  if (window.EbookStart) window.EbookStart.close();   // 첫 화면에서 열었으면 닫는다
  return true;
}
/* 주소로 이어 열기 (2026-12-16 시연 준비) — 회사 PC 는 보안 프로그램이 브라우저의 파일 읽기를 막아
   「열기」·「지면 폴더 불러오기」가 안 된다. 그래서 이 PC 안 웹 서버(127.0.0.1)에 둔 파일을 주소로 읽는다.
   index.html?open=<프로젝트 .ebproj.json 주소>&pages=<지면 폴더 주소>&assets=<자료 폴더 주소>[&start=<지면 첫 장의 쪽 순번>]
   자료는 미리 받아 두지 않고, 미리보기·교사 화면에서 열 때 그 주소로 읽는다 */
async function openFromUrl(q) {
  const abs = u => new URL(u, location.href).href, dir = u => abs(u).replace(/\/?$/, "/");
  try {
    setStatus("프로젝트를 여는 중…");
    const r = await fetch(abs(q.get("open")));
    if (!r.ok) throw new Error(`프로젝트 파일을 찾지 못했습니다 (${r.status})`);
    if (!openProjectText(await r.text())) return;
    S.assetBase = q.get("assets") ? dir(q.get("assets")) : null;
    if (q.get("pages")) {
      const base = dir(q.get("pages"));
      const mr = await fetch(base + "master-index.json");
      if (!mr.ok) throw new Error(`지면 폴더(master-index.json)를 찾지 못했습니다 (${mr.status})`);
      const mi = await mr.json(), byName = {}, jobs = [];
      const get = async (rel, name, type) => { const x = await fetch(base + rel); if (x.ok) byName[name] = new File([await x.blob()], name, { type }); };
      Object.keys(mi.pages).forEach(k => {
        const h = mi.pages[k].hash;
        jobs.push(() => get(`master/${h}.webp`, h + ".webp", "image/webp"));
        jobs.push(() => get(`text/${k}.json`, k + ".json", "application/json"));
      });
      for (let i = 0; i < jobs.length; i += 16) {
        await Promise.all(jobs.slice(i, i + 16).map(f => f()));
        setStatus(`지면 불러오는 중… ${Math.min(i + 16, jobs.length)} / ${jobs.length}`);
      }
      applyPipeline(mi, byName, Math.max(1, +(q.get("start") || 1)));
    }
    S.unsaved = false;
    renderAll();
    const nObj = Object.values(S.pages).reduce((n, p) => n + p.objects.length, 0);
    setStatus(`열기 완료 — ${S.book.title} · 지면 ${Object.keys(S.bgFiles).length}장 · 버튼 ${nObj}개${S.assetBase ? " · 자료는 열 때 읽음" : ""}`, "ok");
  } catch (err) {
    toast(`주소로 열지 못했습니다 — ${err.message}. 시연용 서버(127.0.0.1)가 켜져 있는지 확인하세요.`, true);
  }
}
/* schema 파일 구성 그대로 내보내기: book.json + pages/{index}.json + profiles/{id}.json
   2026-12-06 — 파일마다 내려받던 것을 폴더 구조 그대로 압축 파일 하나로 (작업자가 손으로 정리하지 않게) */
function exportSchemaFiles() {
  /* 확인하지 않은 AI 제안이 있으면 배포용으로 내보내지 않는다 (2026-12-07 합의) */
  const ai = aiPending();
  if (ai.length) {
    const ps = Array.from(new Set(ai.map(x => S.pages[x.idx].printedPage)));
    toast(`AI 가 붙인 버튼 ${ai.length}개를 아직 확인하지 않아 내보내지 않았습니다 (${ps.slice(0, 6).join(", ")}${ps.length > 6 ? " …" : ""}쪽) — 왼쪽 「검증」에서 확인하고 「채택」하세요`, true);
    showPane("check");
    return false;
  }
  const d = serialize();
  d.pages.forEach(p => { if (p.authoring) delete p.authoring.ai; });   // 작업용 표시는 배포본에 넣지 않는다
  const files = [["book.json", d.book], [`profiles/${d.profile.profileId}.json`, d.profile]];
  d.pages.forEach(p => files.push([`pages/${p.index}.json`, p]));
  const name = `${S.book.bookId || "book"}_배포용.zip`;
  const blob = makeZip(files.map(([n, o]) => [n, JSON.stringify(o, null, 2)]));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
  setStatus(`배포용 압축 파일을 내려받았습니다 — ${name} (파일 ${files.length}개). 개발 담당에게 그대로 보내면 됩니다`, "ok");
}
/* 압축 없이 담는 ZIP(저장 방식). 라이브러리 없이 file:// 에서 동작. 파일 이름은 UTF-8 표시(비트 11)로 한글 그대로 */
function makeZip(entries) {
  const enc = new TextEncoder();
  const crcT = makeZip.t || (makeZip.t = Array.from({ length: 256 }, (_, n) => {
    let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0;
  }));
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], central = [];
  let offset = 0;
  entries.forEach(([path, text]) => {
    const nm = enc.encode(path), data = enc.encode(text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    parts.push(h, nm, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true);
    c.setUint32(42, offset, true);
    central.push(c, nm);
    offset += 30 + nm.length + data.length;
  });
  const cSize = central.reduce((a, x) => a + x.byteLength, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true);
  e.setUint32(12, cSize, true); e.setUint32(16, offset, true);
  return new Blob([...parts, ...central, e], { type: "application/zip" });
}
/* 브라우저 안 임시 저장. 반환 = 성공했는지 (저장 공간이 차면 false) */
function autosave() {
  try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(serialize())); return true; } catch (e) { return false; }
}
/* 첫 화면 카드용 — 임시 저장본을 열지 않고 제목·쪽 수·시각만 읽는다 */
function peekAutosave() {
  try {
    const d = JSON.parse(localStorage.getItem(AUTOSAVE_KEY) || "null");
    if (!d || !d.book) return null;
    return { title: d.book.title, bookId: d.book.bookId, pageCount: d.book.pageCount, savedAt: d.savedAt,
      profileName: d.profile && (d.profile.name || d.profile.profileId), buttons: (d.pages || []).reduce((a, p) => a + (p.objects || []).length, 0) };
  } catch (_) { return null; }
}
function loadAutosave() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return false;
    deserialize(JSON.parse(raw));
    setStatus("자동저장본을 복원했습니다");
    return true;
  } catch (e) { return false; }
}
/* 6번(2026-12-06) — 15초마다 바뀐 게 있으면
   ① 「저장」으로 한 번 파일에 쓴 뒤에는 그 파일에도 덮어쓴다(파일이 늘지 않음). 그 전에는 브라우저 안 임시 저장만
   ② 브라우저 임시 저장이 실패하면 「자동저장됨」 대신 경고 (전에는 실패해도 성공처럼 보였다) */
let autosaveWarned = false;
setInterval(async () => {
  if (!S.dirty) return;
  S.dirty = false;
  const okLocal = autosave();
  const hhmm = new Date().toTimeString().slice(0, 5);
  if (saveHandle && fileWritable) {
    try {
      await writeHandle(JSON.stringify(serialize(), null, 2));
      S.unsaved = false;
      noteRecent(saveHandle);
      setStatus(`자동 저장됨 — ${saveHandle.name} (${hhmm})`, "ok");
      return;
    } catch (e) {
      fileWritable = false;
      setStatus("파일에 자동 저장하지 못했습니다 — 「저장」을 눌러 다시 저장하세요", "err");
      toast("파일에 자동 저장하지 못했습니다. 파일을 옮겼거나 다른 프로그램이 열고 있을 수 있습니다. 「저장」을 눌러 다시 저장하세요", true);
      return;
    }
  }
  if (!okLocal) {
    setStatus("자동 저장 실패 — 지금 「저장」을 눌러 파일로 남기세요", "err");
    if (!autosaveWarned) { autosaveWarned = true; toast("브라우저 안 임시 저장에 실패했습니다(저장 공간 부족). 창을 닫기 전에 꼭 「저장」을 눌러 파일로 남기세요", true); }
    return;
  }
  autosaveWarned = false;
  setStatus(`임시 저장됨 (이 브라우저 안, ${hhmm}) — 「저장」을 눌러 파일로 남기세요`, "warn");
}, 15000);

/* ---------------------------------------------------------------- 1.x 파이프라인 산출물 불러오기 */
async function loadPipeline(fileList) {
  const files = Array.from(fileList);
  const indexFile = files.find(f => f.name === "master-index.json");
  if (!indexFile) { toast("고른 폴더는 지면 폴더가 아닙니다. 교과서 PDF를 변환할 때 만들어진 「PDF이름_지면」 폴더를 고르세요", true); return; }
  const mi = JSON.parse(await indexFile.text());
  const byName = {};
  files.forEach(f => { byName[f.name] = f; });
  const off0 = S.book.pageNumbering.offset;
  const startStr = prompt("지면 폴더의 첫 장은 교과서 몇 쪽입니까? (처음부터 붙이면 그대로 두세요)", String(1 + off0));
  if (startStr == null) return;
  const start = Math.max(1, (parseInt(startStr, 10) || 1 + off0) - off0);
  pushUndo("배경 불러오기");
  const n = applyPipeline(mi, byName, start);
  goToPage(start);
  renderAll();
  setStatus(`지면 ${n}쪽 연결 (${mi.source || ""})`, "ok");
}
/* master-index 를 지면에 붙인다. 2.4 마법사도 이걸 그대로 쓴다. 반환 = 붙은 지면 수 */
function applyPipeline(mi, byName, start) {
  const keys = Object.keys(mi.pages).sort((a, b) => +a - +b);
  let n = 0;
  keys.forEach((k, i) => {
    const idx = start + i;
    if (idx > S.book.pageCount) return;
    const e = mi.pages[k];
    const f = byName[e.hash + ".webp"];
    if (!f) return;
    S.bgUrls[idx] = URL.createObjectURL(f); S.bgFiles[idx] = f;
    if (byName[k + ".json"]) S.pageText[idx] = byName[k + ".json"];   // text/{k}.json — 지면 폴더를 골랐을 때만
    const [w, h] = (e.basePx || "1603x2100").split("x").map(Number);
    const patch = { master: e.hash, aspect: +(w / h).toFixed(3) };
    const u = (S.book.units || []).find(u => idx >= u.fromIndex && idx <= u.toIndex);
    if (u) patch.unitId = u.id;
    setBookPageEntry(idx, patch);
    n++;
  });
  S.book.authoring.sourcePdf = mi.source || S.book.authoring.sourcePdf;
  if (mi.settings) {
    S.book.master.baseQuality = mi.settings.quality ?? S.book.master.baseQuality;
    S.book.master.baseLongEdge = mi.settings.longEdge ?? S.book.master.baseLongEdge;
  }
  return n;
}

/* ---------------------------------------------------------------- 미리보기 (시연 1부 → 2부)
   뷰어를 새 창으로 열고, 뷰어가 "준비됨"을 보내면 프로젝트·지면 이미지·자료 원본을 넘긴다.
   파일(Blob)은 창끼리 그대로 복제되어 넘어간다 — 서버·저장 없이 지금 작업을 그대로 본다 */
let previewWin = null;
function openPreview() {
  const data = serialize();
  const [L, R] = spreadPages();
  const msg = { type: "ebook-preview", project: data, bg: Object.assign({}, S.bgFiles), assets: Object.assign({}, S.assetFiles), assetBase: S.assetBase || null, goto: L || R || 1 };
  const nBg = Object.keys(msg.bg).length, nAs = Object.keys(msg.assets).length;
  previewWin = window.open("../viewer/index.html#preview", "ebook-viewer");
  if (!previewWin) { toast("새 창이 막혔습니다 — 브라우저 주소창 오른쪽의 팝업 허용을 눌러 주세요", true); return; }
  const onMsg = e => {
    if (e.source !== previewWin || !e.data || e.data.type !== "ebook-viewer-ready") return;
    window.removeEventListener("message", onMsg);
    previewWin.postMessage(msg, "*");
  };
  window.addEventListener("message", onMsg);
  setStatus(`교사 화면 열기 — 지면 ${nBg}장 · 자료 ${S.assetBase ? "서버 자료 폴더" : nAs + "개"}${nAs || S.assetBase ? "" : " (자료 원본은 이번에 끌어다 놓은 것만 넘어갑니다)"}`, "ok");
}

/* ---------------------------------------------------------------- 배선 */
function bind() {
  $("#btn-new").onclick = () => window.EbookStart ? window.EbookStart.open() : window.EbookWizard.open();   // 첫 화면(start.js), 없으면 마법사
  $("#btn-save").onclick = saveProject;
  $("#btn-preview").onclick = openPreview;
  $("#btn-export").onclick = exportSchemaFiles;
  $("#btn-open").onclick = openProject;
  $("#in-open").onchange = e => {   // 파일 고르기 창을 못 쓰는 브라우저용 — 저장은 내려받기로
    const f = e.target.files[0]; if (!f) return;
    f.text().then(t => { if (openProjectText(t)) saveHandle = null; }, () => toast(UNREADABLE, true));
    e.target.value = "";
  };
  $("#btn-undo").onclick = undo;
  $("#btn-redo").onclick = redo;

  $("#in-profile").onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    f.text().then(t => {
      /* 14 — 원인과 해결 방법을 알려 준다 */
      let p;
      try { p = JSON.parse(t); }
      catch (_) { toast("고른 파일을 읽지 못했습니다. 교재 설정 파일(.json)인지 확인하세요. 교재 설정은 바뀌지 않았습니다.", true); return; }
      if (!p || !p.buttons || !p.themes || !p.profileId) {
        toast(p && p.book && p.profile
          ? "이북 프로젝트 파일입니다 — 교재 설정이 아니라 「열기」로 여세요."
          : "교재 설정 파일이 아닙니다 (버튼 목록이 없습니다). 교재 설정 파일을 골라 주세요. 교재 설정은 바뀌지 않았습니다.", true);
        return;
      }
      pushUndo("프로파일 교체");
      S.profile = p; S.book.profileId = p.profileId; ensureGlobalIds(p); S.selG = null;
      renderAll();
      setStatus(`교재 설정을 바꿨습니다: ${p.name} (버튼 ${p.buttons.length}종)`, "ok");
    });
    e.target.value = "";
  };
  $("#in-pipeline").onchange = e => { if (e.target.files.length) loadPipeline(e.target.files); e.target.value = ""; };
  $("#in-draft").onchange = async e => { const fs = Array.from(e.target.files); e.target.value = ""; if (fs.length && await readableOrWarn(fs[0])) draftFromFolder(fs); };
  /* 더보기 메뉴 — 항목을 누르거나 바깥을 누르면 닫힌다 */
  const more = $("#more");
  if (more) {
    $("#more-menu").addEventListener("click", e => { if (e.target.closest("button,label")) setTimeout(() => more.open = false, 0); });
    document.addEventListener("pointerdown", e => { if (more.open && !more.contains(e.target)) more.open = false; });
  }
  $("#in-bg").onchange = e => {
    const files = Array.from(e.target.files)
      .filter(f => /^image\//.test(f.type))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const [L, R] = spreadPages();
    let idx = L || R || 1;
    files.forEach(f => {
      if (idx > S.book.pageCount) return;
      S.bgUrls[idx] = URL.createObjectURL(f); S.bgFiles[idx] = f;
      const im = new Image(); const at = idx;
      im.onload = () => { setBookPageEntry(at, { aspect: +(im.width / im.height).toFixed(3) }); renderSpread(); };
      im.src = S.bgUrls[idx];
      idx++;
    });
    renderAll(); setStatus(`지면 이미지 ${files.length}장을 붙였습니다`, "ok");
    e.target.value = "";
  };

  $("#nav-prev").onclick = () => { S.spread = Math.max(0, S.spread - 1); S.selId = null; renderAll(); notify("펼침 이동"); };
  $("#nav-next").onclick = () => { S.spread = Math.min(spreadCount() - 1, S.spread + 1); S.selId = null; renderAll(); notify("펼침 이동"); };
  /* 4 — 교과서 쪽번호를 넣고 Enter → 그 쪽 펼침으로 */
  const goEl = $("#nav-goto");
  goEl.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const v = parseInt(goEl.value, 10); if (!Number.isFinite(v)) return;
    const pg = Object.values(S.pages).find(p => p.printedPage === v);
    if (!pg) {
      const off = S.book.pageNumbering.offset;
      toast(`${v}쪽은 이 이북에 없습니다. ${1 + off}–${S.book.pageCount + off}쪽 사이로 넣으세요`, true);
      goEl.select(); return;
    }
    goToPage(pg.index); S.selId = null; S.selG = null; renderAll(); notify("펼침 이동");
    goEl.select();
  });
  /* 2026-12-06 아이콘 줄·버튼 찾기 */
  $$("#rail .ri[data-pane]").forEach(b => b.onclick = () => showPane(b.dataset.pane));
  $("#pal-search").addEventListener("input", renderPalette);
  $("#palette").addEventListener("mouseleave", hidePalPreview);
  $("#palette").addEventListener("scroll", hidePalPreview);
  /* 확대·축소: 아래 줄 단추·막대, Ctrl+휠(마우스 자리 기준), Ctrl+0 화면에 맞춤 */
  $("#zoom-in").onclick = () => setZoom(zoom * 1.25);
  $("#zoom-out").onclick = () => setZoom(zoom / 1.25);
  $("#zoom-fit").onclick = () => setZoom(1);
  $("#zoom-range").oninput = e => setZoom(+e.target.value / 100);
  const stage = $("#stage");
  stage.addEventListener("wheel", e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX, e.clientY);
  }, { passive: false });
  stage.addEventListener("scroll", renderCtx);
  /* Space 를 누른 채 끌면 화면 이동 — 버튼 고르기·옮기기보다 먼저 잡는다 */
  let spaceDown = false, pan = null;
  document.addEventListener("keydown", e => {
    if (e.code !== "Space" || /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    e.preventDefault(); if (!spaceDown) { spaceDown = true; document.body.classList.add("pan"); }
  });
  document.addEventListener("keyup", e => { if (e.code === "Space") { spaceDown = false; document.body.classList.remove("pan"); } });
  window.addEventListener("blur", () => { spaceDown = false; document.body.classList.remove("pan"); });
  stage.addEventListener("pointerdown", e => {
    if (!spaceDown) return;
    e.preventDefault(); e.stopPropagation();
    pan = { x: e.clientX, y: e.clientY, l: stage.scrollLeft, t: stage.scrollTop };
    document.body.classList.add("panning");
  }, true);
  window.addEventListener("pointermove", e => { if (pan) { stage.scrollLeft = pan.l - (e.clientX - pan.x); stage.scrollTop = pan.t - (e.clientY - pan.y); } });
  window.addEventListener("pointerup", () => { if (pan) { pan = null; document.body.classList.remove("panning"); } });

  $("#chk-grid").onchange = renderSpread;
  $("#chk-safe").onchange = renderSpread;
  $("#stage").addEventListener("pointerdown", e => {
    if (!e.target.closest(".obj")) { S.selId = null; S.selG = null; renderAll(); }
  });

  document.addEventListener("keydown", e => {
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    else if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); saveProject(); }
    else if (mod && e.key === "0") { e.preventDefault(); setZoom(1); }
    else if ((e.key === "Delete" || e.key === "Backspace") && S.selId) { e.preventDefault(); deleteSelected(); }
    else if ((e.key === "Delete" || e.key === "Backspace") && S.selG) { e.preventDefault(); setStatus("공통 버튼은 속성 패널의 「이 쪽에서 숨기기」나 「공통 버튼 해제」로 지웁니다", "warn"); }
    else if (S.selId && !mod && (e.key === "[" || e.key === "]")) { e.preventDefault(); stepPreset(e.key === "]" ? 1 : -1); }
    else if (S.selId && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const step = e.shiftKey ? 0.01 : 0.002;
      pushUndo("미세 이동");
      const o = findObj(S.selId);
      if (e.key === "ArrowLeft") o.at.x -= step;
      if (e.key === "ArrowRight") o.at.x += step;
      if (e.key === "ArrowUp") o.at.y -= step;
      if (e.key === "ArrowDown") o.at.y += step;
      o.at.x = clamp(o.at.x, 0, 1); o.at.y = clamp(o.at.y, 0, 1);
      renderAll();
    }
    else if (e.key === "PageDown") $("#nav-next").click();
    else if (e.key === "PageUp") $("#nav-prev").click();
  });

  window.addEventListener("resize", () => renderSpread());
  document.body.insertAdjacentHTML("beforeend", `<div id="pal-ghost"></div>`);   // 끄는 동안 손에 들린 알약을 그릴 자리 (화면 밖)
  window.addEventListener("beforeunload", e => {
    if (S.dirty) autosave();
    if (S.unsaved) { e.preventDefault(); e.returnValue = ""; }   // ③ 파일에 저장하지 않은 변경 → 브라우저가 「나가시겠습니까?」를 묻는다
  });
}

/* ---------------------------------------------------------------- 시작 */
function init() {
  if (!window.DEFAULT_PROFILE) {
    alert("이북 생성기를 시작하지 못했습니다.\n\n"
      + "원인: 프로그램 파일 일부(기본 교과 설정 profile.default.js)가 없습니다. 폴더를 복사하다 빠졌거나, 압축 파일을 풀지 않고 그 안에서 바로 열었을 때 생깁니다.\n\n"
      + "해결: 이북 생성기 폴더를 통째로 다시 복사하거나 압축을 모두 푼 뒤, authoring 폴더의 index.html 을 여세요. 그래도 같으면 개발 담당에게 알려 주세요.");
    return;
  }
  const restored = loadAutosave();
  if (!restored) newProject({ title: "새 이북", pageCount: 2, offset: 0, bookId: "untitled-book", profile: clone(window.DEFAULT_PROFILE) });
  bind();
  renderAll();
  setupPageDrops();
  const q = new URLSearchParams(location.search);
  if (q.get("open")) { openFromUrl(q); return; }                                     // 주소로 이어 열기 — 첫 화면 없이 바로 (2026-12-16)
  if (window.EbookStart) window.EbookStart.open({ launch: true });                 // 열 때마다 첫 화면 (2026-12-13)
  else if (!restored && window.EbookWizard) window.EbookWizard.open({ first: true });   // start.js 가 없으면 예전처럼 마법사부터
}
document.addEventListener("DOMContentLoaded", init);

/* 2.4 마법사(wizard.js)가 쓰는 입구 */
window.__ebookCore = {
  S, clone, parseFileName: n => parseFileName(n), unitOf: i => unitOf(i),
  measureObj: (o, i) => measureObj(o, i), occupiedRects: (i, ex) => occupiedRects(i, ex), pageAspect: i => pageAspect(i), btnDef0: id => btnDef(id),
  hasWork: () => Object.values(S.pages).some(p => p.objects.length),
  newProject, applyPipeline, goToPage, renderAll, setStatus, saveProject, openProject, autosave,
  openHandle: h => openHandle(h), peekAutosave, draftFromFolder: fs => draftFromFolder(fs),
  escapeHtml, iconSvg, thm, btnDef: id => btnDef(id),
  onEdit: f => editListeners.push(f), spreadPages, findPageOf, toast,
  /* AI 자동 배치(ai-place.js) */
  placeAiResults: (items, sk) => placeAiResults(items, sk), aiPending: () => aiPending(), aiAdopt: (i, k) => aiAdopt(i, k), aiAdoptAll: () => aiAdoptAll(),
  codeLabel: CODE_LABEL, exportSchemaFiles: () => exportSchemaFiles(), titleFromName,
  choosePdf: fs => choosePdf(fs), readableOrWarn: f => readableOrWarn(f), pdfOpenError
};
/* 테스트 훅 (헤드리스 검증용) */
window.__ebook = { S, openPreview, serialize, validateProject, placeButton, applyPageType, effSize, joinStack, stepPreset,
  resolvePageButtons, promoteToGlobal, bulkLinkGlobal, removeGlobal, undo, redo,
  draftFromFolder, resolveButton, matchByName, setZoom, showPane, get zoom() { return zoom; } };
})();
