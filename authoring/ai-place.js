/* =========================================================================
   AI 자동 배치 (2026-12-07 합의 — 기억확장 handoff 「AI 자동 배치 — 합의」)

   - 초안 만들기에서 쪽을 몰라 「붙이지 않은 파일」에만 쓴다. 전체 지면에 쓰지 않는다
   - 보내는 것은 글자뿐: 파일 이름(가장 큰 단서) + 파일 안 글자(앞부분) + 지면 글자. 그림은 보내지 않는다
   - AI 는 쪽 + 버튼 종류(프로파일에 있는 것만) + 이유 한 줄만 고른다. 쪽 안 자리는 auto-place.js 가 잡는다
   - 붙인 버튼에는 점선 테두리 + 「AI」 표시. 사람이 「채택」하기 전에는 배포용 내보내기가 막힌다
   - 기본은 꺼짐. API 키는 이 브라우저(localStorage)에만 둔다 — git·프로젝트 파일·내보내기에 들어가지 않는다
   - 이 파일과 index.html 의 <script> 한 줄을 지우면 AI 기능만 사라지고 나머지는 그대로 돈다
   ========================================================================= */
(function () {
"use strict";

const MODEL = "claude-opus-5-5";            // 모델을 바꾸려면 이 한 줄만 (설정 창에서도 바꿀 수 있다)
const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
const FILE_CHARS = 3000;                    // 파일 안 글자는 앞 3000자까지만 보낸다
const PAGE_CHARS = 500;                     // 쪽마다 지면 글자는 앞 500자까지만
const PARALLEL = 3;                         // 첫 요청(캐시 쓰기) 뒤 동시에 보낼 수
const RETRY = 3;                            // 429·5xx·529 다시 시도 횟수
/* 1M 토큰당 달러 — 입력·출력·캐시 쓰기(5분)·캐시 읽기. 표시용 어림값 */
const PRICE = { "claude-opus-5-5": [4, 20, 5, 0.2] };
const WON = 1450;                           // 표시용 환율 어림값

const LS = { on: "ebook-ai:enabled", key: "ebook-ai:key", model: "ebook-ai:model" };
const C = () => window.__ebookCore;
const $ = (s, r) => (r || document).querySelector(s);
const esc = s => C().escapeHtml(s == null ? "" : String(s));
const ls = {
  get: k => { try { return localStorage.getItem(k) || ""; } catch (_) { return ""; } },
  set: (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (_) { /* 저장 불가 브라우저 */ } }
};
const enabled = () => ls.get(LS.on) === "1";
const model = () => ls.get(LS.model) || MODEL;
const hasKey = () => !!ls.get(LS.key);

/* ---------------------------------------------------------------- 시험용 전송 바꾸기
   transport(body, key) → { status, json } . 시험에서는 가짜를 끼워 실제 API 를 부르지 않는다 */
async function fetchTransport(body, key) {
  const res = await fetch(API_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": API_VERSION,
      "anthropic-beta": "server-side-fallback-2026-07-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify(body)
  });
  let json = null;
  try { json = await res.json(); } catch (_) { /* 본문 없음 */ }
  return { status: res.status, json, retryAfter: +res.headers.get("retry-after") || 0 };
}
let transport = fetchTransport;

/* ---------------------------------------------------------------- 책 정보 (캐시되는 앞부분) */
async function pageWords(k) {
  const S = C().S;
  let w = S.pageText[k] || [];
  if (w && !Array.isArray(w)) { try { w = JSON.parse(await w.text()).words || []; } catch (_) { w = []; } S.pageText[k] = w; }
  return w;
}
async function bookContext() {
  const core = C(), S = core.S, off = S.book.pageNumbering.offset;
  const lines = [];
  lines.push(`# 책\n제목: ${S.book.title || ""}\n쪽 범위(인쇄 쪽번호): ${1 + off}~${S.book.pageCount + off}`);
  lines.push("# 버튼 종류 (buttonId · 이름 · 파일 이름 자료코드)");
  (S.profile.buttons || []).forEach(b => lines.push(`- ${b.id} · ${b.label}${b.fileCode ? ` · ${b.fileCode}(${core.codeLabel[b.fileCode] || ""})` : ""}`));
  const g = S.profile.globalButtons || [];
  if (g.length) lines.push("공통 버튼(모든 쪽 같은 자리, 쪽마다 자료만 다름): " + g.map(x => x.label || (core.btnDef(x.buttonId) || {}).label || x.buttonId).join(", "));
  const units = S.book.units || [];
  if (units.length) {
    lines.push("# 단원");
    units.forEach(u => lines.push(`- ${u.title}: ${u.fromIndex + off}~${u.toIndex + off}쪽`));
  }
  lines.push(`# 쪽별 지면 글자 (인쇄 쪽번호, 앞 ${PAGE_CHARS}자까지)`);
  let withText = 0;
  for (let k = 1; k <= S.book.pageCount; k++) {
    const w = await pageWords(k);
    const t = w.map(x => x.t).join(" ").replace(/\s+/g, " ").trim().slice(0, PAGE_CHARS);
    if (t) withText++;
    const page = S.pages[k];
    const has = page ? page.objects.filter(o => o.asset && o.asset.path).map(o => o.asset.path.split("/").pop()) : [];
    lines.push(`[${k + off}쪽] ${t || "(글자 없음)"}${has.length ? `\n  이미 붙은 자료: ${has.join(", ")}` : ""}`);
  }
  return { text: lines.join("\n"), withText };
}

const SYSTEM = `너는 교과서 e-book 저작 도우미다. 교사용 자료 파일 하나를 받아, 그 자료가 교과서의 몇 쪽에 붙어야 하는지와 어떤 버튼 종류인지 고른다.

단서는 다음 순서로 본다.
1. 파일 이름 — 단원명·차시·활동·탐구 제목·쪽 언급이 가장 큰 단서다.
2. 파일 안 글자 — 제목·학습 목표·활동 이름.
3. 쪽별 지면 글자와 이미 붙은 자료 — 같은 제목·낱말이 나오는 쪽, 비슷한 자료가 붙은 쪽.

규칙:
- page 는 책에 있는 인쇄 쪽번호 하나. buttonId 는 「버튼 종류」 목록의 id 하나.
- 버튼 종류는 파일 확장자와 내용으로 고른다(예: 슬라이드 → 수업 PPT, 영상 → 영상, 한글 지도안 → 지도안).
- 쪽을 둘 이상으로 좁히지 못하면 그중 첫 쪽을 고르고 confidence 를 low 로 한다.
- 어느 쪽인지 전혀 알 수 없으면 found 를 false 로 한다. 추측으로 아무 쪽이나 고르지 않는다.
- reason 은 한국어 한 문장. 무엇을 근거로 골랐는지 쓴다. 예: "파일 이름의 '밀도 측정'이 36쪽 탐구 제목과 같다."`;

function schema() {
  const S = C().S;
  return {
    type: "object",
    properties: {
      found: { type: "boolean" },
      page: { type: "integer" },
      buttonId: { type: "string", enum: (S.profile.buttons || []).map(b => b.id) },
      confidence: { type: "string", enum: ["high", "medium", "low"] },
      reason: { type: "string" }
    },
    required: ["found", "page", "buttonId", "confidence", "reason"],
    additionalProperties: false
  };
}

async function fileBlock(f) {
  let text = "", note = "";
  if (window.EbookGuessRead) {
    const r = await window.EbookGuessRead.readContent(f);
    text = (r.text || "").replace(/\s+/g, " ").trim();
    if (r.err) note = "(파일을 읽다가 오류 — 이름만 보고 판단)";
  }
  const cut = text.length > FILE_CHARS;
  return `# 자료 파일\n파일 이름: ${f.name}\n크기: ${f.size} 바이트\n파일 안 글자${cut ? ` (앞 ${FILE_CHARS}자만 보냄)` : ""}: ${text ? text.slice(0, FILE_CHARS) : "(글자를 뽑을 수 없는 파일 — 이름만 보고 판단)"} ${note}`.trim();
}

/* ---------------------------------------------------------------- 한 파일 물어보기 */
const sleep = ms => new Promise(r => setTimeout(r, ms));
class AiError extends Error { constructor(msg, fatal) { super(msg); this.fatal = !!fatal; } }

async function askOne(f, ctxText, key, usage) {
  const body = {
    model: model(),
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: "medium", format: { type: "json_schema", schema: schema() } },
    fallbacks: "default",
    messages: [{ role: "user", content: [
      { type: "text", text: ctxText, cache_control: { type: "ephemeral" } },   // 책 정보는 파일마다 같다 — 캐시
      { type: "text", text: await fileBlock(f) }
    ] }]
  };
  let last = null;
  for (let t = 0; t <= RETRY; t++) {
    let r;
    try { r = await transport(body, key); }
    catch (e) { throw new AiError("AI 서버에 연결하지 못했습니다 — 인터넷 연결을 확인하세요. 회사 망에서 api.anthropic.com 이 막혀 있을 수도 있습니다", true); }
    const j = r.json || {};
    if (r.status === 200) {
      addUsage(usage, j.usage);
      if (j.stop_reason === "refusal") return { skip: "AI 가 이 파일은 답하지 않았습니다" };
      if (j.stop_reason === "max_tokens") return { skip: "AI 답이 길어 잘렸습니다 — 다시 해 보세요" };
      const tb = (j.content || []).find(b => b.type === "text");
      let a = null;
      try { a = JSON.parse(tb ? tb.text : ""); } catch (_) { return { skip: "AI 답을 읽지 못했습니다" }; }
      return { a, model: j.model || body.model };
    }
    const msg = (j.error && j.error.message) || "";
    if (r.status === 401) throw new AiError("API 키가 맞지 않습니다 — 「더보기 → AI 설정」에서 키를 다시 넣으세요", true);
    if (r.status === 403) throw new AiError("이 API 키로는 쓸 수 없습니다 — 키의 권한·조직 설정을 확인하세요", true);
    if (r.status === 400) throw new AiError(`AI 요청이 거절되었습니다 (400) — 개발 담당에게 이 문구를 보내 주세요: ${msg.slice(0, 200)}`, true);
    if (r.status === 404) throw new AiError(`모델 ${body.model} 을(를) 찾지 못했습니다 — 「AI 설정」의 모델 이름을 확인하세요`, true);
    last = `${r.status} ${msg}`.trim();
    if (r.status === 429 || r.status >= 500) { await sleep(Math.max(r.retryAfter * 1000, 1500 * 2 ** t)); continue; }
    throw new AiError(`AI 요청 실패 (${last})`, true);
  }
  return { skip: `AI 서버가 바쁩니다 (${last}) — 잠시 뒤 다시 해 보세요` };
}
function addUsage(u, x) {
  if (!x) return;
  u.in += x.input_tokens || 0; u.out += x.output_tokens || 0;
  u.cw += x.cache_creation_input_tokens || 0; u.cr += x.cache_read_input_tokens || 0;
}
function cost(u) {
  const p = PRICE[model()]; if (!p) return null;
  return (u.in * p[0] + u.out * p[1] + u.cw * p[2] + u.cr * p[3]) / 1e6;
}

