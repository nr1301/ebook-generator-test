// 2026-12-13 자료 미리보기(결정 3) — 생성기 속성 패널 「자료 미리보기」, 교사 화면의 한글·파워포인트 미리보기 창
//   실제 교과 자료(한글·PPT)는 저장소에 넣을 수 없어, 여기서는 흐름만 본다:
//   그림은 실제로 그려지는지, 깨진 한글·PPT 는 오류 대신 「받아서 열기」로 떨어지는지, 파워포인트가 바로 받기 대신 창으로 열리는지,
//   common/doc-preview.js 가 없으면 예전 동작(받기)으로 돌아가는지.
//   실제 자료 품질은 tests/out 밖에서 잰다(handoff: 한글 86/90 열림, PPT 29/29).
import { chromium } from "playwright-core";
import { OUT, EXE, page as pageUrl, report, SCIENCE2, SRC_PAGE } from "./_env.mjs";
const out = []; const ok = (n, c, x) => out.push(`${c ? "통과" : "실패"} · ${n}${x ? " — " + x : ""}`);
const b = await chromium.launch({ executablePath: EXE });

async function setup(block) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript({ path: SCIENCE2 });   // 과학2 를 기본 교과로 (시험 전용)
  if (block) await ctx.route(/doc-preview\.js$/, r => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", e => errs.push(e.message));
  p.on("console", m => m.type() === "error" && !/doc-preview\.js|ERR_FAILED/.test(m.text()) && errs.push(m.text()));
  await p.goto(pageUrl(block ? SRC_PAGE : "index.html"));
  await p.evaluate(async () => {
    document.querySelectorAll(".wiz-back, .start-back").forEach(x => x.remove());
    const c = window.__ebookCore;
    c.newProject({ title: "미리보기 시험", pageCount: 4, offset: 11, bookId: "science2-2026", profile: JSON.parse(JSON.stringify(window.DEFAULT_PROFILE)) });
    const cv = document.createElement("canvas"); cv.width = 120; cv.height = 80; const g = cv.getContext("2d"); g.fillStyle = "#2F55E0"; g.fillRect(10, 10, 100, 60);
    const png = await new Promise(r => cv.toBlob(r, "image/png"));
    window.__ebook.draftFromFolder([
      new File([png], "12_IM_그림 보기.png", { type: "image/png" }),
      new File(["깨진 한글 파일"], "12_WS_학습 활동지.hwp"),
      new File(["깨진 파워포인트 파일"], "12_PT_수업 PPT.pptx")
    ]);
  });
  await p.waitForSelector(".draft-result");
  await p.evaluate(() => document.querySelectorAll(".modal-back").forEach(x => x.remove()));
  // 자료 이름(title) — 교사 화면 자료 창 제목에 「버튼 이름 - 자료 이름」 (2026-12-16)
  await p.evaluate(() => { for (const pg of Object.values(window.__ebook.S.pages)) for (const o of pg.objects) if (o.buttonId && /학습 활동지/.test(o.label || "")) o.title = "컴퓨팅 시스템의 구성"; });
  return { p, errs, ctx };
}
const select = (p, re) => p.evaluate(re => {
  const S = window.__ebook.S;
  for (const [k, pg] of Object.entries(S.pages)) for (const o of pg.objects) if (o.asset && o.asset.path.includes(re)) { window.__ebookCore.goToPage(+k); S.selId = o.id; }
  window.__ebookCore.renderAll();
}, re);

