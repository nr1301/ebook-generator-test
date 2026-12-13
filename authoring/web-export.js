/* =========================================================================
   웹 서비스용 폴더로 내보내기 (2026-12-07 합의 — 기억확장 handoff 「웹 서비스용 내보내기·사용 가이드 — 합의」)

   S3 구조 = 뷰어 하나 + 책 폴더들. 이 기능은 책 폴더만 쓴다.
     (고른 폴더)/books/<책ID>/
        book.json · profiles/<교과>.json · pages/<n>.json   이북 데이터 (배포용과 같은 내용, AI 작업 표시는 뺌)
        master/<해시>.webp                                    지면 이미지
        docs/<단원>/<자료>                                    자료 파일 (내장본)
        index.html                                            ../../viewer/index.html?book=../books/<책ID>/ 로 넘김
   viewer/ · common/ 은 제출 묶음의 「S3 업로드용」 폴더에서 한 번만 올린다.
   선생님 주소: …/viewer/index.html?book=../books/<책ID>/

   - 폴더에 바로 쓴다(File System Access — 크롬·엣지). 영상이 많아 수 GB 여도 메모리에 쌓지 않는다
   - 내보내기 전에 막는 것: 검증 오류, 이번 작업에 불러오지 않은 지면 이미지·자료 원본
   - 같은 책을 다시 내보내면 같은 이름 파일은 덮어쓴다. 예전에만 있던 파일은 지우지 않는다(삭제는 사람이)
   ========================================================================= */
