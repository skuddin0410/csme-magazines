"use client";
// Everything the admin screens share: sign-in, the data, messages and the
// "speed up" job. It lives above every screen, so moving between screens never
// stops an upload or a speed-up, and a change on one screen shows on all of them.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { makePages, openStoredPdf, Paused, scanLinks } from "@/lib/adminPdf";
import { linksUpToDate } from "@/lib/links";
import { sb } from "@/lib/supabase";
import type { Issue, Publication } from "@/lib/types";

export type Stat = { issue_id: string; opens?: number; unique_visits?: number; page_views?: number; total_seconds?: number; link_clicks?: number; video_plays?: number; embedded_opens?: number };
export type RCount = { issue_id: string; unique_emails?: number };
export type Data = { pubs: Publication[]; issues: Issue[]; stats: Record<string, Stat>; rcounts: Record<string, RCount>; loaded: boolean };
export type Toast = (t: string) => void;
type Speed = { running: boolean; pct: number; text: string; mode?: "speed" | "links" };

type Ctx = {
  who: string;
  data: Data;
  loadAll: () => Promise<Data>;
  toast: Toast;
  mag: string; setMag: (slug: string) => void; // "all" or a magazine slug — the "Working on" box
  pubOf: (i: Issue) => Publication | undefined;
  inMag: (i: Issue) => boolean;
  patchIssue: (id: string, patch: Partial<Issue>) => Promise<boolean>;
  deleteIssue: (i: Issue) => Promise<boolean>;
  speed: Speed; speedUp: (list: Issue[]) => void; findLinks: (list: Issue[]) => void; pauseSpeed: () => void;
  openShare: (i: Issue) => void; openLinks: (i: Issue) => void;
  sharing: Issue | null; linking: Issue | null; closeShare: () => void; closeLinks: () => void;
  /** contents review window for one issue */
  contentsFor: Issue | null; openContents: (i: Issue) => void; closeContents: () => void;
  /** repeated-ads window: one issue's id, or "all" */
  reuseScope: string | null; openReuse: (scope: string) => void; closeReuse: () => void;
  /** put a saved link list into the local data so every screen shows it straight away */
  setIssueLinks: (id: string, pl: Record<string, unknown>) => void;
  signOut: () => void;
};

const AdminCtx = createContext<Ctx | null>(null);
export const useAdmin = () => { const c = useContext(AdminCtx); if (!c) throw new Error("useAdmin outside AdminProvider"); return c; };

const MAG_KEY = "adm_mag";

