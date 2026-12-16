// 2026-12-06 사용성 개선 확인 — 헤드리스 Chromium
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { OUT, EXE as EXE0, page as pageUrl, report, SCIENCE2 } from "./_env.mjs";
const DIR = OUT;
const EXE = EXE0;
const URL = pageUrl("index.html");
const out = [];
const ok = (name, cond, extra) => { out.push(`${cond ? "통과" : "실패"} · ${name}${extra ? " — " + extra : ""}`); };

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, acceptDownloads: true });
await ctx.addInitScript({ path: SCIENCE2 });   // 과학2 를 기본 교과로 (시험 전용)
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", e => errs.push("pageerror: " + e.message));
page.on("console", m => { if (m.type() === "error") errs.push("console: " + m.text()); });
await page.goto(URL);

// 1) 처음 실행 → 첫 화면(2026-12-13) → 「빈 지면으로 시작」 → 마법사. 빈 지면 40장, 첫 쪽 12
await page.waitForSelector(".start-back");
await page.click(".start [data-act=alt]");
await page.waitForSelector(".wiz");
await page.screenshot({ path: path.join(DIR, "s1-wizard.png") });
await page.click("[data-act=next]");
await page.click("[data-src=manual]");
await page.fill("#wiz-count", "40"); await page.dispatchEvent("#wiz-count", "input");
await page.click("[data-act=next]");
await page.fill("#wiz-first", "12"); await page.press("#wiz-first", "Enter");
await page.click("[data-act=next]");
await page.waitForSelector(".wiz", { state: "detached" });
await page.waitForSelector(".start-back", { state: "detached" });   // 만들면 첫 화면도 닫힌다

const label = await page.textContent("#spread-label");
const note = await page.textContent("#page-size-note");
ok("펼침 표시가 교과서 쪽번호", label.startsWith("12–13쪽 · 펼침 1 / "), label);
ok("제목 줄에 공식 대신 쪽 범위", /12–51쪽 \(40장\)/.test(note), note);
ok("상단 버전 표시 없음", !(await page.$(".brand .ver")));

// 2) 쪽으로 가기
await page.fill("#nav-goto", "30"); await page.press("#nav-goto", "Enter");
const l2 = await page.textContent("#spread-label");
ok("30쪽으로 가기", /30/.test(l2), l2);
await page.fill("#nav-goto", "99"); await page.press("#nav-goto", "Enter");
const t99 = await page.locator(".toast").last().textContent();
ok("없는 쪽 안내", /99쪽은 이 이북에 없습니다. 12–51쪽/.test(t99), t99);

// 3) 버튼 놓기 · 경계 밖 안내 · 속성 패널 파일 고르기
const res = await page.evaluate(() => {
  const E = window.__ebook, S = E.S;
  const [L, R] = window.__ebookCore.spreadPages();
  const idx = L || R;
  const bid = S.profile.buttons[0].id;
  const o = E.placeButton(bid, idx, 0.5, 0.5, null);
  const bad = E.placeButton(bid, idx, 0.999, 0.5, null);
  return { idx, placed: !!o, blocked: bad === null, id: o && o.id };
});
const tEdge = await page.locator(".toast").last().textContent();
ok("가장자리 놓기 차단 + 할 일 안내", res.blocked && /조금 안쪽에 놓으세요/.test(tEdge), tEdge);
await page.evaluate(id => { window.__ebook.S.selId = id; window.__ebookCore.renderAll(); }, res.id);
ok("속성 패널 「버튼 이름」 칸", (await page.textContent("#insp-body")).includes("버튼 이름"));
// CMS 를 파일보다 먼저 넣기 (2026-12-06 — 허용)
const assetOf = () => page.evaluate(id => { for (const p of Object.values(window.__ebook.S.pages)) for (const x of p.objects) if (x.id === id) return x.asset || null; }, res.id);
await page.fill("#f-cms", "https://g.m-teacher.co.kr/pages/api/preview/viewer.mrn?source=CMS&contentSeq=464200"); await page.dispatchEvent("#f-cms", "change");
const a1 = await assetOf();
ok("CMS 먼저 넣기 (주소 붙여넣기)", a1 && a1.cmsCode === "464200" && !a1.path, JSON.stringify(a1));
ok("상태줄에 파일 필요 안내", /오프라인용 파일을 「파일 고르기」로 붙이세요/.test(await page.textContent("#status")));
ok("버튼에 「파일 필요」 표시", (await page.textContent(`#spread .obj[data-id="${res.id}"]`)).includes("파일 필요"));
ok("검증 칸 안내", (await page.textContent("#validate")).includes("오프라인용 파일이 없습니다"));
await page.screenshot({ path: path.join(DIR, "s2b-cms-first.png") });
const tmp = path.join(DIR, "16_WS_탐구 활동지.hwp"); fs.writeFileSync(tmp, "x");
await page.setInputFiles("#f-file", tmp);
const a2 = await assetOf();
ok("파일 고르기로 연결 · CMS 코드 유지", a2 && /16_WS_탐구 활동지\.hwp$/.test(a2.path) && a2.cmsCode === "464200", JSON.stringify(a2));
ok("파일 붙인 뒤 「파일 필요」 사라짐", !(await page.textContent(`#spread .obj[data-id="${res.id}"]`)).includes("파일 필요"));
// 세부 설정의 파일 경로를 비우면 CMS 코드만 남는다
await page.click("#f-adv summary");
await page.fill("#f-path", ""); await page.dispatchEvent("#f-path", "change");
const a3 = await assetOf();
ok("파일 경로 비우면 CMS만 남음", a3 && a3.cmsCode === "464200" && !a3.path, JSON.stringify(a3));
await page.setInputFiles("#f-file", tmp);
await page.fill("#f-cms", ""); await page.dispatchEvent("#f-cms", "change");
const a4 = await assetOf();
ok("CMS 비우면 파일만 남음", a4 && a4.path && !a4.cmsCode, JSON.stringify(a4));
await page.fill("#f-cms", "464200"); await page.dispatchEvent("#f-cms", "change");
await page.screenshot({ path: path.join(DIR, "s2-main-1366.png") });

