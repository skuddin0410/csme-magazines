"use client";
import { type ContentsEntry, detectContents } from "./contents";
import { allLinks, type ContentsInfo, contentsOf, fingerprintsOf, linksByPage, LINKS_VERSION, removedOf, withRemoved } from "./links";
import { analyzePage, fingerprint, imageFingerprint, loadPdfjs, pageFingerprint, type PdfDoc, type PdfPage, type TextLine } from "./pdf";
import { sb } from "./supabase";
import { slugify } from "./util";
import type { Hot } from "./types";

export const isPdf = (f?: File | null) => !!f && (f.type === "application/pdf" || /\.pdf$/i.test(f.name));
export const fileSize = (f: File) => f.size >= 1048576 ? (f.size / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(f.size / 1024)) + " KB";
export const tooBig = (m: string) => /size|exceed|large/i.test(m) ? "The PDF is larger than the 500 MB upload limit. Please compress it and try again." : m;

const toBlob = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/jpeg", q));

/** Open a PDF file the admin picked and draw its cover picture. */
export async function readPdfFile(file: File) {
  const pdfjs = await loadPdfjs();
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf.slice(0) }).promise;
  const p1 = await doc.getPage(1); const v1 = p1.getViewport({ scale: 1 });
  const vp = p1.getViewport({ scale: 800 / v1.width });
  const cv = document.createElement("canvas"); cv.width = vp.width; cv.height = vp.height;
  await p1.render({ canvasContext: cv.getContext("2d")!, viewport: vp }).promise;
  const coverBlob = await toBlob(cv, 0.85);
  return { doc: doc as PdfDoc, v1, coverBlob };
}

/** Open a PDF already stored in Supabase. */
export async function openStoredPdf(pdfPath: string) {
  const { data, error } = await sb().storage.from("issue-pdfs").createSignedUrl(pdfPath, 3600);
  if (error || !data) throw new Error(error?.message || "Could not open the PDF");
  const pdfjs = await loadPdfjs();
  return (await pdfjs.getDocument({ url: data.signedUrl }).promise) as PdfDoc;
}

// ---------- fast page pictures ----------
// Each page is saved as a light web picture (plus a tiny thumbnail) so readers
// only download the pages they look at, instead of the whole print PDF.
const PAGE_W = 1400, THUMB_W = 160;
export class Paused extends Error { constructor() { super("paused"); } }

export async function makePages(issueId: string, doc: PdfDoc, progress?: (n: number, total: number) => void, shouldStop?: () => boolean) {
  const db = sb();
  const prev = await previousLinks(issueId);
  await db.from("issues").update({ pages_ready: false }).eq("id", issueId);
  const c = newCollect(), uploads: Promise<void>[] = [];
  const put = (path: string, blob: Blob) => db.storage.from("issue-pages").upload(path, blob, { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" })
    .then((r) => { if (r.error) throw new Error(r.error.message); });
  for (let n = 1; n <= doc.numPages; n++) {
    if (shouldStop && shouldStop()) throw new Paused();
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: PAGE_W / base.width });
    const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    const ctx = cv.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const tc = document.createElement("canvas"); tc.width = THUMB_W; tc.height = Math.round(THUMB_W * cv.height / cv.width);
    tc.getContext("2d")!.drawImage(cv, 0, 0, tc.width, tc.height);
    const [big, small] = await Promise.all([toBlob(cv, 0.82), toBlob(tc, 0.75)]);
    await collectPage(doc, page, n, c);
    const fp = fingerprint(tc); if (fp) c.hashes[n] = fp;
    page.cleanup();
    uploads.push(put(`${issueId}/${n}.jpg`, big), put(`${issueId}/t${n}.jpg`, small));
    if (uploads.length >= 6) await Promise.all(uploads.splice(0));
    progress && progress(n, doc.numPages);
  }
  await Promise.all(uploads);
  const saved = finish(prev, c, doc.numPages);
  const { error } = await db.from("issues").update({ pages_ready: true, pdf_links: saved }).eq("id", issueId);
  if (error) throw new Error(error.message);
  return saved;
}

// ---------- what one pass over the pages collects ----------
type Collect = { links: Record<number, Hot[]>; lines: TextLine[][]; folios: (number | null)[]; hashes: Record<number, string> };
const newCollect = (): Collect => ({ links: {}, lines: [], folios: [], hashes: {} });

async function collectPage(doc: PdfDoc, page: PdfPage, n: number, c: Collect) {
  const info = await analyzePage(doc, page);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const l = info.links.map(({ fromPdf, ...x }) => x as Hot);
  if (l.length) c.links[n] = l;
  if (n <= 10) c.lines[n - 1] = info.lines; // the contents page is near the front
  c.folios[n - 1] = info.folio;
}

