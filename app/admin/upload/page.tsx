"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { issueHref, shortName, useAdmin } from "@/components/admin/AdminContext";
import { Check, DropZone, ShareBox } from "@/components/admin/IssueForms";
import { allLinks, contentsOf, linkAddress, linkType } from "@/lib/links";
import { applyMatches, findMatches, loadAllHotspots, SAME_PAGE_STRICT } from "@/lib/reuse";
import { baseSlug, fileSize, freeSlug, isPdf, uploadNewIssue } from "@/lib/adminPdf";
import { EMAIL_LATER, siteUrl } from "@/lib/config";
import type { Issue } from "@/lib/types";

const STEPS = ["Magazine & PDF", "Details", "Who can read it", "Publish"];

export default function UploadPage() {
  const { data, mag, loadAll, toast, setIssueLinks, openContents } = useAdmin();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ pub: "", title: "", date: "", desc: "", csTitle: "", email: true, publish: true, unlisted: false, download: false, featured: false });
  const [err, setErr] = useState("");
  const [run, setRun] = useState<{ busy: boolean; text: string; pct: number; done?: Issue | null; failed?: boolean; links?: Record<string, unknown>; reused?: number }>({ busy: false, text: "", pct: 0 });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => { setF((x) => ({ ...x, [k]: v })); setErr(""); };

  // start with the magazine you're working on
  useEffect(() => {
    if (f.pub || !data.pubs.length) return;
    const p = data.pubs.find((x) => x.slug === mag) || data.pubs[0];
    setF((x) => ({ ...x, pub: p.id, email: !EMAIL_LATER.includes(p.slug) }));
  }, [data.pubs, mag, f.pub]);
  // keep the browser from leaving mid-upload
  useEffect(() => {
    if (!run.busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [run.busy]);

  const check = (s: number) => {
    if (s >= 1) { if (!f.pub) return "Choose a magazine."; if (!file) return "Drag in or choose the PDF file."; if (!isPdf(file)) return "That file is not a PDF. Please choose a PDF."; }
    if (s >= 2 && !f.title.trim()) return "Please enter the issue title.";
    return "";
  };
  const goTo = (s: number) => {
    if (run.busy || run.done) return;
    const problem = s > step ? check(Math.min(step, s - 1)) : "";
    if (problem) { setErr(problem); return; }
    setErr(""); setStep(s);
  };

  async function start() {
    const problem = check(2); if (problem) { setErr(problem); return; }
    const pub = data.pubs.find((p) => p.id === f.pub)!;
    setRun({ busy: true, text: "Starting…", pct: 0 });
    try {
      const r = await uploadNewIssue(file!, { pubId: pub.id, pubSlug: pub.slug, pubName: pub.name, pubShort: pub.short_name as string | null, slug: slug || undefined, title: f.title, date: f.date, desc: f.desc, csTitle: f.csTitle,
        email: f.email, publish: f.publish, unlisted: f.unlisted, download: f.download, featured: f.featured },
        (text, pct) => setRun((x) => ({ ...x, text, pct: pct ?? x.pct })));
      let fresh = await loadAll();
      // copy ad links from identical pages in earlier issues (strict match, so no review is needed)
      let reused = 0, links = r.links;
      try {
        setRun((x) => ({ ...x, text: "Looking for the same ads in earlier issues…" }));
        const hs = await loadAllHotspots();
        const m = findMatches(fresh.issues, hs, (i) => `${shortName(data.pubs.find((p) => p.id === i.publication_id))} · ${i.title}`, { only: r.id, max: SAME_PAGE_STRICT });
        if (m.length) {
          const saved = await applyMatches(m, fresh.issues);
          reused = m.length; links = saved[r.id] || links;
          setIssueLinks(r.id, links); fresh = await loadAll();
        }
      } catch { /* optional step: the issue is uploaded either way */ }
      setRun({ busy: false, text: "Done!", pct: 100, done: fresh.issues.find((x) => x.id === r.id) || null, links, reused });
      toast("Issue uploaded");
    } catch (e) {
      await loadAll();
      setRun((x) => ({ ...x, busy: false, failed: true, text: "Problem: " + (e as Error).message }));
    }
  }

  const pub = data.pubs.find((p) => p.id === f.pub);
  // the permanent link this issue will get, shown before uploading
  const [slug, setSlug] = useState("");
  useEffect(() => {
    if (!pub || !f.title.trim()) { setSlug(""); return; }
    let alive = true;
    const t = setTimeout(() => freeSlug({ slug: pub.slug, name: pub.name, short_name: pub.short_name as string | null }, f.title).then((x) => { if (alive) setSlug(x); }).catch(() => {}), 300);
    return () => { alive = false; clearTimeout(t); };
  }, [pub, f.title]);
  // an issue that looks like the same one: same magazine and same title, or same magazine and date
  // compared by the cleaned-up name, so "December 2026" and "She & Success Business Magazine December 2026" match
  const pubKey = pub ? { slug: pub.slug, name: pub.name, short_name: pub.short_name as string | null } : null;
  const dupe = pubKey && f.title.trim() ? data.issues.find((i) => i.publication_id === pub!.id && (baseSlug(pubKey, i.title) === baseSlug(pubKey, f.title) || (!!f.date && i.issue_date === f.date))) : undefined;
  const link = slug ? `${siteUrl()}/read?issue=${slug}` : "";
  return (
    <div>
      <nav className="a-crumbs" aria-label="Breadcrumb"><Link href="/admin/issues">Issues</Link> / Upload new issue</nav>
      <div className="a-head"><div><h1>Upload a new issue</h1><p>Four short steps. Links already in the PDF become clickable on their own.</p></div></div>

      <ol className="a-steps">
        {STEPS.map((name, k) => {
          const n = k + 1, done = n < step || (n === 4 && !!run.done);
          return <li key={n} className={(n === step ? "cur" : "") + (done ? " done" : "")}><button type="button" onClick={() => goTo(n)} aria-current={n === step ? "step" : undefined}>{done ? "✓" : n}</button><span>{name}</span></li>;
        })}
      </ol>

      <section className="a-card a-wizard">
        {step === 1 && <>
          <h2>Which magazine, and the PDF</h2>
          <p className="meta" style={{ marginTop: 0 }}>Pick the magazine first — the issue is filed under it.</p>
          <div className="a-maggrid" role="radiogroup" aria-label="Magazine">
            {data.pubs.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={f.pub === p.id} className={"a-magcard" + (f.pub === p.id ? " on" : "")} onClick={() => { set("pub", p.id); set("email", !EMAIL_LATER.includes(p.slug)); }}>
                <span className="a-swatch" style={{ background: (p.accent_color as string) || "#002364" }} /><span className="a-grow"><b>{shortName(p)}</b></span>
              </button>
            ))}
          </div>
          <div style={{ marginTop: 18 }}><DropZone file={file} onFile={(x) => { setFile(x); setErr(""); }} /></div>
        </>}

        {step === 2 && <>
          <h2>About this issue</h2>
          <p className="meta" style={{ marginTop: 0 }}>Only the title is needed now — the rest can be added later.</p>
          <div className="a-grid2">
            <div><label htmlFor="uTitle">Issue title</label><input id="uTitle" type="text" autoFocus placeholder="e.g. January 2027 – Small Business Awards Edition" value={f.title} onChange={(e) => set("title", e.target.value)} /></div>
            <div><label htmlFor="uDate">Issue date</label><input id="uDate" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></div>
          </div>
          <label htmlFor="uDesc">Short description (optional)</label><textarea id="uDesc" rows={3} value={f.desc} onChange={(e) => set("desc", e.target.value)} />
          <label htmlFor="uCs">Cover story headline (optional, shown on the home page)</label><input id="uCs" type="text" value={f.csTitle} onChange={(e) => set("csTitle", e.target.value)} />
          {link && <div className="a-linkbox"><span>Permanent link for this issue</span><b>{link}</b><small>It stays the same as a draft, after publishing, and when you replace the PDF later.</small></div>}
          {dupe && <Dupe issue={dupe} />}
        </>}

        {step === 3 && <>
          <h2>Who can read it</h2>
          <p className="meta" style={{ marginTop: 0 }}>You can change any of these later from the issue page.</p>
          <div className="a-grid2" role="radiogroup" aria-label="Reader access">
            <button type="button" role="radio" aria-checked={f.email} className={"a-choice" + (f.email ? " on" : "")} onClick={() => set("email", true)}><b>Ask for email first</b><small>Readers enter an email — grows your list</small></button>
            <button type="button" role="radio" aria-checked={!f.email} className={"a-choice" + (!f.email ? " on" : "")} onClick={() => set("email", false)}><b>Open to everyone</b><small>No email needed — more readers</small></button>
          </div>
          <Check checked={f.unlisted} onChange={(v) => set("unlisted", v)}>Hide from the library (only people with the link can read it)</Check>
          <Check checked={f.download} onChange={(v) => set("download", v)}>Let readers download the PDF</Check>
          <Check checked={f.featured} onChange={(v) => set("featured", v)}>Feature it at the top of the library</Check>
        </>}

        {step === 4 && <>
          <h2>{run.done ? "All done" : run.busy ? "Getting it ready" : "Ready to upload"}</h2>
          {!run.busy && !run.done && !run.failed && <>
            <div className="a-summary">
              <div><span>Magazine</span><b>{pub?.name}</b></div>
              <div><span>Title</span><b>{f.title}</b></div>
              <div style={{ gridColumn: "1 / -1" }}><span>Permanent link</span><b>{link || "…"}</b></div>
              <div><span>PDF</span><b>{file ? `${file.name} (${fileSize(file)})` : "—"}</b></div>
              <div><span>Readers</span><b>{f.email ? "Ask for email first" : "Open to everyone"}{f.unlisted ? " · hidden from library" : ""}{f.download ? " · download on" : ""}{f.featured ? " · featured" : ""}</b></div>
            </div>
            {dupe && <Dupe issue={dupe} />}
            <div className="a-grid2" role="radiogroup" aria-label="When it's ready">
              <button type="button" role="radio" aria-checked={f.publish} className={"a-choice" + (f.publish ? " on" : "")} onClick={() => set("publish", true)}><b>Publish when ready</b><small>Readers can open it as soon as it’s processed</small></button>
              <button type="button" role="radio" aria-checked={!f.publish} className={"a-choice" + (!f.publish ? " on" : "")} onClick={() => set("publish", false)}><b>Keep as draft</b><small>Check it first, publish later</small></button>
            </div>
          </>}
          {(run.busy || run.done || run.failed) && <>
            <p className="meta" style={{ marginTop: 0 }}>{run.busy ? "Keep this tab open — this can take a few minutes for a large issue." : ""}</p>
            <div className="a-bar big"><div style={{ width: run.pct + "%", background: run.failed ? "#b42318" : run.done ? "#1d6b3a" : undefined }} /></div>
            <p className="status" role="status">{run.text}</p>
          </>}
          {run.done && <FoundLinks links={run.links} reused={run.reused || 0} onCheck={() => run.done && openContents(run.done)} />}
          {run.done && <div className="a-card" style={{ background: "#fbfaf6", marginTop: 16 }}><h2>Share &amp; embed</h2><ShareBox issue={run.done} toast={toast} compact /></div>}
          {run.done && <div className="a-formfoot"><Link className="btn" href={issueHref(run.done)}>Open the issue</Link><Link className="btn ghost" href={issueHref(run.done, "links")}>See all links</Link><button className="btn ghost" type="button" onClick={() => { setFile(null); setF((x) => ({ ...x, title: "", date: "", desc: "", csTitle: "" })); setRun({ busy: false, text: "", pct: 0 }); setStep(1); }}>Upload another</button></div>}
          {run.failed && <div className="a-formfoot"><Link className="btn" href="/admin/issues">Go to issues</Link><button className="btn ghost" type="button" onClick={() => setRun({ busy: false, text: "", pct: 0 })}>Try again</button></div>}
        </>}

        {err && <p className="a-err" role="alert">{err}</p>}
        {!run.busy && !run.done && !run.failed && (
          <div className="a-wizfoot">
            {step === 1 ? <Link className="btn ghost" href="/admin/issues">Cancel</Link> : <button className="btn ghost" type="button" onClick={() => setStep(step - 1)}>← Back</button>}
            {step < 4 ? <button className="btn" type="button" onClick={() => goTo(step + 1)}>Next →</button> : <button className="btn" type="button" onClick={start}>Upload issue</button>}
          </div>
        )}
      </section>
    </div>
  );
}

