/* =========================================================================
   v0.9 「자료 폴더로 초안 만들기」 — 쪽번호 없는 파일의 쪽 찾기 (옵션 모듈)

   초안 만들기에서 이름 앞에 쪽번호가 없는 파일만 여기로 온다.
   내용·그림으로 쪽과 종류를 추정 → 애매한 것만 사람에게 보여 주고 → 규칙 이름을 붙여 돌려준다.
   돌려받은 저작기는 규칙 이름 파일과 똑같이 배치한다 (자산에는 원래 이름을 sourceName 으로 남긴다).

   - 이 파일과 index.html 의 <script> 다섯 줄(guess-read·guess-match·guess·guess-run·draft-guess)을
     지우면 깨끗이 사라지고, 초안 만들기는 쪽번호 있는 파일만 붙이는 v0.8 동작으로 돌아간다
   - vendor/opencv.js(10.8MB)는 그림·영상이 있을 때만 그때 읽는다
   - 지면 그림 준비(가장 느린 단계, guess-match.js 가 기억)와 파일별 읽기·대조 결과는 창을 닫을 때까지 기억 → 두 번째부터 빠르다
   ========================================================================= */
(function () {
"use strict";
const C = () => window.__ebookCore;
const G = () => window.EbookGuess;
const $ = (s, r) => (r || document).querySelector(s);
const esc = s => C().escapeHtml(s == null ? "" : String(s));
const IMG = /^(jpg|jpeg|png|gif|webp|bmp)$/i, VID = /^(mp4|webm|mov|m4v)$/i;
const extOf = n => (String(n).match(/\.([^.]+)$/) || ["", ""])[1].toLowerCase();

const memo = {};                      // name|size|mtime → { content, match, matchErr }
const fkey = f => `${f.name}|${f.size}|${f.lastModified}`;

function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[data-lazy="${src}"]`)) return res();
    const s = document.createElement("script");
    s.src = (window.__inlineSrc && window.__inlineSrc("authoring/" + src)) || src; s.dataset.lazy = src;   // 한 파일 판이면 HTML 안에서 (build-single)
    s.onload = () => res(); s.onerror = () => rej(new Error(src + " 를 읽지 못했습니다"));
    document.head.appendChild(s);
  });
}

async function bookPages() {
  const S = C().S, off = S.book.pageNumbering.offset, out = [];
  for (const k of Object.keys(S.pages).map(Number).sort((a, b) => a - b)) {
    let w = S.pageText[k] || [];
    if (w && !Array.isArray(w)) { try { w = JSON.parse(await w.text()).words || []; } catch (_) { w = []; } S.pageText[k] = w; }
    out.push({ printed: k + off, image: S.bgFiles[k] || null, words: w });
  }
  return out;
}

/* ---------------------------------------------------------------- 진행 창 */
function progressModal(n) {
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `
    <div class="modal gs-prog">
      <h3>쪽번호 없는 자료 ${n}개 — 쪽을 찾는 중</h3>
      <p>파일 내용과 그림을 교과서 지면과 맞춰 봅니다. 그림·영상이 많으면 몇 분 걸립니다.<br>두 번째부터는 지면 준비를 건너뛰어 더 빠릅니다.</p>
      <div class="gs-bar"><i></i></div>
      <div class="gs-msg muted">준비 중…</div>
      <div class="foot"><button class="t" data-stop>그만두고 지금까지 찾은 것 보기</button></div>
    </div>`;
  $("#modal-root").appendChild(back);
  const st = { stop: false };
  $("[data-stop]", back).onclick = () => { st.stop = true; $("[data-stop]", back).disabled = true; $(".gs-msg", back).textContent = "멈추는 중…"; };
  return {
    st,
    set(frac, msg) { $(".gs-bar i", back).style.width = Math.round(frac * 100) + "%"; if (!st.stop) $(".gs-msg", back).textContent = msg; },
    close() { back.remove(); }
  };
}

/* ---------------------------------------------------------------- 확인 창 */
const must = r => r.page == null;
const check = r => r.page != null && r.conf !== "high" && !r.touched;
function review(rows, pages, info) {
  return new Promise(resolve => {
    const urls = [];
    const back = document.createElement("div");
    back.className = "modal-back";
    const K = G().KINDS;
    const pageOpts = sel => `<option value="">— 빼기</option>` + pages.map(p => `<option value="${p.printed}"${p.printed === sel ? " selected" : ""}>${p.printed}쪽</option>`).join("");
    const btnOf = bid => (C().S.profile.buttons || []).find(b => b.id === bid);
    const kindOpts = (sel, r) => (r.ai ? `<option value="ai:${esc(r.ai.bid)}"${sel === "ai:" + r.ai.bid ? " selected" : ""}>${esc((btnOf(r.ai.bid) || {}).label || r.ai.bid)} (AI)</option>` : "")
      + Object.entries(K).map(([k, [, l]]) => `<option value="${k}"${k === sel ? " selected" : ""}>${esc(l)}</option>`).join("");
    /* AI로 정하기 — 쪽을 정해야 하는 것 + 근거가 약한 것(conf low: 대조 점수가 거의 0 이어도 첫 쪽이 잡힌다)만 보낸다. 링크 묶음 제외.
       고른 결과는 표에 채우기만 하고, 붙이는 건 「이대로 초안 만들기」 */
    const aiTargets = () => rows.filter(r => (must(r) || r.conf === "low") && !r.touched && !isLink(r) && !r.aiTried);
    let aiBusy = false;
    async function aiFill() {
      const A = window.EbookAI, list = aiTargets();
      if (!A || !list.length || aiBusy) return;
      aiBusy = true; draw();
      let res = null;
      try { res = await A.suggest(list.map(r => r.file)); } finally { aiBusy = false; }
      if (res) {
        const byFile = new Map(list.map(r => [r.file, r]));
        res.items.forEach(it => {
          const r = byFile.get(it.file); if (!r) return;
          Object.assign(r, { page: it.printed, kind: "ai:" + it.bid, conf: it.confidence === "high" ? "mid" : "low", cands: [], why: "AI: " + (it.reason || ""), aiTried: true,
            ai: { bid: it.bid, reason: it.reason, confidence: it.confidence, model: it.model } });
        });
        res.skipped.forEach(([name, why]) => { const r = list.find(x => x.file.name === name); if (r) { r.why = r.page == null ? why : `${r.why} · ${why}`; r.aiTried = !res.fatal; } });
      }
      draw();
    }
    const CONF = { high: "확실함", mid: "봐 주세요", low: "봐 주세요" };
    let showAll = false, openLinks = false;
    const isLink = r => r.kind === "smart-ppt" && must(r) && !r.touched;
    const urlKey = r => { const m = (r.content && r.content.text || "").match(/classSeq=(\d+)[^]*?detailSeq=(\d*)/); return m ? +m[1] * 1e6 + (+m[2] || 0) : 0; };
    back.innerHTML = `
      <div class="modal gs">
        <h3>쪽을 찾았습니다 — 애매한 것만 봐 주세요</h3>
        <p class="gs-sum"></p>
        <div class="gs-tools"><label class="gs-all"><input type="checkbox"> 확실한 것도 보기</label><button class="t gs-ai" data-ai hidden></button></div>
        <div class="gs-tbl"><table><thead><tr><th></th><th>파일</th><th>쪽</th><th>후보</th><th>종류</th><th>근거</th></tr></thead><tbody></tbody></table></div>
        <p class="muted gs-note"></p>
        <div class="foot"><button class="t" data-cancel>취소</button><button class="t primary" data-ok>이대로 초안 만들기</button></div>
      </div>`;
    const tb = $("tbody", back);
    function thumb(r) {
      const e = extOf(r.name);
      if (IMG.test(e)) { if (!r.url) { r.url = URL.createObjectURL(r.file); urls.push(r.url); } return `<img src="${r.url}" alt="">`; }
      return `<span class="gs-ext">${esc(VID.test(e) ? "영상" : e || "?")}</span>`;
    }
    function draw() {
      const nm = rows.filter(must).length, nc = rows.filter(check).length, nh = rows.length - nm - nc;
      $(".gs-sum", back).innerHTML = `<b>${rows.length}개</b> 중 확실함 <b>${nh}</b> · 봐 주세요 <b class="w">${nc}</b> · 쪽을 정해 주세요 <b class="b">${nm}</b>`;
      const ab = $("[data-ai]", back), na = aiTargets().length;
      ab.hidden = !window.EbookAI || (!na && !aiBusy);
      ab.disabled = aiBusy;
      ab.textContent = aiBusy ? "AI 가 고르는 중…" : `✦ AI로 정하기 (${na}개)`;
      ab.title = window.EbookAI && window.EbookAI.enabled()
        ? "쪽을 정해야 하거나 근거가 약한 파일의 이름·파일 안 글자와 지면 글자를 AI 에 보내 쪽과 종류를 고릅니다. 그림은 보내지 않습니다. 고른 결과는 이 표에 채워지고, 확인한 뒤 「이대로 초안 만들기」를 누르면 붙습니다"
        : "AI 자동 배치가 꺼져 있습니다 — 눌러서 설정을 엽니다";
      /* 순서: 쪽을 정해야 하는 것(링크 제외) → 봐 주세요 → (확실함) → 링크 묶음(접힘, 차시 순) */
      const rank = r => must(r) ? 0 : check(r) ? 1 : 2;
      const list = rows.filter(r => !isLink(r) && (showAll || must(r) || check(r) || r.touched))
        .sort((a, b) => (rank(a) - rank(b)) || ((a.page ?? 9999) - (b.page ?? 9999)) || a.name.localeCompare(b.name, "ko", { numeric: true }));
      const links = rows.filter(isLink).sort((a, b) => urlKey(a) - urlKey(b));
      const rowHtml = r => {
        const i = rows.indexOf(r);
        const cands = (r.cands || []).length > 1 ? r.cands.map(c => `<button data-i="${i}" data-p="${c}" class="${c === r.page ? "on" : ""}">${c}</button>`).join("") : "";
        const pill = r.touched ? `<span class="gs-pill done">고름</span>` : must(r) ? `<span class="gs-pill b">정해 주세요</span>` : r.ai ? `<span class="gs-pill ai">AI · 봐 주세요</span>` : `<span class="gs-pill ${r.conf === "high" ? "ok" : "w"}">${CONF[r.conf] || ""}</span>`;
        return `<tr class="${must(r) ? "need" : ""}"><td class="th">${thumb(r)}</td><td class="f" title="${esc(r.name)}">${esc(r.name)}<br>${pill}</td>
          <td><select data-i="${i}" data-k="page" aria-label="${esc(r.name)} 쪽">${pageOpts(r.page)}</select></td>
          <td class="cands">${cands}</td>
          <td><select data-i="${i}" data-k="kind" aria-label="${esc(r.name)} 종류">${kindOpts(r.kind, r)}</select></td>
          <td class="why">${esc(r.why)}</td></tr>`;
      };
      const grp = links.length ? `<tr class="gs-grp"><td colspan="6"><button class="t sm" data-links>${openLinks ? "▾" : "▸"} 스마트 PPT 링크 ${links.length}개</button>
        <span class="muted">주소만 있어서 쪽을 알 수 없습니다. 그대로 두면 빼고 만듭니다. 쪽을 넣으려면 펼치세요 (차시 순서대로 정렬).</span></td></tr>` : "";
      tb.innerHTML = (list.length ? list.map(rowHtml).join("") : (links.length ? "" : `<tr><td colspan="6" class="muted gs-empty">모두 확실합니다. 「이대로 초안 만들기」를 누르세요.</td></tr>`))
        + grp + (openLinks ? links.map(rowHtml).join("") : "");
      $(".gs-note", back).innerHTML = [
        nm ? `쪽을 정하지 않은 ${nm}개는 빼고 만듭니다. 나중에 지면 위로 끌어다 놓아도 됩니다.` : "",
        info.matchError ? `그림 대조를 하지 못했습니다 (${esc(info.matchError)}) — 그림은 글자 단서로만 찾았습니다.` : "",
        info.stopped ? "중간에 멈춰서 일부는 덜 찾았습니다." : "",
        `걸린 시간 ${info.sec}초`
      ].filter(Boolean).join(" ");
    }
    tb.addEventListener("change", e => {
      const el = e.target, r = rows[+el.dataset.i]; if (!r) return;
      if (el.dataset.k === "page") r.page = el.value ? +el.value : null; else r.kind = el.value;
      r.touched = true; draw();
    });
    tb.addEventListener("click", e => {
      if (e.target.closest("[data-links]")) { openLinks = !openLinks; draw(); return; }
      const b = e.target.closest("button[data-p]"); if (!b) return;
      const r = rows[+b.dataset.i]; r.page = +b.dataset.p; r.touched = true; draw();
    });
    $(".gs-all input", back).onchange = e => { showAll = e.target.checked; draw(); };
    $("[data-ai]", back).onclick = aiFill;
    const done = v => { urls.forEach(u => URL.revokeObjectURL(u)); back.remove(); resolve(v); };
    $("[data-cancel]", back).onclick = () => done(null);
    $("[data-ok]", back).onclick = () => done(rows);
    $("#modal-root").appendChild(back);
    draw();
    $("[data-ok]", back).focus();
  });
}

/* ---------------------------------------------------------------- 진입점
   files: 쪽번호 없는 File[] → [{ file, name: 규칙 이름 | null }] (취소면 null) */
async function run(files) {
  const pages = await bookPages();
  const rows = files.map(f => Object.assign({ file: f, name: f.name, page: null, kind: null, conf: "low", why: "", cands: [] }, memo[fkey(f)] || {}));
  const pm = progressModal(files.length);
  let info;
  try {
    if (rows.some(r => IMG.test(extOf(r.name)) || VID.test(extOf(r.name))) && !window.cv) {
      pm.set(0.02, "그림 대조 도구 읽는 중…");
      try { await loadScript("vendor/opencv.js"); } catch (e) { /* 그림 대조 없이 계속 — 결과 창에 알림 */ }
    }
    info = await window.EbookGuessRun.run(pages, rows, {
      onProgress: (f, m) => pm.set(f, m),
      onUpdate: res => rows.forEach(r => { const e = res[r.name]; if (e) Object.assign(r, { kind: e.kind, page: e.page, conf: e.conf, why: e.why, cands: e.cands }); }),
      stopped: () => pm.st.stop,
      keepPrep: true,
      prep: (withImg, onP) => window.EbookGuessMatch.preparePagesCached(withImg, onP)
    });
  } catch (e) {
    info = { sec: 0, stopped: true, matchError: e.message || String(e) };
  } finally { pm.close(); }
  rows.forEach(r => { if (r.content) memo[fkey(r.file)] = { content: r.content, match: r.match, matchErr: r.matchErr }; });

  const got = await review(rows, pages, info);
  if (!got) return null;
  const isAi = r => r.ai && r.kind === "ai:" + r.ai.bid;
  const names = G().ruleNames(got.filter(r => r.page != null && r.kind && !isAi(r)).map(r => ({ name: r.name, page: r.page, kind: r.kind })));
  /* AI 가 고른 버튼 그대로인 줄 — 결과 창 「AI 로 붙이기」와 같게 「쪽_코드_원래이름.확장자」(버튼 이름 = 원래 파일 이름).
     손대지 않은 줄은 AI 표시(점선·채택)까지 넘긴다 */
  got.filter(r => r.page != null && isAi(r)).forEach(r => {
    const b = (C().S.profile.buttons || []).find(x => x.id === r.ai.bid) || {};
    const dot = r.name.lastIndexOf("."), stem = dot > 0 ? r.name.slice(0, dot) : r.name, ext = dot > 0 ? r.name.slice(dot) : "";
    names[r.name] = `${r.page}_${b.fileCode ? b.fileCode + "_" : ""}${stem}${ext}`;
  });
  /* 그림이 그 쪽에서 찾아졌으면 지면 위 자리(box)도 넘긴다 — 자리 잡기(auto-place.js)가 다시 대조하지 않게 */
  const boxOf = r => { const m = (r.match || []).find(x => x.printed === r.page && x.box); return m ? m.box : null; };
  return got.map(r => ({ file: r.file, name: names[r.name] || null, box: boxOf(r),
    ai: r.page != null && isAi(r) ? Object.assign({}, r.ai, { mark: !r.touched }) : null }));
}

window.EbookDraftGuess = { run, _memo: memo };
})();
