// The links found automatically in an issue's PDF are saved on the issue as `pdf_links`:
//   { "1": [link, link], "2": [...], "_removed": [{ page, url, target_page }] }
// "_removed" lists links an admin turned off; they stay off when the PDF is scanned again.
// "_h" holds a fingerprint per page (to spot the same ad in other issues).
// "_contents" says how the contents links were made: auto, checked by an admin, unsure, none or off.
import type { Hot } from "./types";

/** Bumped when link finding improves (2 = printed web/email addresses, 3 = contents links + page fingerprints). */
export const LINKS_VERSION = 3;
/** True when the issue's links were found with the current, fullest detection. */
export const linksUpToDate = (pl: unknown) => !!pl && typeof pl === "object" && (pl as Record<string, unknown>)._v === LINKS_VERSION;

export type RemovedLink = { page: number; url?: string | null; target_page?: number | null };
export type LinkRow = Hot & { page_number: number };

export const removedOf = (pl: unknown): RemovedLink[] =>
  pl && typeof pl === "object" && Array.isArray((pl as Record<string, unknown>)._removed) ? ((pl as Record<string, unknown>)._removed as RemovedLink[]) : [];

const sameLink = (r: RemovedLink, page: number, h: Hot) =>
  r.page === page && (h.kind === "page" ? r.target_page === h.target_page && !r.url : (r.url || "") === (h.url || ""));

export const isRemoved = (removed: RemovedLink[], page: number, h: Hot) => removed.some((r) => sameLink(r, page, h));

/** Links by page number, leaving out any the admin turned off. */
export function linksByPage(pl: unknown): Record<number, Hot[]> {
  const out: Record<number, Hot[]> = {};
  if (!pl || typeof pl !== "object") return out;
  const removed = removedOf(pl);
  for (const [k, v] of Object.entries(pl as Record<string, unknown>)) {
    const n = Number(k);
    if (!Number.isInteger(n) || n < 1 || !Array.isArray(v)) continue;
    out[n] = (v as Hot[]).filter((h) => !isRemoved(removed, n, h));
  }
  return out;
}

/** All links as one list, in page order. */
export const allLinks = (pl: unknown): LinkRow[] =>
  Object.entries(linksByPage(pl)).sort((a, b) => +a[0] - +b[0]).flatMap(([n, l]) => l.map((h) => ({ ...h, page_number: +n })));

export const countLinks = (pl: unknown) => Object.values(linksByPage(pl)).reduce((a, l) => a + l.length, 0);

/** Save shape: pages + the removed list (kept when the PDF is scanned again) + extras (_h, _contents). */
export function withRemoved(pages: Record<number, Hot[]>, removed: RemovedLink[], extra: Record<string, unknown> = {}) {
  const out: Record<string, unknown> = { ...extra };
  for (const [n, l] of Object.entries(pages)) if (l.length) out[n] = l;
  if (removed.length) out._removed = removed;
  out._v = LINKS_VERSION;
  return out;
}

export const linkType = (h: Hot) =>
  h.kind === "page" ? "Goes to a page" : h.kind === "video" ? "Video" : (h.url || "").startsWith("mailto:") ? "Email" : "Website";
export const linkAddress = (h: Hot) =>
  h.kind === "page" ? `Page ${h.target_page}` : (h.url || "").replace(/^mailto:/, "");

/** True when the issue's links have been listed at least once. */
export const isListed = (pl: unknown) => !!pl && typeof pl === "object" && ("_v" in (pl as object) || Object.keys(pl as object).some((k) => /^\d+$/.test(k)));

/** Page fingerprints, by page number. */
export const fingerprintsOf = (pl: unknown): Record<number, string> =>
  pl && typeof pl === "object" && (pl as Record<string, unknown>)._h && typeof (pl as Record<string, unknown>)._h === "object" ? (pl as { _h: Record<number, string> })._h : {};

export type ContentsInfo = { status: "auto" | "checked" | "unsure" | "none" | "off"; page?: number; shift?: number; count?: number };
export const contentsOf = (pl: unknown): ContentsInfo | null =>
  pl && typeof pl === "object" && (pl as Record<string, unknown>)._contents ? (pl as { _contents: ContentsInfo })._contents : null;