// ---------------------------------------------------------------- 1. 생성기 속성 패널
const { p, errs } = await setup(false);
await select(p, "그림 보기");
ok("속성 패널에 「자료 미리보기」", await p.isVisible("#f-preview"));
await p.click("#f-preview");
await p.waitForSelector(".dp-modal .dp-media");
const img = await p.evaluate(() => { const i = document.querySelector(".dp-modal img.dp-media"); return { w: i.naturalWidth, note: !document.querySelector(".dp-note").hidden }; });
ok("그림: 창 안에 그려짐, 빠른 미리보기 안내 없음", img.w === 120 && !img.note, JSON.stringify(img));
await p.screenshot({ path: OUT + "/pv1-image.png" });
await p.keyboard.press("Escape");
ok("Esc 로 닫힘", !(await p.$(".dp-modal")));
await select(p, "학습 활동지");
await p.click("#f-preview");
await p.waitForFunction(() => /직접 열어|빠른 미리보기/.test(document.querySelector(".dp-modal").textContent), null, { timeout: 15000 }).catch(() => {});
const bad = await p.textContent(".dp-body");
ok("깨진 한글: 오류 대신 안내(원본을 직접 열기)", /원본 파일을 직접 열어/.test(bad), bad.slice(0, 80));
await p.click(".dp-modal [data-x]");
await p.evaluate(() => { const S = window.__ebook.S; const k = Object.keys(S.assetFiles).find(x => /그림 보기/.test(x)); delete S.assetFiles[k]; });
await select(p, "그림 보기");
await p.click("#f-preview");
ok("원본이 안 불려 있으면 「자료 폴더 지정하기」 안내", /자료 폴더 지정하기/.test(await p.textContent(".dp-body")));
await p.click(".dp-modal [data-x]");