// 3-2) 쪽 번호 칸으로 이동한 뒤 버튼을 누르고 Delete → 그 버튼이 지워짐 (2026-12-16 시연 점검: 칸에 커서가 남아 Delete 가 안 먹던 것)
{
  const [pi, pp, n0] = await page.evaluate(() => { const S = window.__ebook.S; const k = Object.keys(S.pages).find(k => S.pages[k].objects.length); return [+k, S.pages[k].printedPage, S.pages[k].objects.length]; });
  await page.fill("#nav-goto", String(pp)); await page.press("#nav-goto", "Enter"); await page.waitForTimeout(200);
  await page.locator(`.obj[data-page="${pi}"]`).first().click(); await page.keyboard.press("Delete"); await page.waitForTimeout(200);
  const n1 = await page.evaluate(k => window.__ebook.S.pages[k].objects.length, pi);
  ok("쪽 번호로 이동 → 버튼 누르고 Delete 로 지움", n1 === n0 - 1, `${n0} → ${n1}`);
  await page.keyboard.press("Control+z"); await page.waitForTimeout(200);
}
// 4) 알림 시간 — 긴 문장은 오래, 누르면 닫힘
const dur = await page.evaluate(async () => {
  const core = window.__ebookCore;
  document.querySelectorAll(".toast").forEach(t => t.remove());
  core.toast("가".repeat(80), true);
  await new Promise(r => setTimeout(r, 3000));
  const alive = !!document.querySelector(".toast");
  document.querySelector(".toast").click();
  return { alive, closed: !document.querySelector(".toast") };
});
ok("긴 알림은 3초 뒤에도 남음", dur.alive); ok("알림 누르면 닫힘", dur.closed);

// 5) 열기 오류 — 원인·해결 안내, 지금 작업 유지
const before = await page.evaluate(() => Object.values(window.__ebook.S.pages).reduce((a, p) => a + p.objects.length, 0));
const bad1 = path.join(DIR, "broken.ebproj.json"); fs.writeFileSync(bad1, "{ 깨진");
await page.setInputFiles("#in-open", bad1);
await page.waitForTimeout(200);
const tOpen1 = await page.locator(".toast").last().textContent();
ok("깨진 파일 열기 안내", /파일을 읽지 못했습니다.*지금 작업은 그대로입니다/.test(tOpen1), tOpen1);
const bad2 = path.join(DIR, "book.json"); fs.writeFileSync(bad2, JSON.stringify({ bookId: "x", pages: [] }));
await page.setInputFiles("#in-open", bad2);
await page.waitForTimeout(200);
const tOpen2 = await page.locator(".toast").last().textContent();
ok("book.json 을 열 때 안내", /배포용 파일로 내보내기/.test(tOpen2), tOpen2);
const after = await page.evaluate(() => Object.values(window.__ebook.S.pages).reduce((a, p) => a + p.objects.length, 0));
ok("열기 실패 뒤 작업 그대로", before === after && after > 0, `${before} → ${after}`);
await page.setInputFiles("#in-profile", bad2);
await page.waitForTimeout(200);
const tProf = await page.locator(".toast").last().textContent();
ok("교과 설정 오류 안내", /교과 설정 파일이 아닙니다/.test(tProf), tProf);

