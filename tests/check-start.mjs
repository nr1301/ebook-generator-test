// 2026-12-13 첫 화면 — 실제 흐름으로 끝까지:
//   처음 열기 → 첫 화면(마법사 아님) → PDF·자료 폴더 넣기 → 「e-book 만들기」 → 변환 → 쪽번호 확인 → 초안 → 편집 화면
//   → 「새 프로젝트」로 다시 열면 임시 저장본 카드·경고·닫기 → 최근 파일 카드로 바로 열기
//   교과서가 필요 없게 쪽번호만 찍힌 4쪽 PDF 를 여기서 만든다 (공개본에서도 돈다). 쪽번호는 교과서처럼 바깥쪽 끝(짝수 왼쪽·홀수 오른쪽)
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { ROOT, OUT, EXE, page as pageUrl, report, SCIENCE2 } from "./_env.mjs";
const out = []; const ok = (n, c, x) => out.push(`${c ? "통과" : "실패"} · ${n}${x ? " — " + x : ""}`);

// ---- 준비: 시험용 PDF(12~15쪽, 꼬리말 쪽번호) · 자료 폴더(영문 이름 — 헤드리스는 한글 폴더면 파일이 비어 들어감)
const PDF = path.join(OUT, "start-test.pdf"), MATS = path.join(OUT, "mats-start");
fs.rmSync(MATS, { recursive: true, force: true }); fs.mkdirSync(MATS);
fs.writeFileSync(path.join(MATS, "12_WS_탐구 활동지.hwp"), Buffer.alloc(2000, 65));
fs.writeFileSync(path.join(MATS, "14_PT_밀도 수업.pptx"), Buffer.alloc(3000, 65));

const b = await chromium.launch({ executablePath: EXE });
{
  const pg = await b.newPage();
  const pages = [12, 13, 14, 15].map(n => `<section><h2>시험 지면 ${n}</h2><p>내용</p><footer class="${n % 2 ? "r" : "l"}">${n}</footer></section>`).join("");
  await pg.setContent(`<style>@page{size:210mm 275mm;margin:0}body{margin:0;font-family:sans-serif}
    section{height:275mm;position:relative;page-break-after:always;padding:20mm;box-sizing:border-box}
    footer{position:absolute;bottom:10mm;font-size:11pt}footer.l{left:12mm}footer.r{right:12mm}</style>${pages}`);
  await pg.pdf({ path: PDF, width: "210mm", height: "275mm", printBackground: true });
  await pg.close();
}

const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript({ path: SCIENCE2 });   // 과학2 를 기본 교과로 (시험 전용)
const p = await ctx.newPage(); const errs = [];
p.on("dialog", d => d.accept()); p.on("pageerror", e => errs.push(e.message)); p.on("console", m => m.type() === "error" && errs.push(m.text()));
await p.goto(pageUrl("index.html"));
await p.waitForSelector(".start-back");

// ---- 1. 처음 열기
ok("처음 열면 첫 화면(새 프로젝트 창이 아님)", await p.isVisible(".start") && !(await p.$(".wiz")));
ok("작업이 없으면 닫기 단추 없음", !(await p.$(".st-x")));
ok("설명·3단계·가이드 링크", (await p.$$(".st-steps li")).length === 3 && await p.isVisible(".st-guide"));
ok("교과 카드 2개(과학2·정보)", (await p.$$(".st-profiles .wiz-card")).length === 2);
ok("PDF 없으면 「만들기」 꺼짐", await p.isDisabled("[data-act=go]"));
ok("최근 파일 없음 안내", await p.isVisible(".st-empty"));

// ---- 2. 넣기 — PDF 는 끌어다 놓기로(놓은 파일 나누기 확인), 자료는 폴더 고르기로
await p.evaluate(async b64 => {
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const dt = new DataTransfer(); dt.items.add(new File([bin], "중학 과학2_시험.pdf", { type: "application/pdf" }));
  document.querySelector("[data-p=card]").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
}, fs.readFileSync(PDF).toString("base64"));
await p.waitForSelector("[data-drop=pdf].ok");
ok("PDF 놓기 → PDF 칸에 들어감", (await p.textContent("[data-drop=pdf]")).includes("중학 과학2_시험.pdf"));
ok("제목을 PDF 이름으로 채움", await p.inputValue("#st-title") === "중학 과학2 시험", await p.inputValue("#st-title"));
await p.setInputFiles("[data-in=docs]", MATS);
await p.waitForSelector("[data-drop=docs].ok");
ok("자료 폴더 → 자료 2개", (await p.textContent("[data-drop=docs]")).includes("자료 2개"));
ok("「만들기」 켜짐", !(await p.isDisabled("[data-act=go]")));
await p.screenshot({ path: OUT + "/st1-ready.png" });

