/* e-book 생성기 — 이름 없는 자료의 쪽·종류 추정
 *
 * 입력: 지면(쪽번호·글자), 자료 내용(guess-read.js), 그림 대조 결과(guess-match.js)
 * 출력: 파일마다 { kind, page, conf: high|mid|low, why, cands:[쪽…] }
 *
 * 단서 (AI 없이 계산만):
 *   ① 자료 속 쪽 표기   「교과서 16쪽」 「교과서 11~15쪽」 「[1단원] 29쪽-1」
 *   ② 지면 그림과 대조   그림·영상 장면
 *   ③ 지면 구조         「학습 목표」 쪽 = 소단원 시작, 「이 단원을 배우면」 = 대단원 도입, 객관식 보기가 몰린 쪽 = 단원 마무리 문제
 *   ④ 지면 글자와 대조   위 셋이 없을 때 (3글자 조각 TF-IDF)
 * 2026-10-18 정보1 1단원 자료 133개(이름 지움)로 맞춘 규칙. 다른 교과에서 다시 재야 한다.
 * 2026-12-14 한 권 전체(정보1 256쪽·자료 549개)로 넓힘 — 1단원용 규칙은 「책 전체에서 처음 나오는 쪽」을 썼기 때문에
 *   「이 책의 구성과 특징」(4~5쪽)에 단원 자료 36개가 몰렸다. 그래서
 *   · 단원을 여럿으로 나눈다(「이 단원을 배우면」 쪽 = 단원 도입, 그 앞쪽 = 단원 미리보기). 구성과 특징·차례·부록·찾아보기는 쪽 후보에서 뺀다
 *   · 파일 이름·첫머리의 단원 번호(Ⅱ단원, 평가문제 3단원, 2-1-1단원)로 그 단원 안에서만 고른다
 *   · 평가 문제·문제은행 = 그 단원 마지막 객관식 묶음 첫 쪽, 수행평가 = 그 단원 「수행 평가」 쪽
 *   · 파일 이름의 「28쪽」은 쪽 표기로 쓴다
 */
