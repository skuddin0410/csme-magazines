"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { nfmt, shortName, useAdmin } from "@/components/admin/AdminContext";
import { Pills } from "@/components/admin/IssueBits";
import { DropZone, ShareBox } from "@/components/admin/IssueForms";
import { isPdf, replaceIssuePdf } from "@/lib/adminPdf";
import { sb } from "@/lib/supabase";
import type { Hot, Issue } from "@/lib/types";
import { fmtDate, mins, TOPIC_NAMES } from "@/lib/util";

const TABS = [["details", "Details"], ["links", "Links & videos"], ["share", "Share & embed"], ["stats", "Stats"], ["pdf", "Replace PDF"]] as const;
type Tab = typeof TABS[number][0];

export default function IssuePage() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const { data, pubOf, deleteIssue, toast } = useAdmin();
  const issue = data.issues.find((x) => x.id === id);
  const tab = (TABS.some(([k]) => k === sp.get("tab")) ? sp.get("tab") : "details") as Tab;
  const go = (t: Tab) => router.replace(`/admin/issues/${id}${t === "details" ? "" : "?tab=" + t}`, { scroll: false });

  if (!data.loaded) return <p className="meta">Loading…</p>;
  if (!issue) return <div className="a-card"><h2>Issue not found</h2><p className="meta">It may have been deleted.</p><Link className="btn" href="/admin/issues">Back to issues</Link></div>;
  const pub = pubOf(issue);

  return (
    <div>
      <nav className="a-crumbs" aria-label="Breadcrumb"><Link href="/admin/issues">Issues</Link> / <Link href={`/admin/issues?mag=${pub?.slug || ""}`}>{shortName(pub)}</Link> / {issue.title}</nav>
      <div className="a-ihead">
        <span className="a-cov big" style={{ backgroundImage: `url('${issue.cover_url || ""}')` }} />
        <div className="a-grow">
          <div className="a-kick" style={{ color: (pub?.accent_color as string) || "#002364" }}>{pub?.name}</div>
          <h1>{issue.title}</h1>
          <div className="a-pills"><Pills i={issue} /><span className="a-pill mute">{issue.requires_email ? "Email required" : "Open to all"}</span>
            <span className="meta">{issue.page_count || "?"} pages{issue.issue_date ? " · " + fmtDate(issue.issue_date) : ""} · {nfmt(data.stats[issue.id]?.opens)} opens</span></div>
        </div>
        <div className="a-actions"><a className="btn ghost" href={`/read?issue=${encodeURIComponent(issue.slug)}`} target="_blank" rel="noopener">View as reader ↗</a><button className="btn" type="button" onClick={() => go("share")}>Share / embed</button></div>
      </div>

      <div className="a-tabs" role="tablist" aria-label="Issue sections">
        {TABS.map(([k, label]) => <button key={k} role="tab" type="button" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => go(k)}>{label}</button>)}
      </div>

      <div className="a-row" style={{ alignItems: "flex-start" }}>
        <div style={{ flex: "3 1 520px", minWidth: 0 }}>
          {tab === "details" && <DetailsTab key={issue.id} issue={issue} />}
          {tab === "links" && <LinksTab issue={issue} />}
          {tab === "share" && <section className="a-card"><h2>Share &amp; embed</h2><ShareBox issue={issue} toast={toast} /></section>}
          {tab === "stats" && <StatsTab issue={issue} />}
          {tab === "pdf" && <PdfTab issue={issue} />}
        </div>
        <aside style={{ flex: "1 1 280px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
          <Toggles issue={issue} />
          <SpeedCard issue={issue} />
          <section className="a-card danger">
            <h2>Delete issue</h2>
            <p className="meta">Removes the PDF, links and stats. Can’t be undone.</p>
            <button className="btn danger small" type="button" onClick={async () => { if (await deleteIssue(issue)) router.push("/admin/issues"); }}>Delete this issue</button>
          </section>
        </aside>
      </div>
    </div>
  );
}