// ---- 3. 만들기 — 지면 저장 폴더는 가짜(쓴 내용은 메모리에만)
await p.evaluate(() => {
  const mk = name => ({ kind: "directory", name, kids: new Map(),
    async getDirectoryHandle(n) { if (!this.kids.has(n)) this.kids.set(n, mk(n)); return this.kids.get(n); },
    async getFileHandle(n) {
      const self = this;
      return { async createWritable() {
        const chunks = [];
        const w = new WritableStream({ write(c) { chunks.push(c); }, close() { self.kids.set(n, { kind: "file", blob: new Blob(chunks) }); } });
        w.write = async c => { chunks.push(c); };
        return w;
      } };
    } });
  window.__picked = 0;
  window.showDirectoryPicker = async () => { window.__picked++; return mk("start_test_pages"); };
});
await p.click("[data-act=go]");
await p.waitForSelector("#wiz-first", { timeout: 60000 });
ok("만들기 → 폴더 한 번 묻고 변환 → 쪽번호 확인에서 멈춤", await p.evaluate(() => window.__picked) === 1);
ok("첫 화면은 뒤에 그대로(취소하면 돌아감)", await p.isVisible(".start-back"));
ok("꼬리말에서 첫 쪽번호 12 읽음", await p.inputValue("#wiz-first") === "12", await p.inputValue("#wiz-first"));
await p.screenshot({ path: OUT + "/st2-check.png" });
await p.click(".wiz [data-act=next]");
await p.waitForSelector(".draft-result", { timeout: 30000 });
const st = await p.evaluate(() => {
  const S = window.__ebook.S;
  return { title: S.book.title, n: S.book.pageCount, off: S.book.pageNumbering.offset, bg: Object.keys(S.bgFiles).length,
    objs: Object.values(S.pages).flatMap(pg => pg.objects.map(o => S.book.pageNumbering.offset + pg.index + ":" + o.label)) };
});
ok("만들기 → 첫 화면 닫힘", !(await p.$(".start-back")));
ok("프로젝트: 제목·4쪽·쪽번호 12부터·지면 이미지 4장", st.title === "중학 과학2 시험" && st.n === 4 && st.off === 11 && st.bg === 4, JSON.stringify(st));
ok("자료로 초안까지 이어서: 12쪽 활동지·14쪽 수업 PPT", st.objs.length === 2 && st.objs.some(x => x.startsWith("12:")) && st.objs.some(x => x.startsWith("14:")), st.objs.join(", "));
await p.screenshot({ path: OUT + "/st3-draft.png" });
await p.evaluate(() => document.querySelectorAll(".modal-back").forEach(x => x.remove()));

// ---- 4. 「새 프로젝트」로 다시 열기 — 임시 저장본 카드·경고·닫기
await p.evaluate(() => window.__ebookCore.autosave());
await p.click("#btn-new");
await p.waitForSelector(".st-rc.temp", { timeout: 5000 });
ok("다시 열면: 지금 작업 경고 + 닫기 단추", await p.isVisible(".st-warn") && await p.isVisible(".st-x"));
ok("임시 저장본 카드(제목·버튼 수·저장 안 됨)", (await p.textContent(".st-rc.temp")).includes("중학 과학2 시험") && (await p.textContent(".st-rc.temp")).includes("버튼 2개"));
await p.screenshot({ path: OUT + "/st4-again.png" });
await p.keyboard.press("Escape");
ok("Esc → 닫히고 작업 그대로", !(await p.$(".start-back")) && await p.evaluate(() => window.__ebook.S.book.title) === "중학 과학2 시험");

