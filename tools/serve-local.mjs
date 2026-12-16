// 이 PC 안에서만(127.0.0.1) 폴더를 웹으로 띄운다 — 회사 PC 는 보안 프로그램이 브라우저의 파일 읽기를 막아서
// 생성기·교사 화면을 이 서버 주소로 연다 (2026-12-16 시연 준비). 바깥(다른 PC)에서는 열리지 않는다.
// 사용: node serve-local.mjs <뿌리 폴더> [포트] [/주소앞부분/=<폴더> ...]
//   예) node tools/serve-local.mjs books 8765 /authoring/=authoring /viewer/=viewer /common/=common
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const ROOT = path.resolve(process.argv[2] || "."), PORT = +(process.argv[3] || 8765);
const MOUNTS = process.argv.slice(4).map(a => { const i = a.indexOf("="); return [a.slice(0, i).replace(/\/?$/, "/"), path.resolve(a.slice(i + 1))]; })
  .sort((a, b) => b[0].length - a[0].length);
const T = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml",
  ".mp4": "video/mp4", ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8", ".url": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8" };
http.createServer((req, res) => {
  let u; try { u = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { res.writeHead(400); return res.end(); }
  if (u.endsWith("/")) u += "index.html";
  let base = ROOT, rel = u;
  const m = MOUNTS.find(([pre]) => u.startsWith(pre));
  if (m) { base = m[1]; rel = u.slice(m[0].length - 1); }
  const f = path.join(base, rel);
  if (!f.startsWith(base) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  const size = fs.statSync(f).size, type = T[path.extname(f).toLowerCase()] || "application/octet-stream";
  const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
  if (r) {   // 영상 앞뒤로 넘기기
    const s = r[1] ? +r[1] : size - +r[2], e = r[1] && r[2] ? +r[2] : size - 1;
    res.writeHead(206, { "content-type": type, "content-range": `bytes ${s}-${e}/${size}`, "accept-ranges": "bytes", "content-length": e - s + 1, "cache-control": "no-cache" });
    return fs.createReadStream(f, { start: s, end: e }).pipe(res);
  }
  res.writeHead(200, { "content-type": type, "accept-ranges": "bytes", "content-length": size, "cache-control": "no-cache" });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(f).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`http://127.0.0.1:${PORT}/  (이 창을 닫으면 꺼집니다)`));
