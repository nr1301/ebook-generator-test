// 시험 여러 개를 차례로 돌리고 통과·실패 수를 모은다. 하나라도 실패면 종료 코드 1
import { spawnSync } from "node:child_process";
const files = ["check-usability.mjs", "check-cms-autosave.mjs", "check-design.mjs", "check-ai.mjs", "check-start.mjs", "check-preview.mjs", "check-single.mjs"];
let pass = 0, fail = 0;
for (const f of files) {
  console.log(`\n== ${f}`);
  const r = spawnSync(process.execPath, [f], { encoding: "utf8" });
  process.stdout.write(r.stdout); if (r.stderr) process.stderr.write(r.stderr);
  pass += (r.stdout.match(/^통과/gm) || []).length;
  fail += (r.stdout.match(/^실패/gm) || []).length;
  if (r.status !== 0 && !/^실패/m.test(r.stdout)) fail++;   // 시험 도중 멈춤
}
console.log(`\n합계: 통과 ${pass} · 실패 ${fail}`);
process.exitCode = fail ? 1 : 0;