// ---- 5. 최근 파일 — 진짜 파일 핸들(브라우저 안 저장소 OPFS)로 기억 → 카드 → 누르면 바로 열림
//   OPFS 는 file:// 에서 막혀서 이 부분만 이 PC 안 웹 서버(127.0.0.1)로 연다
{
  const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
  const srv = http.createServer((q, s) => {
    const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(s);
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const h = await ctx.newPage();
  h.on("pageerror", e => errs.push("http: " + e.message));
  await h.goto(`http://127.0.0.1:${srv.address().port}/authoring/index.html`);
  await h.waitForSelector(".start-back");
  const n = await h.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle("science-test.ebproj.json", { create: true });
    window.__ebookCore.newProject({ title: "최근 파일 시험본", pageCount: 4, offset: 11, bookId: "recent-test", profile: JSON.parse(JSON.stringify(window.DEFAULT_PROFILE)) });
    const d = window.__ebook.serialize();
    const w = await fh.createWritable(); await w.write(JSON.stringify(d)); await w.close();
    const meta = { title: "최근 파일 시험본", bookId: "recent-test", profileName: "중학 과학2", pageCount: 4, savedAt: new Date().toISOString() };
    await window.EbookStart.remember(fh, meta);
    await window.EbookStart.remember(fh, meta);                  // 같은 파일을 또 저장
    window.__ebookCore.newProject({ title: "다른 작업", pageCount: 2, offset: 0, bookId: "other", profile: JSON.parse(JSON.stringify(window.DEFAULT_PROFILE)) });
    return (await window.EbookStart._listRecent()).length;
  });
  ok("같은 파일을 두 번 저장해도 최근 목록엔 하나", n === 1, String(n));
  await h.evaluate(() => window.EbookStart.open());
  await h.waitForSelector(".st-rc[data-id]", { timeout: 5000 });
  const card = await h.textContent(".st-rc[data-id]");
  ok("최근 파일 카드(제목·교과·쪽 수·파일 이름)", card.includes("최근 파일 시험본") && card.includes("4쪽") && card.includes("science-test.ebproj.json"), card.replace(/\s+/g, " ").trim());
  await h.screenshot({ path: OUT + "/st5-recent.png" });
  await h.click(".st-rc[data-id]");
  await h.waitForSelector(".start-back", { state: "detached", timeout: 5000 });
  ok("카드 누르면 고르기 창 없이 열림", await h.evaluate(() => window.__ebook.S.book.title) === "최근 파일 시험본");
  // ---- 6. 주소로 이어 열기 (회사 PC 는 파일 읽기가 막혀 이 PC 안 서버 주소로 연다, 2026-12-16)
  const UD = path.join(OUT, "url-open"); fs.mkdirSync(path.join(UD, "docs"), { recursive: true });
  const pj = await h.evaluate(() => { window.__ebookCore.newProject({ title: "주소로 연 시험본", pageCount: 4, offset: 0, bookId: "url-test", profile: JSON.parse(JSON.stringify(window.DEFAULT_PROFILE)) }); return window.__ebook.serialize(); });
  fs.writeFileSync(path.join(UD, "t.ebproj.json"), JSON.stringify(pj));
  fs.writeFileSync(path.join(UD, "docs", "a.txt"), "자료 내용");
  const u = await ctx.newPage(); u.on("pageerror", e => errs.push("url: " + e.message));
  const rel = path.relative(ROOT, UD).split(path.sep).join("/");
  await u.goto(`http://127.0.0.1:${srv.address().port}/authoring/index.html?open=/${rel}/t.ebproj.json&assets=/${rel}/`);
  await u.waitForFunction(() => /열기 완료 — 주소로 연 시험본/.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {});
  ok("주소로 이어 열기: 첫 화면 없이 그 프로젝트가 열림", !(await u.$(".start-back")) && await u.evaluate(() => window.__ebook.S.book.title) === "주소로 연 시험본");
  ok("주소로 이어 열기: 자료 폴더 주소를 기억(자료는 열 때 읽음)", await u.evaluate(() => window.__ebook.S.assetBase) === `http://127.0.0.1:${srv.address().port}/${rel}/`);
  await u.close();
  await h.close(); srv.close();
}

