/* =========================================================================
   교사 화면 오른쪽 도구 막대 — 판서·보기 도구 (옵션 모듈, 2026-12-16 나리님)

   기존 엠티처 이북(직지 뷰어) 메뉴: 섬네일 보기·펜 쓰기·검색·인쇄·차례·확대/축소·단면/양면
   → 먼저 만든 것: 선택 · 펜 · 형광펜 · 지우개 · 글씨 · 되돌리기 · 모두 지우기 · 확대/축소 · 한쪽/양쪽 · 쪽 모아 보기 · 전체 화면
     (검색·인쇄·가림막·타이머는 다음 단계)

   판서는 쪽마다 따로, 지면 기준 좌표(0~1)로 저장한다 → 화면 크기·한쪽/양쪽·확대가 바뀌어도 지면과 함께 움직인다.
   저장 위치: 이 브라우저(localStorage, 책마다 한 칸). 다른 컴퓨터로는 따라가지 않는다.
   마우스·손가락·전자칠판 펜 모두 pointer 이벤트로 받는다.

   이 파일과 index.html 의 <script> 한 줄을 지우면 도구 막대 없이 예전대로 돈다.
   ========================================================================= */
(function () {
"use strict";
const W = () => window.__viewer;
const $ = s => document.querySelector(s);
const KEY = id => "ebook-viewer:ink:v1:" + (id || "book");

const PEN_COLORS = ["#1d2330", "#e53935", "#1e63d6", "#1a9b4b", "#f08c00"];
const HL_COLORS = ["#ffe14d", "#7be07b", "#ff8fc8", "#7cc4ff"];
const PEN_W = [[0.0022, "가늘게"], [0.004, "보통"], [0.008, "굵게"]];        // 쪽 높이에 대한 비율
const HL_W = [[0.014, "가늘게"], [0.022, "보통"], [0.034, "굵게"]];
const TXT_S = [[0.022, "작게"], [0.03, "보통"], [0.045, "크게"]];
const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3];

const T = {
  tool: "select",
  pen: { c: PEN_COLORS[1], w: PEN_W[1][0] },
  hl: { c: HL_COLORS[0], w: HL_W[1][0] },
  text: { c: PEN_COLORS[0], s: TXT_S[1][0] },
  zoom: 1, panX: 0, panY: 0, lastView: ""
};
let ink = {}, inkBook = null;
const undo = [];                  // 한 단계 = [{ idx, item, op: "add"|"del"|"edit", at, prev }…] — 지우개 한 번 긋기·모두 지우기도 한 단계
const pages = new Map();          // idx → { pg, cv }

/* ---------------------------------------------------------------- 저장 */
function bookId() { const V = W().V; return V.book && (V.book.bookId || V.book.title); }
function load() {
  const id = bookId(); if (id === inkBook) return;
  inkBook = id; undo.length = 0;
  try { ink = JSON.parse(localStorage.getItem(KEY(id)) || "{}") || {}; } catch (_) { ink = {}; }
}
function save() {
  try { localStorage.setItem(KEY(inkBook), JSON.stringify(ink)); }
  catch (_) { W().toast && W().toast("판서를 저장하지 못했습니다 — 브라우저 저장 공간이 모자랍니다"); }
}
const itemsOf = idx => (ink[idx] = ink[idx] || []);

/* ---------------------------------------------------------------- 그리기 */
const FONT = px => `600 ${px}px "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`;
/* 글씨 줄 — 글씨 영역 폭(bw, 쪽 폭 비율)이 있으면 그 폭에서 줄을 바꾼다(띄어쓰기에서 먼저, 안 되면 글자에서) */
function textLines(x, it, w, h) {
  x.font = FONT(it.s * h);
  const out = [], max = it.bw ? it.bw * w : Infinity;
  for (const para of String(it.t || "").split("\n")) {
    if (x.measureText(para).width <= max) { out.push(para); continue; }
    let line = "";
    for (const word of para.split(/(\s+)/)) {
      if (x.measureText(line + word).width <= max) { line += word; continue; }
      if (line.trim()) { out.push(line.replace(/\s+$/, "")); line = ""; }
      let wd = word.replace(/^\s+/, "");
      while (wd && x.measureText(wd).width > max) {          // 한 낱말이 폭보다 길면 글자에서 자른다
        let k = 1; while (k < wd.length && x.measureText(wd.slice(0, k + 1)).width <= max) k++;
        out.push(wd.slice(0, k)); wd = wd.slice(k);
      }
      line = wd;
    }
    out.push(line);
  }
  return out;
}
function drawItem(x, it, w, h) {
  if (it.k === "text") {
    x.fillStyle = it.c; x.textBaseline = "top";
    textLines(x, it, w, h).forEach((ln, i) => x.fillText(ln, it.x * w, it.y * h + i * it.s * h * 1.25));
    return;
  }
  const p = it.p; if (!p || !p.length) return;
  x.strokeStyle = it.c; x.lineWidth = it.w * h; x.lineJoin = "round";
  x.lineCap = it.k === "hl" ? "butt" : "round";
  x.globalAlpha = it.k === "hl" ? 0.38 : 1;
  x.beginPath(); x.moveTo(p[0][0] * w, p[0][1] * h);
  if (p.length === 1) x.lineTo(p[0][0] * w + 0.01, p[0][1] * h);
  for (let i = 1; i < p.length; i++) {
    // 점 사이를 부드럽게 (중점 2차 곡선)
    const mx = (p[i - 1][0] + p[i][0]) / 2 * w, my = (p[i - 1][1] + p[i][1]) / 2 * h;
    x.quadraticCurveTo(p[i - 1][0] * w, p[i - 1][1] * h, mx, my);
  }
  x.lineTo(p[p.length - 1][0] * w, p[p.length - 1][1] * h);
  x.stroke(); x.globalAlpha = 1;
}
/* 펼침 짝 쪽 — 양쪽 보기에서 나란히 놓이는 쪽(왼쪽이면 +1, 오른쪽이면 -1). 글씨가 쪽 경계를 넘으면 짝 쪽에도 이어 그린다 */
function partnerOf(idx) {
  const V = W().V; if (!V.book) return null;
  const alone = !V.book.spread || V.book.spread.firstPageAlone !== false;
  if (alone && idx <= 1) return null;
  const left = alone ? idx % 2 === 0 : idx % 2 === 1;
  const j = left ? idx + 1 : idx - 1;
  return j >= 1 && j <= V.book.pageCount ? { j, dx: left ? 1 : -1 } : null;   // dx: 짝 쪽 글씨를 이 쪽 좌표로 옮길 때 더할 값
}
/* 이 쪽에 보일 글씨 = 이 쪽 글씨 + 짝 쪽에서 넘어온 글씨 (owner·dx 로 원래 쪽을 안다) */
function textsOn(idx) {
  const out = itemsOf(idx).filter(t => t.k === "text").map(it => ({ it, owner: idx, dx: 0 }));
  const pr = partnerOf(idx);
  if (pr) for (const it of itemsOf(pr.j)) if (it.k === "text") out.push({ it, owner: pr.j, dx: pr.dx });
  return out;
}
function paint(idx, extra) {
  const e = pages.get(idx); if (!e || !e.cv.isConnected) return;
  const { cv } = e, x = cv.getContext("2d"), w = cv.width, h = cv.height;
  x.clearRect(0, 0, w, h);
  for (const it of itemsOf(idx)) if (it !== T.editing) drawItem(x, it, w, h);
  const pr = partnerOf(idx);
  if (pr) for (const it of itemsOf(pr.j)) if (it.k === "text" && it !== T.editing) drawItem(x, Object.assign({}, it, { x: it.x + pr.dx }), w, h);
  if (extra) drawItem(x, extra, w, h);
}
const repaintWith = idx => { paint(idx); const pr = partnerOf(idx); if (pr) paint(pr.j); };

/* 펼침을 그릴 때마다 viewer.js 가 쪽마다 부른다 */
function attach(pg, idx) {
  load(); build();
  const res = Math.max(window.devicePixelRatio || 1, 1) * T.zoom;
  const cw = parseFloat(pg.style.width) || pg.clientWidth, ch = parseFloat(pg.style.height) || pg.clientHeight;
  const cv = document.createElement("canvas");
  cv.className = "ink"; cv.width = Math.round(cw * res); cv.height = Math.round(ch * res);
  pg.appendChild(cv);
  pages.set(idx, { pg, cv });
  bindCanvas(cv, pg, idx);
  paint(idx);
  // 펼침이 바뀌면 끌어 옮긴 자리는 처음으로
  const view = W().V.spread + "/" + W().V.single;
  if (view !== T.lastView) { T.lastView = view; T.panX = 0; T.panY = 0; }
  applyZoom();
}

/* ---------------------------------------------------------------- 쪽 위 입력 */
const ptOf = (e, pg) => { const r = pg.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r]; };
const shownPages = () => [...pages.entries()].filter(([, e]) => e.cv.isConnected);
/* 양쪽 보기에서 왼쪽 쪽에서 시작한 획이 오른쪽 쪽까지 이어지면 — 오른쪽 쪽에도 같은 획을 그 쪽 좌표로 넣는다 (2026-12-16 나리님).
   쪽마다 따로 저장하는 방식은 그대로라 한쪽 보기·확대에서도 각 쪽에 제대로 보인다 */
