"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { nfmt, shortName, useAdmin } from "@/components/admin/AdminContext";
import { Pills } from "@/components/admin/IssueBits";
import { DropZone, ShareBox } from "@/components/admin/IssueForms";
import { isPdf, replaceIssuePdf } from "@/lib/adminPdf";
import { siteUrl } from "@/lib/config";
import { sb } from "@/lib/supabase";
import type { Hot, Issue } from "@/lib/types";
import { allLinks, contentsOf, countLinks, isListed, linkAddress, linksUpToDate, linkType, removedOf } from "@/lib/links";
import { fmtDate, mins, TOPIC_NAMES } from "@/lib/util";

const TABS = [["details", "Details"], ["links", "Links"], ["share", "Share & embed"], ["stats", "Stats"], ["pdf", "Replace PDF"]] as const;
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
          <div className="a-pills"><Pills i={issue} /><span className="a-pill mute">{issue.requires_email ? "Email required" : "Open to all"}</span>{issue.pdf_links ? <button type="button" className="a-pill blue a-pillbtn" onClick={() => go("links")}>🔗 {nfmt(countLinks(issue.pdf_links))} links</button> : null}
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
      <div className="a-linkbox"><span>Permanent link — never changes (draft, published, or after replacing the PDF)</span><b>{`${siteUrl()}/read?issue=${i.slug}`}</b></div>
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

// ---------- every link in the issue, in one place ----------
type ClickRow = { kind: string; url: string; clicks: number };
type Row = Hot & { page_number: number; source: "pdf" | "text" | "kept" | "contents" | "reused" | "you" };
const SRC = { pdf: "Link in the PDF", text: "Printed address", kept: "Kept from old PDF", contents: "Contents link", reused: "Reused from another issue", you: "Added by you" };
const FILTERS = [["all", "All"], ["Website", "Websites"], ["Email", "Emails"], ["Goes to a page", "Page links"], ["Video", "Videos"], ["contents", "Contents links"], ["reused", "Reused ads"], ["kept", "Kept from old PDF"], ["you", "Added by you"]] as const;
const BY_SOURCE = new Set(["you", "kept", "contents", "reused"]);