/* ---------------------------------------------------------------- 실행
   ask: 쪽·버튼만 고른다(붙이지 않음). run: 고른 뒤 지면에 붙인다. suggest: 쪽 찾기 표(draft-guess.js)에 채운다 */
async function ask(files) {
  const core = C(), S = core.S;
  const key = ls.get(LS.key);
  if (!key) { openSettings(); return null; }
  const off = S.book.pageNumbering.offset, ids = new Set((S.profile.buttons || []).map(b => b.id));
  const prog = progress(files.length);
  const usage = { in: 0, out: 0, cw: 0, cr: 0 };
  const items = [], skipped = [];
  let stop = false, fatal = null, done = 0;
  prog.onCancel(() => { stop = true; });
  try {
    const ctx = await bookContext();
    const one = async f => {
      if (stop || fatal) return;
      try {
        const r = await askOne(f, ctx.text, key, usage);
        if (r.skip) skipped.push([f.name, r.skip]);
        else if (!r.a.found) skipped.push([f.name, `AI 도 쪽을 찾지 못했습니다 — ${r.a.reason || ""}`]);
        else if (!S.pages[r.a.page - off]) skipped.push([f.name, `AI 가 고른 ${r.a.page}쪽은 이 이북에 없습니다`]);
        else if (!ids.has(r.a.buttonId)) skipped.push([f.name, `AI 가 고른 버튼(${r.a.buttonId})이 프로파일에 없습니다`]);
        else items.push({ file: f, printed: r.a.page, bid: r.a.buttonId, reason: r.a.reason, confidence: r.a.confidence, model: r.model });
      } catch (e) {
        if (e instanceof AiError && e.fatal) fatal = e.message; else { console.error(e); skipped.push([f.name, "AI 처리 중 오류"]); }
      }
      done++; prog.step(done, f.name, cost(usage));
    };
    const queue = files.slice();
    if (queue.length) await one(queue.shift());          // 첫 요청이 책 정보를 캐시에 올린다
    await Promise.all(Array.from({ length: PARALLEL }, async () => { while (queue.length && !stop && !fatal) await one(queue.shift()); }));
  } finally { prog.close(); }
  const won = cost(usage);
  const money = won == null ? "" : ` · 비용 약 ${Math.max(1, Math.round(won * WON)).toLocaleString()}원`;
  if (fatal) { core.toast(fatal, true); core.setStatus(`AI 자동 배치를 멈췄습니다 — ${fatal}`, "warn"); }
  if (stop) core.setStatus("AI 자동 배치를 그만두었습니다", "warn");
  window.__ebookAiLast = { usage: Object.assign({}, usage), cost: won, items: items.length, skipped: skipped.length };
  return { items, skipped, usage, cost: won, money, fatal, stop };
}
async function run(files) {
  const core = C(), r = await ask(files);
  if (!r) return null;
  if (r.items.length || (!r.fatal && r.skipped.length)) await core.placeAiResults(r.items, r.skipped);
  core.setStatus(`AI 자동 배치: ${r.items.length}개 붙임${r.skipped.length ? ` · ${r.skipped.length}개 남김` : ""}${r.money}`, r.items.length ? "ok" : "warn");
  return { items: r.items, skipped: r.skipped, usage: r.usage, cost: r.cost };
}
/* 쪽 찾기 표의 「AI로 정하기」 — 붙이지 않고 고른 것만 돌려준다. 표에서 사람이 보고 「이대로 초안 만들기」 */
async function suggest(files) {
  const core = C();
  if (!enabled() || !hasKey()) { openSettings(); return null; }
  const r = await ask(files);
  if (!r) return null;
  if (!r.fatal && !r.stop) core.setStatus(`AI 가 쪽을 골랐습니다: ${r.items.length}개${r.skipped.length ? ` · 못 고름 ${r.skipped.length}개` : ""}${r.money} — 표에서 확인하세요`, r.items.length ? "ok" : "warn");
  return r;
}

