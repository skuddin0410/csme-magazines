"use client";
// "Links & videos" editor: drag a box on a page, then choose what it does.
import { useEffect, useRef, useState } from "react";
import { openStoredPdf } from "@/lib/adminPdf";
import { isRemoved, removedOf } from "@/lib/links";
import { pdfLinks, thumbStrip, type PdfDoc, type ThumbStrip } from "@/lib/pdf";
import { sb } from "@/lib/supabase";
import type { Hot, Issue } from "@/lib/types";
import { videoEmbed } from "@/lib/util";
import type { Toast } from "./AdminContext";

type Box = { x: number; y: number; w: number; h: number };
type Kind = "link" | "page" | "video";
type VMode = "overlay" | "inline" | "autoplay";

const hotLabel = (h: Hot) => h.kind === "page" ? `→ Page ${h.target_page}` : h.kind === "video" ? (h.video_mode === "overlay" ? "▶ Video (pop-up)" : h.video_mode === "inline" ? "▶ Video (on page)" : "▶ Video (auto-plays)") : "Link";
const hotCls = (h: Hot) => h.kind === "video" ? "vid" : h.kind === "page" ? "page" : "";
const pos = (h: Box) => ({ left: h.x * 100 + "%", top: h.y * 100 + "%", width: h.w * 100 + "%", height: h.h * 100 + "%" });