// ---------- details form ----------
function DetailsTab({ issue: i }: { issue: Issue }) {
  const { data, patchIssue, toast } = useAdmin();
  const init = () => ({ pub: i.publication_id, title: i.title || "", date: i.issue_date || "", desc: i.description || "",
    csTitle: i.cover_story_title || "", csText: i.cover_story_text || "", topics: i.topics || [] });
  const [f, setF] = useState(init);
  const [status, setStatus] = useState("");
  const set = <K extends keyof ReturnType<typeof init>>(k: K, v: ReturnType<typeof init>[K]) => { setF((x) => ({ ...x, [k]: v })); setStatus(""); };
  const changed = JSON.stringify(f) !== JSON.stringify(init());

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) { setStatus("Please enter a title."); return; }
    setStatus("Saving…");
    const ok = await patchIssue(i.id, { publication_id: f.pub, title: f.title.trim(), issue_date: f.date || null, description: f.desc.trim() || null,
      cover_story_title: f.csTitle.trim() || null, cover_story_text: f.csText.trim() || null, topics: f.topics });
    setStatus(ok ? "Saved." : ""); if (ok) toast("Saved");
  }
  return (
    <form className="a-card" onSubmit={save}>
      <h2>Issue details</h2><p className="meta" style={{ margin: 0 }}>Shown in the library and when the link is shared.</p>
      <div className="a-grid2">
        <div><label htmlFor="fTitle">Title</label><input id="fTitle" type="text" required value={f.title} onChange={(e) => set("title", e.target.value)} /></div>
        <div><label htmlFor="fPub">Magazine</label><select id="fPub" value={f.pub} onChange={(e) => set("pub", e.target.value)}>{data.pubs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div><label htmlFor="fDate">Issue date</label><input id="fDate" type="date" value={f.date} onChange={(e) => set("date", e.target.value)} /></div>
        <div><label id="fTopicsL">Topics (readers can browse by these)</label>
          <div className="a-chips" role="group" aria-labelledby="fTopicsL">
            {TOPIC_NAMES.map((t) => <button key={t} type="button" className={"a-chip" + (f.topics.includes(t) ? " on" : "")} aria-pressed={f.topics.includes(t)} onClick={() => set("topics", f.topics.includes(t) ? f.topics.filter((x) => x !== t) : [...f.topics, t])}>{t}</button>)}
          </div></div>
      </div>
      <label htmlFor="fDesc">Short description</label><textarea id="fDesc" rows={3} value={f.desc} onChange={(e) => set("desc", e.target.value)} />
      <h3 style={{ margin: "22px 0 0" }}>Cover story <span className="meta">— shown on the library home page</span></h3>
      <label htmlFor="fCsT">Headline</label><input id="fCsT" type="text" placeholder="e.g. A Family Recipe for Growth" value={f.csTitle} onChange={(e) => set("csTitle", e.target.value)} />
      <label htmlFor="fCsX">Summary (one or two sentences)</label><textarea id="fCsX" rows={2} value={f.csText} onChange={(e) => set("csText", e.target.value)} />
      <div className="a-formfoot"><button className="btn" type="submit" disabled={!changed}>Save changes</button>{changed && <button className="btn ghost" type="button" onClick={() => { setF(init()); setStatus(""); }}>Undo changes</button>}<span className="status" role="status">{status}</span></div>
    </form>
  );
}

// ---------- on/off switches, saved straight away ----------
function Toggles({ issue: i }: { issue: Issue }) {
  const { patchIssue, toast } = useAdmin();
  const [busy, setBusy] = useState("");
  const T: ["published" | "requires_email" | "featured" | "unlisted" | "allow_download", string, string][] = [
    ["published", "Published", "Readers can open it"],
    ["requires_email", "Ask for email first", "Builds your email list"],
    ["featured", "Feature on home page", "Shown at the top of the library"],
    ["unlisted", "Hide from library", "Only people with the link can read"],
    ["allow_download", "Allow PDF download", "Adds a Download button"],
  ];
  return (
    <section className="a-card">
      <h2>Who can read it</h2>
      {T.map(([k, name, help]) => (
        <div className="a-toggle" key={k}>
          <div><b id={"t-" + k}>{name}</b><small>{help}</small></div>
          <button type="button" role="switch" aria-checked={!!i[k]} aria-labelledby={"t-" + k} disabled={busy === k}
            className={"a-switch" + (i[k] ? " on" : "")}
            onClick={async () => { setBusy(k); if (await patchIssue(i.id, { [k]: !i[k] })) toast(`${name}: ${!i[k] ? "on" : "off"}`); setBusy(""); }}><span /></button>
        </div>
      ))}
    </section>
  );
}