(function (root) {
  "use strict";
  const nz = s => String(s || "").replace(/\s+/g, "");

  // 자료 성격 → 규칙 이름에 쓸 자료코드·이름 (프로파일과 상관없는 일반 이름)
  const KINDS = {
    "textbook-pdf": ["TG", "교과서 PDF"], "guide-pdf": ["TG", "지도서 PDF"], "class-ppt": ["PT", "수업 PPT"],
    "smart-ppt": ["EX", "스마트 PPT"], "concept-note": ["WS", "개념 정리"], "worksheet": ["WS", "학습 활동지"],
    "perf-sheet": ["WS", "수행평가 활동지"], "perf-task": ["WS", "수행평가"], "project-report": ["WS", "프로젝트 보고서"],
    "eval-items": ["AN", "평가 문제"], "item-bank": ["AN", "문제은행"], "animation": ["VD", "애니메이션"],
    "figure": ["IM", "그림 보기"], "entry": ["EX", "엔트리 예제"], "etc": ["", "자료"],
  };
  const IMG = /^(jpg|jpeg|png|gif|webp|bmp)$/, VID = /^(mp4|webm|mov|m4v)$/;

  function kindOf(c) {
    const e = c.ext, t = c.text || "", h = nz(t.slice(0, 400));
    if (IMG.test(e)) return "figure";
    if (VID.test(e)) return "animation";
    if (e === "ent") return "entry";
    if (e === "url") return "smart-ppt";
    if (e === "pptx" || e === "ppt") return "class-ppt";
    if (e === "pdf") {
      if ((c.pages || 0) >= 10) return /지도|핵심아이디어|성취기준/.test(nz(t.slice(0, 3000))) ? "guide-pdf" : "textbook-pdf";
      return "worksheet";
    }
    if (e === "hwp" || e === "hwpx" || e === "docx") {
      if (h.includes("문제은행")) return "item-bank";
      if (h.includes("마무리문제") || h.includes("평가문제")) return "eval-items";
      if (h.includes("개념") && h.includes("정리")) return "concept-note";
      if (h.includes("프로젝트보고서")) return "project-report";
      if (h.includes("수행평가")) return "perf-task";
      if (h.includes("활동지")) return "perf-sheet";
      return "worksheet";
    }
    return "etc";
  }

  /* ---------- 지면 구조 ---------- */
  function structure(pages) {
    const P = pages.map(p => p.printed).sort((a, b) => a - b), T = {};
    pages.forEach(p => T[p.printed] = (p.words || []).map(w => w.t).join(" "));
    const Z = {}; P.forEach(p => Z[p] = nz(T[p]));
    // 단원 도입 = 「이 단원을 배우면」 (「이 책의 구성과 특징」 쪽에도 이 말이 나와서 뺀다)
    const openers = P.filter(p => Z[p].includes("이단원을배우면") && !/^이책의구성/.test(Z[p]));
    const first = openers[0], last = openers[openers.length - 1];
    const back = first == null ? null : P.find(p => p > last && /^(부록|정답|찾아보기)/.test(Z[p].slice(0, 12)));
    const endOf = i => i + 1 < openers.length ? openers[i + 1] - 2 : (back != null ? back - 1 : P[P.length - 1]);
    // 본문 = 첫 단원 미리보기 쪽부터 부록 앞까지 (단원이 안 잡히면 전부)
    const body = p => first == null || (p >= first - 1 && (back == null || p < back));
    const isQ = p => (T[p].match(/[①②③④⑤]/g) || []).length >= 8;
    const units = openers.map((o, i) => {
      const start = i === 0 ? o - 1 : o - 1, end = endOf(i), inU = P.filter(p => p >= start && p <= end);
      // 마무리 문제 = 단원 안 마지막 객관식 묶음의 첫 쪽 (중간의 정리 퀴즈는 건너뜀)
      const q = inU.filter(isQ); let review = null;
      for (let k = q.length - 1; k >= 0; k--) { if (k === q.length - 1 || q[k + 1] - q[k] <= 1) review = q[k]; else break; }
      const perf = inU.find(p => Z[p].slice(0, 30).includes("수행평가")) ?? inU.find(p => Z[p].includes("수행평가")) ?? null;
      return { n: i + 1, opener: o, start, end, review: review ?? end, perf };
    });
    const lesson = P.filter(p => body(p) && Z[p].includes("학습목표"));
    const unit = first ?? P[0];
    const q = P.filter(p => body(p) && isQ(p));
    return { P, T, lesson, unit, review: units.length ? units[0].review : (q.length ? q[0] : P[P.length - 1]), units, body };
  }
  /* 파일 이름·첫머리의 단원 번호 → 1부터. 「2-1-1단원」은 앞 숫자, 로마 숫자 Ⅰ~Ⅹ, 「3단원」 */
  const ROMAN = "ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ";
  function unitNo(s) {
    s = String(s || "");
    let m = s.match(/(\d)\s*-\s*\d\s*-\s*\d\s*단원/); if (m) return +m[1];
    m = s.match(/([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ])\s*(?:[.\-]|단원)/); if (m) return ROMAN.indexOf(m[1]) + 1;
    m = s.match(/(\d{1,2})\s*단원/); if (m) return +m[1];
    return null;
  }

  /* ---------- 글자 대조 (3글자 조각 TF-IDF) ---------- */
  function grams(s) { s = nz(s); const m = new Map(); for (let i = 0; i + 3 <= s.length; i++) { const g = s.slice(i, i + 3); m.set(g, (m.get(g) || 0) + 1); } return m; }
  function textIndex(S) {
    const G = {}, DF = new Map();
    for (const p of S.P) { G[p] = grams(S.T[p]); for (const g of G[p].keys()) DF.set(g, (DF.get(g) || 0) + 1); }
    const N = S.P.length, vec = m => { const v = new Map(); let n2 = 0; for (const [g, c] of m) { const w = (1 + Math.log(c)) * Math.log(1 + N / (1 + (DF.get(g) || 0))); v.set(g, w); n2 += w * w; } return { v, n: Math.sqrt(n2) }; };
    const PV = {}; for (const p of S.P) PV[p] = vec(G[p]);
    return t => {
      const q = vec(grams(t)); if (!q.n) return [];
      return S.P.map(p => { let s = 0; for (const [g, w] of q.v) { const x = PV[p].v.get(g); if (x) s += w * x; } return { printed: p, s: PV[p].n ? s / (q.n * PV[p].n) : 0 }; }).sort((a, b) => b.s - a.s);
    };
  }

  /* ---------- 자료 속 쪽 표기 ---------- */
  function mentions(t, S) {
    const set = new Set(S.P), m = [];
    for (const x of t.matchAll(/교과서\s*(\d{1,3})\s*(?:~\s*\d{1,3})?\s*쪽/g)) m.push(+x[1]);
    for (const x of t.matchAll(/\[\d\s*단원\]\s*(\d{1,3})\s*(?:~\s*\d{1,3})?\s*쪽/g)) m.push(+x[1]);
    return m.filter(x => set.has(x));
  }
  const mode = a => { const c = new Map(); a.forEach(x => c.set(x, (c.get(x) || 0) + 1)); return [...c].sort((p, q) => q[1] - p[1])[0][0]; };

  /* ---------- 본체 ---------- */
  // files: [{ name, content, match? (그림 대조 결과), lookup? (온라인 조회 쪽) }]
  function estimate(pages, files) {
    const S = structure(pages), sim = textIndex(S), L = S.lesson;
    const lessonOf = p => L.length ? (p < L[0] ? L[0] : Math.max(...L.filter(l => l <= p))) : p;
    // 소단원 범위: 자료들 속 「교과서 A~B쪽」
    const ranges = {};
    for (const f of files) for (const x of (f.content.text || "").matchAll(/교과서\s*(\d{1,3})\s*~\s*(\d{1,3})\s*쪽/g)) { const a = +x[1], b = +x[2]; if (L.includes(a)) ranges[a] = Math.max(ranges[a] || 0, b); }
    const lessonEnd = l => ranges[l] || ((L.find(x => x > l) || S.P[S.P.length - 1] + 1) - 1);
    // 활동지 머리의 「1-02.」(중단원-소단원) → 소단원 차례
    const codesFrom = fs => [...new Set(fs.flatMap(f => [...(f.content.text || "").slice(0, 600).matchAll(/(\d)-(\d{2})\./g)].map(x => x[1] + "-" + x[2])))].sort();
    const codes = codesFrom(files);
    const codesOf = n => codesFrom(files.filter(f => (unitNo(f.name) ?? unitNo((f.content.text || "").slice(0, 600))) === n));
    // 학교급 — 파일 이름에 적힌 초등·중등·고등 중 가장 많은 것을 이 책의 학교급으로 본다.
    // 다른 학교급이 적힌 자료는 다른 책 자료로 보고 붙이지 않는다 (2026-12-14 정보1: 「고등정보」 문제은행 3개가 5단원에 「확실함」으로 붙었다)
    const lvOf = n => { const m = String(n).match(/(초등|중등|중학|고등)/); return m ? (m[1] === "중학" ? "중등" : m[1]) : null; };
    const lvCnt = {}; files.forEach(f => { const l = lvOf(f.name); if (l) lvCnt[l] = (lvCnt[l] || 0) + 1; });
    const lvTop = Object.entries(lvCnt).sort((a, b) => b[1] - a[1]);
    const bookLv = lvTop.length && (lvTop.length === 1 || lvTop[0][1] >= 2 * lvTop[1][1]) ? lvTop[0][0] : null;
    const out = {};
    for (const f of files) {
      const c = f.content, t = c.text || "", k = kindOf(c);
      let r = { kind: k, page: null, conf: "low", why: "", cands: [] };
      // 단원 — 이름에서 먼저, 없으면 자료 첫머리에서 (단원이 여럿인 책일 때만)
      const un = S.units.length > 1 ? (unitNo(f.name) ?? unitNo(t.slice(0, 600))) : null;
      const U = un != null ? S.units[un - 1] || null : null;
      const uTag = U ? ` (${un}단원)` : "";
      const inScope = p => S.body(p) && (!U || (p >= U.start && p <= U.end));
      // 파일 이름의 「28쪽」
      const nameP = (f.name.match(/(\d{1,3})\s*쪽/) || [])[1];
      if (k === "figure" || k === "animation") {
        // 본문 쪽에서 찾은 것이 있으면 그것만 (부록·찾아보기·차례에도 같은 그림이 다시 실려 있어서 — 정보1 224·242쪽)
        const m0 = f.match || [], mb = m0.filter(x => inScope(x.printed)), m = mb.length ? mb : m0;
        if (k === "figure" && m.length) {
          const a = m[0], b = m[1];
          r.page = a.printed; r.cands = m.slice(0, 3).map(x => x.printed);
          r.conf = a.ncc >= 0.85 && (!b || a.ncc - b.ncc >= 0.04) ? "high" : a.ncc >= 0.45 || a.inl >= 40 ? "mid" : "low";
          r.why = `지면 그림과 화소 비교 ${a.ncc.toFixed(2)}` + (b ? ` (다른 쪽 ${b.ncc.toFixed(2)})` : "");
        } else if (m.length) {
          const a = m[0], b = m[1]; r.page = a.printed; r.cands = m.slice(0, 3).map(x => x.printed);
          r.conf = a.score >= 1.0 && (!b || a.score >= 1.5 * b.score) ? "high" : "mid";
          r.why = `영상 장면과 지면 그림 대조 ${a.score}`;
        } else r.why = f.matchErr || "지면에서 같은 그림을 찾지 못함";
      } else if (k === "smart-ppt") {
        if (f.lookup) { r.page = f.lookup; r.conf = "high"; r.why = "스마트 PPT 차시 조회(온라인)"; }
        else r.why = "링크 주소만 있음 — 차시 쪽 조회가 필요합니다";
      } else if (k === "textbook-pdf" || k === "guide-pdf") {
        Object.assign(r, { page: U ? U.opener : S.unit, conf: "high", why: "단원 전체 자료 → 대단원 도입 쪽" + uTag });
      } else if (k === "eval-items" || k === "item-bank") {
        if (U || S.units.length <= 1) Object.assign(r, { page: U ? U.review : S.review, conf: "high", why: "평가 자료 → 단원 마무리 문제 첫 쪽" + uTag });
        else Object.assign(r, { page: S.review, conf: "low", why: "평가 자료인데 몇 단원인지 몰라 첫 단원 마무리 문제 쪽에 둠 — 확인하세요" });
      } else {
        const m = mentions(t, S);
        if (nameP != null && S.P.includes(+nameP)) m.unshift(+nameP, +nameP);
        if (m.length) {
          if (k === "class-ppt" || k === "concept-note") { r.page = mode(m.map(lessonOf)); r.why = `자료 속 「교과서 N쪽」 ${[...new Set(m)].sort((a, b) => a - b).slice(0, 4).join("·")} → 소단원 시작 쪽`; }
          else { r.page = mode(m); r.why = `자료 속 쪽 표기 ${[...new Set(m)].slice(0, 3).join("·")}쪽`; }
          r.conf = "high";
        }
        if (r.page == null && k === "perf-sheet") {
          // 차시 번호(「1-01.」)는 단원마다 1부터 다시 센다 — 이름에 단원이 있으면 그 단원의 자료·소단원끼리만 맞춘다
          // (2026-12-15 정보1: Ⅱ·Ⅴ단원 활동지가 책 전체 순서로 읽혀 1단원 15·21쪽에 붙었다)
          const x = t.slice(0, 600).match(/(\d)-(\d{2})\./);
          const cs = U ? codesOf(un) : codes, LL = U ? L.filter(l => l >= U.start && l <= U.end) : L;
          const i = x ? cs.indexOf(x[1] + "-" + x[2]) : -1;
          if (i >= 0 && LL[i] != null) { const e = lessonEnd(LL[i]); Object.assign(r, { page: e, conf: "mid", why: `활동지 머리 차시 「${x[1]}-${x[2]}」 → ${LL[i]}~${e}쪽 소단원의 마무리 활동 쪽` + uTag }); }
        }
        if (r.page == null && k === "perf-task") {
          const hit = U ? U.perf : S.units.length > 1 ? null : S.P.find(p => S.body(p) && nz(S.T[p]).includes("수행평가"));
          if (hit != null) Object.assign(r, { page: hit, conf: U ? "high" : "mid", why: "「수행 평가」가 적힌 지면" + uTag });
        }
        if (r.page == null && t.trim()) {
          const s = sim(t).filter(x => inScope(x.printed));
          if (s.length) { const a = s[0], b = s[1] || { s: 0 }; r.page = a.printed; r.cands = s.slice(0, 3).map(x => x.printed);
            r.conf = a.s >= 0.25 && a.s >= 1.5 * b.s ? "high" : a.s >= 0.12 ? "mid" : "low"; r.why = `지면 글자와 대조 ${a.s.toFixed(2)} (다음 ${b.s.toFixed(2)})`; }
        }
        if (r.page == null) r.why = c.err ? `파일을 읽지 못함 (${c.err})` : "단서를 찾지 못함";
      }
      if (!r.cands.length && r.page != null) r.cands = [r.page];
      const lv = lvOf(f.name);
      if (bookLv && lv && lv !== bookLv) Object.assign(r, { page: null, conf: "low", cands: [], why: `이 책은 ${bookLv} 자료인데 「${lv}」이 적힌 파일이라 붙이지 않음 — 다른 책 자료인지 확인하세요` });
      out[f.name] = r;
    }
    nameUnitRule(S, files, out);
    return { results: out, structure: { lessons: L, unit: S.unit, review: S.review, ranges } };
  }

  /* 이름 속 단원 번호 알아내기 (나리님 결정 2026-12-14: 교과 설정에 적지 않고 자동으로)
     「MINimg1012」처럼 글자+숫자로만 된 이름에서, 확실하게 붙은 자료들의 단원이 이름의 첫 숫자와 맞는지 센다.
     10개 이상이고 90% 이상 맞으면 같은 이름 꼴의 덜 확실한 자료는 그 단원 안의 후보에서 고른다.
     정보1: 확실한 그림 183개가 모두 맞았고, 「봐 주세요」 30개가 다른 단원에 붙어 있었다 */
  function nameUnitRule(S, files, out) {
    if (S.units.length < 2) return;
    const unitOfPage = p => { const u = S.units.find(u => p >= u.start && p <= u.end); return u ? u.n : null; };
    const key = n => { const m = String(n).match(/^([A-Za-z]{2,})(\d)\d{2,}(?:[-_][\w]+)?\.\w+$/); return m ? [m[1], +m[2]] : null; };
    const stat = {};
    for (const f of files) {
      const kk = key(f.name), r = out[f.name];
      if (!kk || !r || r.conf !== "high" || r.page == null) continue;
      const u = unitOfPage(r.page); if (u == null) continue;
      const s = stat[kk[0]] = stat[kk[0]] || { n: 0, ok: 0 }; s.n++; if (u === kk[1]) s.ok++;
    }
    for (const f of files) {
      const kk = key(f.name), r = out[f.name], s = kk && stat[kk[0]];
      // 「확실함」도 이름의 단원과 다르면 다시 본다 — 같은 장면이 두 단원에 실린 영상(정보1 MINani40101 → 18쪽)
      if (!s || s.n < 10 || s.ok < 0.9 * s.n || !r) continue;
      const U = S.units[kk[1] - 1]; if (!U) continue;
      const inU = p => p >= U.start && p <= U.end;
      if (r.page != null && inU(r.page)) continue;
      const alt = (f.match || []).filter(x => inU(x.printed)), tag = `이름 규칙 ${kk[0]}${kk[1]}… = ${kk[1]}단원 (확실한 자료 ${s.n}개 중 ${s.ok}개 일치)`;
      if (alt.length) Object.assign(r, { page: alt[0].printed, cands: alt.slice(0, 3).map(x => x.printed), conf: "mid", why: `${r.why} → ${tag} — ${kk[1]}단원 안에서 고름` });
      else if (r.page != null) Object.assign(r, { conf: r.conf === "high" ? "mid" : "low", why: `${r.why} — ${tag}인데 그 단원에서 같은 그림을 찾지 못함, 확인하세요` });
    }
  }

  // 규칙 이름 {쪽}_{코드}_{이름}[ n].ext — 같은 쪽·같은 이름이 여럿이면 번호
  function ruleNames(list) {   // list: [{name, page, kind, cms?}]
    const groups = {};
    for (const x of list) { if (x.page == null) continue; const key = x.page + "|" + x.kind; (groups[key] = groups[key] || []).push(x); }
    const out = {};
    for (const g of Object.values(groups)) g.forEach((x, i) => {
      const [code, label] = KINDS[x.kind] || KINDS.etc, ext = (x.name.match(/\.[^.]+$/) || [""])[0];
      const num = g.length > 1 ? " " + (i + 1) : "";
      out[x.name] = `${x.page}_${code ? code + "_" : ""}${label}${num}${x.cms ? "_@" + x.cms : ""}${ext}`;
    });
    return out;
  }

  root.EbookGuess = { estimate, ruleNames, kindOf, KINDS, _structure: structure, _unitNo: unitNo };
})(typeof window !== "undefined" ? window : globalThis);