function LinksTab({ issue: i }: { issue: Issue }) {
  const { openLinks, linking, speed, findLinks, patchIssue, toast, openContents, openReuse } = useAdmin();
  const [hots, setHots] = useState<Hot[] | null>(null);
  const [clicks, setClicks] = useState<Record<string, number>>({});
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<string>("all");
  const [group, setGroup] = useState(false);
  const [showOff, setShowOff] = useState(false);
  const load = useCallback(async () => {
    const [h, l] = await Promise.all([
      sb().from("hotspots").select("*").eq("issue_id", i.id).order("page_number"),
      sb().from("issue_top_links").select("*").eq("issue_id", i.id),
    ]);
    setHots((h.data || []) as Hot[]);
    setClicks(Object.fromEntries(((l.data || []) as ClickRow[]).map((x) => [x.url, x.clicks])));
  }, [i.id]);
  useEffect(() => { if (!linking) load(); }, [linking, load]); // reload after the page editor closes

  const listed = isListed(i.pdf_links);
  const contents = contentsOf(i.pdf_links);
  const removed = removedOf(i.pdf_links);
  const rows: Row[] = [
    ...allLinks(i.pdf_links).map((h) => ({ ...h, source: (h.kept ? "kept" : h.src === "contents" ? "contents" : h.src === "reused" ? "reused" : h.src === "text" ? "text" : "pdf") as Row["source"] })),
    ...(hots || []).map((h) => ({ ...h, page_number: h.page_number || 0, source: "you" as const })),
  ].sort((a, b) => a.page_number - b.page_number);
  const ql = q.trim().toLowerCase();
  const shown = rows.filter((r) => (filter === "all" || (BY_SOURCE.has(filter) ? r.source === filter : linkType(r) === filter))
    && (!ql || `${r.url || ""} ${r.label || ""} page ${r.page_number}`.toLowerCase().includes(ql)));
  const counts = Object.fromEntries(FILTERS.map(([k]) => [k, k === "all" ? rows.length : rows.filter((r) => (BY_SOURCE.has(k) ? r.source === k : linkType(r) === k)).length]));
  const groups = Object.values(shown.reduce((acc, r) => {
    const key = r.kind === "page" ? "page:" + r.target_page : r.url || "";
    (acc[key] ||= { r, pages: [] as number[] }).pages.push(r.page_number);
    return acc;
  }, {} as Record<string, { r: Row; pages: number[] }>)).sort((a, b) => b.pages.length - a.pages.length);

  async function turnOff(r: Row) {
    const next = { ...(i.pdf_links || {}), _removed: [...removed, { page: r.page_number, url: r.kind === "page" ? null : r.url, target_page: r.kind === "page" ? r.target_page : null }] };
    if (await patchIssue(i.id, { pdf_links: next })) toast("Link turned off — readers won’t see it");
  }
  async function turnOffKept() {
    const kept = rows.filter((r) => r.source === "kept");
    if (!kept.length || !confirm(`Turn off ${kept.length} kept link(s)? Readers won’t see them. You can turn each one back on.`)) return;
    const next = { ...(i.pdf_links || {}), _removed: [...removed, ...kept.map((r) => ({ page: r.page_number, url: r.kind === "page" ? null : r.url, target_page: r.kind === "page" ? r.target_page : null }))] };
    if (await patchIssue(i.id, { pdf_links: next })) toast("Kept links turned off");
  }
  async function turnOn(k: number) {
    const next = { ...(i.pdf_links || {}), _removed: removed.filter((_, j) => j !== k) };
    if (await patchIssue(i.id, { pdf_links: next })) toast("Link turned back on");
  }
  async function delMine(r: Row) {
    if (!confirm("Remove this link?")) return;
    const { error } = await sb().from("hotspots").delete().eq("id", r.id!);
    if (error) return toast(error.message);
    setHots((h) => (h || []).filter((x) => x.id !== r.id)); toast("Removed");
  }
  function csv() {
    const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Page", "Type", "Address", "Label", "Found as", "Clicks"].map(cell).join(",")].concat(
      rows.map((r) => [r.page_number, linkType(r), linkAddress(r), r.label, SRC[r.source], r.kind === "page" ? "" : clicks[r.url || ""] || 0].map(cell).join(",")));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv" }));
    a.download = `${i.slug}-links.csv`; a.click();
  }
  const href = (r: Hot) => r.kind === "page" ? `/read?issue=${encodeURIComponent(i.slug)}&page=${r.target_page}` : r.url || "#";
  const busy = speed.running;

  return (
    <section className="a-card">
      <div className="a-cardhead">
        <div><h2>All links</h2>
          <p className="meta" style={{ margin: 0 }}>{listed ? <>Found automatically: <b>{nfmt(rows.filter((r) => r.source !== "you").length)}</b> · added by you: <b>{hots ? hots.length : "…"}</b>{removed.length ? <> · turned off: {removed.length}</> : null}</> : "The links in this PDF haven’t been listed yet."}</p></div>
        <div className="a-actions">
          <button className="btn ghost small" type="button" disabled={busy} onClick={() => findLinks([i])}>{busy && speed.mode === "links" ? "Finding links…" : listed ? "Scan the PDF again" : "Find links now"}</button>
          {rows.length > 0 && <button className="btn ghost small" type="button" onClick={csv}>Download list (CSV)</button>}
          <button className="btn ghost small" type="button" disabled={!i.pdf_path} onClick={() => openContents(i)}>Check contents links</button>
          <button className="btn ghost small" type="button" onClick={() => openReuse(i.id)}>Find repeated ads</button>
          <button className="btn small" type="button" onClick={() => openLinks(i)}>+ Add a link or video</button>
        </div>
      </div>
      {contents?.status === "unsure" && (
        <div className="a-warn">
          <b>The contents page was found{contents.count ? ` (${contents.count} entries)` : ""}, but its page numbers need a quick check</b>
          <span>The magazine’s printed page numbers couldn’t be matched to the PDF for sure, so no contents links were added yet. It takes about 30 seconds.</span>
          <button className="btn small" type="button" onClick={() => openContents(i)}>Check contents links</button>
        </div>
      )}
      {contents?.status === "auto" && <p className="a-note">{contents.count} contents links were added automatically. <button type="button" className="a-linkbtn" style={{ padding: 0 }} onClick={() => openContents(i)}>Check them</button></p>}
      {rows.some((r) => r.source === "kept") && (
        <div className="a-warn">
          <b>{rows.filter((r) => r.source === "kept").length} link(s) were kept from the previous PDF</b>
          <span>They weren’t found in the new PDF, so they were kept to avoid losing anything. Open the issue as a reader to check they still sit on the right spot, or turn them off.</span>
          <button className="btn ghost small" type="button" onClick={turnOffKept}>Turn off all kept links</button>
        </div>
      )}
      {listed && !linksUpToDate(i.pdf_links) && <p className="a-note">This issue was scanned before the newest link finding (printed addresses, contents links, repeated ads). Press <b>Scan the PDF again</b> to update it — links you turned off stay off.</p>}
      {!listed && <p className="a-note">Press <b>Find links now</b> to list every website, email and contents link in the PDF, including addresses printed as text. Takes a few seconds; readers can click them straight away.</p>}

      {rows.length > 0 && <>
        <div className="a-tools" style={{ marginTop: 12 }}>
          <label className="sr" htmlFor="lsearch">Search links</label>
          <input id="lsearch" type="search" placeholder="Search links…" value={q} onChange={(e) => setQ(e.target.value)} />
          {FILTERS.map(([k, label]) => counts[k] > 0 || k === "all" ? <button key={k} type="button" className={"a-chip" + (filter === k ? " on" : "")} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} <em>{counts[k]}</em></button> : null)}
          <label className="a-inline" style={{ marginLeft: "auto" }}><input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} /> Group the same address</label>
        </div>
        <div className="a-tablewrap"><table className="a-table">
          {group ? <>
            <thead><tr><th>Type</th><th>Address</th><th>On pages</th><th className="n">Clicks</th></tr></thead>
            <tbody>{groups.map(({ r, pages }, k) => (
              <tr key={k}><td>{linkType(r)}</td><td className="a-url"><a href={href(r)} target="_blank" rel="noopener">{linkAddress(r)}</a>{r.label ? <small className="meta"> · {r.label}</small> : null}</td>
                <td>{[...new Set(pages)].join(", ")}</td><td className="n">{r.kind === "page" ? "—" : nfmt(clicks[r.url || ""])}</td></tr>
            ))}</tbody>
          </> : <>
            <thead><tr><th>Page</th><th>Type</th><th>Address</th><th>Found as</th><th className="n">Clicks</th><th /></tr></thead>
            <tbody>{shown.map((r, k) => (
              <tr key={k}><td>{r.page_number}</td><td>{linkType(r)}{r.kind === "video" && r.source === "you" ? ` (${r.video_mode === "overlay" ? "pop-up" : r.video_mode === "inline" ? "on page" : "auto-plays"})` : ""}</td>
                <td className="a-url"><a href={href(r)} target="_blank" rel="noopener">{linkAddress(r)}</a>{r.label ? <small className="meta"> · {r.label}</small> : null}</td>
                <td><span className={"a-pill " + (r.source === "you" ? "plum" : r.source === "text" || r.source === "kept" ? "amber" : r.source === "reused" || r.source === "contents" ? "ok" : "blue")}>{SRC[r.source]}</span>{r.from ? <small className="meta" style={{ display: "block" }}>{r.from}</small> : null}</td>
                <td className="n">{r.kind === "page" ? "—" : nfmt(clicks[r.url || ""])}</td>
                <td className="n" style={{ whiteSpace: "nowrap" }}>{r.source === "you"
                  ? <><button className="btn ghost small" type="button" onClick={() => openLinks(i)}>Edit</button> <button className="btn ghost small" type="button" onClick={() => delMine(r)}>Remove</button></>
                  : <button className="btn ghost small" type="button" title="Readers won’t see this link" onClick={() => turnOff(r)}>Turn off</button>}</td></tr>
            ))}</tbody>
          </>}
        </table></div>
        {!shown.length && <p className="a-empty">No links match.</p>}
      </>}
      {listed && !rows.length && hots && <p className="a-empty">No links were found in this PDF. Use “+ Add a link or video” to add your own.</p>}

      {removed.length > 0 && <>
        <button type="button" className="a-linkbtn" aria-expanded={showOff} onClick={() => setShowOff(!showOff)}>{showOff ? "▾" : "▸"} Turned-off links ({removed.length})</button>
        {showOff && <ul className="a-offlist">{removed.map((r, k) => (
          <li key={k}><span>Page {r.page} · {r.url ? r.url.replace(/^mailto:/, "") : "Go to page " + r.target_page}</span><button className="btn ghost small" type="button" onClick={() => turnOn(k)}>Turn back on</button></li>
        ))}</ul>}
      </>}
    </section>
  );
}