// what the scan found, by type, with the first few addresses
function FoundLinks({ links, reused, onCheck }: { links?: Record<string, unknown>; reused: number; onCheck: () => void }) {
  const contents = contentsOf(links);
  const all = allLinks(links);
  const by = (t: string) => all.filter((h) => linkType(h) === t).length;
  const sites = [...new Set(all.filter((h) => h.kind !== "page").map(linkAddress))];
  return (
    <div className="a-found">
      <b>🔗 {all.length ? `${all.length} link${all.length === 1 ? "" : "s"} found and made clickable` : "No links were found in this PDF"}</b>
      {all.length > 0 && <span>{[["Website", "websites"], ["Email", "emails"], ["Goes to a page", "contents / page links"], ["Video", "videos"]].map(([t, n]) => by(t) ? `${by(t)} ${n}` : "").filter(Boolean).join(" · ")}</span>}
      {sites.length > 0 && <span className="meta">{sites.slice(0, 6).join(", ")}{sites.length > 6 ? ` and ${sites.length - 6} more` : ""}</span>}
      {contents?.status === "auto" && <span>☰ {contents.count} contents links added automatically. <button type="button" className="a-linkbtn" style={{ padding: 0 }} onClick={onCheck}>Check them</button></span>}
      {contents?.status === "unsure" && <span>☰ The contents page was found but its page numbers need a quick check. <button type="button" className="a-linkbtn" style={{ padding: 0 }} onClick={onCheck}>Check contents links</button></span>}
      {reused > 0 && <span>⧉ {reused} ad link{reused === 1 ? "" : "s"} copied from the same ads in earlier issues (marked “Reused” in the Links list).</span>}
    </div>
  );
}

// Uploading the same issue twice gives it a second link. Replacing the PDF keeps one link.
function Dupe({ issue }: { issue: Issue }) {
  return (
    <div className="a-warn" role="alert">
      <b>This issue may already exist: “{issue.title}”{issue.published ? "" : " (draft)"}</b>
      <span>If you are updating it, replace its PDF instead — the link, embeds, stats, links and videos all stay the same. A new upload gets a different link.</span>
      <Link className="btn small" href={issueHref(issue, "pdf")}>Replace that issue’s PDF →</Link>
    </div>
  );
}
