"use client";
import { useState } from "react";
import { fileSize, isPdf } from "@/lib/adminPdf";
import { siteUrl } from "@/lib/config";
import type { Issue } from "@/lib/types";
import type { Toast } from "./AdminContext";

/** Drag & drop (or click) box for choosing a PDF. */
export function DropZone({ file, onFile }: { file: File | null; onFile: (f: File | null) => void }) {
  const [over, setOver] = useState(false);
  const ok = file ? isPdf(file) : true;
  return (
    <label className={"drop" + (over ? " over" : "")}
      onDragEnter={(e) => { e.preventDefault(); setOver(true); }} onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)} onDragEnd={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onFile(f); }}>
      <input type="file" accept="application/pdf" onChange={(e) => onFile(e.target.files?.[0] || null)} />
      <div className="dicon">⇪</div><b>Drag &amp; drop your PDF here</b><span className="dsub">or click to choose a file</span>
      <div className={"dfile" + (ok ? "" : " bad")}>{file ? (ok ? `✓ ${file.name} (${fileSize(file)})` : `✕ ${file.name} is not a PDF — please choose a PDF file`) : ""}</div>
    </label>
  );
}

export const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) =>
  <div className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {children}</div>;

// ---------- share / embed (like Issuu: pick a style, a start page, see it, copy it) ----------
type EmbedStyle = "responsive" | "fixed" | "cover";
type EmbedOpts = { style: EmbedStyle; shape: "spread" | "single"; width: number; height: number; page: number };

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function embedCode(i: Issue, o: EmbedOpts) {
  const base = `${siteUrl()}/read?issue=${encodeURIComponent(i.slug)}`;
  const link = base + (o.page > 1 ? `&page=${o.page}` : "");
  const src = `${base}&embed=1${o.page > 1 ? `&page=${o.page}` : ""}`;
  const title = esc(i.title);
  if (o.style === "cover")
    return `<a href="${link}" target="_blank" rel="noopener" title="Read ${title}" style="display:inline-block;max-width:100%"><img src="${i.cover_url || ""}" alt="Read ${title}" style="display:block;width:320px;max-width:100%;height:auto;border-radius:4px;box-shadow:0 10px 24px -10px rgba(0,0,0,.45)"></a>`;
  if (o.style === "fixed")
    return `<iframe src="${src}" width="${o.width}" height="${o.height}" style="max-width:100%;border:0;border-radius:8px" allow="fullscreen; autoplay" allowfullscreen title="${title}"></iframe>`;
  const ratio = o.shape === "spread" ? "3/2" : "3/4";
  return `<iframe src="${src}" style="width:100%;max-width:${o.shape === "spread" ? 1200 : 640}px;aspect-ratio:${ratio};min-height:480px;border:0;border-radius:8px" allow="fullscreen; autoplay" allowfullscreen title="${title}"></iframe>`;
}

export const shareLinks = (i: Issue) => ({ link: `${siteUrl()}/read?issue=${encodeURIComponent(i.slug)}`, embed: embedCode(i, { style: "responsive", shape: "spread", width: 900, height: 600, page: 1 }) });

export function ShareBox({ issue: i, toast, compact }: { issue: Issue; toast: Toast; compact?: boolean }) {
  const [o, setO] = useState<EmbedOpts>({ style: "responsive", shape: "spread", width: 900, height: 600, page: 1 });
  const [preview, setPreview] = useState(!compact);
  const set = <K extends keyof EmbedOpts>(k: K, v: EmbedOpts[K]) => setO((x) => ({ ...x, [k]: v }));
  const link = `${siteUrl()}/read?issue=${encodeURIComponent(i.slug)}${o.page > 1 ? `&page=${o.page}` : ""}`;
  const code = embedCode(i, o);
  const copy = async (t: string, what: string) => { try { await navigator.clipboard.writeText(t); toast(what + " copied"); } catch { prompt("Copy:", t); } };
  const maxPage = i.page_count || 999;
  return (
    <div className="a-share">
      {!i.published && <p className="a-note">This issue is still a draft — publish it so the link and embed open for readers.</p>}
      <label htmlFor="shLink">Link to the issue</label>
      <div className="a-copyrow"><input id="shLink" type="text" readOnly value={link} onFocus={(e) => e.target.select()} /><button className="btn small" type="button" onClick={() => copy(link, "Link")}>Copy link</button></div>

      <h3>Embed on a website</h3>
      <div className="a-chips" role="radiogroup" aria-label="Embed style">
        {([["responsive", "Responsive (fits the page)"], ["fixed", "Fixed size"], ["cover", "Cover image that opens the reader"]] as [EmbedStyle, string][]).map(([k, t]) => (
          <button key={k} type="button" role="radio" aria-checked={o.style === k} className={"a-chip" + (o.style === k ? " on" : "")} onClick={() => set("style", k)}>{t}</button>
        ))}
      </div>
      <div className="a-embedopts">
        {o.style === "responsive" && <div><label htmlFor="shShape">Shape</label>
          <select id="shShape" value={o.shape} onChange={(e) => set("shape", e.target.value as EmbedOpts["shape"])}><option value="spread">Two-page spread (wide)</option><option value="single">Single page (tall)</option></select></div>}
        {o.style === "fixed" && <>
          <div><label htmlFor="shW">Width (px)</label><input id="shW" type="number" min={300} max={2000} value={o.width} onChange={(e) => set("width", Math.max(0, +e.target.value || 0))} /></div>
          <div><label htmlFor="shH">Height (px)</label><input id="shH" type="number" min={300} max={2000} value={o.height} onChange={(e) => set("height", Math.max(0, +e.target.value || 0))} /></div>
        </>}
        <div><label htmlFor="shPage">Open on page</label><input id="shPage" type="number" min={1} max={maxPage} value={o.page} onChange={(e) => set("page", Math.min(maxPage, Math.max(1, +e.target.value || 1)))} /></div>
      </div>
      <label htmlFor="shEmbed">Embed code — paste it into a “Custom HTML” block (WordPress) or any web page</label>
      <textarea id="shEmbed" readOnly rows={4} value={code} onFocus={(e) => e.target.select()} className="a-code" />
      <div className="a-formfoot" style={{ marginTop: 8 }}>
        <button className="btn small" type="button" onClick={() => copy(code, "Embed code")}>Copy embed code</button>
        <button className="btn ghost small" type="button" aria-expanded={preview} onClick={() => setPreview(!preview)}>{preview ? "Hide preview" : "Show preview"}</button>
      </div>
      {preview && (
        <div className="a-preview" aria-label="Embed preview">
          <div className="meta" style={{ marginBottom: 6 }}>Preview — this is how it looks on another website{!i.published ? " (drafts won’t open for readers)" : ""}</div>
          <div dangerouslySetInnerHTML={{ __html: code }} />
        </div>
      )}
    </div>
  );
}

export function ShareModal({ issue: i, toast, onClose }: { issue: Issue; toast: Toast; onClose: () => void }) {
  return (
    <div className="overlay on" role="dialog" aria-modal="true" aria-label="Share this issue" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="panel wide">
      <h2>Share “{i.title}”</h2>
      <ShareBox issue={i} toast={toast} compact />
      <div style={{ marginTop: 16 }}><button className="btn ghost small" type="button" onClick={onClose}>Close</button></div>
    </div></div>
  );
}