function mapStroke(cur, fromPg, toPg) {
  const a = fromPg.getBoundingClientRect(), b = toPg.getBoundingClientRect();
  const p = cur.p.map(([x, y]) => [+((x * a.width + a.left - b.left) / b.width).toFixed(4), +((y * a.height + a.top - b.top) / b.height).toFixed(4)]);
  const pad = cur.w * 0.6;
  return p.some(([x, y]) => x >= -pad && x <= 1 + pad && y >= -pad && y <= 1 + pad) ? Object.assign({}, cur, { p }) : null;
}
const pageAt = (cx, cy) => shownPages().find(([, e]) => { const r = e.pg.getBoundingClientRect(); return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom; });
function bindCanvas(cv, pg, idx) {
  let cur = null;
  cv.addEventListener("pointerdown", e => {
    if (T.tool === "select") return;
    e.preventDefault(); e.stopPropagation();
    const [x, y] = ptOf(e, pg);
    if (T.tool === "pen" || T.tool === "hl") {
      const o = T[T.tool];
      cur = { k: T.tool, c: o.c, w: o.w, p: [[+x.toFixed(4), +y.toFixed(4)]] };
      cv.setPointerCapture(e.pointerId);
    } else if (T.tool === "eraser") { cv.setPointerCapture(e.pointerId); cur = { erase: [] }; eraseAt(idx, e, pg, cur.erase); }
    else if (T.tool === "text") { cv.setPointerCapture(e.pointerId); cur = { box: [x, y], cx: e.clientX, cy: e.clientY }; }
  });
  cv.addEventListener("pointermove", e => {
    if (!cur) return;
    if (cur.erase) {                    // 지우개는 지금 손가락이 있는 쪽에서 지운다
      const hit = pageAt(e.clientX, e.clientY); if (hit) eraseAt(hit[0], e, hit[1].pg, cur.erase);
      return;
    }
    if (cur.box) return textDragBox(pg, cur, e);
    const [x, y, r] = ptOf(e, pg), last = cur.p[cur.p.length - 1];
    if (Math.hypot((x - last[0]) * r.width, (y - last[1]) * r.height) < 1.5) return;
    cur.p.push([+x.toFixed(4), +y.toFixed(4)]);
    paint(idx, cur);
    for (const [j, o] of shownPages()) if (j !== idx) paint(j, mapStroke(cur, pg, o.pg));
  });
  const end = e => {
    if (!cur) return;
    if (cur.box) {
      const c = cur; cur = null;
      const g = pg.querySelector(".ink-drag"); if (g) g.remove(); pg.classList.remove("ink-over");
      const [x, y] = ptOf(e, pg), [x0, y0] = c.box;
      // 끌었으면 그 사각형이 글씨 영역, 그냥 눌렀으면 기본 폭(누른 글씨가 있으면 그 글씨 고치기)
      if (Math.hypot(e.clientX - c.cx, e.clientY - c.cy) > 12) openText(pg, idx, Math.min(x, x0), Math.min(y, y0), Math.abs(x - x0));
      else openText(pg, idx, x0, y0);
      return;
    }
    if (!cur.erase) {
      const step = [{ idx, item: cur, op: "add" }]; itemsOf(idx).push(cur);
      for (const [j, o] of shownPages()) if (j !== idx) { const m = mapStroke(cur, pg, o.pg); if (m) { itemsOf(j).push(m); step.push({ idx: j, item: m, op: "add" }); } paint(j); }
      undo.push(step); save(); paint(idx);
    }
    else if (cur.erase.length) undo.push(cur.erase);
    cur = null;
  };
  cv.addEventListener("pointerup", end);
  cv.addEventListener("pointercancel", end);
}
function segDist(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / L)) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}
function textBox(it, r) {        // 글씨 상자 [x0,y0,x1,y1] (지면 비율)
  const c = document.createElement("canvas").getContext("2d");
  const ls = textLines(c, it, r.width, r.height);
  const wmax = it.bw || Math.max(...ls.map(l => c.measureText(l).width)) / r.width;
  return [it.x, it.y, it.x + wmax, it.y + ls.length * it.s * 1.25];
}
function textDragBox(pg, cur, e) {    // 글씨 영역을 끌어 그리는 동안 점선 사각형
  let g = pg.querySelector(".ink-drag");
  if (!g) { g = document.createElement("div"); g.className = "ink-drag"; pg.appendChild(g); pg.classList.add("ink-over"); }
  const [x, y] = ptOf(e, pg), [x0, y0] = cur.box;
  Object.assign(g.style, { left: Math.min(x, x0) * 100 + "%", top: Math.min(y, y0) * 100 + "%", width: Math.abs(x - x0) * 100 + "%", height: Math.abs(y - y0) * 100 + "%" });
}
function eraseAt(idx, e, pg, log) {
  const [x, y, r] = ptOf(e, pg), list = itemsOf(idx);
  const rad = 12;                  // 화면 픽셀
  const pr = partnerOf(idx);
  if (pr) {                        // 짝 쪽에서 넘어온 글씨
    const pl = itemsOf(pr.j);
    for (let i = pl.length - 1; i >= 0; i--) {
      const it = pl[i]; if (it.k !== "text") continue;
      const b = textBox(it, r), X = x - pr.dx;
      if (X >= b[0] && X <= b[2] && y >= b[1] && y <= b[3]) { pl.splice(i, 1); log.push({ idx: pr.j, item: it, op: "del", at: i }); paint(pr.j); }
    }
  }
  for (let i = list.length - 1; i >= 0; i--) {
    const it = list[i]; let hit = false;
    if (it.k === "text") { const b = textBox(it, r); hit = x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; }
    else {
      const tol = rad + it.w * r.height / 2, P = it.p.map(q => [q[0] * r.width, q[1] * r.height]), X = x * r.width, Y = y * r.height;
      for (let j = 0; j < P.length && !hit; j++) hit = segDist(X, Y, P[Math.max(0, j - 1)], P[j]) <= tol;
    }
    if (hit) { list.splice(i, 1); log.push({ idx, item: it, op: "del", at: i }); }
  }
  save(); repaintWith(idx);
}