function SpeedCard({ issue: i }: { issue: Issue }) {
  const { speed, speedUp } = useAdmin();
  return (
    <section className="a-card">
      <h2>Loading speed</h2>
      {i.pages_ready
        ? <p className="meta" style={{ margin: 0 }}>⚡ Fast — page pictures are ready, readers only download the pages they look at.</p>
        : <><p className="meta" style={{ margin: "0 0 10px" }}>Slow — readers wait for the whole PDF. Make fast page pictures once.</p>
          <button className="btn small" type="button" disabled={speed.running || !i.pdf_path} onClick={() => speedUp([i])}>{speed.running ? "Speed-up running…" : "⚡ Speed up this issue"}</button></>}
    </section>
  );
}

// ---------- links & videos ----------
type LinkRow = { kind: string; url: string; clicks: number };
function LinksTab({ issue: i }: { issue: Issue }) {
  const { openLinks, linking } = useAdmin();
  const [hots, setHots] = useState<Hot[] | null>(null);
  const [clicks, setClicks] = useState<Record<string, number>>({});
  const load = useCallback(async () => {
    const [h, l] = await Promise.all([
      sb().from("hotspots").select("*").eq("issue_id", i.id).order("page_number"),
      sb().from("issue_top_links").select("*").eq("issue_id", i.id),
    ]);
    setHots((h.data || []) as Hot[]);
    setClicks(Object.fromEntries(((l.data || []) as LinkRow[]).map((x) => [x.url, x.clicks])));
  }, [i.id]);
  useEffect(() => { if (!linking) load(); }, [linking, load]); // reload after the page editor closes
  const fromPdf = Object.values(i.pdf_links || {}).reduce((a, l) => a + (l?.length || 0), 0);
  const typeName = (h: Hot) => h.kind === "page" ? "Goes to a page" : h.kind === "video" ? `▶ Video (${h.video_mode === "overlay" ? "pop-up" : h.video_mode === "inline" ? "on page" : "auto-plays"})` : "Website link";
  return (
    <section className="a-card">
      <div className="a-cardhead">
        <div><h2>Links &amp; videos</h2><p className="meta" style={{ margin: 0 }}>{i.pages_ready ? `${fromPdf} link${fromPdf === 1 ? "" : "s"} come from the PDF automatically · ` : "Links inside the PDF work automatically · "}{hots ? hots.length : "…"} added by you</p></div>
        <button className="btn" type="button" onClick={() => openLinks(i)}>Open page editor</button>
      </div>
      <p className="a-note">In the page editor, drag a box over an ad, logo or contents line, then choose: open a website, go to a page, or play a video.</p>
      {hots === null ? <p className="meta">Loading…</p> : hots.length ? (
        <div className="a-tablewrap"><table className="a-table">
          <thead><tr><th>Page</th><th>Type</th><th>Goes to</th><th className="n">Clicks</th></tr></thead>
          <tbody>{hots.map((h) => (
            <tr key={h.id}><td>{h.page_number}</td><td>{typeName(h)}</td>
              <td style={{ wordBreak: "break-all" }}>{h.label ? <b>{h.label}</b> : null}{h.label ? <br /> : null}<small className="meta">{h.kind === "page" ? "Page " + h.target_page : h.url}</small></td>
              <td className="n">{h.kind === "page" ? "—" : nfmt(clicks[h.url || ""])}</td></tr>
          ))}</tbody>
        </table></div>
      ) : <p className="a-empty">You haven’t added any links or videos yet.</p>}
    </section>
  );
}