// ---------------------------------------------------------------- 2. 교사 화면
const [v] = await Promise.all([p.waitForEvent("popup"), p.click("#btn-preview")]);
v.on("pageerror", e => errs.push("교사 화면: " + e.message));
await v.waitForSelector(".btn"); await v.waitForTimeout(400);
/* 2026-12-16 — 자료는 새 창(한 번 열고 다시 쓰는 창)에 뜬다. 팝업이 막히면 예전처럼 화면 안 창(#modal) */
let MW = null;
async function openBtn(label) {
  const dl = v.waitForEvent("download", { timeout: 1500 }).then(d => d.suggestedFilename()).catch(() => null);
  const pw = MW && !MW.isClosed() ? null : v.waitForEvent("popup", { timeout: 3000 }).catch(() => null);
  await v.locator(".btn", { hasText: label }).first().click();
  const got = await dl;
  if (pw) MW = (await pw) || MW;
  const t = MW && !MW.isClosed() ? MW : v;
  await t.waitForFunction(() => !document.querySelector("#modal").hidden && !/만드는 중|여는 중/.test(document.querySelector("#m-body").textContent), null, { timeout: 15000 }).catch(() => {});
  const m = await t.evaluate(() => ({ open: !document.querySelector("#modal").hidden, body: document.querySelector("#m-body").innerText.replace(/\s+/g, " ").slice(0, 160), dl: document.querySelector("#m-dl").textContent, big: !!document.querySelector("#m-body [data-app]"), win: document.body.classList.contains("mat") }));
  return { got, ...m };
}
ok("교사 화면: 책을 열 때 「이북 폴더 열기」 창이 뜨지 않음", await v.evaluate(() => document.querySelector("#open").hidden));
ok("버튼: 밝은 색·흰 테두리", await v.evaluate(() => { const e = document.querySelector(".page .btn.d-pill"); if (!e) return false; const cs = getComputedStyle(e); return /color-mix|oklab|srgb/.test(e.style.background) && cs.borderTopColor === "rgb(255, 255, 255)"; }), await v.evaluate(() => { const e = document.querySelector(".page .btn"); return e && e.style.background + " | " + getComputedStyle(e).borderTopColor; }));
ok("교사 화면: 머리 띠 없이 지면이 화면을 채움", !(await v.$("#bar")) && await v.evaluate(() => { const r = document.querySelector("#spread").getBoundingClientRect(); return r.height >= innerHeight - 20 || r.width >= innerWidth - 20; }));
await v.waitForTimeout(3000);
ok("교사 화면: 가만히 있으면 조작부가 숨음", await v.evaluate(() => document.body.classList.contains("idle") && getComputedStyle(document.querySelector("#nav-next")).opacity === "0"));
ok("쪽 이동 막대: 3초 뒤 가운데 작은 교과서 단추로 접힘", await v.evaluate(() => { const f = document.querySelector("#foot"), r = f.getBoundingClientRect(); return f.classList.contains("mini") && r.width < 160 && Math.abs(r.left + r.width / 2 - innerWidth / 2) < 4 && /\d/.test(document.querySelector("#pill-page").textContent); }));
ok("쪽 번호: 앞쪽도 「-1」 같은 음수가 없음", await v.evaluate(() => !/-\d/.test(document.querySelector("#pill-page").textContent + "|" + document.querySelector("#book-sub").textContent + "|" + document.querySelector("#pageinfo").textContent)));
ok("쪽 이름: 쪽 번호가 1 아래인 앞쪽(표지 등)은 빈칸", await v.evaluate(() => { const B = __viewer.V.book, keep = [B.pages, B.pageNumbering]; B.pages = []; B.pageNumbering = { offset: -2 }; const r = [1, 2, 3].map(__viewer.pageName).join(","); [B.pages, B.pageNumbering] = keep; return r; }) === ",,1쪽");
await v.click("#foot-pill");
ok("쪽 이동 막대: 단추를 누르면 다시 펼침", await v.evaluate(() => !document.querySelector("#foot").classList.contains("mini") && document.querySelector("#slider").offsetWidth > 100));
await v.mouse.move(5, 5); await v.waitForTimeout(3300);
ok("쪽 이동 막대: 안 쓰면 다시 접힘", await v.evaluate(() => document.querySelector("#foot").classList.contains("mini")));
const ppt = await openBtn("수업 PPT");
ok("파워포인트: 바로 받지 않고 새 창에 미리보기", !ppt.got && ppt.open && ppt.win, JSON.stringify(ppt));
await MW.screenshot({ path: OUT + "/pv2-viewer-ppt-win.png" });
ok("깨진 파워포인트: 「받아서 파워포인트로 열기」로 떨어짐", ppt.dl === "받아서 파워포인트로 열기" && ppt.big && /미리보기를 만들지 못했어요/.test(ppt.body), ppt.body);
await v.screenshot({ path: OUT + "/pv2-viewer-ppt.png" });
await v.keyboard.press("Escape");
const hwp = await openBtn("학습 활동지");
ok("깨진 한글: 「받아서 한글로 열기」로 떨어짐", !hwp.got && hwp.open && hwp.dl === "받아서 한글로 열기" && hwp.big, hwp.body);
ok("자료 창 제목: 버튼 이름 - 자료 이름", await MW.evaluate(() => document.querySelector("#m-title").textContent) === "학습 활동지 - 컴퓨팅 시스템의 구성", await MW.evaluate(() => document.querySelector("#m-title").textContent));
ok("자료 창: 「내장본」 같은 표시 없음", !/내장본|최신본/.test(await MW.evaluate(() => document.querySelector(".m-head").textContent)));
await v.keyboard.press("Escape");
// 팝업이 막힌 브라우저 — 새 창 대신 화면 안 창으로 연다
await MW.close(); MW = null;
await v.evaluate(() => { window.open = () => null; });
const blk = await openBtn("수업 PPT");
ok("팝업이 막히면 화면 안 창으로 엶", blk.open && !blk.win && blk.dl === "받아서 파워포인트로 열기", JSON.stringify(blk));
await v.keyboard.press("Escape");
ok("화면 안 창: Esc 로 닫힘", await v.evaluate(() => document.querySelector("#modal").hidden));
// 오른쪽 도구 막대 (tools.js, 2026-12-16) — 펜·되돌리기·글씨·한쪽/양쪽·확대
const tb = await v.evaluate(() => [...document.querySelectorAll("#tools .tb")].map(b => b.dataset.t).join(","));
ok("도구 막대: 선택·펜·형광펜·지우개·글씨·되돌리기·모두 지우기·확대·축소·한쪽/양쪽·쪽 모아·전체 화면", tb === "select,pen,hl,eraser,text,undo,clear,zin,zout,view,pages,full", tb);
ok("도구 막대: 지면과 겹치지 않음", await v.evaluate(() => document.querySelector("#tools").getBoundingClientRect().left >= document.querySelector("#spread").getBoundingClientRect().right));
const pgb = await v.locator(".page:not(.blank)").first().boundingBox();
await v.click('#tools [data-t="pen"]');
await v.mouse.move(pgb.x + pgb.width * 0.3, pgb.y + pgb.height * 0.5); await v.mouse.down();
await v.mouse.move(pgb.x + pgb.width * 0.6, pgb.y + pgb.height * 0.55, { steps: 10 }); await v.mouse.up();
const inkN = () => v.evaluate(() => Object.values(window.EbookTools._ink()).reduce((a, l) => a + l.length, 0));
ok("펜: 한 획이 쪽에 남고 이 브라우저에 저장됨", await inkN() === 1 && await v.evaluate(() => Object.keys(localStorage).some(k => k.startsWith("ebook-viewer:ink:"))));
ok("펜을 쥔 동안 밀어 넘기기·버튼 누르기 안 됨", await v.evaluate(() => getComputedStyle(document.querySelector(".page .ink")).pointerEvents === "auto"));
await v.keyboard.press("Control+z");
ok("되돌리기(Ctrl+Z)로 획이 지워짐", await inkN() === 0);
// 양쪽 보기: 왼쪽 쪽에서 오른쪽 쪽까지 이어 그으면 두 쪽 모두에 남음 (2026-12-16)
await v.evaluate(() => window.__viewer.goToIndex(2)); await v.waitForTimeout(300);
const twoPg = await v.locator(".page:not(.blank)").count();
if (twoPg >= 2) {
  const A = await v.locator(".page:not(.blank)").nth(0).boundingBox(), C = await v.locator(".page:not(.blank)").nth(1).boundingBox();
  await v.mouse.move(A.x + A.width * 0.6, A.y + A.height * 0.6); await v.mouse.down();
  await v.mouse.move(C.x + C.width * 0.4, C.y + C.height * 0.62, { steps: 15 }); await v.mouse.up();
  ok("쪽 경계를 넘는 획: 두 쪽 모두에 그려짐", await v.evaluate(() => Object.values(window.EbookTools._ink()).filter(l => l.some(i => i.k === "pen")).length) === 2);
  await v.keyboard.press("Control+z");
  ok("쪽 경계를 넘는 획: 되돌리기 한 번에 두 쪽 다 지워짐", await inkN() === 0);
  // 글씨도 쪽 경계를 넘으면 옆 쪽 위에 이어 보이고, 옆 쪽에서 눌러도 같은 글씨를 고친다
  await v.click('#tools [data-t="text"]');
  await v.mouse.click(A.x + A.width * 0.85, A.y + A.height * 0.2);
  await v.keyboard.type("왼쪽에서 오른쪽까지 이어지는 긴 글씨");
  ok("글씨 입력 칸: 쪽 경계를 넘어 옆 쪽 위에 보임", await v.evaluate(() => { const t = document.querySelector(".ink-ta").getBoundingClientRect(), r = document.querySelectorAll(".page:not(.blank)")[1].getBoundingClientRect(); return t.right > r.left + 10 && getComputedStyle(document.querySelector(".ink-box").parentNode).overflow === "visible"; }));
  await v.keyboard.press("Control+Enter"); await v.waitForTimeout(100);
  await v.mouse.click(C.x + C.width * 0.05, A.y + A.height * 0.2 + 8);
  ok("옆 쪽으로 넘어간 글씨를 눌러도 같은 글씨를 고침", await v.evaluate(() => (document.querySelector(".ink-ta") || {}).value) === "왼쪽에서 오른쪽까지 이어지는 긴 글씨");
  await v.keyboard.press("Escape"); await v.keyboard.press("Control+z"); await v.keyboard.press("Escape");
} else ok("쪽 경계를 넘는 획: 양쪽 보기 준비", false, "보이는 쪽 " + twoPg);
ok("도구 막대: 교과서 바로 오른쪽", await v.evaluate(() => { const t = document.querySelector("#tools").getBoundingClientRect(), s = document.querySelector("#spread").getBoundingClientRect(); return t.left - s.right >= 0 && t.left - s.right <= 20; }));
await v.click('#tools [data-t="text"]');
await v.mouse.click(pgb.x + pgb.width * 0.4, pgb.y + pgb.height * 0.3);
await v.keyboard.type("중요"); await v.keyboard.press("Enter"); await v.keyboard.type("두 줄"); await v.keyboard.press("Control+Enter");
// 글씨 영역: 끌어서 사각형을 그리면 그 폭이 글씨 영역(bw)
await v.mouse.move(pgb.x + pgb.width * 0.1, pgb.y + pgb.height * 0.7); await v.mouse.down();
await v.mouse.move(pgb.x + pgb.width * 0.4, pgb.y + pgb.height * 0.75, { steps: 5 }); await v.mouse.up();
await v.keyboard.type("영역 글씨"); await v.keyboard.press("Control+Enter");
ok("글씨 영역: 끌어서 그린 폭으로 정해짐", await v.evaluate(() => Object.values(window.EbookTools._ink()).flat().some(i => i.k === "text" && i.t === "영역 글씨" && Math.abs(i.bw - 0.3) < 0.02)));
ok("글씨: Enter 줄바꿈·Ctrl+Enter 끝", await v.evaluate(() => Object.values(window.EbookTools._ink()).flat().some(i => i.k === "text" && i.t === "중요\n두 줄")));
await v.keyboard.press("Escape");
ok("Esc 로 선택 도구로 돌아옴", await v.evaluate(() => !document.body.classList.contains("inking")));
const single0 = await v.evaluate(() => window.__viewer.V.single);
await v.click('#tools [data-t="view"]'); await v.waitForTimeout(300);
ok("한쪽/양쪽 전환", await v.evaluate(() => window.__viewer.V.single) !== single0);
await v.click('#tools [data-t="view"]'); await v.waitForTimeout(300);
await v.click('#tools [data-t="zin"]'); await v.waitForTimeout(300);
ok("확대: 125%", await v.evaluate(() => /scale\(1\.25\)/.test(document.querySelector("#spread").style.transform) && document.querySelector("#t-zoom").textContent === "125%"));
await v.click('#tools [data-t="zout"]');
ok("콘솔 오류 없음", errs.length === 0, errs.join(" | "));

// ---------------------------------------------------------------- 3. doc-preview.js 를 빼면 예전처럼
const q = await setup(true);
await select(q.p, "그림 보기");
ok("doc-preview.js 없이: 「자료 미리보기」 없음", !(await q.p.$("#f-preview")));
const [v2] = await Promise.all([q.p.waitForEvent("popup"), q.p.click("#btn-preview")]);
await v2.waitForSelector(".btn"); await v2.waitForTimeout(400);
const dl2 = v2.waitForEvent("download", { timeout: 3000 }).then(d => d.suggestedFilename()).catch(() => null);
await v2.locator(".btn", { hasText: "수업 PPT" }).first().click();
if (SRC_PAGE === "index.html") ok("doc-preview.js 없이: 파워포인트는 예전처럼 바로 받기", /12_PT_수업 PPT\.pptx$/.test((await dl2) || ""));
else ok("doc-preview.js 없이: 교사 화면 쪽은 건너뜀(한 파일 판 교사 화면엔 미리보기가 들어 있음)", true);
ok("doc-preview.js 없이: 콘솔 오류 없음", q.errs.length === 0, q.errs.join(" | "));

report(out);
await b.close();
