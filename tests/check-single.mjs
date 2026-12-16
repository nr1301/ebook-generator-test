// 2026-12-17 한 파일로 묶은 판(tools/build-single.mjs) — 엣지·크롬에서 file:// 로 열리는지
//   회사 PC 엣지는 file:// 에서 바깥 .js 를 모두 막는다(net::ERR_ACCESS_DENIED) → 묶은 판은 바깥 .js 를 읽지 않아야 한다
//   authoring·viewer·common 을 tests/out/single 에 복사해 묶고: 첫 화면 · 필요할 때 읽는 파일(opencv·한글 미리보기) · 미리보기 창(교사 화면)
//   묶지 않은 원본을 엣지로 열면 「프로그램 파일을 읽지 못했습니다」 안내
//   엣지가 없는 PC 면 크롬만 본다
import { chromium } from "playwright-core";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, OUT, EXE, report } from "./_env.mjs";
import { buildSingle } from "../tools/build-single.mjs";
const out = []; const ok = (n, c, x) => out.push(`${c ? "통과" : "실패"} · ${n}${x ? " — " + x : ""}`);

const DIR = path.join(OUT, "single");
fs.rmSync(DIR, { recursive: true, force: true });
for (const d of ["authoring", "viewer", "common"]) fs.cpSync(path.join(ROOT, d), path.join(DIR, d), { recursive: true });
const made = buildSingle(DIR);
ok("묶기: 생성기·자료 이름 찾기·교사 화면 3개", made.length === 3, made.join(" / "));
ok("원본은 *.src.html 로 남음", ["authoring/index.src.html", "viewer/index.src.html"].every(f => fs.existsSync(path.join(DIR, f))));
const built = fs.readFileSync(path.join(DIR, "authoring/index.html"), "utf8");
ok("묶은 생성기에 바깥 스크립트 없음", !/<script src=/.test(built) && !/<link rel="stylesheet"/.test(built));
ok("다시 묶어도 같음(원본 *.src.html 에서)", (buildSingle(DIR), fs.readFileSync(path.join(DIR, "authoring/index.html"), "utf8") === built));
const hasCv = fs.existsSync(path.join(DIR, "authoring/vendor/opencv.js"));

const EDGE = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(f => fs.existsSync(f));
const browsers = [["크롬", EXE]].concat(EDGE ? [["엣지", EDGE]] : []);
if (!EDGE) ok("엣지 없음 — 크롬만 확인", true);