// 6) 저장 — 같은 파일에 덮어쓰기 (파일 고르기 창은 가짜로 바꿔 횟수를 센다)
const sv = await page.evaluate(async () => {
  let picks = 0, writes = [];
  window.showSaveFilePicker = async () => { picks++; return { name: "science2-2026.ebproj.json", createWritable: async () => ({ write: async t => writes.push(t.length), close: async () => {} }) }; };
  const a = await window.__ebookCore.saveProject();
  const b = await window.__ebookCore.saveProject();
  return { a, b, picks, writes: writes.length, status: document.querySelector("#status").textContent };
});
ok("두 번 저장 = 고르기 1번·쓰기 2번", sv.a && sv.b && sv.picks === 1 && sv.writes === 2, JSON.stringify(sv));
const cancel = await page.evaluate(async () => {
  window.showSaveFilePicker = async () => { const e = new Error("x"); e.name = "AbortError"; throw e; };
  window.__ebookCore.newProject({ title: "t", pageCount: 2, offset: 0, bookId: "t" });  // 저장 파일 초기화
  const r = await window.__ebookCore.saveProject();
  return { r, status: document.querySelector("#status").textContent };
});
ok("저장 취소", cancel.r === false && /취소/.test(cancel.status), cancel.status);
const dlP = page.waitForEvent("download", { timeout: 3000 }).catch(() => null);
await page.evaluate(async () => { delete window.showSaveFilePicker; window.showSaveFilePicker = undefined; await window.__ebookCore.saveProject(); });
const dl = await dlP;
ok("폴더 저장 못 쓰면 내려받기", !!dl, dl && dl.suggestedFilename());

// 7) 초안 만들기 회귀 — 규칙 이름 파일
await page.reload();
const draft = await page.evaluate(async () => {
  const core = window.__ebookCore;
  core.newProject({ title: "회귀", pageCount: 40, offset: 11, bookId: "t", profile: JSON.parse(JSON.stringify(window.DEFAULT_PROFILE)) });
  core.renderAll();
  const fs = ["16_WS_탐구 활동지.hwp", "17_PT_밀도 수업.pptx", "99_WS_범위 밖.hwp", "Thumbs.db"].map(n => new File(["x"], n));
  await window.__ebook.draftFromFolder(fs);
  const h = document.querySelector(".draft-result h3");
  const n = Object.values(window.__ebook.S.pages).reduce((a, p) => a + p.objects.length, 0);
  return { title: h && h.textContent, n, text: document.querySelector(".draft-result") && document.querySelector(".draft-result").innerText };
});
ok("초안 만들기 동작", draft.n === 2 && /초안을 만들었습니다/.test(draft.title), `${draft.n}개 · ${draft.title}`);
ok("범위 밖 이유 문구", /99쪽은 이 이북에 없습니다/.test(draft.text));
await page.screenshot({ path: path.join(DIR, "s3-draft.png") });

// 8) 넓은 화면·가이드
await page.keyboard.press("Escape");
await page.click(".draft-result [data-ok]").catch(() => {});
await page.setViewportSize({ width: 1920, height: 1080 });
await page.screenshot({ path: path.join(DIR, "s4-main-1920.png") });
const g = await ctx.newPage();
await g.goto(pageUrl("guide.html"));
await g.screenshot({ path: path.join(DIR, "s5-guide.png"), fullPage: true });

/* 자리 잡기: 큰 제목 두 낱말 사이 틈도 글자 자리로 본다 (2026-12-16 정보1 9쪽 「컴퓨팅 시스템」 사이에 버튼이 들어감) */
const gap = await page.evaluate(() => {
  const A = window.EbookAutoPlace; if (!A) return null;
  const words = [{ t: "컴퓨팅", b: [0.538, 0.121, 0.163, 0.077] }, { t: "시스템", b: [0.756, 0.121, 0.163, 0.077] }];
  const r = [0.706, 0.1757, 0.73, 0.193];
  return { word: A._onText(words, r), line: A._onText(A._textBoxes(words, A._lines(words)), r) };
});
ok("자리 잡기: 제목 낱말 사이 틈도 글자로 봄", gap && !gap.word && gap.line, JSON.stringify(gap));
/* 자료 이름 — 파일 이름 속 제목, 이름이 코드뿐이면 없음 (2026-12-16 나리님) */
const tn = await page.evaluate(() => { const f = window.__ebookCore.titleFromName; return [
  f("미래엔_정보_개념정리_Ⅰ-1-01. 컴퓨팅 시스템의 구성.hwp", "개념 정리"), f("프로젝트보고서_02.맛집지도만들기.hwp", "프로젝트 보고서"),
  f("수행평가 활동지_Ⅴ단원_디지털 윤리 토의.hwp", "수행평가 활동지"), f("MINani10100.mp4", "애니메이션"),
  f("[미래엔] 중학교 정보 1-1-1단원.pptx", "수업 PPT"), f("16_WS_탐구 활동지.hwp", "탐구 활동지")]; });
ok("자료 이름: 파일 이름 속 제목, 코드·단원 번호뿐인 이름은 없음", JSON.stringify(tn) === JSON.stringify(["컴퓨팅 시스템의 구성", "맛집지도만들기", "디지털 윤리 토의", null, null, null]), JSON.stringify(tn));

ok("콘솔 오류 없음", errs.length === 0, errs.join(" | "));
report(out);
await browser.close();