// ---------- stats for one issue ----------
type PageRow = { page_number: number; views: number; seconds: number };
function StatsTab({ issue: i }: { issue: Issue }) {
  const { data } = useAdmin();
  const s = data.stats[i.id] || {}, r = data.rcounts[i.id] || {};
  const [pages, setPages] = useState<PageRow[] | null>(null);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    const db = sb();
    Promise.all([
      db.from("issue_page_stats").select("*").eq("issue_id", i.id).order("page_number"),
      db.from("issue_top_links").select("*").eq("issue_id", i.id).order("clicks", { ascending: false }).limit(50),
      db.from("hotspots").select("url,label").eq("issue_id", i.id),
    ]).then(([p, l, h]) => {
      setPages((p.data || []) as PageRow[]); setLinks((l.data || []) as LinkRow[]);
      setLabels(Object.fromEntries(((h.data || []) as { url: string; label: string }[]).filter((x) => x.label).map((x) => [x.url, x.label])));
    });
  }, [i.id]);
  const maxV = Math.max(1, ...(pages || []).map((x) => x.views));
  return (
    <section className="a-card">
      <h2>How readers used this issue</h2>
      <div className="a-kpis small">
        <div className="a-kpi"><span>Opens</span><b>{nfmt(s.opens)}</b><small>{nfmt(s.unique_visits)} unique visits</small></div>
        <div className="a-kpi"><span>Emails</span><b>{nfmt(r.unique_emails)}</b><small>collected on this issue</small></div>
        <div className="a-kpi"><span>Avg. reading time</span><b>{mins(s.unique_visits ? (s.total_seconds || 0) / s.unique_visits : 0)}</b><small>{nfmt(s.page_views)} page views</small></div>
        <div className="a-kpi"><span>Clicks</span><b>{nfmt(Number(s.link_clicks || 0) + Number(s.video_plays || 0))}</b><small>{nfmt(s.embedded_opens)} opens on other sites</small></div>
      </div>
      <h3>Views per page</h3>
      <div className="a-bars">
        {pages === null ? <p className="meta">Loading…</p> : pages.length ? pages.map((x) => (
          <div key={x.page_number} title={`Page ${x.page_number}: ${x.views} views, ${mins(x.seconds / Math.max(1, x.views))} avg`} style={{ height: Math.max(3, (x.views / maxV) * 100) + "%" }} />
        )) : <p className="meta">No page views yet.</p>}
      </div>
      <p className="meta">Hover a bar to see the page number, views and average time.</p>
      <h3>What readers clicked</h3>
      <p className="meta" style={{ marginTop: 0 }}>Use this to show advertisers how many readers clicked their ad.</p>
      <div className="a-tablewrap"><table className="a-table">
        <thead><tr><th>Type</th><th>Link / video</th><th className="n">Clicks</th></tr></thead>
        <tbody>{links.length ? links.map((x, k) => (
          <tr key={k}><td>{x.kind === "video_play" ? "Video" : "Link"}</td><td style={{ wordBreak: "break-all" }}>{labels[x.url] ? labels[x.url] + " — " : ""}{x.url}</td><td className="n">{nfmt(x.clicks)}</td></tr>
        )) : <tr><td colSpan={3} className="meta">No clicks yet.</td></tr>}</tbody>
      </table></div>
    </section>
  );
}

// ---------- replace the PDF ----------
function PdfTab({ issue: i }: { issue: Issue }) {
  const { loadAll, toast } = useAdmin();
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  async function replace() {
    if (!file) { setStatus("Drag in or choose the new PDF file first."); return; }
    if (!isPdf(file)) { setStatus("That file is not a PDF. Please choose a PDF."); return; }
    setBusy(true);
    try {
      const r = await replaceIssuePdf(i, file, setStatus);
      await loadAll();
      setStatus(`Done! The new PDF has ${r.pages} pages.` + (r.lostLinks ? ` Note: ${r.lostLinks} link(s) were on pages that no longer exist — check them under “Links & videos”.` : " Your links and videos are kept — check they still sit in the right place under “Links & videos”."));
      setFile(null); toast("PDF replaced");
    } catch (e) { setStatus("Problem: " + (e as Error).message); }
    setBusy(false);
  }
  return (
    <section className="a-card">
      <h2>Replace the PDF</h2>
      <p className="meta" style={{ marginTop: 0 }}>Upload a corrected or longer version. Links, videos, stats and the issue link all stay the same.</p>
      <DropZone file={file} onFile={(x) => { setFile(x); if (x && isPdf(x)) setStatus(""); }} />
      <div className="a-formfoot"><button className="btn" type="button" disabled={busy || !file} onClick={replace}>{busy ? "Working…" : "Upload new PDF"}</button><span className="status" role="status">{status}</span></div>
      <p className="meta">Current file: {i.page_count || "?"} pages{i.created_at ? " · uploaded " + new Date(i.created_at).toLocaleDateString("en-CA") : ""}</p>
    </section>
  );
}
