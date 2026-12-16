/* =========================================================================
   첫 화면 (2026-12-13) — 열자마자 「무엇을 하면 되는지」가 보이게
   - 왼쪽: 생성기 설명 · 3단계 · 가이드
   - 오른쪽: ① 교과 ② 교과서 PDF(필수) ③ 자료 폴더(선택) → 「e-book 만들기」 한 번에
             변환(지면 저장 폴더 한 번 묻기) → 쪽번호·단원 확인(마법사 3단계) → 자료로 초안 → 편집 화면
   - 아래: 이어서 작업하기 — 최근 프로젝트 파일(최대 6개, IndexedDB 에 파일 핸들 보관) · 임시 저장본 · 다른 파일 열기
   이 파일과 index.html 의 script 한 줄을 지우면 예전처럼 마법사가 바로 뜬다
   ========================================================================= */
(function () {
"use strict";

const C = () => window.__ebookCore;
const esc = s => C().escapeHtml(s == null ? "" : String(s));
const MAX_RECENT = 6;

/* ---------------------------------------------------------------- 최근 파일 (IndexedDB)
   파일 핸들은 localStorage 에 못 넣는다(문자열만) → IndexedDB. 막힌 브라우저면 목록 없이 동작 */
const DB = "ebook-start", STORE = "recent";
function db() {
  return new Promise((ok, no) => {
    if (!window.indexedDB) return no(new Error("indexedDB 없음"));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => { d.close(); ok(out && "result" in out ? out.result : undefined); };
    t.onerror = () => { d.close(); no(t.error); };
  });
}
async function listRecent() {
  try {
    const all = (await tx("readonly", s => s.getAll())) || [];
    return all.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  } catch (_) { return []; }
}
/* 같은 파일이면(isSameEntry) 한 줄로 합친다. 6개 넘으면 오래된 것부터 뺀다 */
let chain = Promise.resolve();
function remember(handle, meta) {
  chain = chain.then(async () => {
    const list = await listRecent();
    let same = null;
    for (const r of list) {
      try { if (r.handle && await r.handle.isSameEntry(handle)) { same = r; break; } } catch (_) { /* 비교 못 하면 다른 파일로 */ }
    }
    const rec = Object.assign({ id: same ? same.id : "r" + Date.now() + Math.random().toString(36).slice(2, 6), handle, name: handle.name }, meta);
    const drop = list.filter(r => r !== same).slice(MAX_RECENT - 1).map(r => r.id);
    await tx("readwrite", s => { s.put(rec); drop.forEach(id => s.delete(id)); });
  }).catch(() => { /* 저장 공간이 막혀도 작업은 계속 */ });
  return chain;
}
function forget(id) { return tx("readwrite", s => s.delete(id)).catch(() => {}); }

/* ---------------------------------------------------------------- 상태 */
let V = null;   // { el, profile, profiles, title, titleTouched, pdf, docs, docsName, closable }

function open(opt) {
  opt = opt || {};
  if (V) close();
  const prof = window.DEFAULT_PROFILE;
  V = {
    profile: C().clone(prof), profiles: [prof].concat(window.EXTRA_PROFILES || []),
    title: "", titleTouched: false, pdf: null, docs: null, docsName: "",
    closable: !opt.launch || C().hasWork()
  };
  const el = document.createElement("div");
  el.className = "start-back";
  el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "e-book 생성기 첫 화면");
  document.body.appendChild(el);
  V.el = el;
  document.addEventListener("keydown", onKey);
  render();
  paintRecent();
}
function onKey(e) {
  if (e.key === "Escape" && V && V.closable && !document.querySelector(".modal-back")) close();
}
function close() {
  if (!V) return;
  document.removeEventListener("keydown", onKey);
  V.el.remove();
  V = null;
}

/* ---------------------------------------------------------------- 그리기 */
function render() {
  const el = V.el;
  const canFolder = !!(window.EbookIngest && window.EbookIngest.canSaveToFolder());
  el.innerHTML = `
  <div class="start">
    <header class="st-top">
      <b class="st-logo">e-book 생성기</b>
      <span class="grow"></span>
      <a class="st-link" href="guide.html" target="_blank">가이드</a>
      ${V.closable ? `<button class="st-x" data-act="close" title="닫고 지금 작업으로 돌아가기 (Esc)">✕</button>` : ""}
    </header>
    <main class="st-main">
      <section class="st-intro">
        <h1>e-book 생성기</h1>
        <p class="st-sub">교과서 PDF와 자료 폴더로 교사용 e-book 초안을 만듭니다</p>
        <p class="st-desc">교과서 지면 위에 수업 PPT·활동지 같은 자료 버튼을 쪽마다 자동으로 놓아 줍니다.
          설치 없이 크롬·엣지에서 쓰고, PDF와 자료는 이 컴퓨터 안에서만 처리합니다.</p>
        <ol class="st-steps">
          <li><b>1</b><div><strong>교과서 PDF → 지면 이미지</strong><span>쪽마다 이미지로 바꾸고 쪽번호·단원 이름을 읽습니다</span></div></li>
          <li><b>2</b><div><strong>자료 폴더 → 쪽마다 버튼</strong><span>파일 이름의 쪽번호대로, 없으면 내용으로 쪽을 찾아 버튼을 놓습니다</span></div></li>
          <li><b>3</b><div><strong>확인·고치기 → 내보내기</strong><span>어색한 버튼만 옮기고 웹 서비스용 폴더로 내보냅니다</span></div></li>
        </ol>
        <a class="st-guide" href="guide.html" target="_blank">처음이라면 가이드 보기 →</a>
      </section>
      <section class="st-card" data-p="card">
        ${C().hasWork() ? `<div class="wiz-warn st-warn">지금 열려 있는 「${esc(C().S.book.title)}」 작업은 새로 만들면 화면에서 사라집니다.
          <button class="t" data-act="save-cur">지금 작업 저장하기</button></div>` : ""}
        <div class="st-field">
          <label>① 교과 <span class="muted">버튼 종류·색이 교과마다 다릅니다</span></label>
          <div class="wiz-profiles st-profiles" data-p="profiles"></div>
          <label class="t file sm">다른 교과 파일 불러오기<input type="file" accept=".json" hidden data-in="profile"></label>
        </div>
        <div class="st-field">
          <label>② 교과서 PDF</label>
          <label class="st-drop ${V.pdf ? "ok" : ""}" data-drop="pdf">
            <input type="file" webkitdirectory directory multiple hidden data-in="pdf">
            ${V.pdf
              ? `<b>📄 ${esc(V.pdf.name)}</b><span class="muted">${(V.pdf.size / 1048576).toFixed(1)}MB · 다른 폴더에서 고르려면 누르세요</span>`
              : `<span class="st-ico">📄</span><b>눌러서 교과서 PDF가 든 폴더를 고르세요</b>
                 <span class="muted">PDF가 여러 개면 고르는 창이 뜹니다</span>`}
          </label>
        </div>
        <div class="st-field">
          <label>③ 자료 폴더 <span class="muted">선택 — 나중에 넣어도 됩니다</span></label>
          <label class="st-drop ${V.docs ? "ok" : ""}" data-drop="docs">
            <input type="file" webkitdirectory directory multiple hidden data-in="docs">
            ${V.docs
              ? `<b>📂 ${esc(V.docsName || "자료")}</b><span class="muted">자료 ${V.docs.length}개 · 다른 폴더를 고르려면 누르세요</span>`
              : `<span class="st-ico">📂</span><b>눌러서 자료를 모아 둔 폴더를 고르세요</b>
                 <span class="muted">파일 이름 예: 16_탐구 활동지.hwp → 16쪽에 「탐구 활동지」 버튼</span>`}
          </label>
          ${V.docs ? `<button class="t link" data-act="docs-clear">자료 폴더 빼기</button>` : ""}
        </div>
        <div class="st-field">
          <label for="st-title">이북 제목</label>
          <input type="text" id="st-title" value="${esc(V.title)}" placeholder="PDF를 고르면 파일 이름으로 채워집니다" maxlength="60">
        </div>
        <button class="t primary big st-go" data-act="go" ${V.pdf && V.title.trim() ? "" : "disabled"}>e-book 만들기</button>
        <p class="st-note muted">${canFolder
          ? "누르면 지면 이미지를 저장할 폴더를 한 번 묻습니다. 그다음 쪽번호·단원만 확인하면 초안까지 이어서 만듭니다."
          : "이 브라우저는 폴더 저장을 지원하지 않아 지면 이미지가 이번 작업에만 남습니다. 크롬이나 엣지를 권합니다."}</p>
        <button class="t link st-alt" data-act="alt">변환해 둔 지면 폴더나 빈 지면으로 시작하기</button>
      </section>
    </main>
    <section class="st-recent">
      <div class="st-rhead"><h2>이어서 작업하기</h2><span class="grow"></span>
        <button class="t" data-act="open-file">다른 파일 열기</button></div>
      <div class="st-rlist" data-p="recent"><span class="muted">불러오는 중…</span></div>
    </section>
  </div>`;
  bind();
}

function bind() {
  const el = V.el, q = s => el.querySelector(s);
  /* 교과 카드 — 마법사와 같은 모양 */
  const list = q("[data-p=profiles]");
  const cards = V.profiles.slice();
  if (!cards.some(p => p.profileId === V.profile.profileId)) cards.push(V.profile);
  cards.forEach(p => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "wiz-card" + (p.profileId === V.profile.profileId ? " on" : "");
    const chips = (p.themes || []).slice(0, 7).map(t => `<span class="sw" style="background:${t.color}"></span>`).join("");
    b.innerHTML = `<b>${esc(p.name || p.profileId)}</b><span class="muted">버튼 ${(p.buttons || []).length}종 · 지면 유형 ${(p.pageTypes || []).length}가지</span><span class="sws">${chips}</span>`;
    b.onclick = () => { V.profile = C().clone(p); render(); };
    list.appendChild(b);
  });
  q("[data-in=profile]").onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    f.text().then(t => {
      try {
        const p = JSON.parse(t);
        if (!p.buttons || !p.themes || !p.profileId) throw new Error();
        V.profiles.push(p); V.profile = C().clone(p); render();
      } catch (_) { C().toast("고른 파일은 교과 설정 파일이 아닙니다. 개발 담당에게 받은 교과 설정 파일(.json)을 골라 주세요.", true); }
    });
  };
  q("[data-in=pdf]").onchange = e => {          // 폴더를 고르면 그 속 PDF 를 넣는다 (2026-12-17)
    const fs = Array.from(e.target.files); e.target.value = "";
    const v = V;
    if (fs.length) C().choosePdf(fs).then(f => { if (f && V === v) setPdf(f); });
  };
  q("[data-in=docs]").onchange = e => {
    const fs = Array.from(e.target.files); e.target.value = "";
    const v = V;
    if (fs.length) C().readableOrWarn(fs[0]).then(ok => { if (ok && V === v) setDocs(fs, (fs[0].webkitRelativePath || "").split("/")[0]); });
  };
  /* 끌어다 놓기 — 어느 칸에 놓든 PDF 는 PDF 칸으로, 폴더는 자료 칸으로 */
  const card = q("[data-p=card]");
  card.addEventListener("dragover", e => { e.preventDefault(); card.classList.add("hover"); });
  card.addEventListener("dragleave", e => { if (!card.contains(e.relatedTarget)) card.classList.remove("hover"); });
  card.addEventListener("drop", e => { e.preventDefault(); card.classList.remove("hover"); takeDrop(e.dataTransfer); });
  const ti = q("#st-title");
  ti.oninput = () => { V.title = ti.value; V.titleTouched = true; q("[data-act=go]").disabled = !(V.pdf && V.title.trim()); };
  const act = (k, f) => { const b = q(`[data-act=${k}]`); if (b) b.onclick = f; };
  act("go", go);
  act("close", close);
  act("docs-clear", () => { V.docs = null; V.docsName = ""; render(); });
  act("alt", () => { const v = V; window.EbookWizard.open({ after: () => { if (V === v) close(); } }); });
  act("open-file", () => C().openProject());          // 열리면 app.js 가 첫 화면을 닫는다
  act("save-cur", async () => { if (await C().saveProject()) { const b = q("[data-act=save-cur]"); b.textContent = "저장했습니다"; b.disabled = true; } });
}

