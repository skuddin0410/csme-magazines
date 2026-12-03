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

// ---------- share / embed ----------
export const shareLinks = (i: Issue) => {
  const link = `${siteUrl()}/read?issue=${encodeURIComponent(i.slug)}`;
  const embed = `<iframe src="${link}&embed=1" style="width:100%;max-width:1200px;aspect-ratio:3/2;min-height:480px;border:0;border-radius:8px" allow="fullscreen; autoplay" allowfullscreen title="${i.title.replace(/"/g, "")}"></iframe>`;
  return { link, embed };
};

export function ShareBox({ issue: i, toast }: { issue: Issue; toast: Toast }) {
  const { link, embed } = shareLinks(i);
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); toast("Copied"); } catch { prompt("Copy:", t); } };
  return (
    <div>
      {!i.published && <p className="a-note">This issue is still a draft — publish it so readers can open the link.</p>}
      <label htmlFor="shLink">Link to the issue</label>
      <div className="a-copyrow"><input id="shLink" type="text" readOnly value={link} onFocus={(e) => e.target.select()} /><button className="btn small" type="button" onClick={() => copy(link)}>Copy link</button></div>
      <label htmlFor="shEmbed">Embed code — paste into canadiansme.ca or any website</label>
      <textarea id="shEmbed" readOnly rows={3} value={embed} onFocus={(e) => e.target.select()} className="a-code" />
      <div style={{ marginTop: 8 }}><button className="btn small" type="button" onClick={() => copy(embed)}>Copy embed code</button></div>
    </div>
  );
}

export function ShareModal({ issue: i, toast, onClose }: { issue: Issue; toast: Toast; onClose: () => void }) {
  return (
    <div className="overlay on" role="dialog" aria-modal="true" aria-label="Share this issue" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="panel">
      <h2>Share “{i.title}”</h2>
      <ShareBox issue={i} toast={toast} />
      <div style={{ marginTop: 16 }}><button className="btn ghost small" type="button" onClick={onClose}>Close</button></div>
    </div></div>
  );
}
