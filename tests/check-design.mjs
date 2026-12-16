// 2026-12-06 디자인 개편 확인 — 확대·축소 좌표, 도구 줄, 쪽 목록, 미리보기, 스크린샷
import { chromium } from "playwright-core";
import { OUT, EXE, page as pageUrl, report, SCIENCE2 } from "./_env.mjs";
const D = OUT;
const out = []; const ok = (n, c, x) => out.push(`${c ? "통과" : "실패"} · ${n}${x ? " — " + x : ""}`);
const b = await chromium.launch({ executablePath: EXE });
const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } });
await ctx.addInitScript({ path: SCIENCE2 });   // 과학2 를 기본 교과로 (시험 전용)
const p = await ctx.newPage(); const errs = [];
p.on("pageerror", e => errs.push(e.message)); p.on("console", m => m.type() === "error" && errs.push(m.text()));
await p.goto(pageUrl("index.html"));
await p.evaluate(() => {
  document.querySelectorAll(".modal-back, .start-back").forEach(x => x.remove());
  const c = window.__ebookCore, E = window.__ebook, S = E.S;
  c.newProject({ title: "중학 과학2", pageCount: 40, offset: 11, bookId: "science2-2026", profile: JSON.parse(JSON.stringify(window.DEFAULT_PROFILE)) });
  c.goToPage(19); c.renderAll();
  const B = l => S.profile.buttons.find(x => x.label === l).id;
  E.placeButton(B("탐구 지도안"), 19, 0.62, 0.08, null);
  const o = E.placeButton(B("탐구 활동지"), 19, 0.6, 0.55, null); o.asset = { path: "docs/30_WS_탐구 활동지.hwp", cmsCode: "464200" };
  E.placeButton(B("개념 영상"), 20, 0.7, 0.7, null).asset = { cmsCode: "464300" };
  S.selId = o.id; c.renderAll();
});
await p.waitForTimeout(200);
await p.screenshot({ path: D + "/d-1366.png" });
ok("도구 줄 뜸", await p.isVisible("#ctx"));
ok("검증 숫자 뱃지", (await p.textContent("#rail-bd")).trim() !== "" && !(await p.$eval("#rail-bd", e => e.hidden)), await p.textContent("#rail-bd"));

