"use client";
import { useState } from "react";
import { fileSize, isPdf, makePages, readPdfFile, tooBig } from "@/lib/adminPdf";
import { siteUrl } from "@/lib/config";
import { sb } from "@/lib/supabase";
import type { Issue, Publication } from "@/lib/types";
import { slugify, TOPIC_NAMES } from "@/lib/util";
import type { Toast } from "./Admin";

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

const Check = ({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) =>
  <div className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {children}</div>;

// ---------- upload a new issue ----------
export function NewIssueModal({ pubs, onClose, onDone }: { pubs: Publication[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ pub: pubs[0]?.id || "", title: "", date: "", desc: "", email: true, publish: false, unlisted: false, download: false });
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) { setStatus("Please drag in or choose the PDF file."); return; }
    if (!isPdf(file)) { setStatus("That file is not a PDF. Please choose a PDF."); return; }
    setBusy(true);
    try {
      setStatus("Reading the PDF…");
      const { doc, v1, coverBlob } = await readPdfFile(file);
      const id = crypto.randomUUID();
      const pub = pubs.find((p) => p.id === f.pub)!;
      const slug = slugify(`${pub.slug} ${f.title}`) + "-" + id.slice(0, 4);
      const db = sb();
      setStatus(`Uploading the PDF (${(file.size / 1048576).toFixed(1)} MB) — please keep this page open…`);
      const up = await db.storage.from("issue-pdfs").upload(`${id}.pdf`, file, { contentType: "application/pdf" });
      if (up.error) throw new Error(/size|exceed|large/i.test(up.error.message) ? "The PDF is larger than your Supabase upload limit. Raise the limit in Supabase → Storage → Settings (see guide), or compress the PDF." : up.error.message);
      setStatus("Saving the cover…");
      const cu = await db.storage.from("covers").upload(`${id}.jpg`, coverBlob, { contentType: "image/jpeg", upsert: true });
      if (cu.error) throw new Error(cu.error.message);
      const coverUrl = db.storage.from("covers").getPublicUrl(`${id}.jpg`).data.publicUrl;
      const { error } = await db.from("issues").insert({ id, publication_id: pub.id, slug, title: f.title.trim(), description: f.desc.trim() || null,
        issue_date: f.date || null, pdf_path: `${id}.pdf`, cover_url: coverUrl, page_count: doc.numPages,
        page_width: v1.width, page_height: v1.height, requires_email: f.email, published: f.publish,
        unlisted: f.unlisted, allow_download: f.download });
      if (error) throw new Error(error.message);
      setStatus("Making fast-loading pages…");
      await makePages(id, doc, (n, N) => setStatus(`Making fast-loading pages: ${n} of ${N} — please keep this page open…`));
      setStatus("Done!"); onDone();
    } catch (err) { setStatus("Problem: " + (err as Error).message); setBusy(false); }
  }

  return (
    <div className="overlay on"><div className="panel">
      <h2>Upload a new issue</h2>
      <p className="meta">Upload the finished PDF. Links already inside the PDF (ads, websites) become clickable automatically.</p>
      <form onSubmit={submit}>
        <label>Magazine</label><select required value={f.pub} onChange={(e) => set("pub")(e.target.value)}>{pubs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <label>Issue title</label><input type="text" required placeholder="e.g. December 2026 – Small Business Awards Edition" value={f.title} onChange={(e) => set("title")(e.target.value)} />
        <label>Issue date</label><input type="date" value={f.date} onChange={(e) => set("date")(e.target.value)} />
        <label>Short description (optional)</label><textarea rows={2} value={f.desc} onChange={(e) => set("desc")(e.target.value)} />
        <label>PDF file</label>
        <DropZone file={file} onFile={(x) => { setFile(x); if (x && isPdf(x) && /PDF/.test(status)) setStatus(""); }} />
        <Check checked={f.email} onChange={set("email")}>Ask readers for their email before reading</Check>
        <Check checked={f.publish} onChange={set("publish")}>Publish now (readers can open it)</Check>
        <Check checked={f.unlisted} onChange={set("unlisted")}>Hidden from the library (only people with the link can read it)</Check>
        <Check checked={f.download} onChange={set("download")}>Let readers download the PDF</Check>
        <div style={{ marginTop: 20 }} className="row"><button className="btn" type="submit" disabled={busy}>Upload issue</button><button className="btn ghost" type="button" onClick={onClose}>Cancel</button></div>
        <div className="status">{status}</div>
      </form>
    </div></div>
  );
}