// ---- 7. 「교과 공통(기본)」 — 교과 규칙 없이도 만든다 (2026-12-16 나리님: 첫 화면엔 교과 공통·중학 정보만)
{
  const c7 = await b.newContext({ viewport: { width: 1440, height: 900 } });   // 과학2 를 싣지 않은 진짜 첫 화면
  const q = await c7.newPage(); q.on("pageerror", e => errs.push("common: " + e.message));
  await q.goto(pageUrl("index.html"));
  await q.waitForSelector(".start-back");
  const cards = await q.$$eval(".start-back .wiz-card", els => els.map(e => (e.classList.contains("on") ? "*" : "") + e.querySelector("b").textContent));
  ok("첫 화면 교과 카드: 교과 공통(기본)이 먼저·기본, 그리고 중학 정보만", JSON.stringify(cards) === JSON.stringify(["*교과 공통(기본)", "중학 정보"]), JSON.stringify(cards));
  await q.screenshot({ path: OUT + "/st7-common-cards.png" });
  const CD = path.join(OUT, "common-files"); fs.mkdirSync(CD, { recursive: true });
  const names = ["12_탐구 활동지.hwp", "12_수업 자료.pptx", "13_실험 과정.mp4", "13_세포 그림.png", "14_읽기 자료.pdf", "14_PT_단원 정리.pptx", "15_참고 사이트.url", "15_기타.zip"];
  names.forEach(n => fs.writeFileSync(path.join(CD, n), "x " + n));
  const got = await q.evaluate(async list => {
    window.__ebookCore.newProject({ title: "공통 시험", pageCount: 4, offset: 11, bookId: "common-test", profile: JSON.parse(JSON.stringify(window.COMMON_PROFILE)) });
    window.EbookStart && window.EbookStart.close();
    return list;
  }, names);
  await q.setInputFiles("#in-draft", CD);
  await q.waitForFunction(() => Object.values(window.__ebook.S.pages).reduce((n, p) => n + p.objects.length, 0) >= 8, null, { timeout: 15000 }).catch(() => {});
  const objs = await q.evaluate(() => Object.values(window.__ebook.S.pages).flatMap(p => p.objects.map(o => `${p.printedPage}:${o.buttonId}:${o.label}`)).sort());
  const want = ["12:doc:탐구 활동지", "12:slides:수업 자료", "13:figure:세포 그림", "13:video:실험 과정", "14:pdf:읽기 자료", "14:slides:단원 정리", "15:etc:기타", "15:link:참고 사이트"];
  ok("교과 공통: 파일 종류로 버튼, 파일 이름 속 제목으로 버튼 이름", JSON.stringify(objs) === JSON.stringify(want), JSON.stringify(objs));
  await c7.close();
}