/** Contents links made from a detected (or admin-checked) contents page. */
export function contentsLinks(page: number, entries: ContentsEntry[], shift: number, numPages: number): Hot[] {
  return entries.map((e) => ({ ...e.box, kind: "page" as const, target_page: e.printed + shift, label: e.title, src: "contents" as const }))
    .filter((h) => h.target_page >= 1 && h.target_page <= numPages && h.target_page !== page);
}

/** Put a pass together: contents links (unless an admin checked or turned them off), fingerprints, and earlier links. */
function finish(prev: Record<string, unknown> | null, c: Collect, numPages: number) {
  const info = contentsOf(prev);
  const adminDecided = !!info && (info.status === "checked" || info.status === "off");
  let contents: ContentsInfo = info || { status: "none" };
  const fresh: Record<number, Hot[]> = Object.fromEntries(Object.entries(c.links).map(([n, l]) => [n, [...l]]));
  if (!adminDecided) {
    const realPageLinks = Object.values(c.links).flat().filter((h) => h.kind === "page").length;
    const r = realPageLinks >= 3 ? null : detectContents(c.lines, c.folios, numPages);
    if (!r) contents = { status: "none" };
    else {
      contents = { status: r.sure ? "auto" : "unsure", page: r.page, shift: r.shift, count: r.entries.length };
      if (r.sure) {
        const add = contentsLinks(r.page, r.entries, r.shift, numPages);
        if (add.length) fresh[r.page] = [...(fresh[r.page] || []), ...add];
      }
    }
  }
  const hashes = Object.keys(c.hashes).length ? c.hashes : fingerprintsOf(prev);
  return keepPrevious(prev, fresh, numPages, { _h: hashes, _contents: contents }, !adminDecided);
}

async function previousLinks(issueId: string) {
  const { data } = await sb().from("issues").select("pdf_links").eq("id", issueId).maybeSingle();
  return (data?.pdf_links || null) as Record<string, unknown> | null;
}

/**
 * Nothing is lost when a PDF is scanned again or replaced: links the previous scan had that the new
 * one doesn't find (for example an edited PDF exported without some links) are kept and marked
 * `kept`, so they can be checked. Links turned off stay off. Reused ad links stay; contents links
 * stay when an admin checked them, and are replaced by the new detection otherwise.
 */
function keepPrevious(prev: Record<string, unknown> | null, fresh: Record<number, Hot[]>, numPages: number,
  extra: Record<string, unknown> = {}, dropOldContents = true) {
  const removed = removedOf(prev);
  const old = linksByPage(prev); // without turned-off ones
  const urls = new Set(Object.values(fresh).flat().filter((h) => h.url).map((h) => h.url));
  const out: Record<number, Hot[]> = Object.fromEntries(Object.entries(fresh).map(([n, l]) => [n, [...l]]));
  for (const [k, list] of Object.entries(old)) {
    const n = +k; if (n > numPages) continue;
    for (const h of list) {
      if (h.src === "contents") {
        if (!dropOldContents && (h.target_page || 0) <= numPages) (out[n] ||= []).push(h);
        continue;
      }
      if (h.src === "reused") {
        if (!(out[n] || []).some((x) => x.url === h.url)) (out[n] ||= []).push(h);
        continue;
      }
      const found = h.kind === "page"
        ? (fresh[n] || []).some((x) => x.kind === "page" && x.target_page === h.target_page) || (h.target_page || 0) > numPages
        : urls.has(h.url);
      if (!found) (out[n] ||= []).push({ ...h, kept: true });
    }
  }
  return withRemoved(out, removed, extra);
}

/**
 * Find every link in an issue's PDF and save the list (no page pictures — takes seconds, not minutes).
 * Also reads the contents page and takes a fingerprint of each page (from the saved thumbnails when the
 * issue has them, which is quicker).
 */
export async function scanLinks(issueId: string, doc: PdfDoc, progress?: (n: number, total: number) => void, pagesReady = false) {
  const prev = await previousLinks(issueId);
  const c = newCollect();
  let thumbs: string[] = [];
  if (pagesReady) {
    const paths = Array.from({ length: doc.numPages }, (_, i) => `${issueId}/t${i + 1}.jpg`);
    const { data } = await sb().storage.from("issue-pages").createSignedUrls(paths, 3600);
    thumbs = (data || []).map((x) => x.signedUrl || "");
  }
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    await collectPage(doc, page, n, c);
    let fp = thumbs[n - 1] ? await imageFingerprint(thumbs[n - 1]) : "";
    if (!fp) fp = await pageFingerprint(page); // no thumbnail, or it couldn't be read
    if (fp) c.hashes[n] = fp;
    page.cleanup();
    progress && progress(n, doc.numPages);
  }
  const saved = finish(prev, c, doc.numPages);
  const { error } = await sb().from("issues").update({ pdf_links: saved }).eq("id", issueId);
  if (error) throw new Error(error.message);
  return saved;
}