export function AdminProvider({ who, children }: { who: string; children: React.ReactNode }) {
  const [data, setData] = useState<Data>({ pubs: [], issues: [], stats: {}, rcounts: {}, loaded: false });
  const [toastText, setToastText] = useState("");
  const toastTimer = useRef(0);
  const toast: Toast = useCallback((t) => { setToastText(t); clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToastText(""), 2600); }, []);

  const [mag, setMagState] = useState("all");
  useEffect(() => { try { const m = localStorage.getItem(MAG_KEY); if (m) setMagState(m); } catch { /* */ } }, []);
  const setMag = useCallback((m: string) => { setMagState(m); try { localStorage.setItem(MAG_KEY, m); } catch { /* */ } }, []);

  const loadAll = useCallback(async () => {
    const db = sb();
    const [p, i, s, r] = await Promise.all([
      db.from("publications").select("*").order("sort_order"),
      db.from("issues").select("*").order("issue_date", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }),
      db.from("issue_stats").select("*"),
      db.from("issue_reader_counts").select("*"),
    ]);
    if (p.error || i.error) toast("Could not load: " + (p.error || i.error)!.message);
    const next: Data = {
      pubs: (p.data || []) as Publication[], issues: (i.data || []) as Issue[],
      stats: Object.fromEntries(((s.data || []) as Stat[]).map((x) => [x.issue_id, x])),
      rcounts: Object.fromEntries(((r.data || []) as RCount[]).map((x) => [x.issue_id, x])),
      loaded: true,
    };
    setData(next);
    return next;
  }, [toast]);
  useEffect(() => { loadAll(); }, [loadAll]);
  // Refresh when coming back to the tab, so numbers and changes made elsewhere stay in sync
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "visible" && !runningRef.current) loadAll(); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [loadAll]);

  const pubById = useMemo(() => Object.fromEntries(data.pubs.map((p) => [p.id, p])), [data.pubs]);
  const pubOf = useCallback((i: Issue) => pubById[i.publication_id] as Publication | undefined, [pubById]);
  const inMag = useCallback((i: Issue) => mag === "all" || pubById[i.publication_id]?.slug === mag, [mag, pubById]);

  const patchLocal = (id: string, patch: Partial<Issue>) => setData((d) => ({ ...d, issues: d.issues.map((x) => x.id === id ? { ...x, ...patch } : x) }));

  const patchIssue = useCallback(async (id: string, patch: Partial<Issue>) => {
    const { error } = await sb().from("issues").update(patch).eq("id", id);
    if (error) { toast("Could not save: " + error.message); return false; }
    patchLocal(id, patch); return true;
  }, [toast]);

  const deleteIssue = useCallback(async (i: Issue) => {
    if (!confirm(`Delete "${i.title}"? This removes the issue, its PDF, links and stats. This cannot be undone.`)) return false;
    const db = sb();
    if (i.pdf_path) await db.storage.from("issue-pdfs").remove([i.pdf_path]);
    const cover = (i.cover_url || "").split("/covers/")[1];
    await db.storage.from("covers").remove([cover ? decodeURIComponent(cover.split("?")[0]) : `${i.id}.jpg`]);
    const { error } = await db.from("issues").delete().eq("id", i.id);
    if (error) { toast("Could not delete: " + error.message); return false; }
    setData((d) => ({ ...d, issues: d.issues.filter((x) => x.id !== i.id) })); toast("Deleted");
    return true;
  }, [toast]);

  // ---------- background jobs: speed up (page pictures + links) or find links only ----------
  const [speed, setSpeed] = useState<Speed>({ running: false, pct: 0, text: "" });
  const stopRef = useRef(false), runningRef = useRef(false);
  const runJob = useCallback(async (list: Issue[], mode: "speed" | "links") => {
    if (runningRef.current || !list.length) return;
    runningRef.current = true; stopRef.current = false; setSpeed({ running: true, pct: 0, text: "Starting…", mode });
    const total = list.length; let done = 0; const failed: string[] = [];
    for (const i of list) {
      if (stopRef.current) break;
      try {
        setSpeed((s) => ({ ...s, text: `Issue ${done + 1} of ${total}: ${i.title} — downloading the PDF…` }));
        const doc = await openStoredPdf(i.pdf_path!);
        const step = (n: number, N: number) => setSpeed({ running: true, mode, text: `Issue ${done + 1} of ${total}: ${i.title} — page ${n} of ${N}`, pct: (done + n / N) / total * 100 });
        if (mode === "speed") {
          const links = await makePages(i.id, doc, step, () => stopRef.current);
          patchLocal(i.id, { pages_ready: true, pdf_links: links });
        } else {
          const links = await scanLinks(i.id, doc, step, !!i.pages_ready);
          patchLocal(i.id, { pdf_links: links });
        }
        doc.destroy(); done++;
      } catch (e) {
        if (e instanceof Paused) break;
        failed.push(i.title); done++;
      }
    }
    runningRef.current = false; setSpeed({ running: false, pct: 0, text: "", mode });
    const fresh = await loadAll();
    const left = mode === "speed" ? fresh.issues.filter((x) => !x.pages_ready && x.pdf_path).length : fresh.issues.filter((x) => !linksUpToDate(x.pdf_links) && x.pdf_path).length;
    const what = mode === "speed" ? "speed up" : "scan for links";
    toast(stopRef.current ? `Paused. ${left} issue(s) still to ${what}.` : failed.length ? `Done, but ${failed.length} issue(s) had a problem: ${failed.join(", ")}` : mode === "speed" ? "All done — these issues now open fast." : "Done — links found and listed.");
    stopRef.current = false;
  }, [loadAll, toast]);
  const speedUp = useCallback((list: Issue[]) => runJob(list, "speed"), [runJob]);
  const findLinks = useCallback((list: Issue[]) => runJob(list, "links"), [runJob]);
  const pauseSpeed = useCallback(() => { stopRef.current = true; setSpeed((s) => ({ ...s, text: "Pausing after this page…" })); }, []);
  // warn before closing the tab while a speed-up is running
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (runningRef.current) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const [sharing, setSharing] = useState<Issue | null>(null);
  const [linking, setLinking] = useState<Issue | null>(null);
  const [contentsFor, setContentsFor] = useState<Issue | null>(null);
  const [reuseScope, setReuseScope] = useState<string | null>(null);

  const value: Ctx = {
    who, data, loadAll, toast, mag, setMag, pubOf, inMag, patchIssue, deleteIssue,
    speed, speedUp, findLinks, pauseSpeed,
    sharing, linking,
    contentsFor, openContents: (i) => setContentsFor(i), closeContents: () => setContentsFor(null),
    reuseScope, openReuse: (scope) => setReuseScope(scope), closeReuse: () => setReuseScope(null),
    setIssueLinks: (id, pl) => patchLocal(id, { pdf_links: pl }),
    openShare: (i) => { setSharing(i); if (!i.published) toast("Note: this issue is still a draft — publish it so readers can open it."); },
    openLinks: (i) => setLinking(i),
    closeShare: () => setSharing(null),
    closeLinks: () => { setLinking(null); },
    signOut: async () => { await sb().auth.signOut(); location.href = "/admin"; },
  };

  return (
    <AdminCtx.Provider value={value}>
      {children}
      <div className="toast" role="status" style={{ display: toastText ? "block" : "none" }}>{toastText}</div>
    </AdminCtx.Provider>
  );
}

// ---------- small shared helpers ----------
export const nfmt = (n: unknown) => Number(n || 0).toLocaleString("en-CA");
export const shortName = (p?: Partial<Publication>) => !p ? "" : (p.short_name as string) || (p.name || "").replace(/ Magazine$/, "");
export const issueHref = (i: Issue, tab?: string) => `/admin/issues/${i.id}${tab ? "?tab=" + tab : ""}`;
