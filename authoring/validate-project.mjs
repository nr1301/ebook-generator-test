// 저작기가 저장한 프로젝트(.ebproj.json)를 schema/ 로 검증한다.
//   node validate-project.mjs ../science2-2022.ebproj.json
// schema/validate.mjs 와 같은 규칙 + 프로젝트 전체(모든 지면)에 적용.
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const schemaDir = resolve(here, "../schema");
const read = p => JSON.parse(readFileSync(p, "utf8"));

const target = process.argv[2];
if (!target) { console.error("사용법: node validate-project.mjs <프로젝트.ebproj.json>"); process.exit(2); }

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
for (const f of ["common.schema.json", "book.schema.json", "page.schema.json", "profile.schema.json"])
  ajv.addSchema(read(resolve(schemaDir, f)), f);

const proj = read(resolve(process.cwd(), target));
const { book, profile, pages } = proj;

let failed = 0;
const check = (schema, name, data) => {
  const v = ajv.getSchema(schema);
  if (v(data)) { console.log(`  통과  ${name}`); return; }
  failed++;
  console.log(`  실패  ${name}`);
  for (const e of v.errors) console.log(`        ${e.instancePath || "/"} ${e.message}`);
};

/* page.schema 는 asset 을 필수로 요구하지 않는다 — 빈 연결은 스키마가 아니라 배포 빌드가 막는다.
   --build 를 주면 배포 빌드 기준으로 검사해서, 빈 연결이 하나라도 있으면 실패로 끝낸다. */
const buildMode = process.argv.includes("--build");

check("profile.schema.json", `profile ${profile.profileId}`, profile);
check("book.schema.json", "book.json", book);
for (const p of pages) check("page.schema.json", `pages/${p.index}.json`, p);

// ---- 스키마가 못 잡는 것 (schema/validate.mjs 와 동일 규칙) ----
const errs = [];
const buttonIds = new Set(profile.buttons.map(b => b.id));
const themeIds = new Set(profile.themes.map(t => t.id));
const pageTypeIds = new Set((profile.pageTypes ?? []).map(p => p.id));

for (const b of profile.buttons)
  if (!themeIds.has(b.themeId)) errs.push(`버튼 ${b.id} 의 themeId '${b.themeId}' 가 themes 에 없음`);
for (const pt of profile.pageTypes ?? [])
  for (const id of pt.buttonIds)
    if (!buttonIds.has(id)) errs.push(`지면유형 ${pt.id} 의 buttonId '${id}' 가 buttons 에 없음`);
if (book.profileId !== profile.profileId)
  errs.push(`book.profileId '${book.profileId}' 와 프로파일 '${profile.profileId}' 불일치`);

for (const page of pages) {
  for (const o of page.objects)
    if (o.buttonId && !buttonIds.has(o.buttonId))
      errs.push(`지면 ${page.index} 객체 ${o.id} 의 buttonId '${o.buttonId}' 가 프로파일에 없음`);
  if (page.pageTypeId && !pageTypeIds.has(page.pageTypeId))
    errs.push(`지면 ${page.index} 의 pageTypeId '${page.pageTypeId}' 가 프로파일에 없음`);

  const stacks = new Map();
  for (const o of page.objects) {
    if (!o.stackId) continue;
    if (!stacks.has(o.stackId)) stacks.set(o.stackId, new Set());
    stacks.get(o.stackId).add(JSON.stringify(o.size ?? null));
  }
  for (const [sid, sizes] of stacks)
    if (sizes.size > 1) errs.push(`지면 ${page.index} 스택 ${sid} 안의 버튼 크기가 서로 다름 — 줄이 어긋난다`);

  /* 배경(마스터)이 아직 없는 지면은 book.pages 에 오를 수 없다(book.schema 가 master 필수).
     여기서는 넘기고 아래 '배포 전 해결 필요' 에서 따로 보고한다. */
  const entry = book.pages.find(p => p.index === page.index);
  if (entry && entry.objectCount !== page.objects.length)
    errs.push(`book.pages[${page.index}].objectCount(${entry.objectCount}) ≠ 실제 객체 수(${page.objects.length})`);
  if (book.pageNumbering && page.index + book.pageNumbering.offset !== page.printedPage)
    errs.push(`인쇄 쪽번호 불일치: ${page.index} + ${book.pageNumbering.offset} ≠ ${page.printedPage}`);
}

