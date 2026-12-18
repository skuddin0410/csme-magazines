"use client";
// Review window for automatic contents links: shows the contents page with the entries found,
// what page each one opens, a shift control (printed vs PDF page numbers) and a preview of the target page.
import { useCallback, useEffect, useRef, useState } from "react";
import { openStoredPdf, saveContents } from "@/lib/adminPdf";
import { type ContentsEntry, detectContents, readEntries } from "@/lib/contents";
import { contentsOf } from "@/lib/links";
import { analyzePage, type PdfDoc, type TextLine } from "@/lib/pdf";
import type { Issue } from "@/lib/types";
import { useAdmin } from "./AdminContext";

type Row = ContentsEntry & { on: boolean };

export default function ContentsModal({ issue }: { issue: Issue }) {
  const { closeContents, setIssueLinks, toast } = useAdmin();
  const docRef = useRef<PdfDoc>(null);
  const linesRef = useRef<TextLine[][]>([]);
  const pageCanvas = useRef<HTMLCanvasElement>(null);
  const targetCanvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<{ phase: "loading" | "ready" | "saving" | "error"; text: string }>({ phase: "loading", text: "Opening the PDF…" });
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [shift, setShift] = useState(0);
  const [sure, setSure] = useState(false);
  const [pick, setPick] = useState(0); // row shown in the target preview

  // read the first pages (contents) and every page's printed number (for the shift)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const doc = await openStoredPdf(issue.pdf_path!);
        if (!alive) { doc.destroy(); return; }
        docRef.current = doc; setNumPages(doc.numPages);
        const folios: (number | null)[] = [];
        for (let n = 1; n <= doc.numPages && alive; n++) {
          setState({ phase: "loading", text: `Reading page ${n} of ${doc.numPages}…` });
          const pg = await doc.getPage(n);
          const info = await analyzePage(doc, pg);
          if (n <= 10) linesRef.current[n - 1] = info.lines;
          folios[n - 1] = info.folio;
          pg.cleanup();
        }
        if (!alive) return;
        const saved = contentsOf(issue.pdf_links);
        const r = detectContents(linesRef.current, folios, doc.numPages);
        const p = saved?.page || r?.page || 2;
        const entries = saved?.page && saved.page !== r?.page ? readEntries(linesRef.current[saved.page - 1] || [], doc.numPages) : r?.entries || [];
        setPage(p); setRows(entries.map((e) => ({ ...e, on: true })));
        setShift(saved?.shift ?? r?.shift ?? 0); setSure(!!r?.sure || saved?.status === "checked");
        setState({ phase: "ready", text: "" });
      } catch (e) { if (alive) setState({ phase: "error", text: "Could not open the PDF: " + (e as Error).message }); }
    })();
    return () => { alive = false; docRef.current?.destroy?.(); };
  }, [issue.id, issue.pdf_path, issue.pdf_links]);

  // draw the contents page and the selected entry's target page
  const draw = useCallback(async (n: number, cv: HTMLCanvasElement | null, width: number) => {
    const doc = docRef.current; if (!doc || !cv || n < 1 || n > doc.numPages) return;
    const pg = await doc.getPage(n); const v = pg.getViewport({ scale: 1 }); const vp = pg.getViewport({ scale: width / v.width });
    const off = document.createElement("canvas"); off.width = vp.width; off.height = vp.height;
    await pg.render({ canvasContext: off.getContext("2d"), viewport: vp }).promise;
    cv.width = off.width; cv.height = off.height; cv.getContext("2d")!.drawImage(off, 0, 0);
  }, []);
  useEffect(() => { if (state.phase !== "loading") draw(page, pageCanvas.current, 520); }, [page, state.phase, draw]);
  const target = rows[pick] ? rows[pick].printed + shift : 0;
  useEffect(() => { if (state.phase !== "loading" && target) draw(target, targetCanvas.current, 220); }, [target, state.phase, draw]);

  // Esc closes
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && state.phase !== "saving") closeContents(); };
    window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc);
  }, [closeContents, state.phase]);

  const changePage = (n: number) => {
    const p = Math.max(2, Math.min(Math.min(10, numPages), n));
    setPage(p); setPick(0);
    setRows(readEntries(linesRef.current[p - 1] || [], numPages).map((e) => ({ ...e, on: true })));
  };
  const chosen = rows.filter((r) => r.on && r.printed + shift >= 1 && r.printed + shift <= numPages);

  async function save(off?: boolean) {
    setState({ phase: "saving", text: "Saving…" });
    try {
      const out = await saveContents(issue.id, numPages, off ? "off" : { page, entries: chosen, shift });
      setIssueLinks(issue.id, out);
      toast(off ? "Contents links turned off for this issue" : `Saved ${chosen.length} contents link${chosen.length === 1 ? "" : "s"}`);
      closeContents();
    } catch (e) { setState({ phase: "ready", text: "Could not save: " + (e as Error).message }); }
  }

  return (
    <div className="overlay on" role="dialog" aria-modal="true" aria-label="Contents links" onClick={(e) => { if (e.target === e.currentTarget && state.phase !== "saving") closeContents(); }}>
      <div className="panel wide a-cmodal">
        <div className="a-cardhead">
          <div><h2>Contents links — {issue.title}</h2>
            <p className="meta" style={{ margin: 0 }}>Each line of the contents page becomes a link that opens its article. Check the page numbers, then save.</p></div>
          <button type="button" className="btn ghost small" aria-label="Close" disabled={state.phase === "saving"} onClick={closeContents}>✕</button>
        </div>

        {state.phase === "loading" && <p className="meta" role="status">{state.text}</p>}
        {state.phase === "error" && <p className="a-err" role="alert">{state.text}</p>}

        {state.phase !== "loading" && state.phase !== "error" && <>
          {!sure && rows.length > 0 && <p className="a-warn" style={{ margin: "10px 0" }}><b>Please check the page shift</b><span>The magazine’s page numbers couldn’t be matched to the PDF for sure. Click an entry and look at the preview: adjust “Shift” until the preview shows that article’s first page.</span></p>}
          <div className="a-ctools">
            <span>Contents page</span>
            <button type="button" className="btn ghost small" aria-label="Previous page" onClick={() => changePage(page - 1)} disabled={page <= 2}>‹</button>
            <b>{page}</b>
            <button type="button" className="btn ghost small" aria-label="Next page" onClick={() => changePage(page + 1)} disabled={page >= Math.min(10, numPages)}>›</button>
            <span style={{ marginLeft: 18 }}>Shift</span>
            <button type="button" className="btn ghost small" aria-label="Shift down" onClick={() => setShift(shift - 1)}>−</button>
            <b>{shift > 0 ? "+" + shift : shift}</b>
            <button type="button" className="btn ghost small" aria-label="Shift up" onClick={() => setShift(shift + 1)}>+</button>
            <small className="meta">printed page {shift >= 0 ? "+" : "−"} {Math.abs(shift)} = PDF page</small>
          </div>
          <div className="a-cgrid">
            <div className="a-cpage">
              <canvas ref={pageCanvas} />
              {rows.map((r, k) => (
                <button key={k} type="button" className={"a-cbox" + (r.on ? "" : " off") + (k === pick ? " sel" : "")} aria-label={`Entry ${k + 1}: ${r.title}`}
                  style={{ left: r.box.x * 100 + "%", top: r.box.y * 100 + "%", width: r.box.w * 100 + "%", height: r.box.h * 100 + "%" }}
                  onClick={() => setPick(k)}><i>{k + 1}</i></button>
              ))}
            </div>
            <div className="a-clist">
              {rows.length ? <>
                <label className="a-inline" style={{ marginBottom: 6 }}><input type="checkbox" checked={rows.every((r) => r.on)} onChange={(e) => setRows(rows.map((r) => ({ ...r, on: e.target.checked })))} /> Select all</label>
                <div className="a-clines">{rows.map((r, k) => {
                  const t = r.printed + shift, bad = t < 1 || t > numPages;
                  return (
                    <div key={k} className={"a-cline" + (k === pick ? " sel" : "")}>
                      <input type="checkbox" checked={r.on} aria-label={`Use entry ${k + 1}`} onChange={(e) => setRows(rows.map((x, j) => j === k ? { ...x, on: e.target.checked } : x))} />
                      <button type="button" className="a-ctitle" onClick={() => setPick(k)}><i>{k + 1}</i> {r.title}</button>
                      <span className={bad ? "a-err" : "meta"}>p.{r.printed} → {bad ? "no such page" : "opens " + t}</span>
                    </div>
                  );
                })}</div>
                {target >= 1 && target <= numPages && <div className="a-ctarget"><span className="meta">Entry {pick + 1} opens PDF page {target}:</span><canvas ref={targetCanvas} /></div>}
              </> : <p className="a-empty">No contents entries were found on page {page}. Use ‹ › to pick the contents page, or turn contents links off for this issue.</p>}
            </div>
          </div>
          {state.text && <p className="status" role="status">{state.text}</p>}
          <div className="a-formfoot">
            <button type="button" className="btn" disabled={state.phase === "saving" || !chosen.length} onClick={() => save()}>{state.phase === "saving" ? "Saving…" : `Save ${chosen.length} link${chosen.length === 1 ? "" : "s"}`}</button>
            <button type="button" className="btn ghost" disabled={state.phase === "saving"} onClick={closeContents}>Cancel</button>
            <button type="button" className="btn ghost" style={{ marginLeft: "auto" }} disabled={state.phase === "saving"} onClick={() => save(true)}>Turn off contents links</button>
          </div>
        </>}
      </div>
    </div>
  );
}
