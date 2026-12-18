"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Pills, RowMenu } from "@/components/admin/IssueBits";
import { issueHref, nfmt, shortName, useAdmin } from "@/components/admin/AdminContext";
import { countLinks, isListed } from "@/lib/links";
import { fmtDate } from "@/lib/util";

const FILTERS = [["all", "All"], ["live", "Live"], ["drafts", "Drafts"], ["slow", "Slow to open"], ["hidden", "Hidden from library"], ["featured", "Featured"]] as const;
type F = typeof FILTERS[number][0];

export default function IssuesPage() {
  const { data, mag, setMag, pubOf, speed, speedUp } = useAdmin();
  const sp = useSearchParams();
  const router = useRouter();
  const [filter, setFilter] = useState<F>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("new");

  // a link like /admin/issues?mag=smb-ai&filter=drafts sets the view
  useEffect(() => {
    const m = sp.get("mag"), f = sp.get("filter") as F | null;
    if (m) setMag(m);
    if (f && FILTERS.some(([k]) => k === f)) setFilter(f);
  }, [sp, setMag]);

  const { pubs, issues, stats, rcounts } = data;
  const byMag = issues.filter((i) => mag === "all" || pubOf(i)?.slug === mag);
  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let r = byMag.filter((i) => {
      if (filter === "live" && !i.published) return false;
      if (filter === "drafts" && i.published) return false;
      if (filter === "slow" && i.pages_ready) return false;
      if (filter === "hidden" && !i.unlisted) return false;
      if (filter === "featured" && !i.featured) return false;
      if (ql && !`${i.title} ${i.description || ""} ${pubOf(i)?.name || ""}`.toLowerCase().includes(ql)) return false;
      return true;
    });
    if (sort === "read") r = [...r].sort((a, b) => Number(stats[b.id]?.opens || 0) - Number(stats[a.id]?.opens || 0));
    if (sort === "title") r = [...r].sort((a, b) => a.title.localeCompare(b.title));
    return r;
  }, [byMag, filter, q, sort, stats, pubOf]);
  const slow = issues.filter((i) => !i.pages_ready && i.pdf_path && (mag === "all" || pubOf(i)?.slug === mag));

  const pickMag = (slug: string) => { setMag(slug); router.replace("/admin/issues" + (slug === "all" ? "" : "?mag=" + slug)); };

  return (
    <div>
      <div className="a-head">
        <div><h1>Issues</h1><p>Pick a magazine to see only its issues. Click any issue to open it.</p></div>
        <div className="a-actions">
          {slow.length > 0 && <button className="btn ghost" type="button" disabled={speed.running} onClick={() => speedUp(slow)}>⚡ Speed up {nfmt(slow.length)} slow issue{slow.length === 1 ? "" : "s"}</button>}
          <Link className="btn" href="/admin/upload">+ Upload new issue</Link>
        </div>
      </div>

      <div className="a-tabs" role="tablist" aria-label="Magazines">
        <button role="tab" type="button" aria-selected={mag === "all"} className={mag === "all" ? "on" : ""} onClick={() => pickMag("all")}>All magazines <em>{issues.length}</em></button>
        {pubs.map((p) => {
          const n = issues.filter((i) => i.publication_id === p.id).length;
          return <button key={p.id} role="tab" type="button" aria-selected={mag === p.slug} className={mag === p.slug ? "on" : ""} onClick={() => pickMag(p.slug)}>{shortName(p)} <em>{n}</em></button>;
        })}
      </div>

      <div className="a-tools">
        <label className="sr" htmlFor="isearch">Search issues</label>
        <input id="isearch" type="search" placeholder="Search issues…" value={q} onChange={(e) => setQ(e.target.value)} />
        {FILTERS.map(([k, label]) => <button key={k} type="button" className={"a-chip" + (filter === k ? " on" : "")} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} style={{ marginLeft: "auto", width: "auto" }}>
          <option value="new">Newest first</option><option value="read">Most read</option><option value="title">Title A–Z</option>
        </select>
      </div>

      <div className="a-card a-tablewrap" style={{ padding: 0 }}>
        <table className="a-table">
          <thead><tr><th>Issue</th><th>Magazine</th><th>Status</th><th>Reader access</th><th className="n">Links</th><th className="n">Opens</th><th className="n">Emails</th><th /></tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id}>
                <td><Link href={issueHref(i)} className="a-issue"><span className="a-cov" style={{ backgroundImage: `url('${i.cover_url || ""}')` }} /><span><b>{i.title}</b><small>{fmtDate(i.issue_date)}{i.page_count ? ` · ${i.page_count} pages` : ""}</small></span></Link></td>
                <td>{shortName(pubOf(i))}</td>
                <td><Pills i={i} /></td>
                <td>{i.requires_email ? "Email required" : "Open to all"}{i.unlisted ? <><br /><small className="meta">Hidden from library</small></> : null}</td>
                <td className="n"><Link href={issueHref(i, "links")} title="See all links">{isListed(i.pdf_links) ? nfmt(countLinks(i.pdf_links)) : "—"}</Link></td>
                <td className="n"><b>{nfmt(stats[i.id]?.opens)}</b></td>
                <td className="n">{nfmt(rcounts[i.id]?.unique_emails)}</td>
                <td className="n" style={{ whiteSpace: "nowrap" }}><Link className="btn ghost small" href={issueHref(i)}>Open</Link> <RowMenu i={i} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="a-empty" style={{ padding: 18 }}>{data.loaded ? "No issues match." : "Loading…"}</p>}
        <div className="a-tablefoot">Showing {rows.length} of {byMag.length} issues</div>
      </div>
    </div>
  );
}

