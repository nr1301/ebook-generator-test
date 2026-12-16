// 2026-12-07 AI 자동 배치 — 가짜 전송(mock)으로 흐름 확인. 실제 API 는 부르지 않는다(비용 0)
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, OUT, EXE, page as pageUrl, report, SCIENCE2, SRC_PAGE } from "./_env.mjs";
const out = []; const ok = (n, c, x) => out.push(`${c ? "통과" : "실패"} · ${n}${x ? " — " + x : ""}`);
const b = await chromium.launch({ executablePath: EXE });

async function open(block, keepGuess) {
  const ctx = await b.newContext({ acceptDownloads: true });
  await ctx.addInitScript({ path: SCIENCE2 });   // 과학2 를 기본 교과로 (시험 전용)
  if (block) await ctx.route(/ai-place\.js$/, r => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on("pageerror", e => errs.push(e.message));
  p.on("console", m => m.type() === "error" && !/ai-place\.js|ERR_FAILED/.test(m.text()) && errs.push(m.text()));
  await p.goto(pageUrl(block ? SRC_PAGE : "index.html"));
  await p.evaluate(keepGuess => {
    document.querySelectorAll(".wiz-back, .start-back").forEach(x => x.remove());
    const c = window.__ebookCore;
    c.newProject({ title: "AI 시험", pageCount: 40, offset: 11, bookId: "science2-2026", profile: JSON.parse(JSON.stringify(window.DEFAULT_PROFILE)) });
    if (!keepGuess) window.EbookDraftGuess = undefined;   // 쪽 찾기를 건너뛰어 「쪽번호 없음」으로 남게 한다
    c.S.pageText[25] = [{ t: "탐구", b: [0, 0, 0, 0] }, { t: "밀도", b: [0, 0, 0, 0] }, { t: "측정하기", b: [0, 0, 0, 0] }];
    c.renderAll();
  }, keepGuess);
  return { p, errs, ctx };
}
const FILES = `["밀도 측정 활동지.hwp", "알 수 없는 파일.txt", "12_TG_학습 지도안.hwp"].map(n => new File(["x"], n))`;

// ---------------------------------------------------------------- 1. 꺼져 있을 때
const { p, errs } = await open(false);
await p.evaluate(`window.__ebook.draftFromFolder(${FILES})`);
await p.waitForSelector(".draft-result");
ok("결과 창에 「AI 로 붙이기」 (남은 2개)", /AI 로 붙이기 \(2개\)/.test(await p.textContent("#ai-go")));
ok("꺼져 있다는 안내", /꺼져 있습니다/.test(await p.textContent(".ai-note")));
await p.screenshot({ path: OUT + "/ai1-result.png" });
await p.click("#ai-go");
ok("꺼진 채 누르면 설정 창", await p.isVisible(".ai-set"));
await p.screenshot({ path: OUT + "/ai2-settings.png" });
// 설정: 켜고 가짜 키 저장
await p.check("#ai-on"); await p.fill("#ai-key", "sk-ant-test-FAKE-0000000000");
await p.click(".ai-set [data-ok]");
const st = await p.evaluate(() => ({ on: localStorage.getItem("ebook-ai:enabled"), key: !!localStorage.getItem("ebook-ai:key"), status: document.querySelector("#status").textContent }));
ok("설정 저장 (브라우저 저장소)", st.on === "1" && st.key && /켰습니다/.test(st.status), JSON.stringify({ on: st.on, key: st.key }));
// 다시 열면 키는 앞 7자만
await p.evaluate(() => window.EbookAI.openSettings());
const ph = await p.getAttribute("#ai-key", "placeholder");
ok("다시 열면 키 앞 7자만 보임", /저장됨 \(sk-ant-…\)/.test(ph) && !/FAKE/.test(ph) && (await p.inputValue("#ai-key")) === "", ph);
await p.click(".ai-set [data-x]");
const proj0 = await p.evaluate(() => JSON.stringify(window.__ebook.serialize()));
ok("API 키가 프로젝트 저장본에 없음", !/sk-ant/.test(proj0));

// ---------------------------------------------------------------- 2. 가짜 전송으로 실행
await p.evaluate(() => {
  window.__bodies = [];
  window.EbookAI.setTransport(async (body, key) => {
    window.__bodies.push({ body, keyOk: key === "sk-ant-test-FAKE-0000000000" });
    const file = body.messages[0].content[1].text;
    const a = /밀도 측정/.test(file)
      ? { found: true, page: 36, buttonId: "inquiry-sheet", confidence: "high", reason: "파일 이름의 '밀도 측정'이 36쪽 탐구 제목과 같다" }
      : { found: false, page: 12, buttonId: "worksheet", confidence: "low", reason: "이름과 글자에 쪽 단서가 없다" };
    return { status: 200, json: { model: body.model, stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(a) }],
      usage: { input_tokens: 300, output_tokens: 120, cache_creation_input_tokens: window.__bodies.length === 1 ? 4000 : 0, cache_read_input_tokens: window.__bodies.length === 1 ? 0 : 4000 } } };
  });
  document.querySelectorAll(".modal-back").forEach(x => x.remove());
});
await p.evaluate(`window.__ebook.draftFromFolder(${FILES})`);
await p.waitForSelector(".draft-result");
await p.click("#ai-go");
await p.waitForSelector(".draft-result");
const r = await p.evaluate(() => {
  const S = window.__ebook.S, pg = S.pages[25];
  const o = pg.objects.find(x => x.asset && /밀도 측정/.test(x.asset.path));
  const B = window.__bodies;
  return {
    n: B.length, keyOk: B.every(x => x.keyOk),
    model: B[0].body.model, cache: !!B[0].body.messages[0].content[0].cache_control,
    sameCtx: B.length === 2 && B[0].body.messages[0].content[0].text === B[1].body.messages[0].content[0].text,
    ctxHasPage: /\[36쪽\] 탐구 밀도 측정하기/.test(B[0].body.messages[0].content[0].text),
    noKeyInBody: !/sk-ant/.test(JSON.stringify(B.map(x => x.body))),
    schema: JSON.stringify(B[0].body.output_config.format.schema.properties.buttonId.enum.slice(0, 3)),
    effort: B[0].body.output_config.effort,
    o: o && { label: o.label, path: o.asset.path, bid: o.buttonId },
    mark: o && pg.authoring && pg.authoring.ai && pg.authoring.ai[o.id],
    oid: o && o.id,
    dom: o && !!document.querySelector(`.obj.ai[data-id="${o && o.id}"] .aitag`),
    modal: document.querySelector(".draft-result").textContent,
    last: window.__ebookAiLast, status: document.querySelector("#status").textContent
  };
});
ok("파일마다 한 번씩 요청 (2개)", r.n === 2 && r.keyOk, `${r.n}`);
ok("요청 형식: 모델·캐시·effort·버튼 목록 enum", r.model === "claude-opus-5-5" && r.cache && r.effort === "medium" && /lesson-plan/.test(r.schema), r.schema);
ok("책 정보는 두 요청이 같다 (캐시 적중 조건)", r.sameCtx);
ok("지면 글자가 쪽번호와 함께 들어감", r.ctxHasPage);
ok("요청 본문에 API 키 없음", r.noKeyInBody);
ok("AI 결과대로 36쪽에 탐구 활동지로 붙음", r.o && r.o.bid === "inquiry-sheet" && /36_WS_밀도 측정 활동지\.hwp$/.test(r.o.path) && r.o.label === "밀도 측정 활동지", JSON.stringify(r.o));
ok("AI 표시(이유·확신·원래 파일) 저장", r.mark && r.mark.confidence === "high" && /밀도 측정/.test(r.mark.reason) && r.mark.file === "밀도 측정 활동지.hwp", JSON.stringify(r.mark));
ok("지면에 점선+AI 표시", r.dom);
ok("결과 창: AI 문구 + 못 찾은 파일 이유", /AI 가 쪽과 버튼 종류를 골랐습니다/.test(r.modal) && /AI 도 쪽을 찾지 못했습니다/.test(r.modal), r.modal.slice(0, 160));
ok("비용 집계·상태줄", r.last && r.last.cost > 0 && /AI 자동 배치: 1개 붙임 · 1개 남김 · 비용 약/.test(r.status), r.status);
await p.screenshot({ path: OUT + "/ai3-placed-result.png" });
await p.evaluate(() => document.querySelectorAll(".modal-back").forEach(x => x.remove()));