/* 글씨 — 누른 자리에 입력 칸(폭은 글자에 맞춰 늘어남), 끌어서 사각형을 그리면 그 폭이 글씨 영역(그 폭에서 줄바꿈).
   입력 중에는 상자 왼쪽 위 손잡이로 옮기고, 오른쪽 손잡이로 폭을 바꾼다(2026-12-16 나리님: 글씨 영역 조정).
   Enter 줄바꿈 · Ctrl+Enter 또는 바깥 누르기로 끝 · Esc 취소. 이미 쓴 글씨를 누르면 고친다 */
function openText(pg, idx, x, y, bw) {
  closeText(true);
  const r = pg.getBoundingClientRect();
  const hit = bw ? null : textsOn(idx).reverse().find(({ it: t, dx }) => { const b = textBox(t, r); return x - dx >= b[0] && x - dx <= b[2] && y >= b[1] && y <= b[3]; });
  if (hit && hit.owner !== idx) { const o = pages.get(hit.owner); if (o && o.cv.isConnected) return openText(o.pg, hit.owner, x - hit.dx, y); }
  let it = hit ? hit.it : null;
  const isNew = !it;
  if (isNew) it = { k: "text", c: T.text.c, s: T.text.s, x: +x.toFixed(4), y: +(bw ? y : Math.max(0, y - T.text.s / 2)).toFixed(4), t: "" };
  if (isNew && bw) it.bw = +Math.max(0.05, bw).toFixed(4);
  const prev = { t: it.t, x: it.x, y: it.y, bw: it.bw };
  T.editing = it; paint(idx);
  const pgW = parseFloat(pg.style.width || pg.clientWidth), pgH = parseFloat(pg.style.height || pg.clientHeight);
  const fs = it.s * pgH;
  const box = document.createElement("div");
  box.className = "ink-box";
  box.innerHTML = `<textarea class="ink-ta" spellcheck="false"></textarea><b class="ink-mv" title="끌어서 옮기기"></b><b class="ink-rz" title="끌어서 글씨 영역 폭 바꾸기"></b>`;
  const ta = box.querySelector("textarea"); ta.value = it.t;
  Object.assign(ta.style, { fontSize: fs + "px", color: it.c });
  pg.appendChild(box); pg.classList.add("ink-over");      // 입력 칸이 쪽 경계를 넘어 옆 쪽 위에도 보이게
  const pr = partnerOf(idx), room = pr && pages.get(pr.j) && pages.get(pr.j).cv.isConnected ? 2 : 1;   // 옆 쪽이 보이면 그 쪽 끝까지
  const place = () => {
    box.style.left = it.x * 100 + "%"; box.style.top = it.y * 100 + "%";
    if (it.bw) { box.style.width = it.bw * 100 + "%"; ta.style.width = "100%"; ta.classList.add("fixed"); }
  };
  const fit = () => {
    ta.style.height = "auto"; ta.style.height = ta.scrollHeight + "px";
    if (!it.bw) { ta.style.width = "auto"; ta.style.width = Math.max(fs * 4, ta.scrollWidth + fs) + "px"; box.style.width = ""; }
  };
  place(); ta.addEventListener("input", fit); fit();
  ta.focus(); setTimeout(() => { if (document.activeElement !== ta && ta.isConnected) ta.focus(); }, 0);   // 바로 쳐도 첫 글자가 빠지지 않게
  T.textEd = { box, ta, it, idx, isNew, prev };
  ta.addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); closeText(false); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); closeText(true); }
  });
  let dragging = false;
  ta.addEventListener("blur", () => setTimeout(() => { if (!dragging && T.textEd && T.textEd.box === box) closeText(true); }, 0));
  box.addEventListener("pointerdown", e => e.stopPropagation());
  // 손잡이 끌기 — 옮기기(ink-mv) · 폭(ink-rz)
  for (const h of box.querySelectorAll(".ink-mv, .ink-rz")) {
    h.addEventListener("pointerdown", e => {
      e.preventDefault(); dragging = true; h.setPointerCapture(e.pointerId);
      const sx = e.clientX, sy = e.clientY, ox = it.x, oy = it.y, ow = it.bw || (ta.offsetWidth / pgW), sc = pg.getBoundingClientRect().width / pgW;
      const mv = ev => {
        const dx = (ev.clientX - sx) / sc / pgW, dy = (ev.clientY - sy) / sc / pgH;
        if (h.classList.contains("ink-mv")) { it.x = +Math.max(0, Math.min(0.98, ox + dx)).toFixed(4); it.y = +Math.max(0, Math.min(0.98, oy + dy)).toFixed(4); }
        else it.bw = +Math.max(0.05, Math.min(room - it.x, ow + dx)).toFixed(4);
        place(); fit();
      };
      const up = () => { h.removeEventListener("pointermove", mv); h.removeEventListener("pointerup", up); dragging = false; ta.focus(); };
      h.addEventListener("pointermove", mv); h.addEventListener("pointerup", up);
    });
  }
}
function closeText(keep) {
  const ed = T.textEd; if (!ed) return;
  T.textEd = null; T.editing = null;
  const v = ed.ta.value.replace(/\s+$/, ""); const host = ed.box.parentNode; ed.box.remove(); if (host) host.classList.remove("ink-over");
  const list = itemsOf(ed.idx), p = ed.prev, moved = ed.it.x !== p.x || ed.it.y !== p.y || ed.it.bw !== p.bw;
  if (!keep) { ed.it.x = p.x; ed.it.y = p.y; if (p.bw) ed.it.bw = p.bw; else delete ed.it.bw; }   // Esc — 옮기기·폭 바꾸기도 취소
  if (keep && v) {
    ed.it.t = v;
    if (ed.isNew) { list.push(ed.it); undo.push([{ idx: ed.idx, item: ed.it, op: "add" }]); }
    else if (v !== p.t || moved) undo.push([{ idx: ed.idx, item: ed.it, op: "edit", prev: p }]);
  } else if (!ed.isNew && keep && !v) {      // 내용을 다 지우면 그 글씨를 없앤다
    const i = list.indexOf(ed.it); if (i >= 0) { list.splice(i, 1); undo.push([{ idx: ed.idx, item: ed.it, op: "del", at: i }]); }
  }
  save(); repaintWith(ed.idx);
}

