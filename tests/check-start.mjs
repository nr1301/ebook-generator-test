// 2026-12-13 첫 화면 — 실제 흐름으로 끝까지:
//   처음 열기 → 첫 화면(마법사 아님) → PDF·자료 폴더 넣기 → 「e-book 만들기」 → 변환 → 쪽번호 확인 → 초안 → 편집 화면
//   → 「새 프로젝트」로 다시 열면 임시 저장본 카드·경고·닫기 → 최근 파일 카드로 바로 열기
//   교과서가 필요 없게 쪽번호만 찍힌 4쪽 PDF 를 여기서 만든다 (공개본에서도 돈다). 쪽번호는 교과서처럼 바깥쪽 끝(짝수 왼쪽·홀수 오른쪽)
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { ROOT, OUT, EXE, page as pageUrl, report } from "./_env.mjs";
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
  await h.close(); srv.close();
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
