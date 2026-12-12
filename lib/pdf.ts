"use client";
// PDF helpers used by the reader and the admin (browser only).
import type { Hot } from "./types";
import { isVideoUrl } from "./util";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PdfDoc = any; // pdf.js document
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PdfPage = any;

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

/** Load pdf.js only when it is needed (keeps the home page light). */
export function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((m) => {
      const lib = ((m as unknown as { default?: typeof m }).default || m) as typeof m;
      lib.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.js";
      return lib;
    });
  }
  return pdfjsPromise;
}

/**
 * Every link on a page, found automatically:
 *  - real links inside the PDF (websites, email links and "go to page" / contents links), and
 *  - web addresses and email addresses that are only printed as text (www.company.ca, name@company.ca).
 */
export async function pdfLinks(pdf: PdfDoc, page: PdfPage): Promise<Hot[]> {
  const base = page.getViewport({ scale: 1 });
  const anns = await page.getAnnotations({ intent: "display" }).catch(() => []);
  const out: Hot[] = [];
  const boxOf = (rect: number[]) => {
    const [x1, y1, x2, y2] = base.convertToViewportRectangle(rect);
    return { x: Math.min(x1, x2) / base.width, y: Math.min(y1, y2) / base.height, w: Math.abs(x2 - x1) / base.width, h: Math.abs(y2 - y1) / base.height };
  };
  for (const a of anns) {
    if (a.subtype !== "Link") continue;
    const box = { ...boxOf(a.rect), fromPdf: true, src: "pdf" as const };
    if (box.w <= 0 || box.h <= 0) continue;
    if (a.url && /^(https?:|mailto:)/i.test(a.url)) {
      out.push({ ...box, url: a.url, kind: isVideoUrl(a.url) ? "video" : "link", video_mode: "overlay" });
    } else if (a.dest) {
      try {
        const d = typeof a.dest === "string" ? await pdf.getDestination(a.dest) : a.dest;
        if (d && d[0] != null) {
          const idx = typeof d[0] === "number" ? d[0] : await pdf.getPageIndex(d[0]);
          out.push({ ...box, kind: "page", target_page: idx + 1 });
        }
      } catch { /* ignore broken links */ }
    }
  }
  try { out.push(...(await textLinks(page, base, out))); } catch { /* text could not be read */ }
  return out;
}

// ---------- web and email addresses printed as text ----------
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'“”‘’()[\]{}|]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|ca|org|net|io|ai|co|us|eu|info|biz|app|news|media|gov|edu|tv|me|online|store|shop)\b(?:\/[^\s<>"'“”‘’()[\]{}|]*)?/gi;