/* ---------------------------------------------------------------- 도구 막대 */
const ICON = {
  select: "M5 3l14 8-6 1.5L10 19z",
  pen: "M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z",
  hl: "M9 15l-4 4h5l2-2M9 15l6-6 4 4-6 6zM15 9l3-3 4 4-3 3",
  eraser: "M7 21h12M5 17l9-9 6 6-6 6H9zM10 12l6 6",
  text: "M5 5h14M12 5v14M9 19h6",
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  clear: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  zin: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5M11 8v6M8 11h6",
  zout: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5M8 11h6",
  single: "M7 3h10v18H7z",
  spread: "M3 4h8v16H3zM13 4h8v16h-8z",
  pages: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  unfull: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"
};
const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;
const B = (id, ic, lb, tip) => `<button type="button" class="tb" data-t="${id}" title="${tip || lb}" aria-label="${tip || lb}">${svg(ic)}<span>${lb}</span></button>`;

let bar = null;
function build() {
  if (bar) return;
  document.body.classList.add("has-tools");
  bar = document.createElement("div");
  bar.id = "tools"; bar.className = "hud";
  bar.innerHTML = `<b class="grip" title="끌어서 옮기기 · 두 번 누르면 교과서 오른쪽으로" aria-label="도구 막대 옮기기"></b>` +
    B("select", "select", "선택", "선택 — 버튼 누르기·쪽 넘기기 (Esc)") + B("pen", "pen", "펜", "펜 — 한 번 더 누르면 색·굵기") +
    B("hl", "hl", "형광펜", "형광펜 — 한 번 더 누르면 색·굵기") + B("eraser", "eraser", "지우개", "지우개 — 지나간 획을 지움") +
    B("text", "text", "글씨", "글씨 — 누른 자리에 글씨 쓰기 (Enter 줄바꿈, Ctrl+Enter 끝)") +
    `<i class="sep"></i>` + B("undo", "undo", "되돌리기", "되돌리기 (Ctrl+Z)") + B("clear", "clear", "모두 지우기", "보이는 쪽의 판서 모두 지우기") +
    `<i class="sep"></i>` + B("zin", "zin", "확대") + `<span class="zl" id="t-zoom">100%</span>` + B("zout", "zout", "축소") +
    `<i class="sep"></i>` + B("view", "spread", "양쪽", "한쪽 보기 / 양쪽 보기") + B("pages", "pages", "쪽 모아", "쪽 모아 보기") +
    B("full", "full", "전체 화면", "전체 화면 (F11 과 같음)");
  document.body.appendChild(bar);
  bar.addEventListener("click", e => {
    const b = e.target.closest(".tb"); if (!b) return;
    const t = b.dataset.t;
    if (["pen", "hl", "text"].includes(t) && T.tool === t) return togglePop(t, b);
    closePop();
    if (["select", "pen", "hl", "eraser", "text"].includes(t)) setTool(t);
    else if (t === "undo") doUndo();
    else if (t === "clear") clearView();
    else if (t === "zin") zoomStep(1);
    else if (t === "zout") zoomStep(-1);
    else if (t === "view") W().setView(W().V.single ? "spread" : "single");
    else if (t === "pages") openPages();
    else if (t === "full") toggleFull();
  });
  document.addEventListener("keydown", e => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if (e.key === "Escape" && T.tool !== "select" && !$("#pages-panel")) { setTool("select"); closePop(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); doUndo(); }
  });
  document.addEventListener("fullscreenchange", syncBar);
  window.addEventListener("resize", () => placeBar());
  bindGrip();
  bindPan();
  setTool("select");
}
/* 도구 막대 자리 — 기본은 교과서 바로 오른쪽(세로 가운데). 손잡이로 끌어 옮기면 그 자리(화면 비율)를 기억, 두 번 누르면 기본 자리로.
   다음 쪽 단추(›)는 막대 오른쪽에 자리가 있으면 거기, 없으면 막대 왼쪽 (2026-12-16 나리님) */