// ---------- edit an issue / replace its PDF ----------
export function EditIssueModal({ issue: i, pubs, toast, onClose, onSaved }: { issue: Issue; pubs: Publication[]; toast: Toast; onClose: () => void; onSaved: (patch: Partial<Issue>) => void }) {
  const [f, setF] = useState({
    pub: i.publication_id, title: i.title || "", date: i.issue_date || "", desc: i.description || "",
    csTitle: i.cover_story_title || "", csText: i.cover_story_text || "", featured: !!i.featured, topics: i.topics || [],
    published: !!i.published, email: !!i.requires_email, unlisted: !!i.unlisted, download: !!i.allow_download,
  });
  const set = (k: keyof typeof f) => (v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const [status, setStatus] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [rStatus, setRStatus] = useState("");
  const [replacing, setReplacing] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const patch: Partial<Issue> = { publication_id: f.pub, title: f.title.trim(), issue_date: f.date || null,
      description: f.desc.trim() || null, published: f.published, requires_email: f.email,
      unlisted: f.unlisted, allow_download: f.download,
      cover_story_title: f.csTitle.trim() || null, cover_story_text: f.csText.trim() || null, featured: f.featured, topics: f.topics };
    if (!patch.title) { setStatus("Please enter a title."); return; }
    setStatus("Saving…");
    const { error } = await sb().from("issues").update(patch).eq("id", i.id);
    if (error) { setStatus("Could not save: " + error.message); return; }
    onSaved(patch); setStatus("Saved."); toast("Saved");
  }

  async function replace() {
    if (!file) { setRStatus("Drag in or choose the new PDF file first."); return; }
    if (!isPdf(file)) { setRStatus("That file is not a PDF. Please choose a PDF."); return; }
    const st = setRStatus;
    setReplacing(true);
    try {
      const db = sb();
      st("Reading the new PDF…");
      const { doc, v1, coverBlob } = await readPdfFile(file);
      const stamp = Date.now(), pdfPath = `${i.id}-${stamp}.pdf`, coverPath = `${i.id}-${stamp}.jpg`;
      st(`Uploading (${(file.size / 1048576).toFixed(1)} MB) — please keep this page open…`);
      const up = await db.storage.from("issue-pdfs").upload(pdfPath, file, { contentType: "application/pdf" });
      if (up.error) throw new Error(tooBig(up.error.message));
      const cu = await db.storage.from("covers").upload(coverPath, coverBlob, { contentType: "image/jpeg" });
      if (cu.error) throw new Error(cu.error.message);
      const coverUrl = db.storage.from("covers").getPublicUrl(coverPath).data.publicUrl;
      const oldPdf = i.pdf_path, oldCover = (i.cover_url || "").split("/covers/")[1];
      const patch: Partial<Issue> = { pdf_path: pdfPath, cover_url: coverUrl, page_count: doc.numPages, page_width: v1.width, page_height: v1.height, pages_ready: false, pdf_links: null };
      const { error } = await db.from("issues").update(patch).eq("id", i.id);
      if (error) throw new Error(error.message);
      if (oldPdf) await db.storage.from("issue-pdfs").remove([oldPdf]);
      if (oldCover) await db.storage.from("covers").remove([decodeURIComponent(oldCover.split("?")[0])]);
      onSaved(patch);
      const { data: hs } = await db.from("hotspots").select("page_number").eq("issue_id", i.id).gt("page_number", doc.numPages);
      await makePages(i.id, doc, (n, N) => st(`Making fast-loading pages: ${n} of ${N} — please keep this page open…`));
      onSaved({ pages_ready: true });
      st(`Done! The new PDF has ${doc.numPages} pages.` + (hs && hs.length ? ` Note: ${hs.length} link(s) were on pages that no longer exist — open "Links & videos" to check them.` : " Your links and videos are kept — open \"Links & videos\" to check they still sit in the right place."));
      toast("PDF replaced");
    } catch (err) { st("Problem: " + (err as Error).message); }
    setReplacing(false);
  }

  return (
    <div className="overlay on"><div className="panel">
      <h2>Edit issue</h2>
      <form onSubmit={save}>
        <label>Magazine</label><select required value={f.pub} onChange={(e) => set("pub")(e.target.value)}>{pubs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <label>Issue title</label><input type="text" required value={f.title} onChange={(e) => set("title")(e.target.value)} />
        <label>Issue date</label><input type="date" value={f.date} onChange={(e) => set("date")(e.target.value)} />
        <label>Short description (optional)</label><textarea rows={3} value={f.desc} onChange={(e) => set("desc")(e.target.value)} />
        <label>Cover story headline (shown on the homepage)</label><input type="text" placeholder="e.g. A Family Recipe for Growth" value={f.csTitle} onChange={(e) => set("csTitle")(e.target.value)} />
        <label>Cover story summary (one or two sentences)</label><textarea rows={2} placeholder="e.g. How Toronto's franchising and tradition are fueling expansion across Canada." value={f.csText} onChange={(e) => set("csText")(e.target.value)} />
        <label>Topics (readers can browse by these)</label>
        <div className="seg" style={{ flexWrap: "wrap" }}>
          {TOPIC_NAMES.map((t) => (
            <label key={t}><input type="checkbox" checked={f.topics.includes(t)} onChange={(e) => set("topics")(e.target.checked ? [...f.topics, t] : f.topics.filter((x) => x !== t))} /> {t}</label>
          ))}
        </div>
        <Check checked={f.featured} onChange={set("featured")}>Feature this issue at the top of the homepage</Check>
        <Check checked={f.published} onChange={set("published")}>Published (readers can open it)</Check>
        <Check checked={f.email} onChange={set("email")}>Ask readers for their email before reading</Check>
        <Check checked={f.unlisted} onChange={set("unlisted")}>Hidden from the library (only people with the link can read it)</Check>
        <Check checked={f.download} onChange={set("download")}>Let readers download the PDF</Check>
        <div style={{ marginTop: 18 }} className="row"><button className="btn" type="submit">Save changes</button><button className="btn ghost" type="button" onClick={onClose}>Close</button></div>
        <div className="status">{status}</div>
      </form>
      <div className="card" style={{ marginTop: 18, background: "#fbfaf6" }}>
        <b>Replace the PDF</b>
        <p className="meta" style={{ margin: "4px 0 0" }}>Upload a corrected or longer version. Your links, videos and stats stay. The link to the issue stays the same.</p>
        <div style={{ marginTop: 10 }}><DropZone file={file} onFile={(x) => { setFile(x); if (x && isPdf(x) && /PDF/.test(rStatus)) setRStatus(""); }} /></div>
        <div style={{ marginTop: 10 }}><button className="btn small" type="button" disabled={replacing} onClick={replace}>Upload new PDF</button></div>
        <div className="status">{rStatus}</div>
      </div>
    </div></div>
  );
}

// ---------- share / embed ----------
export function ShareModal({ issue: i, toast, onClose }: { issue: Issue; toast: Toast; onClose: () => void }) {
  const link = `${siteUrl()}/read?issue=${encodeURIComponent(i.slug)}`;
  const embed = `<iframe src="${link}&embed=1" style="width:100%;max-width:1200px;aspect-ratio:3/2;min-height:480px;border:0;border-radius:8px" allow="fullscreen; autoplay" allowfullscreen title="${i.title.replace(/"/g, "")}"></iframe>`;
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); toast("Copied"); } catch { prompt("Copy:", t); } };
  return (
    <div className="overlay on"><div className="panel">
      <h2>Share this issue</h2>
      <label>Link to the issue</label><code className="embed">{link}</code>
      <div style={{ margin: "8px 0 4px" }}><button className="btn small" onClick={() => copy(link)}>Copy link</button></div>
      <label>Embed code (paste into canadiansme.ca or any website)</label><code className="embed">{embed}</code>
      <div style={{ marginTop: 8 }} className="row"><button className="btn small" onClick={() => copy(embed)}>Copy embed code</button><button className="btn ghost small" onClick={onClose}>Close</button></div>
    </div></div>
  );
}