/* ---------------------------------------------------------------- 진행 창 */
function progress(total) {
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal ai-prog"><h3>AI 가 쪽을 고르는 중</h3>
    <p><b id="ai-n">0</b> / ${total}개 <span class="muted" id="ai-cost"></span></p>
    <div class="ai-bar"><i id="ai-bar"></i></div>
    <p class="muted" id="ai-now">책 정보를 모으는 중…</p>
    <div class="foot"><button class="t" data-x>그만두기</button></div></div>`;
  $("#modal-root").appendChild(back);
  let cb = null;
  $("[data-x]", back).onclick = () => { if (cb) cb(); $("[data-x]", back).disabled = true; $("#ai-now", back).textContent = "보낸 요청이 끝나면 멈춥니다…"; };
  return {
    onCancel: f => { cb = f; },
    step: (n, name, c) => {
      $("#ai-n", back).textContent = n;
      $("#ai-bar", back).style.width = (n / total * 100) + "%";
      $("#ai-now", back).textContent = name;
      if (c != null) $("#ai-cost", back).textContent = `· 지금까지 약 ${Math.max(1, Math.round(c * WON)).toLocaleString()}원`;
    },
    close: () => back.remove()
  };
}

/* ---------------------------------------------------------------- 초안 결과 창에 버튼 달기 */
function decorateDraftResult(back, left) {
  if (!left || !left.length) return;
  const foot = $(".foot", back); if (!foot) return;
  const b = document.createElement("button");
  b.className = "t ai-go"; b.id = "ai-go";
  b.textContent = `AI 로 붙이기 (${left.length}개)`;
  b.title = enabled()
    ? `쪽을 못 찾은 파일 ${left.length}개의 이름·글자와 지면 글자를 AI(${model()})에 보내 쪽과 버튼 종류를 고릅니다. 그림은 보내지 않습니다`
    : "AI 자동 배치가 꺼져 있습니다 — 눌러서 설정을 엽니다";
  b.onclick = async () => {
    if (!enabled() || !hasKey()) { openSettings(); return; }
    back.remove();
    await run(left);
  };
  foot.insertBefore(b, foot.firstChild);
  const n = document.createElement("p");
  n.className = "muted ai-note";
  n.textContent = enabled()
    ? "「AI 로 붙이기」 — 파일 이름·파일 안 글자·지면 글자만 보냅니다. 붙인 버튼은 확인하고 「채택」해야 배포용으로 내보낼 수 있습니다."
    : "AI 자동 배치는 꺼져 있습니다. 「더보기 → AI 설정」에서 켤 수 있습니다.";
  foot.insertAdjacentElement("beforebegin", n);
}

/* ---------------------------------------------------------------- 설정 창 */
function openSettings() {
  const key = ls.get(LS.key);
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal ai-set"><h3>AI 자동 배치 설정</h3>
    <label class="chk"><input type="checkbox" id="ai-on" ${enabled() ? "checked" : ""}> AI 자동 배치 쓰기</label>
    <div class="row"><label>API 키</label><input type="password" id="ai-key" autocomplete="off" placeholder="${key ? `저장됨 (${esc(key.slice(0, 7))}…) — 바꿀 때만 넣으세요` : "sk-ant- 로 시작하는 Claude API 키"}"></div>
    <div class="row"><label>모델</label><input type="text" id="ai-model" value="${esc(model())}"></div>
    <ul class="muted ai-info">
      <li>초안 만들기에서 <b>쪽을 못 찾은 파일에만</b> 씁니다. 쪽 찾기 표의 「AI로 정하기」나 결과 창의 「AI 로 붙이기」를 눌러야 보냅니다.</li>
      <li>보내는 것: 파일 이름, 파일 안 글자(앞 ${FILE_CHARS}자), 쪽마다 지면 글자(앞 ${PAGE_CHARS}자). <b>그림은 보내지 않습니다.</b></li>
      <li>API 키는 <b>이 브라우저에만</b> 저장됩니다. 프로젝트 파일·배포용 압축 파일에는 들어가지 않습니다.</li>
      <li>비용(어림): 40쪽 단원 1개 약 1,500원, 250쪽 한 권 약 5,000원. 끝나면 실제 금액을 상태줄에 보여 줍니다.</li>
    </ul>
    <div class="foot">${key ? `<button class="t danger" data-del>키 지우기</button>` : ""}<span style="flex:1"></span><button class="t" data-x>닫기</button><button class="t primary" data-ok>저장</button></div></div>`;
  $("#modal-root").appendChild(back);
  $("[data-x]", back).onclick = () => back.remove();
  const del = $("[data-del]", back);
  if (del) del.onclick = () => { ls.set(LS.key, ""); back.remove(); C().setStatus("AI API 키를 지웠습니다", "ok"); };
  $("[data-ok]", back).onclick = () => {
    const k = $("#ai-key", back).value.trim();
    if (k) ls.set(LS.key, k);
    ls.set(LS.on, $("#ai-on", back).checked ? "1" : "");
    const m = $("#ai-model", back).value.trim();
    ls.set(LS.model, m && m !== MODEL ? m : "");
    back.remove();
    if (enabled() && !hasKey()) { C().toast("API 키가 없습니다 — 키를 넣어야 AI 자동 배치를 쓸 수 있습니다", true); return; }
    C().setStatus(enabled() ? `AI 자동 배치를 켰습니다 (${model()})` : "AI 자동 배치를 껐습니다", "ok");
  };
}

function mount() {
  const menu = document.getElementById("more-menu"); if (!menu) return;
  const b = document.createElement("button");
  b.className = "t"; b.id = "btn-ai-set"; b.textContent = "✦ AI 설정";
  b.title = "AI 자동 배치 — 쪽을 못 찾은 파일을 AI 로 붙입니다";
  b.onclick = openSettings;
  menu.appendChild(b);
}
document.addEventListener("DOMContentLoaded", mount);

window.EbookAI = {
  enabled, hasKey, decorateDraftResult, run, suggest, openSettings,
  /* 시험용 */
  setTransport: fn => { transport = fn || fetchTransport; }, _bookContext: bookContext, _schema: schema
};
})();