/* 3.3 전역 버튼 — 지면 globals 의 키는 프로파일 globalButtons[].id 에 있어야 한다 */
const gIds = new Set((profile.globalButtons ?? []).map(g => g.id).filter(Boolean));
for (const g of profile.globalButtons ?? []) {
  if (!g.id) errs.push(`전역 버튼 ${g.buttonId} 에 id 가 없음 — 지면 연결을 걸 수 없다`);
  if (!buttonIds.has(g.buttonId)) errs.push(`전역 버튼 ${g.id} 의 buttonId '${g.buttonId}' 가 buttons 에 없음`);
}
for (const page of pages)
  for (const k of Object.keys(page.globals ?? {}))
    if (!gIds.has(k)) errs.push(`지면 ${page.index} 의 전역 연결 '${k}' 가 프로파일 globalButtons 에 없음`);

if (errs.length === 0) console.log("  통과  참조 무결성");
else { failed++; console.log("  실패  참조 무결성"); errs.forEach(e => console.log(`        ${e}`)); }

// ---- 배포 차단 조건 (스키마 아님 — 저작기 검증 패널과 같은 기준) ----
const pending = [];
for (const page of pages)
  for (const o of page.objects)
    if (o.kind === "button" && (!o.asset || !o.asset.path))
      pending.push(`지면 ${page.index} "${o.label}" ${o.asset?.cmsCode ? "오프라인용 파일 없음 (CMS 코드만 있음)" : "자료 미연결"}`);
/* 전역 버튼: 띄울 지면인데 숨김도 아니고 (쪽 자료도 공통 자료도) 없으면 미연결.
   저장본에는 손댄 지면만 있으므로 1..pageCount 전체를 돈다 */
for (const g of profile.globalButtons ?? []) {
  const miss = [];
  for (let i = 1; i <= book.pageCount; i++) {
    const page = pages.find(p => p.index === i);
    const pt = page?.pageTypeId ?? null;
    const shows = g.showOn === "all" || g.showOn == null || (Array.isArray(g.showOn) && pt && g.showOn.includes(pt));
    const l = page?.globals?.[g.id];
    const a = l?.asset ?? g.asset;       // 쪽 연결이 있으면 그걸 쓴다 (저작기 gAsset·뷰어와 같은 규칙)
    if (shows && !l?.hidden && !a?.path) miss.push(i);
  }
  if (miss.length) pending.push(`전역 「${g.label ?? g.buttonId}」 ${miss.length}쪽 (지면 ${miss.slice(0, 8).join(", ")}${miss.length > 8 ? " …" : ""})`);
}
/* AI 자동 배치 — 사람이 「채택」하지 않은 표시가 남아 있으면 배포 불가 (2026-12-07 합의) */
for (const page of pages)
  for (const k of Object.keys(page.authoring?.ai ?? {}))
    pending.push(`지면 ${page.index} AI 제안 미확인 (${k.startsWith("g:") ? "공통 버튼 " + k.slice(2) : "객체 " + k}) — 저작기에서 「채택」`);
const noMaster = pages.filter(p => p.objects.length && !book.pages.some(e => e.index === p.index));

if (pending.length || noMaster.length) {
  console.log(`\n${buildMode ? "배포 빌드 차단" : "저작 중 — 배포 전 해결 필요"}`);
  if (pending.length) {
    console.log(`  자료 미연결·미확인 ${pending.length}건`);
    pending.slice(0, 20).forEach(b => console.log(`        ${b}`));
    if (pending.length > 20) console.log(`        외 ${pending.length - 20}건`);
  }
  if (noMaster.length)
    console.log(`  배경(마스터) 미지정 ${noMaster.length}쪽 — book.pages 에 오르지 못함: ${noMaster.map(p => p.index).join(", ")}`);
  if (buildMode) failed++;
} else if (buildMode) {
  console.log("\n  통과  배포 조건");
}

console.log(failed === 0 ? "\n스키마 모두 통과" : `\n${failed}건 실패`);
process.exit(failed === 0 ? 0 : 1);