type Seg = { start: number; end: number; x: number; y: number; w: number; h: number };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function textLinks(page: PdfPage, base: any, existing: Hot[]): Promise<Hot[]> {
  const tc = await page.getTextContent();
  // put the page's text back together line by line, remembering where each piece sits
  const lines: { text: string; segs: Seg[] }[] = [];
  let cur: { text: string; segs: Seg[] } | null = null, lastY = NaN, lastEnd = NaN;
  for (const it of tc.items as { str?: string; transform: number[]; width: number; height: number; hasEOL?: boolean }[]) {
    if (typeof it.str !== "string") continue;
    const t = it.transform;
    if (Math.abs(t[1]) > 0.01 || Math.abs(t[2]) > 0.01) { cur = null; continue; } // skip rotated text
    const h = it.height || Math.hypot(t[2], t[3]) || 10;
    const x = t[4], y = t[5];
    const newLine = !cur || Math.abs(y - lastY) > h * 0.5 || x < lastEnd - h;
    if (newLine) { cur = { text: "", segs: [] }; lines.push(cur); }
    else if (x - lastEnd > h * 0.25 && !/\s$/.test(cur!.text) && it.str && !/^\s/.test(it.str)) cur!.text += " ";
    if (it.str) { cur!.segs.push({ start: cur!.text.length, end: cur!.text.length + it.str.length, x, y, w: it.width, h }); cur!.text += it.str; }
    lastY = y; lastEnd = x + it.width;
    if (it.hasEOL) cur = null;
  }
  const found: Hot[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const taken: [number, number][] = [];
    const matches: { s: number; e: number; url: string }[] = [];
    for (const m of line.text.matchAll(EMAIL_RE)) {
      const e = m[0].replace(/[.,;:]+$/, "");
      matches.push({ s: m.index!, e: m.index! + e.length, url: "mailto:" + e.toLowerCase() }); taken.push([m.index!, m.index! + e.length]);
    }
    for (const m of line.text.matchAll(URL_RE)) {
      const s = m.index!, shown = m[0].replace(/[.,;:!?'"”’]+$/, "");
      if (taken.some(([a, b]) => s < b && s + shown.length > a)) continue; // part of an email
      if (s > 0 && /[@\w.-]/.test(line.text[s - 1]) && !/^(https?:|www\.)/i.test(shown)) continue;
      if (/^www\.$/i.test(shown) || shown.length < 5) continue;
      const url = /^https?:/i.test(shown) ? shown : "https://" + shown;
      try { new URL(url); } catch { continue; }
      matches.push({ s, e: s + shown.length, url });
    }
    for (const m of matches) {
      const end = m.e;
      // the area the text covers
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const g of line.segs) {
        if (g.end <= m.s || g.start >= end) continue;
        const len = Math.max(1, g.end - g.start);
        const a = Math.max(m.s, g.start) - g.start, b = Math.min(end, g.end) - g.start;
        x1 = Math.min(x1, g.x + (g.w * a) / len); x2 = Math.max(x2, g.x + (g.w * b) / len);
        y1 = Math.min(y1, g.y - g.h * 0.25); y2 = Math.max(y2, g.y + g.h * 0.9);
      }
      if (!isFinite(x1) || x2 - x1 <= 0) continue;
      const [vx1, vy1, vx2, vy2] = base.convertToViewportRectangle([x1, y1, x2, y2]);
      const box = { x: Math.min(vx1, vx2) / base.width, y: Math.min(vy1, vy2) / base.height, w: Math.abs(vx2 - vx1) / base.width, h: Math.abs(vy2 - vy1) / base.height };
      const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
      if (existing.some((l) => cx >= l.x && cx <= l.x + l.w && cy >= l.y && cy <= l.y + l.h)) continue; // already a real link
      const key = m.url + "@" + box.x.toFixed(3) + "," + box.y.toFixed(3);
      if (seen.has(key)) continue; seen.add(key);
      found.push({ ...box, url: m.url, kind: isVideoUrl(m.url) ? "video" : "link", video_mode: "overlay", fromPdf: true, src: "text" });
    }
  }
  return found;
}

export type ThumbStrip = { setActive(nums: number[]): void; setBadge(n: number, text: string): void; destroy(): void };

/** A strip of small page pictures that draw themselves as they scroll into view. */
export function thumbStrip(
  container: HTMLElement,
  pdf: PdfDoc | null,
  opts: { width?: number; aspect?: number; urls?: string[] | null; count?: number; onPick?: (n: number) => void; scrollActive?: boolean } = {}
): ThumbStrip {
  const width = opts.width || 96, aspect = opts.aspect || 11 / 8.5;
  container.innerHTML = "";
  const els: Record<number, HTMLButtonElement> = {};
  const io = new IntersectionObserver((entries) => entries.forEach(async (en) => {
    if (!en.isIntersecting) return;
    const el = en.target as HTMLElement; io.unobserve(el);
    if (opts.urls) {
      const im = new Image(); im.src = opts.urls[+el.dataset.n! - 1]; im.alt = ""; im.style.width = width + "px"; im.style.display = "block"; im.decoding = "async";
      im.onload = () => el.querySelector(".th-img")?.replaceWith(im);
      return;
    }
    try {
      const page = await pdf.getPage(+el.dataset.n!);
      const v = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: (width * 1.6) / v.width });
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height; c.style.width = width + "px";
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      el.querySelector(".th-img")?.replaceWith(c);
    } catch { /* page could not be drawn */ }
  }), { root: container, rootMargin: "400px" });
  const total = opts.count || pdf?.numPages || 0;
  for (let n = 1; n <= total; n++) {
    const el = document.createElement("button");
    el.type = "button"; el.className = "thumb"; el.dataset.n = String(n);
    el.innerHTML = `<div class="th-img" style="width:${width}px;aspect-ratio:${1 / aspect}"></div><span class="th-n">${n}</span><span class="th-badge"></span>`;
    el.onclick = () => opts.onPick && opts.onPick(n);
    container.appendChild(el); els[n] = el; io.observe(el);
  }
  return {
    setActive(nums) {
      Object.values(els).forEach((e) => e.classList.toggle("on", nums.includes(+e.dataset.n!)));
      const f = els[nums[0]];
      if (f && opts.scrollActive !== false) f.scrollIntoView({ block: "nearest", inline: "center" });
    },
    setBadge(n, text) {
      if (els[n]) { const b = els[n].querySelector(".th-badge") as HTMLElement; b.textContent = text || ""; b.style.display = text ? "block" : "none"; }
    },
    destroy() { io.disconnect(); container.innerHTML = ""; },
  };
}
