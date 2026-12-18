// Reads a magazine's contents page and turns each entry ("Leadership Lessons … 24")
// into a "go to page" link. Printed page numbers often differ from PDF page numbers
// (the cover and inside cover usually aren't numbered), so the difference ("shift")
// is worked out from the page numbers printed in the page margins.
import type { Box, TextLine } from "./pdf";

export type ContentsEntry = { title: string; printed: number; box: Box };
export type ContentsResult = {
  page: number;          // PDF page that holds the contents
  entries: ContentsEntry[];
  shift: number;         // PDF page = printed page + shift
  sure: boolean;         // true when the shift and the entries look reliable
};

const HEADING = /\b(contents|table of contents|in this issue|inside this issue|inside|what'?s inside)\b/i;
const NUM_ONLY = /^\s*(?:p\.?\s*|page\s*)?(\d{1,3})\s*$/i;
const NUM_FIRST = /^\s*(\d{1,3})\s*[.|:–—-]?\s+([A-Za-z“"‘'][^]{2,})$/;
const NUM_LAST = /^\s*([A-Za-z“"‘'][^]{2,}?)[\s.·…_|–—-]+(?:p\.?\s*)?(\d{1,3})\s*$/i;

const letters = (t: string) => (t.match(/[A-Za-z]/g) || []).length;
const union = (a: Box, b: Box): Box => {
  const x1 = Math.min(a.x, b.x), y1 = Math.min(a.y, b.y);
  return { x: x1, y: y1, w: Math.max(a.x + a.w, b.x + b.w) - x1, h: Math.max(a.y + a.h, b.y + b.h) - y1 };
};
const pad = (b: Box, p = 0.004): Box => ({ x: Math.max(0, b.x - p), y: Math.max(0, b.y - p), w: Math.min(1, b.w + p * 2), h: Math.min(1, b.h + p * 2) });
const clean = (t: string) => t.replace(/\s+/g, " ").replace(/^[\s.·…_|–—-]+|[\s.·…_|–—-]+$/g, "").trim();

/** Entries on one page. */
export function readEntries(lines: TextLine[], numPages: number): ContentsEntry[] {
  const max = numPages + 20;
  const out: ContentsEntry[] = [];
  const used = new Set<number>();
  const isTitle = (l: TextLine) => letters(l.text) >= 3 && !HEADING.test(l.text.trim()) && !NUM_ONLY.test(l.text);
  // 1) number and title on the same line
  lines.forEach((l, k) => {
    const t = l.text.trim();
    let m = t.match(NUM_FIRST);
    if (m && +m[1] >= 1 && +m[1] <= max && letters(m[2]) >= 3) { out.push({ title: clean(m[2]), printed: +m[1], box: pad(l.box) }); used.add(k); return; }
    m = t.match(NUM_LAST);
    if (m && +m[2] >= 1 && +m[2] <= max && letters(m[1]) >= 3 && !/\b(19|20)\d\d$/.test(t)) { out.push({ title: clean(m[1]), printed: +m[2], box: pad(l.box) }); used.add(k); }
  });
  // 2) a number on its own, with its title beside it or just below it
  lines.forEach((l, k) => {
    if (used.has(k)) return;
    const m = l.text.match(NUM_ONLY); if (!m) return;
    const n = +m[1]; if (n < 1 || n > max) return;
    const b = l.box, lh = Math.max(b.h, 0.008);
    let best = -1, bestD = Infinity;
    lines.forEach((o, j) => {
      if (j === k || used.has(j) || !isTitle(o)) return;
      const ob = o.box;
      const sameRow = Math.abs((ob.y + ob.h / 2) - (b.y + b.h / 2)) < lh * 0.8 && ob.x >= b.x && ob.x - (b.x + b.w) < 0.3;
      const below = ob.y >= b.y + b.h * 0.3 && ob.y - (b.y + b.h) < lh * 3 && ob.x < b.x + b.w + 0.05 && ob.x + ob.w > b.x - 0.05;
      if (!sameRow && !below) return;
      const d = sameRow ? ob.x - (b.x + b.w) : (ob.y - b.y) + 0.001;
      if (d < bestD) { bestD = d; best = j; }
    });
    if (best < 0) return;
    used.add(k); used.add(best);
    let box = union(b, lines[best].box), title = lines[best].text;
    // a title that runs onto the next line
    const next = lines.findIndex((o, j) => !used.has(j) && isTitle(o) && Math.abs(o.box.x - lines[best].box.x) < 0.02
      && o.box.y > lines[best].box.y && o.box.y - (lines[best].box.y + lines[best].box.h) < lines[best].box.h * 0.8);
    if (next >= 0 && title.length < 60) { used.add(next); box = union(box, lines[next].box); title += " " + lines[next].text; }
    out.push({ title: clean(title), printed: n, box: pad(box) });
  });
  // tidy: drop duplicates, keep page order
  const seen = new Set<string>();
  return out.filter((e) => e.title.length >= 3 && !seen.has(e.printed + "|" + e.title.toLowerCase()) && seen.add(e.printed + "|" + e.title.toLowerCase()))
    .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
}

/** The shift from printed to PDF page numbers, from the numbers printed in the page margins. */
export function findShift(folios: (number | null)[]): { shift: number; sure: boolean } {
  const votes: Record<number, number> = {};
  let total = 0;
  folios.forEach((f, i) => { if (f == null) return; const s = i + 1 - f; if (s < -5 || s > 12) return; votes[s] = (votes[s] || 0) + 1; total++; });
  const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
  if (!best) return { shift: 0, sure: false };
  return { shift: +best[0], sure: best[1] >= 3 && best[1] / total >= 0.5 };
}

/**
 * Find the contents page among the first pages and read it.
 * linesByPage: text lines of the first ~10 pages (index 0 = page 1); folios: printed number per page.
 */
export function detectContents(linesByPage: TextLine[][], folios: (number | null)[], numPages: number): ContentsResult | null {
  let best: { page: number; entries: ContentsEntry[]; score: number } | null = null;
  linesByPage.slice(0, 10).forEach((lines, i) => {
    const page = i + 1;
    if (page === 1) return; // the cover
    const entries = readEntries(lines, numPages);
    const heading = lines.some((l) => HEADING.test(l.text) && l.text.trim().length < 40);
    const score = entries.length + (heading ? 6 : 0);
    if (entries.length >= 3 && (heading || entries.length >= 5) && (!best || score > best.score)) best = { page, entries, score };
  });
  if (!best) return null;
  const b = best as { page: number; entries: ContentsEntry[]; score: number };
  const { shift, sure } = findShift(folios);
  const inRange = b.entries.filter((e) => e.printed + shift >= 1 && e.printed + shift <= numPages).length;
  return { page: b.page, entries: b.entries, shift, sure: sure && inRange / b.entries.length >= 0.8 };
}