(function () {
"use strict";

const E = () => window.__ebook, C = () => window.__ebookCore;
const $ = (s, r) => (r || document).querySelector(s);
const esc = s => C().escapeHtml(s == null ? "" : String(s));
const size = n => n >= 1 << 30 ? (n / (1 << 30)).toFixed(1) + "GB" : n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB";
const folderId = id => String(id || "book").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "book";

/* ---------------------------------------------------------------- 무엇을 쓸지 */
function plan() {
  const S = E().S;
  const d = E().serialize();
  d.pages.forEach(p => { if (p.authoring) delete p.authoring.ai; });
  const files = [];          // [경로, 내용(문자열 | Blob)]
  const missBg = [], missDoc = [];
  files.push(["book.json", JSON.stringify(d.book, null, 2)]);
  files.push([`profiles/${d.profile.profileId}.json`, JSON.stringify(d.profile, null, 2)]);
  /* 뷰어는 book.pages 의 쪽마다 pages/<n>.json 을 읽는다 — 버튼 없는 쪽도 빈 파일을 둬서 S3 404(403) 가 쌓이지 않게 */
  const byIdx = new Map(d.pages.map(p => [p.index, p]));
  for (const e of d.book.pages) {
    const pg = byIdx.get(e.index) || { schemaVersion: d.book.schemaVersion, index: e.index, printedPage: e.printedPage, objects: [] };
    files.push([`pages/${e.index}.json`, JSON.stringify(pg, null, 2)]);
    const bg = S.bgFiles[e.index];
    if (bg) files.push([`master/${e.master}.webp`, bg]); else missBg.push(e.printedPage);
  }
  /* 자료 — 지면 버튼 + 공통 버튼(쪽 자료·공통 자료). 같은 파일은 한 번만 */
  const seen = new Set();
  const need = (path, where) => {
    if (!path || seen.has(path)) return;
    seen.add(path);
    const f = S.assetFiles[path];
    if (f) files.push([path, f]); else missDoc.push({ path, where });
  };
  Object.keys(S.pages).map(Number).sort((a, b) => a - b).forEach(i =>
    E().resolvePageButtons(i).forEach(b => b.asset && need(b.asset.path, S.pages[i].printedPage)));
  return { d, files, missBg, missDoc };
}

/* ---------------------------------------------------------------- 실행 */
async function run() {
  const S = E().S, core = C();
  if (!S.book) return;
  if (!window.showDirectoryPicker) { core.toast("이 브라우저는 폴더에 바로 저장할 수 없습니다 — 크롬이나 엣지로 생성기를 여세요", true); return; }
  const errs = E().validateProject().filter(i => i.lv === "err");
  if (errs.length) {
    core.toast(`검증 오류 ${errs.length}건이 남아 있어 내보내지 않았습니다 — 왼쪽 「검증」에서 고친 뒤 다시 하세요`, true);
    E().showPane("check"); return;
  }
  const noMaster = Object.values(S.pages).filter(p => p.objects.length && !(S.book.pages || []).some(e => e.index === p.index && e.master));
  if (noMaster.length) {
    core.toast(`지면 이미지가 없는 쪽(${noMaster.slice(0, 5).map(p => p.printedPage).join(", ")}${noMaster.length > 5 ? " …" : ""})에 버튼이 있습니다 — 「지면 폴더 불러오기」로 붙인 뒤 다시 하세요`, true);
    return;
  }
  let pl = plan();
  if (pl.missBg.length || pl.missDoc.length) {
    if (!(await askMissing(pl))) return;
    pl = plan();
    if (pl.missBg.length || pl.missDoc.length) return;
  }
  let root;
  try { root = await window.showDirectoryPicker({ id: "ebook-web", mode: "readwrite" }); }
  catch (e) { if (e && e.name === "AbortError") return; throw e; }
  /* 「books」 폴더나 책 폴더를 직접 골랐어도 같은 자리에 쓴다 */
  const id = folderId(S.book.bookId);
  let books;
  if (root.name === id) books = null;
  else if (root.name === "books") books = root;
  else books = await root.getDirectoryHandle("books", { create: true });
  const dir = books ? await books.getDirectoryHandle(id, { create: true }) : root;
  const total = pl.files.reduce((n, [, v]) => n + (typeof v === "string" ? v.length : v.size), 0);
  const prog = progress(pl.files.length, total);
  let done = 0, bytes = 0;
  try {
    for (const [path, v] of pl.files) {
      await writeFile(dir, path, v);
      done++; bytes += typeof v === "string" ? v.length : v.size;
      prog.step(done, bytes, path);
    }
    await writeFile(dir, "index.html", redirectHtml(S.book.title, id));
  } catch (e) {
    prog.close();
    core.toast(`폴더에 쓰다가 멈췄습니다 (${done}/${pl.files.length}개) — ${e.message || e}. 폴더 권한·남은 디스크 공간을 확인하고 다시 하세요`, true);
    return;
  }
  prog.close();
  core.setStatus(`웹 서비스용 폴더로 내보냈습니다 — books/${id} (파일 ${pl.files.length + 1}개, ${size(total)})`, "ok");
  done_(id, pl, total, root.name);
  return { id, files: pl.files.length + 1, bytes: total };
}
async function writeFile(dir, path, v) {
  const parts = path.split("/");
  let d = dir;
  for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
  const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
  const w = await fh.createWritable();
  if (typeof v === "string") { await w.write(v); await w.close(); }
  else await v.stream().pipeTo(w);        // 큰 영상도 조금씩 (pipeTo 가 닫는다)
}
function redirectHtml(title, id) {
  const t = esc(title || id);
  return `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><title>${t}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>location.replace("../../viewer/index.html?book=" + encodeURIComponent("../books/${id}/"));</script>
</head><body><p><a href="../../viewer/index.html?book=../books/${id}/">${t} 열기</a></p></body></html>
`;
}

/* ---------------------------------------------------------------- 빠진 원본 — 그 자리에서 다시 불러오기 */
function askMissing(pl) {
  return new Promise(resolve => {
    const back = document.createElement("div");
    back.className = "modal-back";
    const docs = pl.missDoc.map(m => m.path.split("/").pop());
    back.innerHTML = `<div class="modal web-miss"><h3>내보내기 전에 원본을 다시 불러와 주세요</h3>
      <p class="muted">아래 원본 파일이 지금 생성기에 없습니다. 저장해 둔 프로젝트를 다시 열었을 때(지면 이미지·자료 원본은 용량이 커서 프로젝트 파일에 넣지 않습니다), 또는 교과 설정에 미리 들어 있는 공통 자료처럼 아직 한 번도 넣지 않은 파일일 때 생깁니다. 들어 있는 폴더를 고르면 파일 이름으로 찾아 붙입니다.</p>
      ${pl.missBg.length ? `<div class="wm-row"><div><b>지면 이미지 ${pl.missBg.length}쪽</b><div class="muted">${pl.missBg.slice(0, 10).join(", ")}${pl.missBg.length > 10 ? " …" : ""}쪽</div></div>
        <label class="t file">지면 폴더 고르기<input type="file" id="wm-bg" webkitdirectory directory multiple hidden></label></div>` : ""}
      ${docs.length ? `<div class="wm-row"><div><b>자료 파일 ${docs.length}개</b><div class="muted">${docs.slice(0, 6).map(esc).join(", ")}${docs.length > 6 ? " …" : ""}</div></div>
        <label class="t file">자료 폴더 고르기<input type="file" id="wm-doc" webkitdirectory directory multiple hidden></label></div>` : ""}
      <p class="muted" id="wm-msg"></p>
      <div class="foot"><button class="t" data-x>그만두기</button><button class="t primary" data-ok disabled>내보내기 계속</button></div></div>`;
    $("#modal-root").appendChild(back);
    const refresh = () => {
      const p2 = plan();
      $("#wm-msg", back).textContent = p2.missBg.length || p2.missDoc.length
        ? "아직 없음: " + [p2.missBg.length ? `지면 ${p2.missBg.length}쪽` : "", p2.missDoc.length ? `자료 ${p2.missDoc.length}개 (${p2.missDoc.slice(0, 3).map(m => m.path.split("/").pop()).join(", ")}${p2.missDoc.length > 3 ? " …" : ""})` : ""].filter(Boolean).join(" · ")
        : "모두 찾았습니다. 「내보내기 계속」을 누르세요.";
      $("[data-ok]", back).disabled = !!(p2.missBg.length || p2.missDoc.length);
    };
    const bg = $("#wm-bg", back);
    if (bg) bg.onchange = async e => {
      /* 기존 「지면 폴더 불러오기」와 같은 처리를 쓴다 (app.js 가 #in-pipeline 의 change 로 처리) */
      const src = $("#in-pipeline");
      const dt = new DataTransfer(); Array.from(e.target.files).forEach(f => dt.items.add(f));
      src.files = dt.files; src.dispatchEvent(new Event("change"));
      [600, 1500, 3000, 6000].forEach(t => setTimeout(refresh, t));   // 지면 폴더 처리는 비동기 — 몇 번 다시 센다
    };
    const doc = $("#wm-doc", back);
    if (doc) doc.onchange = e => { relink(Array.from(e.target.files)); refresh(); };
    $("[data-x]", back).onclick = () => { back.remove(); resolve(false); };
    $("[data-ok]", back).onclick = () => { back.remove(); resolve(true); };
    refresh();
  });
}
/* 자료 원본 다시 잇기 — 경로의 파일 이름, 또는 쪽 찾기로 이름을 바꾸기 전 원래 이름(sourceName)으로 찾는다 */
function relink(files) {
  const S = E().S;
  const byName = new Map(files.map(f => [f.name, f]));
  const src = {};
  Object.keys(S.pages).forEach(i => E().resolvePageButtons(+i).forEach(b => { if (b.asset && b.asset.path) src[b.asset.path] = b.asset.sourceName || null; }));
  let n = 0;
  for (const [path, sn] of Object.entries(src)) {
    if (S.assetFiles[path]) continue;
    const f = byName.get(path.split("/").pop()) || (sn && byName.get(sn));
    if (f) { S.assetFiles[path] = f; n++; }
  }
  return n;
}

/* ---------------------------------------------------------------- 진행·결과 창 */
function progress(n, total) {
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal ai-prog"><h3>폴더에 쓰는 중</h3>
    <p><b id="we-n">0</b> / ${n}개 · <span id="we-b">0KB</span> / ${size(total)}</p>
    <div class="ai-bar"><i id="we-bar"></i></div><p class="muted" id="we-now"></p></div>`;
  $("#modal-root").appendChild(back);
  return {
    step: (k, b, path) => {
      $("#we-n", back).textContent = k; $("#we-b", back).textContent = size(b);
      $("#we-bar", back).style.width = (b / Math.max(1, total) * 100) + "%";
      $("#we-now", back).textContent = path;
    },
    close: () => back.remove()
  };
}
function done_(id, pl, total, rootName) {
  const nDoc = pl.files.filter(([p]) => p.startsWith("docs/")).length;
  const nBg = pl.files.filter(([p]) => p.startsWith("master/")).length;
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal web-done"><h3>웹 서비스용 폴더를 만들었습니다</h3>
    <p class="big"><b>${esc(rootName)}/books/${esc(id)}</b> <span class="muted">· ${size(total)}</span></p>
    <ul class="draft-sum"><li>지면 이미지 ${nBg}쪽</li><li>자료 파일 ${nDoc}개</li><li>이북 데이터(book·pages·profiles)</li></ul>
    <h4>S3 에 올리기</h4>
    <ol class="web-steps">
      <li><b>books/${esc(id)}</b> 폴더를 S3 의 <code>books/</code> 아래에 통째로 올립니다.</li>
      <li><code>viewer/</code> · <code>common/</code> 이 S3 에 아직 없으면 제출 묶음의 「S3 업로드용」 폴더에서 한 번만 올립니다.</li>
      <li>선생님 주소: <code>(S3 주소)/viewer/index.html?book=../books/${esc(id)}/</code></li>
    </ol>
    <p class="muted">같은 책을 다시 내보내면 바뀐 파일만 덮어씁니다. 지운 자료의 옛 파일은 폴더에 남으니 필요하면 직접 지우세요.</p>
    <div class="foot"><button class="t primary" data-ok>확인</button></div></div>`;
  $("[data-ok]", back).onclick = () => back.remove();
  $("#modal-root").appendChild(back);
}

function mount() {
  const after = document.getElementById("btn-export"); if (!after) return;
  const b = document.createElement("button");
  b.className = "t"; b.id = "btn-web-export"; b.textContent = "🌐 웹 서비스용 폴더로 내보내기";
  b.title = "S3 에 그대로 올릴 이북 폴더(데이터·지면 이미지·자료 파일)를 만듭니다";
  b.onclick = () => run().catch(e => { console.error(e); C().toast("내보내기 실패 — " + (e.message || e), true); });
  after.insertAdjacentElement("beforebegin", b);
}
document.addEventListener("DOMContentLoaded", mount);
window.EbookWebExport = { run, plan, relink, _redirectHtml: redirectHtml };
})();
