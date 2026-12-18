"use client";
// "Link an ad once, reuse everywhere": the same full-page ad appears in many issues. Pages are
// compared by their fingerprints; when a page in one issue has ad/website links and the same page
// in another issue doesn't, those links can be copied across (marked "Reused from …").
import { fingerprintsOf, linksByPage, removedOf } from "./links";
import { sb } from "./supabase";
import type { Hot, Issue } from "./types";

export type Match = { targetId: string; targetPage: number; link: Hot; fromId: string; fromPage: number; from: string; distance: number };

/** Pages count as "the same" when at most this many of the 64 fingerprint bits differ. */
export const SAME_PAGE = 6;
export const SAME_PAGE_STRICT = 4; // used when links are added without a review (new uploads)

const toInts = (h: string): [number, number] => [parseInt(h.slice(0, 8), 16) >>> 0, parseInt(h.slice(8, 16), 16) >>> 0];
const bits = (v: number) => { let n = 0; while (v) { v &= v - 1; n++; } return n; };

/**
 * Links to copy. `focus`: only matches where this issue gives or gets links.
 * `only`: only matches where this issue gets links (used right after an upload).
 */
export function findMatches(issues: Issue[], hotspots: Hot[], label: (i: Issue) => string,
  opts: { focus?: string; only?: string; max?: number } = {}): Match[] {
  const max = opts.max ?? SAME_PAGE;
  type P = { issue: Issue; page: number; fp: [number, number]; links: Hot[] };
  const pages: P[] = [], sources: P[] = [];
  const mine = (id: string, page: number) => hotspots.filter((h) => h.issue_id === id && h.page_number === page && (h.kind === "link" || h.kind === "video"));
  for (const i of issues) {
    const fps = fingerprintsOf(i.pdf_links), byPage = linksByPage(i.pdf_links);
    for (const [k, fp] of Object.entries(fps)) {
      if (!fp || fp.length !== 16) continue;
      const page = +k;
      const own = (byPage[page] || []).filter((h) => h.kind !== "page" && h.src !== "reused" && h.src !== "contents" && h.url);
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const yours = mine(i.id, page).map(({ id, issue_id, page_number, ...h }) => h as Hot);
      const p = { issue: i, page, fp: toInts(fp), links: [...own, ...yours] };
      pages.push(p);
      if (p.links.length) sources.push(p);
    }
  }
  const out: Match[] = [];
  for (const t of pages) {
    if (opts.only && t.issue.id !== opts.only) continue;
    const have = new Set<string>([
      ...(linksByPage(t.issue.pdf_links)[t.page] || []).map((h) => h.url || ""),
      ...mine(t.issue.id, t.page).map((h) => h.url || ""),
      ...removedOf(t.issue.pdf_links).filter((r) => r.page === t.page).map((r) => r.url || ""),
    ]);
    for (const s of sources) {
      if (s.issue.id === t.issue.id) continue;
      if (opts.focus && t.issue.id !== opts.focus && s.issue.id !== opts.focus) continue;
      const d = bits((t.fp[0] ^ s.fp[0]) >>> 0) + bits((t.fp[1] ^ s.fp[1]) >>> 0);
      if (d > max) continue;
      for (const l of s.links) {
        if (!l.url || have.has(l.url)) continue;
        have.add(l.url);
        out.push({ targetId: t.issue.id, targetPage: t.page, link: l, fromId: s.issue.id, fromPage: s.page, from: `${label(s.issue)} · p.${s.page}`, distance: d });
      }
    }
  }
  return out.sort((a, b) => a.targetId.localeCompare(b.targetId) || a.targetPage - b.targetPage);
}

/** Copy the chosen links into each issue's link list. Returns the new lists by issue id. */
export async function applyMatches(matches: Match[], issues: Issue[]) {
  const byIssue: Record<string, Match[]> = {};
  for (const m of matches) (byIssue[m.targetId] ||= []).push(m);
  const saved: Record<string, Record<string, unknown>> = {};
  for (const [id, ms] of Object.entries(byIssue)) {
    // read the latest list so nothing saved meanwhile is overwritten
    const { data, error: readErr } = await sb().from("issues").select("pdf_links").eq("id", id).maybeSingle();
    if (readErr) throw new Error(readErr.message);
    const pl: Record<string, unknown> = { ...((data?.pdf_links as Record<string, unknown>) || (issues.find((i) => i.id === id)?.pdf_links as Record<string, unknown>) || {}) };
    for (const m of ms) {
      const list = Array.isArray(pl[m.targetPage]) ? [...(pl[m.targetPage] as Hot[])] : [];
      if (list.some((h) => h.url === m.link.url)) continue;
      const { x, y, w, h, kind, url, video_mode, label } = m.link;
      list.push({ x, y, w, h, kind: kind === "video" ? "video" : "link", url, video_mode: video_mode || "overlay", label: label || null, src: "reused", from: m.from });
      pl[m.targetPage] = list;
    }
    const { error } = await sb().from("issues").update({ pdf_links: pl }).eq("id", id);
    if (error) throw new Error(error.message);
    saved[id] = pl;
  }
  return saved;
}

/** All links admins added by hand (needed to reuse them on other issues). */
export async function loadAllHotspots(): Promise<Hot[]> {
  const all: Hot[] = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await sb().from("hotspots").select("id,issue_id,page_number,x,y,w,h,kind,url,video_mode,label").range(f, f + 999);
    if (error) throw new Error(error.message);
    all.push(...((data || []) as Hot[]));
    if (!data || data.length < 1000) break;
  }
  return all;
}
