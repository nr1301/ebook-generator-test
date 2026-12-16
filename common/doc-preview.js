/* =========================================================================
   자료 미리보기 — 생성기 속성 패널과 교사 화면(뷰어)이 같이 쓴다 (2026-12-13 결정 3)

   - 그림·영상·소리·PDF·글(txt/html)은 브라우저가 직접 연다
   - 한글(.hwp)은 hwp.js, 파워포인트(.pptx)는 pptx-preview 로 브라우저 안에서 그린다
     → 「빠른 미리보기」: 글자는 대부분 나오지만 모양(그림·글상자·배치)은 원본과 다를 수 있다
   - 라이브러리(common/vendor/, 1.5MB)는 처음 열 때 그때 읽는다. 인터넷 없이 file:// 에서도 돈다
   - 이 파일을 지우면 미리보기만 사라지고 「받기」는 그대로 된다
   ========================================================================= */
(function () {
"use strict";
const BASE = ((document.currentScript && document.currentScript.src) || "").replace(/[^/]*$/, "");
const loaded = {};
function loadScript(src) {
  if (!loaded[src]) loaded[src] = new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = (window.__inlineSrc && window.__inlineSrc("common/" + src)) || BASE + src;   // 한 파일 판이면 HTML 안에서 (build-single)
    s.onload = () => res(); s.onerror = () => { delete loaded[src]; rej(new Error(src + " 를 읽지 못했습니다")); };
    document.head.appendChild(s);
  });
  return loaded[src];
}
const extOf = n => (String(n || "").match(/\.([^./]+)$/) || ["", ""])[1].toLowerCase();

/* 무엇으로 열지 — "image" | "video" | "audio" | "pdf" | "doc" | "hwp" | "pptx" | null(미리보기 없음) */
function kindOf(name) {
  const e = extOf(name);
  if (/^(png|jpe?g|gif|webp|svg|bmp)$/.test(e)) return "image";
  if (/^(mp4|webm|m4v|mov|ogv)$/.test(e)) return "video";
  if (/^(mp3|wav|m4a|ogg)$/.test(e)) return "audio";
  if (e === "pdf") return "pdf";
  if (/^(html?|txt)$/.test(e)) return "doc";
  if (e === "hwp") return "hwp";
  if (e === "pptx") return "pptx";
  return null;
}
const NOTE = "빠른 미리보기 — 글자는 대부분 나오지만 모양은 원본과 다를 수 있습니다. 정확한 모양은 받아서 여세요.";

async function bytesOf(src) {
  if (src instanceof Blob) return new Uint8Array(await src.arrayBuffer());
  const r = await fetch(src);
  if (!r.ok) throw new Error(`자료를 받지 못했습니다 (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

/* box 안에 그린다. src = File|Blob|주소, name = 파일 이름(확장자로 종류를 정함)
   → { ok, kind, quick(빠른 미리보기면 true), note, error } */
async function render(box, src, name) {
  const kind = kindOf(name);
  box.innerHTML = "";
  box.classList.add("dp-box");
  if (!kind) return { ok: false, kind: null, error: "이 형식은 미리보기가 없습니다" };
  const url = src instanceof Blob ? URL.createObjectURL(src) : src;
  try {
    if (kind === "image") box.innerHTML = `<img class="dp-media" src="${url}" alt="">`;
    else if (kind === "video") box.innerHTML = `<video class="dp-media" src="${url}" controls playsinline></video>`;
    else if (kind === "audio") box.innerHTML = `<audio src="${url}" controls></audio>`;
    else if (kind === "pdf" || kind === "doc") box.innerHTML = `<iframe class="dp-frame" src="${url}" title="미리보기"></iframe>`;
    else if (kind === "hwp") {
      await loadScript("vendor/hwp.min.js");
      const data = await bytesOf(src);
      const inner = document.createElement("div"); inner.className = "dp-doc dp-hwp"; box.appendChild(inner);
      new window.HWPjs.Viewer(inner, data, { type: "array" });
      if (!inner.innerText.replace(/\s+/g, "")) throw new Error("내용을 그리지 못했습니다");
      return { ok: true, kind, quick: true, note: NOTE };
    } else if (kind === "pptx") {
      await loadScript("vendor/pptx-preview.min.js");
      const data = await bytesOf(src);
      const inner = document.createElement("div"); inner.className = "dp-doc dp-pptx"; box.appendChild(inner);
      const w = Math.max(320, Math.min(1200, (box.clientWidth || 880) - 24));
      const p = window.pptxPreview.init(inner, { width: w, height: Math.round(w * 9 / 16) });
      await p.preview(data.buffer);
      return { ok: true, kind, quick: true, note: NOTE };
    }
    return { ok: true, kind, quick: false };
  } catch (e) {
    box.innerHTML = "";
    return { ok: false, kind, error: (e && e.message) || String(e) };
  }
}

window.EbookDocPreview = { render, kindOf, NOTE };
})();