// ---------- stats for one issue ----------
type PageRow = { page_number: number; views: number; seconds: number };
function StatsTab({ issue: i }: { issue: Issue }) {
  const { data } = useAdmin();
  const s = data.stats[i.id] || {}, r = data.rcounts[i.id] || {};
  const [pages, setPages] = useState<PageRow[] | null>(null);
  const [links, setLinks] = useState<ClickRow[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    const db = sb();
    Promise.all([
      db.from("issue_page_stats").select("*").eq("issue_id", i.id).order("page_number"),
      db.from("issue_top_links").select("*").eq("issue_id", i.id).order("clicks", { ascending: false }).limit(50),
      db.from("hotspots").select("url,label").eq("issue_id", i.id),
    ]).then(([p, l, h]) => {
      setPages((p.data || []) as PageRow[]); setLinks((l.data || []) as ClickRow[]);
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
      setStatus([
        `Done! The new PDF has ${r.pages} pages. The issue link, embeds and stats are unchanged.`,
        `Links: ${r.linksBefore} before → ${r.linksNow} now.`,
        r.kept ? `${r.kept} link(s) from the previous PDF weren’t in the new one, so they were kept — check them in the Links tab (marked “Kept from old PDF”).` : "",
        r.yours ? `Your ${r.yours} added link(s) and video(s) are kept.` : "",
        r.lostLinks ? `${r.lostLinks} of your links are on pages that no longer exist.` : "",
      ].filter(Boolean).join(" "));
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