for (const [name, exe] of browsers) {
  const b = await chromium.launch({ executablePath: exe });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const failed = [], errs = [];
  ctx.on("requestfailed", r => { if (r.url().startsWith("file:")) failed.push(r.url().split("/").slice(-2).join("/")); });
  ctx.on("page", pg => pg.on("pageerror", e => errs.push(e.message)));
  const p = await ctx.newPage();
  p.on("pageerror", e => errs.push(e.message)); p.on("dialog", d => d.accept());
  await p.goto(pathToFileURL(path.join(DIR, "authoring/index.html")).href);
  await p.waitForSelector(".start-back", { timeout: 15000 }).catch(() => {});
  ok(`${name}: 묶은 생성기 → 첫 화면`, await p.isVisible(".start-back"));
  // 필요할 때 읽는 파일 — HTML 안에서 Blob 으로
  const lazy = await p.evaluate(async () => {
    const load = u => new Promise((res, rej) => { const s = document.createElement("script"); s.src = u; s.onload = res; s.onerror = () => rej(new Error(u)); document.head.appendChild(s); });
    const r = {};
    const hwp = window.__inlineSrc("common/vendor/hwp.min.js");
    r.hwp = !!hwp && /^blob:/.test(hwp);
    if (hwp) { try { await load(hwp); r.hwpRun = true; } catch (_) { r.hwpRun = false; } }
    const cv = window.__inlineSrc("authoring/vendor/opencv.js");
    r.cv = !!cv;
    if (cv) { try { await load(cv); r.cvRun = typeof window.cv !== "undefined"; } catch (_) { r.cvRun = false; } }
    return r;
  });
  ok(`${name}: 한글 미리보기 라이브러리를 HTML 안에서 읽음`, lazy.hwp && lazy.hwpRun, JSON.stringify(lazy));
  if (hasCv) ok(`${name}: opencv(그림 대조)를 HTML 안에서 읽음`, lazy.cv && lazy.cvRun, JSON.stringify(lazy));
  // 고른 파일을 못 읽는 브라우저(이 회사 PC 엣지)면 고를 때 바로 「서버로 여세요」 안내, 읽히면 그대로 들어감
  {
    const RD = path.join(OUT, "single-pick"); fs.rmSync(RD, { recursive: true, force: true }); fs.mkdirSync(RD);
    fs.writeFileSync(path.join(RD, "교과서.pdf"), "%PDF-1.4 시험");
    await p.setInputFiles("[data-in=pdf]", RD);
    await p.waitForFunction(() => document.querySelector("[data-drop=pdf].ok") || /127\.0\.0\.1\)로 생성기를 여세요/.test(document.body.innerText), null, { timeout: 10000 }).catch(() => {});
    const r = await p.evaluate(async () => {
      const f = document.querySelector("[data-drop=pdf]");
      return { set: f.classList.contains("ok"), warn: /127\.0\.0\.1\)로 생성기를 여세요/.test(document.body.innerText) };
    });
    const readable = await p.evaluate(async () => { const i = document.createElement("input"); i.type = "file"; i.id = "probe"; document.body.appendChild(i); return true; })
      .then(() => p.setInputFiles("#probe", path.join(RD, "교과서.pdf")))
      .then(() => p.evaluate(async () => { try { await document.querySelector("#probe").files[0].arrayBuffer(); return true; } catch (_) { return false; } }));
    ok(`${name}: 고른 파일 ${readable ? "읽힘 → PDF 가 들어감" : "못 읽음 → 「서버로 여세요」 안내, 칸은 비어 있음"}`, readable ? r.set && !r.warn : !r.set && r.warn, JSON.stringify(r));
    if (!readable) await p.screenshot({ path: OUT + "/single-unreadable.png" });
  }
  // 미리보기 — 묶은 교사 화면이 새 창으로 열리고 동작
  await p.evaluate(() => window.EbookStart && window.EbookStart.close());
  const [vw] = await Promise.all([ctx.waitForEvent("page", { timeout: 15000 }).catch(() => null), p.evaluate(() => window.__ebook.openPreview())]);
  if (vw) await vw.waitForFunction(() => window.__viewer, null, { timeout: 15000 }).catch(() => {});
  ok(`${name}: 미리보기 → 묶은 교사 화면 동작`, !!vw && await vw.evaluate(() => !!window.__viewer && !document.querySelector("[role=alert]")).catch(() => false));
  ok(`${name}: 바깥 파일 읽기 실패 없음`, !failed.length, failed.join(", "));
  ok(`${name}: 화면 오류 없음`, !errs.length, errs.join(" | "));
  if (name === "엣지") await p.screenshot({ path: OUT + "/single-edge.png" });
  // 묶지 않은 원본 — 엣지(막힘)면 안내가 떠야 하고, 크롬이면 그냥 열린다
  const q = await ctx.newPage();
  await q.goto(pathToFileURL(path.join(DIR, "authoring/index.src.html")).href);
  await q.waitForTimeout(1500);
  const blocked = await q.evaluate(() => !window.__ebookCore);
  const alertShown = await q.isVisible("[role=alert]");
  ok(`${name}: 묶지 않은 원본 — ${blocked ? "막힘 → 안내가 뜸" : "열림 → 안내 없음"}`, blocked === alertShown);
  if (blocked) await q.screenshot({ path: OUT + "/single-src-blocked.png" });
  await b.close();
}
report(out);