// ---------------------------------------------------------------- 3. 확인 전에는 내보내기 막힘
const v = await p.evaluate(() => { window.__ebook.showPane("check"); return { txt: document.querySelector("#validate").textContent, all: !!document.querySelector("#ai-adopt-all") }; });
ok("검증 탭: 미확인 AI 제안 오류 + 「모두 채택」", /AI 가 붙인 "밀도 측정 활동지" 을\(를\) 아직 확인하지 않았습니다/.test(v.txt) && v.all, v.txt.slice(0, 120));
const ex1 = await p.evaluate(() => window.__ebookCore.exportSchemaFiles());
ok("미확인이면 배포용 내보내기 막힘", ex1 === false && /아직 확인하지 않아 내보내지 않았습니다/.test(await p.locator(".toast").last().textContent()));
// 저장본 → 검증기 --build 도 차단
fs.writeFileSync(OUT + "/ai-pending.ebproj.json", await p.evaluate(() => JSON.stringify(window.__ebook.serialize(), null, 2)));
const vb = spawnSync(process.execPath, ["validate-project.mjs", path.join(OUT, "ai-pending.ebproj.json"), "--build"], { cwd: path.join(ROOT, "authoring"), encoding: "utf8" });
/* validate-project.mjs 는 ajv 가 필요하다 — 이 저장소엔 깔려 있지 않으면 건너뛴다(실패로 세지 않음) */
if (/Cannot find package 'ajv/.test(vb.stderr)) out.push("건너뜀 · 검증기 --build — ajv 가 없어 못 돌림 (authoring 에서 npm i ajv ajv-formats 후 다시)");
else ok("검증기 --build 도 미확인 AI 제안을 막음", vb.status !== 0 && /AI 제안 미확인/.test(vb.stdout), (vb.stdout + vb.stderr).split("\n").filter(l => /AI|Error|오류/.test(l)).join(" / ").slice(0, 200));

// ---------------------------------------------------------------- 4. 채택
await p.evaluate(oid => { const S = window.__ebook.S; window.__ebookCore.goToPage(25); S.selId = oid; window.__ebookCore.renderAll(); }, r.oid);
ok("속성 맨 위 「AI 제안」 카드", /AI 제안/.test(await p.textContent(".ai-card")) && /36쪽 탐구 제목/.test(await p.textContent(".ai-card")));
ok("도구막대 「✓ 채택」", await p.isVisible("#ctx button.ai"));
await p.screenshot({ path: OUT + "/ai4-inspector.png" });
await p.click("#ai-adopt");
const a1 = await p.evaluate(oid => ({ left: window.__ebookCore.aiPending().length, dom: !!document.querySelector(`.obj.ai[data-id="${oid}"]`), card: !!document.querySelector(".ai-card") }), r.oid);
ok("채택하면 표시가 사라짐", a1.left === 0 && !a1.dom && !a1.card, JSON.stringify(a1));
await p.evaluate(() => window.__ebook.undo());
ok("실행취소로 표시가 돌아옴", (await p.evaluate(() => window.__ebookCore.aiPending().length)) === 1);
await p.evaluate(() => window.__ebook.showPane("check"));
await p.click("#ai-adopt-all");
ok("「모두 채택」", (await p.evaluate(() => window.__ebookCore.aiPending().length)) === 0);
const dl = p.waitForEvent("download", { timeout: 5000 }).catch(() => null);
const ex2 = await p.evaluate(() => window.__ebookCore.exportSchemaFiles());
ok("채택 뒤에는 내보내기 진행", ex2 !== false && !!(await dl));
// 삭제하면 표시도 정리
await p.evaluate(() => { window.__ebook.undo(); });
const d1 = await p.evaluate(oid => { const S = window.__ebook.S; S.selId = oid; window.__ebookCore.renderAll(); document.querySelector("#f-del").click(); return { left: window.__ebookCore.aiPending().length, raw: JSON.stringify(S.pages[25].authoring.ai || null) }; }, r.oid);
ok("버튼을 지우면 AI 표시도 지워짐", d1.left === 0 && d1.raw === "null", JSON.stringify(d1));

// ---------------------------------------------------------------- 5. 오류: 키가 틀림
await p.evaluate(() => {
  window.EbookAI.setTransport(async () => ({ status: 401, json: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } }));
  document.querySelectorAll(".modal-back").forEach(x => x.remove());
});
const before = await p.evaluate(() => window.__ebook.S.pages[25].objects.length);
await p.evaluate(() => window.EbookAI.run([new File(["x"], "밀도 측정 활동지 2.hwp")]));
const e401 = await p.evaluate(() => ({ toast: document.querySelector(".toast:last-of-type") ? [...document.querySelectorAll(".toast")].pop().textContent : "", n: window.__ebook.S.pages[25].objects.length }));
ok("401 → 원인·해결 문구, 붙이지 않음", /API 키가 맞지 않습니다 — 「더보기 → AI 설정」/.test(e401.toast) && e401.n === before, e401.toast);
ok("콘솔 오류 없음", errs.length === 0, errs.join(" | "));