export default function LinkEditor({ issue, toast, onClose }: { issue: Issue; toast: Toast; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const thumbsRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<PdfDoc>(null);
  const stripRef = useRef<ThumbStrip | null>(null);
  const pdfLinksRef = useRef<Record<number, Hot[]>>({});
  const hotsRef = useRef<Hot[]>([]);
  const renderToken = useRef(0);
  const removed = removedOf(issue.pdf_links); // links the admin turned off stay hidden here too

  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [hots, setHotsState] = useState<Hot[]>([]);
  const [pagePdfLinks, setPagePdfLinks] = useState<Hot[]>([]);
  const [draft, setDraft] = useState<Box | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<{ kind: Kind; url: string; page: string; label: string; vm: VMode; status: string }>({ kind: "link", url: "", page: "", label: "", vm: "overlay", status: "" });

  const setHots = (next: Hot[]) => { hotsRef.current = next; setHotsState(next); };
  const updateBadge = (n: number) => {
    const c = hotsRef.current.filter((h) => h.page_number === n).length + (pdfLinksRef.current[n] || []).length;
    stripRef.current?.setBadge(n, c ? `${c} link${c === 1 ? "" : "s"}` : "");
  };

  // open the PDF and the saved clickable areas
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [doc, { data }] = await Promise.all([openStoredPdf(issue.pdf_path!), sb().from("hotspots").select("*").eq("issue_id", issue.id)]);
        if (!alive) { doc.destroy(); return; }
        pdfRef.current = doc; setHots((data || []) as Hot[]);
        const p1 = await doc.getPage(1), v = p1.getViewport({ scale: 1 });
        stripRef.current = thumbStrip(thumbsRef.current!, doc, { width: 84, aspect: v.height / v.width, onPick: (n) => showPage(n) });
        setNumPages(doc.numPages); setLoading(false);
        showPage(1);
        // count the links in every page in the background so the page pictures can show "3 links"
        for (let n = 1; n <= doc.numPages && alive; n++) {
          if (!pdfLinksRef.current[n]) { try { pdfLinksRef.current[n] = (await pdfLinks(doc, await doc.getPage(n))).filter((h) => !isRemoved(removed, n, h)); } catch { pdfLinksRef.current[n] = []; } }
          if (alive) updateBadge(n);
        }
      } catch (e) { toast("Could not open the PDF: " + (e as Error).message); }
    })();
    return () => { alive = false; stripRef.current?.destroy(); pdfRef.current?.destroy?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function showPage(n: number) {
    const doc = pdfRef.current; if (!doc) return;
    const p = Math.max(1, Math.min(doc.numPages, n));
    const token = ++renderToken.current;
    setPage(p); setDraft(null); setEditId(null); setFormOpen(false);
    stripRef.current?.setActive([p]);
    const pg = await doc.getPage(p);
    const base = pg.getViewport({ scale: 1 });
    const vp = pg.getViewport({ scale: 1400 / base.width });
    // draw off-screen first so a quick page change never mixes two pages
    const off = document.createElement("canvas"); off.width = vp.width; off.height = vp.height;
    await pg.render({ canvasContext: off.getContext("2d"), viewport: vp }).promise;
    if (token !== renderToken.current) return;
    const cv = canvasRef.current!; cv.width = off.width; cv.height = off.height; cv.getContext("2d")!.drawImage(off, 0, 0);
    if (!pdfLinksRef.current[p]) pdfLinksRef.current[p] = (await pdfLinks(doc, pg)).filter((h) => !isRemoved(removed, p, h));
    if (token !== renderToken.current) return;
    setPagePdfLinks(pdfLinksRef.current[p]); updateBadge(p);
  }

  function openForm(h: Hot | null) {
    setEditId(h ? h.id! : null);
    setForm({ kind: h ? h.kind : "link", url: h?.url || "", page: h?.target_page ? String(h.target_page) : "", label: h?.label || "", vm: (h?.video_mode as VMode) || "overlay", status: "" });
    setFormOpen(true);
  }
  const cancelForm = () => { setDraft(null); setEditId(null); setFormOpen(false); };

  // drag to draw a new box
  const start = useRef<{ x: number; y: number } | null>(null);
  const pt = (e: React.PointerEvent) => { const r = boxRef.current!.getBoundingClientRect(); return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }; };
  const draftRef = useRef<Box | null>(null);
  const onDown = (e: React.PointerEvent) => { start.current = pt(e); boxRef.current!.setPointerCapture(e.pointerId); draftRef.current = null; setDraft(null); setEditId(null); };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return; const p = pt(e), s = start.current;
    draftRef.current = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) }; setDraft(draftRef.current);
  };
  const onUp = () => {
    start.current = null; const d = draftRef.current;
    if (!d || d.w < 0.015 || d.h < 0.01) { draftRef.current = null; setDraft(null); return; }
    openForm(null);
  };

  async function save() {
    const kind = form.kind;
    const row: Partial<Hot> = { kind, label: form.label.trim() || null, url: null, target_page: null, video_mode: "overlay" };
    const err = (t: string) => setForm((f) => ({ ...f, status: t }));
    if (kind === "page") {
      const n = parseInt(form.page, 10);
      if (!n || n < 1 || n > numPages) return err(`Enter a page number from 1 to ${numPages}.`);
      row.target_page = n;
    } else {
      let url = form.url.trim();
      if (url && !/^https?:\/\//i.test(url)) url = "https://" + url;
      try { new URL(url); } catch { return err("Please enter a full web address."); }
      if (kind === "video" && !videoEmbed(url)) return err("That doesn't look like a YouTube, Vimeo or .mp4 link.");
      row.url = url;
      if (kind === "video") row.video_mode = form.vm;
    }
    const db = sb();
    const res = editId
      ? await db.from("hotspots").update(row).eq("id", editId).select().single()
      : await db.from("hotspots").insert({ issue_id: issue.id, page_number: page, ...draftRef.current, ...row }).select().single();
    if (res.error) return err(res.error.message);
    setHots(editId ? hotsRef.current.map((h) => h.id === editId ? res.data as Hot : h) : [...hotsRef.current, res.data as Hot]);
    draftRef.current = null; setDraft(null); setEditId(null); setFormOpen(false); updateBadge(page); toast("Saved");
  }

  async function remove(id: string) {
    const { error } = await sb().from("hotspots").delete().eq("id", id);
    if (error) return toast(error.message);
    setHots(hotsRef.current.filter((h) => h.id !== id)); setEditId(null); setFormOpen(false); updateBadge(page);
  }

  const mine = hots.filter((h) => h.page_number === page);

  return (
    <div className="overlay on"><div className="panel wide">
      <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
        <div><h2>Links &amp; videos — {issue.title}</h2><p className="meta">Drag a box over an ad, logo, photo or contents line, then choose what it does.</p></div>
        <div className="row">
          <button className="btn ghost small" onClick={() => showPage(page - 1)}>‹ Prev</button>
          <span className="meta">{numPages ? `Page ${page} of ${numPages}` : ""}</span>
          <button className="btn ghost small" onClick={() => showPage(page + 1)}>Next ›</button>
          <button className="btn small" onClick={onClose}>Done</button>
        </div>
      </div>
      <div className="editor">
        <div>
          <div className="pagebox" ref={boxRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
            <canvas ref={canvasRef} />
            <div>
              {pagePdfLinks.map((h, k) => <div key={"p" + k} className="box pdf" style={pos(h)} />)}
              {mine.map((h) => <div key={h.id} className={`box ${hotCls(h)}${h.id === editId ? " sel" : ""}`} style={pos(h)}><span>{hotLabel(h)}</span></div>)}
              {draft && !editId && <div className="box draft" style={pos(draft)} />}
            </div>
          </div>
        </div>
        <div>
          {formOpen && (
            <div className="card">
              <b>{editId ? "Edit clickable area" : "New clickable area"}</b>
              <label>What happens when a reader clicks it?</label>
              <div className="seg ftype">
                {([["link", "Opens a website"], ["page", "Goes to a page"], ["video", "Plays a video"]] as [Kind, string][]).map(([k, t]) => (
                  <label key={k}><input type="radio" name="hk" checked={form.kind === k} onChange={() => setForm((f) => ({ ...f, kind: k }))} /> {t}</label>
                ))}
              </div>
              {form.kind !== "page" && <div><label>{form.kind === "video" ? "Video address (YouTube, Vimeo or .mp4)" : "Web address"}</label>
                <input type="url" placeholder="https://" autoFocus value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} /></div>}
              {form.kind === "page" && <div><label>Go to page number</label>
                <input type="text" inputMode="numeric" placeholder="e.g. 7" autoFocus value={form.page} onChange={(e) => setForm((f) => ({ ...f, page: e.target.value }))} /></div>}
              {form.kind === "video" && (
                <div className="vmode"><label style={{ color: "var(--muted)", fontSize: 13, marginTop: 12 }}>How should the video play?</label>
                  {([["overlay", "In a pop-up window"], ["inline", "On the page, when clicked"], ["autoplay", "On the page, starts by itself (sound off)"]] as [VMode, string][]).map(([m, t]) => (
                    <label key={m}><input type="radio" name="vm" checked={form.vm === m} onChange={() => setForm((f) => ({ ...f, vm: m }))} /> {t}</label>
                  ))}
                </div>
              )}
              <label>Label (optional, for your stats)</label>
              <input type="text" placeholder="e.g. RBC full-page ad" value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} />
              <div className="row" style={{ marginTop: 14 }}><button className="btn small" onClick={save}>Save</button><button className="btn ghost small" onClick={cancelForm}>Cancel</button></div>
              <div className="status">{form.status}</div>
            </div>
          )}
          <div className="hint">Videos can be YouTube, Vimeo or a direct .mp4 link. Grey dashed boxes are links found in your PDF (real links and printed web/email addresses) — they work automatically. The page pictures on the right show how many clickable areas each page has.</div>
          <h4 style={{ margin: "18px 0 4px" }}>On this page</h4>
          <div className="hlist">
            {loading ? "Loading…" : (mine.length || pagePdfLinks.length) ? <>
              {mine.map((h) => (
                <div key={h.id}><span>{hotLabel(h)}: {h.label || h.url || ""}</span>
                  <span className="row" style={{ gap: 4 }}><button className="btn ghost small" onClick={() => openForm(h)}>Edit</button><button className="btn danger small" onClick={() => remove(h.id!)}>Remove</button></span></div>
              ))}
              {pagePdfLinks.map((h, k) => <div key={"pl" + k}><span className="meta">{h.src === "text" ? "Printed address" : "From PDF"}: {h.kind === "page" ? "goes to page " + h.target_page : (h.url || "").replace(/^mailto:/, "")}</span></div>)}
            </> : <p className="meta">Nothing clickable on this page yet.</p>}
          </div>
        </div>
        <div className="edthumbs" ref={thumbsRef} />
      </div>
    </div></div>
  );
}