const POS_KEY = "ebook-viewer:tools-pos:v1";
let userPos = null;
try { userPos = JSON.parse(localStorage.getItem(POS_KEY) || "null"); } catch (_) { userPos = null; }
function placeBar() {
  if (!bar) return;
  const bw = bar.offsetWidth, bh = bar.offsetHeight, vw = innerWidth, vh = innerHeight, nx = $("#nav-next");
  let left, top;
  if (userPos) { left = userPos.x * vw; top = userPos.y * vh; }
  else {
    const sp = $("#spread"), r = sp && sp.getBoundingClientRect();
    left = vw <= 720 || !r || !r.width ? vw - bw - 4 : r.right + 8;
    if (T.zoom > 1 && r) left = vw - bw - 6;                   // 확대 중에는 지면이 화면 밖까지 커지므로 화면 오른쪽 끝
    top = (vh - bh) / 2;
  }
  left = Math.max(4, Math.min(vw - bw - 4, left)); top = Math.max(4, Math.min(vh - bh - 4, top));
  bar.style.left = left + "px"; bar.style.top = top + "px";
  if (nx) {
    if (userPos || vw <= 720) { nx.style.left = ""; nx.style.right = ""; }
    else if (left + bw + 8 + nx.offsetWidth <= vw - 4) { nx.style.right = "auto"; nx.style.left = (left + bw + 8 - ($("#stage").getBoundingClientRect().left)) + "px"; }
    else { nx.style.right = "auto"; nx.style.left = (left - nx.offsetWidth - 8 - ($("#stage").getBoundingClientRect().left)) + "px"; }
  }
}
function bindGrip() {
  const g = bar.querySelector(".grip");
  g.addEventListener("pointerdown", e => {
    e.preventDefault(); g.setPointerCapture(e.pointerId);
    const r = bar.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const mv = ev => {
      userPos = { x: (ev.clientX - dx) / innerWidth, y: (ev.clientY - dy) / innerHeight };
      placeBar();
    };
    const up = () => {
      g.removeEventListener("pointermove", mv); g.removeEventListener("pointerup", up);
      if (userPos) try { localStorage.setItem(POS_KEY, JSON.stringify(userPos)); } catch (_) { /* 무시 */ }
    };
    g.addEventListener("pointermove", mv); g.addEventListener("pointerup", up);
  });
  g.addEventListener("dblclick", () => { userPos = null; try { localStorage.removeItem(POS_KEY); } catch (_) { /* 무시 */ } placeBar(); });
}
function syncBar() {
  if (!bar) return;
  requestAnimationFrame(placeBar);
  bar.querySelectorAll(".tb").forEach(b => b.classList.toggle("on", b.dataset.t === T.tool || (b.dataset.t === "pages" && !!$("#pages-panel"))));
  ["pen", "hl", "text"].forEach(k => { const b = bar.querySelector(`[data-t="${k}"]`); b.style.setProperty("--dot", T[k].c); b.classList.add("has-dot"); });
  const v = bar.querySelector('[data-t="view"]'), single = W().V.single;
  v.innerHTML = svg(single ? "single" : "spread") + `<span>${single ? "한쪽" : "양쪽"}</span>`;
  const f = bar.querySelector('[data-t="full"]'), isF = !!document.fullscreenElement;
  f.innerHTML = svg(isF ? "unfull" : "full") + `<span>${isF ? "화면 복귀" : "전체 화면"}</span>`;
  $("#t-zoom").textContent = Math.round(T.zoom * 100) + "%";
}
function setTool(t) {
  closeText(true);
  T.tool = t;
  document.body.classList.toggle("inking", t !== "select");
  document.body.dataset.tool = t;
  syncBar();
}