function setPdf(f) {
  if (!/\.pdf$/i.test(f.name)) { C().toast("PDF 파일을 골라 주세요", true); return; }
  V.pdf = f;
  if (!V.titleTouched) V.title = f.name.replace(/\.pdf$/i, "").replace(/[_]+/g, " ").trim();
  render();
}
function setDocs(files, name) {
  const fs = files.filter(f => !/^\./.test(f.name) && !/^(thumbs\.db|desktop\.ini)$/i.test(f.name));
  if (!fs.length) { C().toast("폴더에 자료 파일이 없습니다", true); return; }
  V.docs = fs; V.docsName = name || "자료";
  render();
}
/* 놓은 것 나누기 — 폴더는 안쪽 파일까지 모두 읽는다 */
async function takeDrop(dt) {
  const items = Array.from(dt.items || []).map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  const loose = [], dirs = [];
  if (items.length) {
    for (const en of items) { if (en.isDirectory) dirs.push(en); else loose.push(await new Promise(r => en.file(r, () => r(null)))); }
  } else loose.push(...Array.from(dt.files || []));
  const files = loose.filter(Boolean);
  const pdf = files.find(f => /\.pdf$/i.test(f.name));
  if (pdf && files.length === 1 && !dirs.length) return setPdf(pdf);
  if (dirs.length) {
    const all = [];
    for (const d of dirs) await readDir(d, all);
    if (pdf && !V.pdf) V.pdf = pdf;          // PDF 와 자료 폴더를 함께 놓은 경우
    return setDocs(all.concat(files.filter(f => f !== pdf)), dirs[0].name);
  }
  if (files.length) {                          // 폴더 대신 자료 파일 여러 개를 놓은 경우
    if (pdf && !V.pdf) { V.pdf = pdf; return setDocs(files.filter(f => f !== pdf), "놓은 파일"); }
    return setDocs(files, "놓은 파일");
  }
}
function readDir(dir, out) {
  return new Promise(done => {
    const rd = dir.createReader(), batch = [];
    const step = () => rd.readEntries(async ents => {
      if (!ents.length) {
        for (const en of batch) {
          if (en.isDirectory) await readDir(en, out);
          else { const f = await new Promise(r => en.file(r, () => r(null))); if (f) out.push(f); }
        }
        return done();
      }
      batch.push(...ents); step();
    }, () => done());
    step();
  });
}

