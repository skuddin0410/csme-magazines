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

/** Links already inside the PDF: website links and "go to page" (table of contents) links. */
export async function pdfLinks(pdf: PdfDoc, page: PdfPage): Promise<Hot[]> {
  const base = page.getViewport({ scale: 1 });
  const anns = await page.getAnnotations({ intent: "display" }).catch(() => []);
  const out: Hot[] = [];
  for (const a of anns) {
    if (a.subtype !== "Link") continue;
    const [x1, y1, x2, y2] = base.convertToViewportRectangle(a.rect);
    const box = {
      x: Math.min(x1, x2) / base.width, y: Math.min(y1, y2) / base.height,
      w: Math.abs(x2 - x1) / base.width, h: Math.abs(y2 - y1) / base.height, fromPdf: true,
    };
    if (box.w <= 0 || box.h <= 0) continue;
    if (a.url && /^https?:/i.test(a.url)) {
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
  return out;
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