/* 색·굵기 고르기 */
function togglePop(k, btn) {
  if ($("#tool-pop")) return closePop();
  const o = T[k], cols = k === "hl" ? HL_COLORS : PEN_COLORS, ws = k === "pen" ? PEN_W : k === "hl" ? HL_W : TXT_S, wk = k === "text" ? "s" : "w";
  const p = document.createElement("div");
  p.id = "tool-pop";
  p.innerHTML = `<div class="row">${cols.map(c => `<button type="button" class="sw${c === o.c ? " on" : ""}" data-c="${c}" style="background:${c}" aria-label="색 ${c}"></button>`).join("")}</div>` +
    `<div class="row">${ws.map(([v, n]) => `<button type="button" class="wb${v === o[wk] ? " on" : ""}" data-w="${v}">${n}</button>`).join("")}</div>`;
  document.body.appendChild(p);
  const r = btn.getBoundingClientRect();
  p.style.top = Math.min(window.innerHeight - p.offsetHeight - 8, r.top) + "px";
  p.style.right = (window.innerWidth - r.left + 8) + "px";
  p.addEventListener("click", e => {
    const c = e.target.closest("[data-c]"), w = e.target.closest("[data-w]");
    if (c) o.c = c.dataset.c; if (w) o[wk] = +w.dataset.w;
    if (c || w) { closePop(); syncBar(); }
  });
}
function closePop() { const p = $("#tool-pop"); if (p) p.remove(); }