/** Save contents links an admin checked in the review window (or turn them off). */
export async function saveContents(issueId: string, numPages: number, choice: { page: number; entries: ContentsEntry[]; shift: number } | "off") {
  const prev = (await previousLinks(issueId)) || {};
  const out: Record<string, unknown> = { ...prev };
  // take out the old contents links on every page
  for (const [k, v] of Object.entries(prev)) if (/^\d+$/.test(k) && Array.isArray(v)) out[k] = (v as Hot[]).filter((h) => h.src !== "contents");
  if (choice === "off") out._contents = { status: "off" };
  else {
    const add = contentsLinks(choice.page, choice.entries, choice.shift, numPages);
    out[choice.page] = [...((out[choice.page] as Hot[]) || []), ...add];
    out._contents = { status: "checked", page: choice.page, shift: choice.shift, count: add.length };
  }
  for (const k of Object.keys(out)) if (/^\d+$/.test(k) && !(out[k] as Hot[]).length) delete out[k];
  if (!("_v" in out)) out._v = LINKS_VERSION;
  const { error } = await sb().from("issues").update({ pdf_links: out }).eq("id", issueId);
  if (error) throw new Error(error.message);
  return out;
}

// ---------- the issue's permanent link ----------
// Made once from the magazine and title, e.g. "she-and-success-december-2026", and never changed.
export type PubForSlug = { slug: string; name?: string | null; short_name?: string | null };
const reEsc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function baseSlug(pub: PubForSlug, title: string) {
  let t = ` ${title} `;
  // drop the magazine's own name (it is already in the link) and filler words
  const names = [pub.name, pub.name?.replace(/^the\s+/i, ""), pub.name?.replace(/\s+magazine$/i, ""), pub.short_name, "CanadianSME"]
    .filter((x): x is string => !!x && x.trim().length > 2).sort((x, y) => y.length - x.length);
  for (const n of names) t = t.replace(new RegExp(`(^|\\s)${reEsc(n)}(?=\\s|$|[-–:,])`, "gi"), " ");
  t = t.replace(/\b(business\s+magazine|magazine|edition|issue)\b/gi, " ").replace(/^[\s\-–:,]+|[\s\-–:,]+$/g, "");
  // drop leading words already in the magazine's part of the link ("indigenous-sme-indigenous-sme-…")
  const skip = new Set([...pub.slug.split("-"), "canadiansme", "the", "and", "business", "magazine", "edition", "issue"]);
  const words = slugify(t).split("-").filter(Boolean);
  while (words.length && skip.has(words[0])) words.shift();
  let slug = slugify(`${pub.slug} ${words.join(" ")}`);
  if (slug.length > 80) slug = slug.slice(0, 80).replace(/-[^-]*$/, ""); // cut at a word, never mid-word
  return slug || pub.slug || "issue";
}
/** The link a new issue will get: the clean name, or with -2, -3… if that one is taken. */
export async function freeSlug(pub: PubForSlug, title: string) {
  const base = baseSlug(pub, title);
  const { data } = await sb().from("issues").select("slug").or(`slug.eq.${base},slug.like.${base}-%`);
  const taken = new Set((data || []).map((r: { slug: string }) => r.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

// ---------- upload a new issue (same steps as before: PDF → cover → issue row → fast pages) ----------
export type NewIssue = { pubId: string; pubSlug: string; pubName?: string | null; pubShort?: string | null; slug?: string; title: string; date: string; desc: string; csTitle: string;
  email: boolean; publish: boolean; unlisted: boolean; download: boolean; featured: boolean };

export async function uploadNewIssue(file: File, f: NewIssue, status: (t: string, pct?: number) => void) {
  status("Reading the PDF…", 2);
  const { doc, v1, coverBlob } = await readPdfFile(file);
  const id = crypto.randomUUID();
  // the link shown to the admin before uploading; checked again in case it was taken meanwhile
  let slug = f.slug || await freeSlug({ slug: f.pubSlug, name: f.pubName, short_name: f.pubShort }, f.title);
  const { data: clash } = await sb().from("issues").select("id").eq("slug", slug).limit(1);
  if (clash && clash.length) slug = await freeSlug({ slug: f.pubSlug, name: f.pubName, short_name: f.pubShort }, f.title);
  const db = sb();
  status(`Uploading the PDF (${(file.size / 1048576).toFixed(1)} MB)…`, 5);
  const up = await db.storage.from("issue-pdfs").upload(`${id}.pdf`, file, { contentType: "application/pdf" });
  if (up.error) throw new Error(tooBig(up.error.message));
  status("Saving the cover…", 20);
  const cu = await db.storage.from("covers").upload(`${id}.jpg`, coverBlob, { contentType: "image/jpeg", upsert: true });
  if (cu.error) throw new Error(cu.error.message);
  const coverUrl = db.storage.from("covers").getPublicUrl(`${id}.jpg`).data.publicUrl;
  // saved as a draft until the fast pages are made, then published if asked
  const { error } = await db.from("issues").insert({ id, publication_id: f.pubId, slug, title: f.title.trim(), description: f.desc.trim() || null,
    issue_date: f.date || null, pdf_path: `${id}.pdf`, cover_url: coverUrl, page_count: doc.numPages,
    page_width: v1.width, page_height: v1.height, requires_email: f.email, published: false,
    unlisted: f.unlisted, allow_download: f.download, featured: f.featured, cover_story_title: f.csTitle.trim() || null });
  if (error) throw new Error(error.message);
  let links: Record<string, unknown> = {};
  try {
    links = await makePages(id, doc, (n, N) => status(`Making fast-loading pages and finding links: ${n} of ${N}`, 25 + (n / N) * 72));
  } catch (e) {
    // the issue is saved; it still works from the PDF and can be sped up later
    if (f.publish) await db.from("issues").update({ published: true }).eq("id", id);
    throw new Error(`The issue was saved, but making fast pages stopped (${(e as Error).message}). Open it and press “Speed up” to finish.`);
  }
  if (f.publish) { const r = await db.from("issues").update({ published: true }).eq("id", id); if (r.error) throw new Error(r.error.message); }
  status("Done!", 100);
  return { id, slug, links };
}

// ---------- replace an issue's PDF (links, videos, stats and the issue link stay) ----------
export async function replaceIssuePdf(i: { id: string; pdf_path?: string | null; cover_url?: string | null }, file: File, status: (t: string) => void) {
  const db = sb();
  status("Reading the new PDF…");
  const { doc, v1, coverBlob } = await readPdfFile(file);
  const stamp = Date.now(), pdfPath = `${i.id}-${stamp}.pdf`, coverPath = `${i.id}-${stamp}.jpg`;
  status(`Uploading (${(file.size / 1048576).toFixed(1)} MB) — please keep this page open…`);
  const up = await db.storage.from("issue-pdfs").upload(pdfPath, file, { contentType: "application/pdf" });
  if (up.error) throw new Error(tooBig(up.error.message));
  const cu = await db.storage.from("covers").upload(coverPath, coverBlob, { contentType: "image/jpeg" });
  if (cu.error) throw new Error(cu.error.message);
  const coverUrl = db.storage.from("covers").getPublicUrl(coverPath).data.publicUrl;
  const oldPdf = i.pdf_path, oldCover = (i.cover_url || "").split("/covers/")[1];
  // the link list is NOT cleared: it is merged with the new PDF's links below (makePages)
  const before = (await previousLinks(i.id));
  const beforeCount = allLinks(before).length;
  const patch = { pdf_path: pdfPath, cover_url: coverUrl, page_count: doc.numPages, page_width: v1.width, page_height: v1.height, pages_ready: false };
  const { error } = await db.from("issues").update(patch).eq("id", i.id);
  if (error) throw new Error(error.message);
  if (oldPdf) await db.storage.from("issue-pdfs").remove([oldPdf]);
  if (oldCover) await db.storage.from("covers").remove([decodeURIComponent(oldCover.split("?")[0])]);
  const { data: hs } = await db.from("hotspots").select("page_number").eq("issue_id", i.id).gt("page_number", doc.numPages);
  const links = await makePages(i.id, doc, (n, N) => status(`Making fast-loading pages: ${n} of ${N} — please keep this page open…`));
  const after = allLinks(links);
  const { data: mine } = await db.from("hotspots").select("id").eq("issue_id", i.id);
  const yours = mine?.length || 0;
  return { patch: { ...patch, pages_ready: true, pdf_links: links }, pages: doc.numPages as number, lostLinks: hs?.length || 0,
    linksBefore: beforeCount, linksNow: after.length, kept: after.filter((h) => h.kept).length, yours: yours || 0 };
}
