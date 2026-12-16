// 2026-12-06 CMS 코드 먼저 넣기(공통 버튼·초안) + 6번 자동 저장 확인
import { chromium } from "playwright-core";
import fs from "node:fs";
import { OUT, EXE, page as pageUrl, report, SCIENCE2 } from "./_env.mjs";
const DIR = OUT;
const out = []; const ok = (n, c, x) => out.push(`${c ? "통과" : "실패"} · ${n}${x ? " — " + x : ""}`);
const b = await chromium.launch({ executablePath: EXE });
const c0 = await b.newContext(); await c0.addInitScript({ path: SCIENCE2 });   // 과학2 를 기본 교과로 (시험 전용)
const p = await c0.newPage(); const errs = [];
p.on("pageerror", e => errs.push(e.message)); p.on("console", m => m.type() === "error" && errs.push(m.text()));
await p.goto(pageUrl("index.html"));

// ---- 준비: 40쪽(12–51) 프로젝트, 16쪽에 「탐구 활동지」 버튼 + CMS 코드만
const r = await p.evaluate(async () => {
  document.querySelectorAll(".wiz-back, .start-back").forEach(x => x.remove());
  const c = window.__ebookCore, E = window.__ebook, S = E.S;
  c.newProject({ title: "CMS 시험", pageCount: 40, offset: 11, bookId: "science2-2026", profile: JSON.parse(JSON.stringify(window.DEFAULT_PROFILE)) });
  c.goToPage(5); c.renderAll();
  const bid = S.profile.buttons.find(x => x.label === "탐구 활동지").id;
  const o = E.placeButton(bid, 5, 0.5, 0.3, null);
  o.asset = { cmsCode: "464200" };                         // 속성 칸에서 CMS 코드만 넣은 상태
  // 공통 버튼 하나 만들기: 수업 PPT 를 놓고 「모든 쪽에 같은 자리로」
  const ppt = S.profile.buttons.find(x => x.label === "수업 PPT").id;
  const g = E.placePutton ? null : E.placeButton(ppt, 5, 0.5, 0.6, null);
  E.promoteToGlobal(g);
  c.renderAll();
  return { oid: o.id, gid: S.profile.globalButtons[S.profile.globalButtons.length - 1].id };
});
// 공통 버튼 17쪽(지면 6)에 CMS 코드만
await p.evaluate(gid => { const S = window.__ebook.S; S.selId = null; S.selG = { gid, page: 6 }; window.__ebookCore.renderAll(); }, r.gid);
await p.fill("#g-cms", "464100"); await p.dispatchEvent("#g-cms", "change");
const gl = await p.evaluate(gid => window.__ebook.S.pages[6].globals[gid], r.gid);
ok("공통 버튼 쪽별 CMS 먼저 넣기", gl && gl.asset && gl.asset.cmsCode === "464100" && !gl.asset.path, JSON.stringify(gl));
const vtxt = await p.textContent("#validate");
ok("공통 버튼 검증 문구", /공통 버튼 「수업 PPT」 파일이 없는 쪽/.test(vtxt), vtxt.slice(0, 120));
await p.screenshot({ path: DIR + "/s6-global-cms.png" });

// ---- 초안 만들기: CMS 코드만 있는 버튼에 파일이 붙고 코드는 유지
const d = await p.evaluate(async ({ oid, gid }) => {
  const E = window.__ebook, S = E.S;
  await E.draftFromFolder(["16_WS_탐구 활동지.hwp", "17_PT_밀도 수업.pptx"].map(n => new File(["x"], n)));
  document.querySelectorAll(".modal-back").forEach(x => x.remove());
  const o = S.pages[5].objects.find(x => x.id === oid);
  return { o: o.asset, g: S.pages[6].globals[gid].asset, n: S.pages[5].objects.length };
}, r);
ok("초안: CMS만 있던 버튼에 파일 연결·코드 유지", d.o.path && /16_WS_탐구 활동지/.test(d.o.path) && d.o.cmsCode === "464200", JSON.stringify(d.o));
ok("초안: 공통 버튼 쪽 연결도 코드 유지", d.g.path && /17_PT_밀도 수업/.test(d.g.path) && d.g.cmsCode === "464100", JSON.stringify(d.g));

// ---- 저장본: CMS만 있는 자료 하나 남겨 검증기(작업 중 통과 / --build 차단)
const proj = await p.evaluate(() => {
  const E = window.__ebook, S = E.S;
  const bid = S.profile.buttons.find(x => x.label === "학습 활동지").id;
  const o = E.placeButton(bid, 7, 0.5, 0.5, null); o.asset = { cmsCode: "464300" };
  return E.serialize();
});
fs.writeFileSync(DIR + "/cms.ebproj.json", JSON.stringify(proj, null, 2));

// ---- 6번 자동 저장
const t0 = await p.evaluate(() => {
  const S = window.__ebook.S; S.dirty = true; S.unsaved = true;
  const ev = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(ev);
  return { prevented: ev.defaultPrevented };
});
ok("③ 파일에 저장 안 한 채 닫으면 묻기", t0.prevented);
await p.waitForTimeout(15500);
ok("저장 전 자동 저장 = 브라우저 안 임시", /임시 저장됨 \(이 브라우저 안/.test(await p.textContent("#status")), await p.textContent("#status"));
const s1 = await p.evaluate(async () => {
  window.__w = 0; window.__last = "";
  window.showSaveFilePicker = async () => ({ name: "science2-2026.ebproj.json", createWritable: async () => ({ write: async t => { window.__w++; window.__last = t; }, close: async () => {} }) });
  await window.__ebookCore.saveProject();
  const ev = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(ev);
  return { w: window.__w, prevented: ev.defaultPrevented };
});
ok("저장 뒤에는 닫을 때 안 물음", s1.w === 1 && !s1.prevented, JSON.stringify(s1));
await p.evaluate(() => { window.__ebook.undo(); });                // 바꾼다
await p.waitForTimeout(15500);
const s2 = await p.evaluate(() => ({ w: window.__w, st: document.querySelector("#status").textContent, unsaved: window.__ebook.S.unsaved }));
ok("① 저장한 파일에 15초 뒤 자동 저장", s2.w === 2 && /자동 저장됨 — science2-2026\.ebproj\.json/.test(s2.st) && !s2.unsaved, JSON.stringify(s2));
await p.waitForTimeout(15500);
ok("바뀐 게 없으면 쓰지 않음", (await p.evaluate(() => window.__w)) === 2);
// ② 브라우저 저장 실패 (파일 저장 전 상태로 되돌린 뒤)
const s3 = await p.evaluate(() => {
  window.__ebookCore.newProject({ title: "t", pageCount: 2, offset: 0, bookId: "t" });
  Storage.prototype.setItem = () => { throw new Error("QuotaExceededError"); };
  window.__ebook.S.dirty = true;
  return true;
});
await p.waitForTimeout(15500);
const st3 = await p.textContent("#status");
const toast3 = await p.locator(".toast").last().textContent().catch(() => "");
ok("② 임시 저장 실패 경고", /자동 저장 실패/.test(st3) && /저장 공간 부족/.test(toast3), st3 + " / " + toast3);

ok("콘솔 오류 없음", errs.length === 0, errs.join(" | "));
report(out);
await b.close();