// 확대: 버튼이 화면에서 같은 비율 자리에 있는지 (자리 = 지면 대비 비율)
const rel = () => p.evaluate(() => { const el = document.querySelector("#spread .obj.sel"), pg = el.closest(".page"), a = el.getBoundingClientRect(), r = pg.getBoundingClientRect(); return { x: (a.left - r.left) / r.width, y: (a.top - r.top) / r.height, h: r.height }; });
const r1 = await rel();
await p.click("#zoom-in"); await p.click("#zoom-in");
const r2 = await rel();
ok("확대하면 지면이 커짐", r2.h > r1.h * 1.5, `${Math.round(r1.h)} → ${Math.round(r2.h)}px · ${await p.textContent("#zoom-val")}`);
ok("확대해도 버튼 자리 비율 같음", Math.abs(r1.x - r2.x) < 0.003 && Math.abs(r1.y - r2.y) < 0.003, JSON.stringify([r1, r2]));
const sc = await p.evaluate(() => { const s = document.querySelector("#stage"); return { w: s.scrollWidth > s.clientWidth, h: s.scrollHeight > s.clientHeight }; });
ok("확대하면 스크롤 생김", sc.w && sc.h);
// 확대 상태에서 끌어 놓기 좌표
const drop = await p.evaluate(() => {
  const st = document.querySelector("#stage"); st.scrollLeft = 200; st.scrollTop = 150;
  const pg = document.querySelector('#spread .page[data-side="L"]'), r = pg.getBoundingClientRect();
  const cx = r.left + r.width * 0.3, cy = Math.max(r.top, st.getBoundingClientRect().top) + 60;
  const dt = new DataTransfer(); dt.setData("text/ebook-button", window.__ebook.S.profile.buttons[0].id);
  pg.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: dt }));
  const objs = window.__ebook.S.pages[+pg.dataset.page].objects, o = objs[objs.length - 1];
  const el = document.querySelector(`#spread .obj[data-id="${o.id}"]`);   // 버튼은 마우스 자리에 가운데를 맞춰 놓인다
  return { want: { x: (cx - r.left) / r.width, y: (cy - r.top) / r.height }, got: { x: o.at.x + el.offsetWidth / pg.clientWidth / 2, y: o.at.y + el.offsetHeight / pg.clientHeight / 2 } };
});
ok("확대 중 놓은 자리 = 마우스 자리 (버튼 가운데)", Math.abs(drop.want.x - drop.got.x) < 0.01 && Math.abs(drop.want.y - drop.got.y) < 0.01, JSON.stringify(drop));
await p.screenshot({ path: D + "/d-zoom.png" });
// Ctrl+휠, Ctrl+0
await p.mouse.move(700, 400); await p.keyboard.down("Control"); await p.mouse.wheel(0, 300); await p.keyboard.up("Control");
const zw = await p.textContent("#zoom-val");
await p.keyboard.press("Control+0");
ok("Ctrl+휠 축소 · Ctrl+0 맞춤", zw !== "156%" && (await p.textContent("#zoom-val")) === "100%", zw);
// Space+끌기: 버튼 위에서 시작해도 옮겨지지 않고 화면만 움직인다
await p.click("#zoom-in"); await p.click("#zoom-in"); await p.click("#zoom-in");
const before = await p.evaluate(() => ({ at: JSON.stringify(window.__ebook.S.pages[19].objects[1].at), l: document.querySelector("#stage").scrollLeft }));
const bb = await p.$eval("#stage", e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
await p.evaluate(() => { const s = document.querySelector("#stage"); s.scrollLeft = 150; s.scrollTop = 100; });
const before2 = await p.evaluate(() => document.querySelector("#stage").scrollLeft); before.l = before2;
await p.keyboard.down("Space"); await p.mouse.move(bb.x, bb.y); await p.mouse.down(); await p.mouse.move(bb.x + 120, bb.y + 40, { steps: 5 }); await p.mouse.up(); await p.keyboard.up("Space");
const after = await p.evaluate(() => ({ at: JSON.stringify(window.__ebook.S.pages[19].objects[1].at), l: document.querySelector("#stage").scrollLeft }));
ok("Space+끌기 = 화면 이동, 버튼은 그대로", before.at === after.at && after.l !== before.l, JSON.stringify([before, after]));
await p.click("#zoom-fit");
/* 2026-12-13 — 「화면에 맞춤」(100%)은 스크롤 막대 없이 한 화면에 들어가야 한다 (둘레 여백 24→32px 를 계산이 못 따라가 16px 넘쳤었다) */
for (const vp of [{ width: 1366, height: 768 }, { width: 1917, height: 1029 }]) {
  await p.setViewportSize(vp); await p.click("#zoom-fit"); await p.waitForTimeout(150);
  const f = await p.evaluate(() => { const s = document.querySelector("#stage"); return { w: s.scrollWidth - s.clientWidth, h: s.scrollHeight - s.clientHeight, z: document.querySelector("#zoom-val").textContent }; });
  ok(`화면에 맞춤 = 100%, 스크롤 없음 (${vp.width}×${vp.height})`, f.w <= 0 && f.h <= 0 && f.z === "100%", JSON.stringify(f));
}
await p.setViewportSize({ width: 1366, height: 768 }); await p.click("#zoom-fit");

// 도구 줄: 크기 바꾸기·삭제
await p.evaluate(() => { const S = window.__ebook.S; S.selId = S.pages[19].objects[1].id; window.__ebookCore.renderAll(); });
const h0 = await p.evaluate(() => window.__ebook.effSize(window.__ebook.S.pages[19].objects[1]).h);
await p.click("#ctx button[data-h]:not(.on)");
const h1 = await p.evaluate(() => window.__ebook.effSize(window.__ebook.S.pages[19].objects[1]).h);
ok("도구 줄 크기 바꾸기", h0 !== h1, `${h0} → ${h1}`);
const n0 = await p.evaluate(() => window.__ebook.S.pages[19].objects.length);
await p.click('#ctx button[data-a="del"]');
ok("도구 줄 삭제", (await p.evaluate(() => window.__ebook.S.pages[19].objects.length)) === n0 - 1 && !(await p.$("#ctx")));
await p.keyboard.press("Control+z");

// 팔레트: 찾기·미리보기
await p.fill("#pal-search", "영상");
const names = await p.$$eval("#palette-list .pal-item .nm", a => a.map(x => x.textContent));
ok("버튼 찾기", names.length > 0 && names.every(n => n.includes("영상")), names.join(","));
await p.hover("#palette-list .pal-item >> nth=0");
ok("마우스 올리면 놓을 모양 미리보기", await p.isVisible("#pal-pv .obj"), await p.textContent("#pal-pv .m"));
await p.screenshot({ path: D + "/d-hover.png" });
await p.fill("#pal-search", ""); await p.dispatchEvent("#pal-search", "input");
ok("목록 다시 그리면 미리보기 닫힘", !(await p.isVisible("#pal-pv")));
await p.mouse.move(700, 300);

// 쪽 목록
await p.click('#rail .ri[data-pane="pages"]');
const sp = await p.$$eval("#spread-list .sp", a => a.map(x => x.innerText.replace(/\s+/g, " ")));
ok("쪽 목록 펼침 수", sp.length === 21, sp.length + "개 · " + sp[9]);
ok("남은 일 표시", sp.some(t => /남은 일/.test(t)));
await p.click("#spread-list .sp >> nth=3");
ok("쪽 목록 누르면 이동", /17–18쪽/.test(await p.textContent("#spread-label")), await p.textContent("#spread-label"));
await p.screenshot({ path: D + "/d-pages.png" });
await p.click('#rail .ri[data-pane="check"]');
await p.screenshot({ path: D + "/d-check.png" });
await p.click('#rail .ri[data-pane="btns"]');

// 넓은 화면
await p.setViewportSize({ width: 1920, height: 1080 });
await p.evaluate(() => { const S = window.__ebook.S; window.__ebookCore.goToPage(19); S.selId = S.pages[19].objects[0].id; window.__ebookCore.renderAll(); });
await p.screenshot({ path: D + "/d-1920.png" });
const of = await p.evaluate(() => ["#topbar", "#spread-nav", "#stage-foot"].map(s => { const e = document.querySelector(s); return s + (e.scrollWidth > e.clientWidth + 1 ? " 넘침" : " ok"); }).join(" "));
ok("1920 넘침 없음", !/넘침/.test(of), of);
await p.setViewportSize({ width: 1366, height: 768 });
const of2 = await p.evaluate(() => ["#topbar .tools", "#spread-nav", "#stage-foot"].map(s => { const e = document.querySelector(s); return s + (e.scrollWidth > e.clientWidth + 1 ? " 넘침" : " ok"); }).join(" "));
ok("1366 넘침 없음", !/넘침/.test(of2), of2);
// 마법사 화면
await p.evaluate(() => window.EbookWizard.open());
await p.waitForTimeout(200);
await p.screenshot({ path: D + "/d-wizard.png" });
ok("콘솔 오류 없음", errs.length === 0, errs.join(" | "));
report(out);
await b.close();