/* ---------------------------------------------------------------- 만들기 */
async function go() {
  if (!V.pdf || !V.title.trim()) return;
  /* 폴더 창은 「누른 순간」에만 열 수 있다 → 마법사로 넘기기 전에 여기서 먼저 묻는다 */
  let root = null;
  if (window.EbookIngest && window.EbookIngest.canSaveToFolder()) {
    try { root = await window.showDirectoryPicker({ id: "ebook-pages", mode: "readwrite" }); }
    catch (e) { if (e && e.name === "AbortError") return; root = null; }
  }
  const v = V, docs = V.docs;
  window.EbookWizard.quick({
    profile: V.profile, title: V.title.trim(), pdf: V.pdf, root,
    after: () => {
      if (V === v) close();
      if (docs && docs.length) C().draftFromFolder(docs);
    }
  });
}

/* ---------------------------------------------------------------- 이어서 작업하기 */
const when = iso => {
  const d = new Date(iso); if (isNaN(d)) return "";
  const p = n => String(n).padStart(2, "0");
  const today = new Date().toDateString() === d.toDateString();
  return today ? `오늘 ${p(d.getHours())}:${p(d.getMinutes())}` : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
async function paintRecent() {
  const v = V;
  const recent = await listRecent();
  if (!V || V !== v) return;
  const box = V.el.querySelector("[data-p=recent]");
  const temp = C().peekAutosave();
  /* 임시 저장본 — 같은 책이 파일로 그 뒤에(또는 거의 같은 때) 저장됐으면 카드를 빼서 중복을 없앤다 */
  const tempShown = temp && temp.buttons > 0 && !recent.some(r => r.bookId === temp.bookId && r.title === temp.title
    && new Date(r.savedAt) >= new Date(temp.savedAt) - 20000);
  const cards = recent.map(r => `
    <button class="st-rc" data-id="${esc(r.id)}" title="${esc(r.name)}">
      <b>${esc(r.title || r.name)}</b>
      <span>${esc(r.profileName || "")}${r.pageCount ? ` · ${r.pageCount}쪽` : ""}</span>
      <span class="muted">${esc(r.name)} · ${when(r.savedAt)}</span>
    </button>`).join("");
  const tempCard = tempShown ? `
    <button class="st-rc temp" data-act="temp" title="파일로 저장하지 않은 작업 — 이 브라우저 안에만 남아 있습니다">
      <b>⏱ ${esc(temp.title || "새 이북")}</b>
      <span>${esc(temp.profileName || "")}${temp.pageCount ? ` · ${temp.pageCount}쪽` : ""} · 버튼 ${temp.buttons}개</span>
      <span class="warn">파일로 저장 안 됨 · ${when(temp.savedAt)}</span>
    </button>` : "";
  box.innerHTML = cards + tempCard || `<span class="muted st-empty">아직 저장한 프로젝트가 없습니다. 저장한 프로젝트는 여기에 나와 바로 열 수 있습니다.</span>`;
  box.querySelectorAll(".st-rc[data-id]").forEach(b => b.onclick = () => openRecent(recent.find(r => r.id === b.dataset.id), b));
  const tb = box.querySelector("[data-act=temp]");
  if (tb) tb.onclick = restoreTemp;
}
async function openRecent(r, btn) {
  if (!r) return;
  const h = r.handle;
  try {
    /* 브라우저를 다시 열면 파일 권한이 풀린다 — 누른 순간에 다시 묻는다 */
    if (h.queryPermission && await h.queryPermission({ mode: "readwrite" }) !== "granted") {
      if (await h.requestPermission({ mode: "readwrite" }) !== "granted") { C().toast("파일 접근을 허용해야 열 수 있습니다", true); return; }
    }
  } catch (_) { /* 권한 확인을 못 하는 브라우저 — 그냥 읽어 본다 */ }
  btn.disabled = true;
  const ok = await C().openHandle(h);
  if (ok) { C().setStatus(`「${r.name}」을 열었습니다 — 지면 이미지는 「지면 폴더 불러오기」로 다시 붙이세요`, "ok"); return; }
  btn.disabled = false;
  try { await h.getFile(); } catch (e) { if (e && e.name === "NotFoundError") { await forget(r.id); paintRecent(); } }
}
/* 임시 저장본 = 지금 화면의 작업(자동 저장이 늘 따라 쓴다). 첫 화면을 닫으면 그대로 이어서 한다 */
function restoreTemp() {
  close();
  C().setStatus("임시 저장본으로 이어서 합니다 — 「저장」을 눌러 파일로 남기세요", "warn");
}

window.EbookStart = { open, close, remember, _listRecent: listRecent, _forget: forget, get _state() { return V; } };
})();