/* 되돌리기·모두 지우기 */
function doUndo() {
  closeText(true);
  const step = undo.pop(); if (!step) return W().toast && W().toast("되돌릴 판서가 없습니다", 1500);
  const touched = new Set();
  for (const u of step.slice().reverse()) {          // 나중에 한 것부터 거꾸로
    const list = itemsOf(u.idx); touched.add(u.idx);
    if (u.op === "add") { const i = list.lastIndexOf(u.item); if (i >= 0) list.splice(i, 1); }
    else if (u.op === "del") list.splice(Math.min(u.at, list.length), 0, u.item);
    else if (u.op === "edit") { if (typeof u.prev === "string") u.item.t = u.prev; else { Object.assign(u.item, { t: u.prev.t, x: u.prev.x, y: u.prev.y }); if (u.prev.bw) u.item.bw = u.prev.bw; else delete u.item.bw; } }
  }
  save(); touched.forEach(i => repaintWith(i));
  const first = [...touched][0];
  if (!pages.get(first) || !pages.get(first).cv.isConnected) W().goToIndex(first);
}
function clearView() {
  const shown = [...pages.entries()].filter(([, e]) => e.cv.isConnected).map(([i]) => i);
  const n = shown.reduce((a, i) => a + itemsOf(i).length, 0);
  if (!n) return W().toast && W().toast("지울 판서가 없습니다", 1500);
  if (!confirm(`보이는 쪽의 판서 ${n}개를 모두 지울까요? (되돌리기로 살릴 수 있습니다)`)) return;
  const step = [];
  for (const i of shown) { const list = itemsOf(i); list.forEach((it, at) => step.push({ idx: i, item: it, op: "del", at })); list.length = 0; paint(i); }
  undo.push(step); save();
}

