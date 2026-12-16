// 화면 파일 하나로 묶기 (2026-12-17)
//   node tools/build-single.mjs [폴더]      폴더 = authoring/ · viewer/ · common/ 이 든 곳 (기본: 이 스크립트가 든 저장소)
//
// 왜: 회사 PC 엣지는 file:// 로 연 HTML 이 바깥 .js 를 읽는 것을 모두 막는다(net::ERR_ACCESS_DENIED).
//     HTML 안에 든 스크립트와 메모리(Blob)에서 만든 스크립트는 막지 않는다 → 스크립트를 전부 HTML 안에 넣는다.
// 하는 일:
//   - authoring/index.html · authoring/name-finder.html · viewer/index.html 을
//     <script src> 와 <link rel=stylesheet> 를 안에 넣은 판으로 바꾼다. 원본은 같은 자리에 *.src.html 로 남긴다
//     (다시 묶을 때는 *.src.html 을 읽는다 — 고칠 때는 *.src.html 과 .js 를 고치고 이 스크립트를 다시 돌린다)
//   - 필요할 때만 읽는 큰 파일(opencv.js, 한글·PPT 미리보기)은 <script type="text/plain" data-inline="경로"> 로 넣고,
//     window.__inlineSrc("경로") 가 Blob 주소를 돌려준다(auto-place.js · draft-guess.js · doc-preview.js 가 먼저 묻는다)
// 개발 저장소(CLAUDE.md 가 있는 곳)에서는 돌지 않는다 — 공개본·제출본에서만 (make-public.mjs 가 부른다)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PAGES = ["authoring/index.html", "authoring/name-finder.html", "viewer/index.html"];
/* 이 스크립트가 페이지에 있으면 → 그때 읽는 파일도 넣는다 (저장소 기준 경로) */
const LAZY = [
  { when: /(^|\/)(auto-place|draft-guess)\.js$/, files: ["authoring/vendor/opencv.js"] },
  { when: /(^|\/)doc-preview\.js$/, files: ["common/vendor/hwp.min.js", "common/vendor/pptx-preview.min.js"] },
];

/* HTML 안에 넣어도 <script> 가 끊기지 않게 — JS 의 문자열·정규식·주석 어디서든 뜻이 같다 */
const safeJs = s => s.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
const safeCss = s => s.replace(/<\/(style)/gi, "<\\/$1");

const HOOK = `<script>/* build-single: 필요할 때 읽는 파일을 HTML 안에서 꺼낸다 */
window.__inlineSrc = function (key) {
  var el = document.querySelector('script[data-inline="' + key + '"]');
  if (!el) return null;
  if (!el.__url) el.__url = URL.createObjectURL(new Blob([el.textContent], { type: "text/javascript" }));
  return el.__url;
};</script>`;

export function buildSingle(root) {
  root = path.resolve(root);
  if (fs.existsSync(path.join(root, "CLAUDE.md"))) throw new Error("개발 저장소에서는 묶지 않습니다(원본 index.html 을 바꾸게 됨) — 공개본·제출본 폴더를 주세요: " + root);
  const made = [];
  for (const rel of PAGES) {
    const page = path.join(root, rel);
    const src = page.replace(/\.html$/, ".src.html");
    if (!fs.existsSync(src)) { if (!fs.existsSync(page)) continue; fs.renameSync(page, src); }
    const dir = path.dirname(src);
    const toRoot = p => path.relative(root, path.resolve(dir, p)).split(path.sep).join("/");
    let html = fs.readFileSync(src, "utf8");
    const used = [];
    html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, href) => {
      const f = path.resolve(dir, href);
      if (!fs.existsSync(f)) throw new Error(`${rel}: ${href} 가 없습니다`);
      return `<style>/* ${toRoot(href)} */\n${safeCss(fs.readFileSync(f, "utf8"))}\n</style>`;
    });
    html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, s) => {
      if (/^(https?:)?\/\//.test(s)) return m;
      const f = path.resolve(dir, s);
      if (!fs.existsSync(f)) throw new Error(`${rel}: ${s} 가 없습니다`);
      used.push(toRoot(s));
      return `<script>/* ${toRoot(s)} */\n${safeJs(fs.readFileSync(f, "utf8"))}\n</script>`;
    });
    const lazy = [...new Set(LAZY.filter(l => used.some(u => l.when.test(u))).flatMap(l => l.files))]
      .filter(k => !used.includes(k))
      .filter(k => { const ok = fs.existsSync(path.join(root, k)); if (!ok) console.warn(`주의: ${k} 가 없어 빼고 묶습니다 (${rel})`); return ok; });
    const blocks = lazy.map(k => `<script type="text/plain" data-inline="${k}">${safeJs(fs.readFileSync(path.join(root, k), "utf8"))}</script>`).join("\n");
    const note = `<!-- 이 파일은 tools/build-single.mjs 가 ${path.basename(src)} 와 스크립트를 한 파일로 묶은 것입니다. 고칠 때는 ${path.basename(src)}·.js 를 고치고 다시 묶으세요 -->\n`;
    /* 끝 </body> 는 마지막 것 — 안에 넣은 JS 문자열에도 </body> 가 있을 수 있다(web-export.js). 바꿀 글은 함수로 넘긴다($ 가 특수 문자로 읽히지 않게) */
    const end = html.lastIndexOf("</body>");
    if (!/<head>/i.test(html) || end < 0) throw new Error(`${rel}: <head> 나 </body> 를 찾지 못했습니다`);
    html = html.slice(0, end) + (blocks ? blocks + "\n" : "") + html.slice(end);
    html = html.replace(/<!DOCTYPE html>\s*/i, m => m + note).replace(/<head>/i, m => m + "\n" + HOOK);
    fs.writeFileSync(page, html);
    made.push(`${rel} — 스크립트 ${used.length}개${lazy.length ? ` + 필요할 때 ${lazy.length}개` : ""} · ${(Buffer.byteLength(html) / 1048576).toFixed(1)}MB`);
  }
  return made;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2] || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  try { buildSingle(root).forEach(l => console.log(l)); }
  catch (e) { console.error(e.message); process.exit(1); }
}
