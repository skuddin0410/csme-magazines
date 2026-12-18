"use client";
import Link from "next/link";
import { issueHref, nfmt, shortName, useAdmin } from "@/components/admin/AdminContext";
import { contentsOf, countLinks, fingerprintsOf, linksUpToDate } from "@/lib/links";

export default function Dashboard() {
  const { data, inMag, mag, speed, speedUp, findLinks, pubOf, openReuse } = useAdmin();
  const { issues, stats, rcounts, pubs, loaded } = data;
  const mine = issues.filter(inMag);
  const sum = (k: "opens" | "page_views" | "link_clicks" | "video_plays") => mine.reduce((a, i) => a + Number(stats[i.id]?.[k] || 0), 0);
  const emails = mine.reduce((a, i) => a + Number(rcounts[i.id]?.unique_emails || 0), 0);
  const live = mine.filter((i) => i.published).length;
  const drafts = mine.filter((i) => !i.published);
  const slow = mine.filter((i) => !i.pages_ready && i.pdf_path);
  const featured = mine.some((i) => i.featured && i.published);
  const unscanned = mine.filter((i) => i.pdf_path && !linksUpToDate(i.pdf_links));
  const linkTotal = mine.reduce((a, i) => a + countLinks(i.pdf_links), 0);
  const unsure = mine.filter((i) => contentsOf(i.pdf_links)?.status === "unsure");
  const fingerprinted = mine.filter((i) => Object.keys(fingerprintsOf(i.pdf_links)).length).length;
  const top = [...mine].sort((a, b) => Number(stats[b.id]?.opens || 0) - Number(stats[a.id]?.opens || 0)).filter((i) => stats[i.id]?.opens).slice(0, 5);
  const magName = mag === "all" ? `all ${pubs.length} magazines` : shortName(pubs.find((p) => p.slug === mag));
  const hour = new Date().getHours();

  if (!loaded) return <p className="meta">Loading…</p>;
  return (
    <div>
      <div className="a-head">
        <div><h1>{hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}</h1><p>Here’s what needs your attention across {magName}.</p></div>
        <div className="a-actions"><a className="btn ghost" href="/" target="_blank" rel="noopener">View library ↗</a><Link className="btn" href="/admin/upload">+ Upload new issue</Link></div>
      </div>

      <div className="a-kpis">
        <div className="a-kpi"><span>Issues</span><b>{nfmt(mine.length)}</b><small>{nfmt(live)} live · {nfmt(drafts.length)} draft</small></div>
        <div className="a-kpi"><span>Issue opens</span><b>{nfmt(sum("opens"))}</b><small>{nfmt(sum("page_views"))} page views</small></div>
        <div className="a-kpi"><span>Emails collected</span><b>{nfmt(emails)}</b><small>{nfmt(mine.filter((i) => i.requires_email).length)} issues ask for email</small></div>
        <div className="a-kpi"><span>Link &amp; video clicks</span><b>{nfmt(sum("link_clicks") + sum("video_plays"))}</b><small>{nfmt(linkTotal)} clickable links in issues</small></div>
      </div>

      <div className="a-row">
        <section className="a-card" style={{ flex: "3 1 460px" }}>
          <h2>Needs attention</h2>
          <p className="meta" style={{ margin: "0 0 10px" }}>Fix these and readers get a faster, cleaner experience.</p>
          {!slow.length && !drafts.length && featured && !unscanned.length && !unsure.length && <p className="a-empty">All good — nothing needs attention.</p>}
          {slow.length > 0 && (
            <div className="a-todo"><i className="t-amber">⚡</i>
              <div><b>{nfmt(slow.length)} issue{slow.length === 1 ? " is" : "s are"} slow to open</b><span>Make fast page pictures once — readers stop waiting for the full PDF.</span></div>
              <button className="btn small" type="button" disabled={speed.running} onClick={() => speedUp(slow)}>{speed.running ? "Running…" : "Speed up all"}</button>
            </div>
          )}
          {unscanned.length > 0 && (
            <div className="a-todo"><i className="t-blue">🔗</i>
              <div><b>Find the links in {nfmt(unscanned.length)} issue{unscanned.length === 1 ? "" : "s"}</b><span>Lists every website and email link (including addresses printed as text), adds contents links, and fingerprints each page so repeated ads can get their links. Runs in the background; keep this tab open.</span></div>
              <button className="btn ghost small" type="button" disabled={speed.running} onClick={() => findLinks(unscanned)}>Find links</button>
            </div>
          )}
          {unsure.length > 0 && (
            <div className="a-todo"><i className="t-amber">☰</i>
              <div><b>{nfmt(unsure.length)} issue{unsure.length === 1 ? " needs" : "s need"} a quick contents check</b>
                <span>The contents page was found but its page numbers need confirming (about 30 seconds each): {unsure.slice(0, 4).map((i, k) => <span key={i.id}>{k ? ", " : ""}<Link href={issueHref(i, "links")}>{shortName(pubOf(i))} · {i.title}</Link></span>)}{unsure.length > 4 ? ` and ${unsure.length - 4} more` : ""}</span></div>
              <Link className="btn ghost small" href={issueHref(unsure[0], "links")}>Check first</Link>
            </div>
          )}
          {fingerprinted >= 2 && (
            <div className="a-todo"><i className="t-plum">⧉</i>
              <div><b>Reuse ad links across issues</b><span>Finds the same ad in different issues and copies its links to the copies that have none. You review the list before anything is added.</span></div>
              <button className="btn ghost small" type="button" onClick={() => openReuse("all")}>Find repeated ads</button>
            </div>
          )}
          {drafts.length > 0 && (
            <div className="a-todo"><i className="t-blue">✎</i>
              <div><b>{drafts.length} draft{drafts.length === 1 ? "" : "s"} not published</b><span>{drafts.slice(0, 3).map((i) => `${shortName(pubOf(i))} — ${i.title}`).join(" · ")}</span></div>
              <Link className="btn ghost small" href={drafts.length === 1 ? issueHref(drafts[0]) : "/admin/issues?filter=drafts"}>Review</Link>
            </div>
          )}
          {!featured && (
            <div className="a-todo"><i className="t-plum">★</i>
              <div><b>No featured issue</b><span>The library home page is picking the newest issue on its own.</span></div>
              <Link className="btn ghost small" href="/admin/issues">Choose one</Link>
            </div>
          )}
        </section>

        <section className="a-card" style={{ flex: "2 1 300px" }}>
          <div className="a-cardhead"><h2>Most read</h2><Link href="/admin/audience">All stats →</Link></div>
          {top.length ? top.map((i) => (
            <Link key={i.id} href={issueHref(i)} className="a-mini">
              <span className="a-cov" style={{ backgroundImage: `url('${i.cover_url || ""}')` }} />
              <span className="a-grow"><b>{i.title}</b><small>{shortName(pubOf(i))}</small></span>
              <b>{nfmt(stats[i.id]?.opens)}</b>
            </Link>
          )) : <p className="a-empty">No reads yet.</p>}
          <small className="meta">Opens, all time</small>
        </section>
      </div>

      <section className="a-card">
        <div className="a-cardhead"><h2>Your magazines</h2><Link href="/admin/magazines">Manage →</Link></div>
        <div className="a-maggrid">
          {pubs.map((p) => {
            const list = issues.filter((i) => i.publication_id === p.id);
            const d = list.filter((i) => !i.published).length, s = list.filter((i) => !i.pages_ready && i.pdf_path).length;
            return (
              <Link key={p.id} href={`/admin/issues?mag=${p.slug}`} className="a-magcard">
                <span className="a-swatch" style={{ background: (p.accent_color as string) || "#002364" }} />
                <span className="a-grow"><b>{shortName(p)}</b><small>{list.length} issue{list.length === 1 ? "" : "s"}{d ? ` · ${d} draft` : ""}{s ? ` · ${s} slow` : ""}</small></span>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