/* 확대·축소 — 지면 그림도 그 배율로 다시 그려 흐려지지 않게. 확대 중에는 선택 도구로 끌어 옮긴다 */
function zoomStep(d) {
  const i = ZOOMS.indexOf(T.zoom), n = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 0 : i) + d))];
  if (n === T.zoom) return;
  T.panX *= n / T.zoom; T.panY *= n / T.zoom; T.zoom = n;
  W().V.res = n;
  W().render();
  syncBar();
}
function applyZoom() {
  const sp = $("#spread"); if (!sp) return;
  if (T.zoom === 1) { T.panX = T.panY = 0; sp.style.transform = ""; }
  else {
    const mx = sp.offsetWidth * (T.zoom - 1) / 2 + 40, my = sp.offsetHeight * (T.zoom - 1) / 2 + 40;
    T.panX = Math.max(-mx, Math.min(mx, T.panX)); T.panY = Math.max(-my, Math.min(my, T.panY));
    sp.style.transform = `translate(${T.panX}px, ${T.panY}px) scale(${T.zoom})`;
  }
  document.body.classList.toggle("zoomed", T.zoom > 1);
}
function bindPan() {
  const st = $("#stage"); let s = null;
  st.addEventListener("pointerdown", e => {
    if (T.zoom === 1 || T.tool !== "select" || e.target.closest(".btn, .nav")) return;
    s = { x: e.clientX, y: e.clientY, px: T.panX, py: T.panY }; st.setPointerCapture(e.pointerId);
  });
  st.addEventListener("pointermove", e => { if (!s) return; T.panX = s.px + e.clientX - s.x; T.panY = s.py + e.clientY - s.y; applyZoom(); });
  const end = () => { s = null; };
  st.addEventListener("pointerup", end); st.addEventListener("pointercancel", end);
  st.addEventListener("wheel", e => {
    if (e.ctrlKey) { e.preventDefault(); zoomStep(e.deltaY < 0 ? 1 : -1); }
    else if (T.zoom > 1) { e.preventDefault(); T.panX -= e.deltaX; T.panY -= e.deltaY; applyZoom(); }
  }, { passive: false });
}

/* 쪽 모아 보기 — 모든 쪽 작은 그림, 누르면 그 쪽으로. 단원이 있으면 단원 제목으로 나눈다 */
function openPages() {
  if ($("#pages-panel")) return closePages();
  const V = W().V, n = V.book.pageCount, units = V.book.units || [];
  const now = new Set([...pages.entries()].filter(([, e]) => e.cv.isConnected).map(([i]) => i));
  let h = "";
  for (let i = 1; i <= n; i++) {
    const u = units.find(x => x.fromIndex === i);
    if (u) h += `<h4>${esc(u.title)}</h4>`;
    const has = (ink[i] || []).length ? `<b class="dot" title="판서 있음"></b>` : "";
    h += `<button type="button" class="pp${now.has(i) ? " on" : ""}" data-i="${i}">${V.bg[i] ? `<img loading="lazy" src="${V.bg[i]}" alt="">` : "<i></i>"}<span>${(W().pageName ? W().pageName(i) : W().printed(i)).replace(/쪽$/, "")}${has}</span></button>`;
  }
  const p = document.createElement("div");
  p.id = "pages-panel";
  p.innerHTML = `<div class="pp-head"><b>쪽 모아 보기</b><span class="grow"></span><button type="button" class="mb" data-x>닫기</button></div><div class="pp-grid">${h}</div>`;
  document.body.appendChild(p);
  p.addEventListener("click", e => {
    if (e.target.closest("[data-x]")) return closePages();
    const b = e.target.closest("[data-i]"); if (b) { closePages(); W().goToIndex(+b.dataset.i); }
  });
  p.addEventListener("keydown", e => { if (e.key === "Escape") { e.stopPropagation(); closePages(); } });
  const cur = p.querySelector(".pp.on"); if (cur) cur.scrollIntoView({ block: "center" });
  p.tabIndex = -1; p.focus(); syncBar();
}
function closePages() { const p = $("#pages-panel"); if (p) p.remove(); syncBar(); }
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else (document.documentElement.requestFullscreen ? document.documentElement.requestFullscreen() : Promise.reject()).catch(() => W().toast && W().toast("이 브라우저는 전체 화면을 막았습니다 — F11 을 눌러 주세요"));
}

window.EbookTools = {
  attach,
  busy: () => T.tool !== "select" || T.zoom > 1 || !!$("#pages-panel"),     // 밀어서 넘기기를 쉴 때
  keepAwake: () => T.tool !== "select" || !!$("#tool-pop") || !!$("#pages-panel"),
  sync: () => syncBar(),
  _state: T, _ink: () => ink, _placeBar: () => placeBar()
};
})();