// ---- 8. 교과서 PDF 는 폴더로 고른다 (2026-12-17 나리님: 회사 PC 크롬은 PDF 파일 고르기가 막히고 폴더 고르기만 됨)
{
  const c8 = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const q = await c8.newPage(); q.on("pageerror", e => errs.push("pdf-folder: " + e.message));
  await q.goto(pageUrl("index.html"));
  await q.waitForSelector(".start-back");
  ok("PDF 칸은 폴더 고르기", await q.$eval("[data-in=pdf]", e => e.webkitdirectory));
  const mk = (n, files) => { const d = path.join(OUT, n); fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d); files.forEach(([f, data]) => fs.writeFileSync(path.join(d, f), data)); return d; };
  const pdf = fs.readFileSync(PDF);
  // 없음 → 알림, 칸은 그대로
  await q.setInputFiles("[data-in=pdf]", mk("pdf-none", [["메모.txt", "x"]]));
  await q.waitForTimeout(300);
  ok("PDF 없는 폴더 → 알림·칸 그대로", (await q.textContent("body")).includes("PDF 파일이 없습니다") && !(await q.$("[data-drop=pdf].ok")));
  // 하나 → 바로 들어감
  await q.setInputFiles("[data-in=pdf]", mk("pdf-one", [["교과서 하나.pdf", pdf], ["메모.txt", "x"]]));
  await q.waitForSelector("[data-drop=pdf].ok");
  ok("PDF 하나인 폴더 → 바로 들어감", (await q.textContent("[data-drop=pdf]")).includes("교과서 하나.pdf") && !(await q.$(".modal-back")));
  // 여럿 → 고르는 창(큰 파일부터) → 고른 것이 들어감
  await q.setInputFiles("[data-in=pdf]", mk("pdf-two", [["부록.pdf", pdf.subarray(0, 2000)], ["본책.pdf", pdf]]));
  await q.waitForSelector(".modal-back [data-pdf]");
  const list = await q.$$eval(".modal-back [data-pdf]", els => els.map(e => e.dataset.pdf));
  ok("PDF 여럿 → 고르는 창(큰 파일부터)", JSON.stringify(list) === JSON.stringify(["본책.pdf", "부록.pdf"]), JSON.stringify(list));
  await q.screenshot({ path: OUT + "/st8-pdf-choose.png" });
  await q.click(".modal-back [data-pdf='부록.pdf']");
  await q.waitForFunction(() => document.querySelector("[data-drop=pdf]").textContent.includes("부록.pdf"));
  ok("고른 PDF 가 들어감·창 닫힘", !(await q.$(".modal-back")));
  // 문서 보안으로 잠긴 PDF(내용이 %PDF 로 시작하지 않음) → 고를 때 바로 까닭, 칸은 그대로(부록.pdf)
  await q.setInputFiles("[data-in=pdf]", mk("pdf-drm", [["잠긴 교과서.pdf", Buffer.from("DRMONE" + "x".repeat(4000))]]));
  await q.waitForTimeout(400);
  ok("잠긴 PDF → 고를 때 「문서 보안」 까닭, 칸은 그대로", (await q.textContent("body")).includes("문서 보안 프로그램으로 잠긴") && (await q.textContent("[data-drop=pdf]")).includes("부록.pdf"));
  // 고를 땐 PDF 로 보였는데 만들기에서 못 열면 → 마법사 PDF 칸을 다시 보이지 않고 첫 화면으로 돌아와 까닭
  await q.evaluate(() => { window.showDirectoryPicker = async () => ({ kind: "directory", name: "x" }); });
  await q.setInputFiles("[data-in=pdf]", mk("pdf-bad", [["깨진 교과서.pdf", Buffer.from("%PDF-1.4\n" + "x".repeat(4000))]]));
  await q.waitForSelector("[data-drop=pdf].ok");
  await q.click("[data-act=go]");
  await q.waitForFunction(() => /첫 화면으로 돌아왔습니다/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  const back = await q.evaluate(() => ({ wiz: !!document.querySelector(".wiz"), start: !!document.querySelector(".start-back"), msg: [...document.querySelectorAll(".toast")].map(t => t.textContent).join(" / ") }));
  ok("만들기에서 PDF 를 못 열면 → PDF 다시 고르기 창 없이 첫 화면, 까닭 알림", !back.wiz && back.start && /깨진 교과서\.pdf.*첫 화면으로 돌아왔습니다/.test(back.msg), JSON.stringify(back));
  const goSt = await q.$eval("[data-act=go]", e => ({ dis: e.disabled, bg: getComputedStyle(e).backgroundColor, op: getComputedStyle(e).opacity, cls: e.className, focus: document.activeElement === e }));
  ok("돌아온 뒤 「e-book 만들기」 다시 누를 수 있음", !goSt.dis, JSON.stringify(goSt));
  await q.screenshot({ path: OUT + "/st8-pdf-fail.png" });
  await q.evaluate(() => document.querySelectorAll(".toast").forEach(t => t.remove()));
  // 새 프로젝트 마법사도 같은 방식
  await q.evaluate(() => { window.EbookStart.close(); window.EbookWizard.open({}); });
  await q.click(".wiz [data-act=next]");          // 1단계(교과) → 2단계(지면)
  await q.waitForSelector(".wiz [data-in=pdf]", { state: "attached" });
  ok("마법사 PDF 칸도 폴더 고르기", await q.$eval(".wiz [data-in=pdf]", e => e.webkitdirectory));
  await q.setInputFiles(".wiz [data-in=pdf]", path.join(OUT, "pdf-one"));
  await q.waitForFunction(() => /모두 \d+쪽/.test(document.querySelector(".wiz [data-p=drop]").textContent), null, { timeout: 15000 }).catch(() => {});
  ok("마법사: 폴더 속 PDF 를 읽음", (await q.textContent(".wiz [data-p=drop]")).includes("교과서 하나.pdf"), await q.textContent(".wiz [data-p=drop]"));
  await c8.close();
}

// ---- 6. 폰 폭 — 가로로 넘치지 않음
await p.setViewportSize({ width: 390, height: 844 });
await p.click("#btn-new").catch(() => p.evaluate(() => window.EbookStart.open()));
await p.waitForSelector(".start-back");
const ov = await p.evaluate(() => { const s = document.querySelector(".start-back"); return s.scrollWidth - s.clientWidth; });
ok("폰 폭(390): 가로 넘침 없음", ov <= 0, String(ov));
await p.screenshot({ path: OUT + "/st6-phone.png" });

ok("화면 오류 없음", !errs.length, errs.join(" | "));
await b.close();
report(out);
