// 시험 공통 설정 — 경로는 이 폴더 기준. 크롬 위치는 EBOOK_CHROME 로 바꿀 수 있다
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "..");
export const OUT = path.join(HERE, "out");              // 스크린샷·임시 파일 (git 에서 뺌)
fs.mkdirSync(OUT, { recursive: true });
export const page = name => pathToFileURL(path.join(ROOT, "authoring", name)).href;
/* chrome.exe 는 이 PC 에서 「Invalid file descriptor to ICU data」로 안 뜬다 → headless shell 을 쓴다 (2026-12-06) */
const PW = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
const shell = () => {
  try {
    const d = fs.readdirSync(PW).filter(n => n.startsWith("chromium_headless_shell-")).sort().pop();
    return d ? path.join(PW, d, "chrome-headless-shell-win64", "chrome-headless-shell.exe") : undefined;
  } catch (_) { return undefined; }
};
export const EXE = process.env.EBOOK_CHROME || shell();
/* 결과 한 줄씩 모으고, 하나라도 실패면 종료 코드 1 */
export function report(out) {
  console.log(out.join("\n"));
  if (out.some(l => l.startsWith("실패"))) process.exitCode = 1;
}