// ---------------------------------------------------------------- 5b. 쪽 찾기 표의 「AI로 정하기」 (2026-12-13)
const g = await open(false, true);
await g.p.evaluate(() => {
  localStorage.setItem("ebook-ai:enabled", "1"); localStorage.setItem("ebook-ai:key", "sk-ant-test-FAKE-0000000000");
  window.__gsBodies = [];
  window.EbookAI.setTransport(async body => {
    window.__gsBodies.push(body);
    const file = body.messages[0].content[1].text;
    const a = /밀도 측정/.test(file) ? { found: true, page: 36, buttonId: "inquiry-sheet", confidence: "high", reason: "파일 이름의 '밀도 측정'이 36쪽 탐구 제목과 같다" }
      : /정리 노트/.test(file) ? { found: true, page: 20, buttonId: "summary", confidence: "medium", reason: "정리 자료로 보인다" }
      : { found: false, page: 12, buttonId: "worksheet", confidence: "low", reason: "단서가 없다" };
    return { status: 200, json: { model: body.model, stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(a) }], usage: { input_tokens: 300, output_tokens: 80 } } };
  });
});
const GS = `["밀도 측정 활동지.txt", "정리 노트.txt", "알 수 없는 파일.txt"].map((n, i) => new File(["가나다" + " ".repeat(i)], n))`;   // 내용이 같으면 사본으로 보고 하나만 붙이므로(2026-12-15) 공백으로 바이트만 다르게
g.p.evaluate(`window.__ebook.draftFromFolder(${GS})`);
await g.p.waitForSelector(".modal.gs", { timeout: 60000 });
const gb = await g.p.textContent(".modal.gs [data-ai]");
ok("쪽 찾기 표에 「AI로 정하기 (3개)」 — 근거가 약한(대조 0.00) 줄 포함", /AI로 정하기 \(3개\)/.test(gb) && await g.p.isVisible(".modal.gs [data-ai]"), gb);
await g.p.screenshot({ path: OUT + "/ai5-guess-before.png" });
await g.p.click(".modal.gs [data-ai]");
await g.p.waitForFunction(() => !/고르는 중/.test(document.querySelector(".modal.gs [data-ai]").textContent) && !document.querySelector(".ai-prog"));
const gt = await g.p.evaluate(() => ({
  n: window.__gsBodies.length,
  sum: document.querySelector(".gs-sum").textContent,
  rows: [...document.querySelectorAll(".modal.gs tbody tr")].map(tr => ({ f: tr.querySelector(".f") && tr.querySelector(".f").textContent, page: tr.querySelector('[data-k="page"]') && tr.querySelector('[data-k="page"]').value, kind: tr.querySelector('[data-k="kind"]') && tr.querySelector('[data-k="kind"]').selectedOptions[0].textContent, why: tr.querySelector(".why") && tr.querySelector(".why").textContent })),
  btnHidden: document.querySelector(".modal.gs [data-ai]").hidden,
  placedYet: window.__ebook.S.pages[25].objects.length
}));
const rowOf = n => gt.rows.find(x => x.f && x.f.includes(n)) || {};
ok("AI 에 3개 보냄, 아직 지면엔 안 붙임", gt.n === 3 && gt.placedYet === 0, `${gt.n}/${gt.placedYet}`);
ok("표에 AI 가 고른 쪽·버튼·이유가 채워짐", rowOf("밀도 측정").page === "36" && /탐구 활동지 \(AI\)/.test(rowOf("밀도 측정").kind) && /AI · 봐 주세요/.test(rowOf("밀도 측정").f) && /36쪽 탐구 제목/.test(rowOf("밀도 측정").why), JSON.stringify(rowOf("밀도 측정")));
ok("AI 도 못 고른 파일은 규칙 추정을 남기고 이유를 덧붙임", /AI 도 쪽을 찾지 못했습니다/.test(rowOf("알 수 없는").why) && !/AI/.test(rowOf("알 수 없는").kind), JSON.stringify(rowOf("알 수 없는")));
ok("다 보낸 뒤엔 버튼이 숨음 (같은 파일을 두 번 보내지 않음)", gt.btnHidden);
await g.p.screenshot({ path: OUT + "/ai6-guess-filled.png" });
// 「정리 노트」는 사람이 쪽을 고친다 → AI 표시 없이 붙어야 한다
await g.p.evaluate(() => { const sel = [...document.querySelectorAll('.modal.gs [data-k="page"]')].find(s => /정리 노트/.test(s.getAttribute("aria-label"))); sel.value = "21"; sel.dispatchEvent(new Event("change", { bubbles: true })); });
await g.p.click(".modal.gs [data-ok]");
await g.p.waitForSelector(".draft-result");
const gp = await g.p.evaluate(() => {
  const S = window.__ebook.S, find = re => { for (const [k, pg] of Object.entries(S.pages)) { const o = pg.objects.find(x => x.asset && re.test(x.asset.path)); if (o) return { k: +k, o, mark: !!(pg.authoring && pg.authoring.ai && pg.authoring.ai[o.id]) }; } return null; };
  const a = find(/밀도 측정/), b = find(/정리 노트/);
  return { a: a && { k: a.k, path: a.o.asset.path, bid: a.o.buttonId, src: a.o.asset.sourceName, mark: a.mark }, b: b && { k: b.k, path: b.o.asset.path, bid: b.o.buttonId, mark: b.mark }, pending: window.__ebookCore.aiPending().length };
});
ok("손대지 않은 AI 줄: 36쪽 탐구 활동지 + AI 표시(채택 대기)", gp.a && gp.a.k === 25 && gp.a.bid === "inquiry-sheet" && /36_WS_밀도 측정 활동지\.txt$/.test(gp.a.path) && gp.a.src === "밀도 측정 활동지.txt" && gp.a.mark, JSON.stringify(gp.a));
ok("사람이 고친 AI 줄: 고친 쪽(21)·AI 버튼, AI 표시 없음", gp.b && gp.b.k === 10 && gp.b.bid === "summary" && /21_AN_정리 노트\.txt$/.test(gp.b.path) && !gp.b.mark && gp.pending === 1, JSON.stringify(gp.b));
await g.p.screenshot({ path: OUT + "/ai7-guess-result.png" });
ok("「AI로 정하기」: 콘솔 오류 없음", g.errs.length === 0, g.errs.join(" | "));

// ---------------------------------------------------------------- 6. ai-place.js 를 빼도 그대로 돈다
const q = await open(true);
await q.p.evaluate(`window.__ebook.draftFromFolder(${FILES})`);
await q.p.waitForSelector(".draft-result");
const nb = await q.p.evaluate(() => ({ ai: !!window.EbookAI, go: !!document.querySelector("#ai-go"), menu: !!document.querySelector("#btn-ai-set"), placed: window.__ebook.S.pages[1].objects.length }));
ok("ai-place.js 없이: 초안 만들기 정상, AI 버튼·메뉴 없음", !nb.ai && !nb.go && !nb.menu && nb.placed === 1, JSON.stringify(nb));
ok("ai-place.js 없이: 콘솔 오류 없음", q.errs.length === 0, q.errs.join(" | "));

report(out);
await b.close();
