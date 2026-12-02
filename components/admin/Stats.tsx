"use client";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import type { Issue } from "@/lib/types";
import { mins, nf } from "@/lib/util";
import type { Data, Toast } from "./Admin";

// ---------- reader stats ----------
type LinkRow = { kind: string; url: string; clicks: number };
type PageRow = { page_number: number; views: number; seconds: number };

export function StatsView({ data, reload }: { data: Data; reload: () => Promise<Data> }) {
  useEffect(() => { reload(); }, [reload]);
  const { issues, stats, rcounts, pubs } = data;
  const [detail, setDetail] = useState<{ issue: Issue; links: LinkRow[]; pages: PageRow[]; labels: Record<string, string> } | null>(null);

  const keys = ["opens", "unique_visits", "page_views", "total_seconds", "link_clicks", "video_plays"] as const;
  const tot = Object.values(stats).reduce((a, s) => { keys.forEach((k) => (a[k] = (a[k] || 0) + Number(s[k] || 0))); return a; }, {} as Record<string, number>);
  const emails = Object.values(rcounts).reduce((a, r) => a + Number(r.unique_emails || 0), 0);
  const pubName = (i: Issue) => pubs.find((p) => p.id === i.publication_id)?.name || "";

  async function openDetail(i: Issue) {
    const db = sb();
    const [l, p, hs] = await Promise.all([
      db.from("issue_top_links").select("*").eq("issue_id", i.id).order("clicks", { ascending: false }).limit(50),
      db.from("issue_page_stats").select("*").eq("issue_id", i.id).order("page_number"),
      db.from("hotspots").select("url,label").eq("issue_id", i.id),
    ]);
    const labels = Object.fromEntries(((hs.data || []) as { url: string; label: string }[]).filter((h) => h.label).map((h) => [h.url, h.label]));
    setDetail({ issue: i, links: (l.data || []) as LinkRow[], pages: (p.data || []) as PageRow[], labels });
    setTimeout(() => document.getElementById("detail")?.scrollIntoView({ behavior: "smooth" }), 50);
  }

  const maxV = detail ? Math.max(1, ...detail.pages.map((x) => x.views)) : 1;
  return (
    <div>
      <div className="kpis">
        <div className="kpi"><b>{nf(tot.opens)}</b><span>Issue opens</span></div>
        <div className="kpi"><b>{nf(tot.unique_visits)}</b><span>Unique visits</span></div>
        <div className="kpi"><b>{nf(emails)}</b><span>Emails collected</span></div>
        <div className="kpi"><b>{nf(tot.page_views)}</b><span>Page views</span></div>
        <div className="kpi"><b>{mins(tot.unique_visits ? tot.total_seconds / tot.unique_visits : 0)}</b><span>Avg. reading time</span></div>
        <div className="kpi"><b>{nf((tot.link_clicks || 0) + (tot.video_plays || 0))}</b><span>Ad &amp; link clicks + video plays</span></div>
      </div>
      <div className="card" style={{ overflow: "auto" }}>
        <table>
          <thead><tr><th>Issue</th><th className="n">Opens</th><th className="n">Unique visits</th><th className="n">Emails</th><th className="n">Page views</th><th className="n">Avg. time</th><th className="n">Link clicks</th><th className="n">Video plays</th><th className="n">Opens on other sites</th><th /></tr></thead>
          <tbody>
            {issues.length ? issues.map((i) => {
              const s = stats[i.id] || {}, r = rcounts[i.id] || {};
              return (
                <tr key={i.id}><td><b>{i.title}</b><div className="meta">{pubName(i)}</div></td>
                  <td className="n">{nf(s.opens)}</td><td className="n">{nf(s.unique_visits)}</td><td className="n">{nf(r.unique_emails)}</td><td className="n">{nf(s.page_views)}</td>
                  <td className="n">{mins(s.unique_visits ? (s.total_seconds || 0) / s.unique_visits : 0)}</td><td className="n">{nf(s.link_clicks)}</td><td className="n">{nf(s.video_plays)}</td><td className="n">{nf(s.embedded_opens)}</td>
                  <td><button className="btn ghost small" onClick={() => openDetail(i)}>Details</button></td></tr>
              );
            }) : <tr><td colSpan={10} className="meta">No issues yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <div id="detail">
        {detail && (
          <div className="card"><h3 style={{ marginTop: 0 }}>{detail.issue.title} — what readers clicked</h3>
            <p className="meta">Use this report to show advertisers how many readers clicked their ad.</p>
            <table><thead><tr><th>Type</th><th>Link / video</th><th className="n">Clicks</th></tr></thead><tbody>
              {detail.links.length ? detail.links.map((x, k) => (
                <tr key={k}><td>{x.kind === "video_play" ? "Video" : "Link"}</td><td style={{ wordBreak: "break-all" }}>{detail.labels[x.url] ? detail.labels[x.url] + " — " : ""}{x.url}</td><td className="n">{nf(x.clicks)}</td></tr>
              )) : <tr><td colSpan={3} className="meta">No clicks yet.</td></tr>}
            </tbody></table>
            <h3>Views per page</h3>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 120, overflowX: "auto" }}>
              {detail.pages.length ? detail.pages.map((x) => (
                <div key={x.page_number} title={`Page ${x.page_number}: ${x.views} views, ${mins(x.seconds / Math.max(1, x.views))} avg`}
                  style={{ flex: 1, minWidth: 6, background: "#c8102e", opacity: 0.8, height: Math.max(3, x.views / maxV * 100) + "%" }} />
              )) : <p className="meta">No page views yet.</p>}
            </div>
            <p className="meta">Hover a bar to see the page number, views and average time.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- email list ----------
type ReaderRow = { email: string; name?: string | null; consent: boolean; created_at: string; issue_id: string };
const PAGE = 500;

export function ReadersView({ data, toast }: { data: Data; toast: Toast }) {
  const [q, setQ] = useState(""), [query, setQuery] = useState("");
  const [from, setFrom] = useState(0);
  const [rows, setRows] = useState<ReaderRow[]>([]);
  const [count, setCount] = useState(0);
  const [error, setError] = useState("");
  const { issues, pubs } = data;
  const issueTitle = (id: string) => { const i = issues.find((x) => x.id === id); return i ? `${pubs.find((p) => p.id === i.publication_id)?.name || ""} — ${i.title}` : ""; };

  useEffect(() => {
    let req = sb().from("readers").select("email,name,consent,created_at,issue_id", { count: "exact" }).order("created_at", { ascending: false }).range(from, from + PAGE - 1);
    if (query) req = req.ilike("email", `%${query}%`);
    req.then(({ data, count, error }) => {
      if (error) { setError(error.message); return; }
      setError(""); setRows((data || []) as ReaderRow[]); setCount(count || 0);
    });
  }, [from, query]);

  const search = () => { setFrom(0); setQuery(q.trim()); };

  async function exportCsv() {
    toast("Preparing download…");
    const all: ReaderRow[] = [];
    for (let f = 0; ; f += 1000) {
      const { data, error } = await sb().from("readers").select("email,name,consent,created_at,issue_id").order("created_at").range(f, f + 999);
      if (error) return toast(error.message);
      all.push(...(data as ReaderRow[])); if (data.length < 1000) break;
    }
    const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Email", "Name", "Magazine", "Issue", "Wants news", "Signed up"].map(cell).join(",")].concat(all.map((r) => {
      const i = issues.find((x) => x.id === r.issue_id);
      return [r.email, r.name, i ? pubs.find((p) => p.id === i.publication_id)?.name : "", i?.title, r.consent ? "Yes" : "No", r.created_at.slice(0, 10)].map(cell).join(",");
    }));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" }));
    a.download = `magazine-readers-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
  }

  if (error) return <p className="meta">{error}</p>;
  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12, flexWrap: "wrap" }}>
        <div className="row"><input type="text" placeholder="Search email…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") search(); }} style={{ width: 260 }} />
          <button className="btn ghost small" onClick={search}>Search</button></div>
        <button className="btn" onClick={exportCsv}>Download all as CSV</button>
      </div>
      <div className="card" style={{ overflow: "auto" }}>
        <p className="meta" style={{ marginTop: 0 }}>{nf(count)} sign-ups {query ? "matching" : "in total"}</p>
        <table><thead><tr><th>Email</th><th>Name</th><th>Issue</th><th>Wants news</th><th>Date</th></tr></thead><tbody>
          {rows.length ? rows.map((r, k) => (
            <tr key={k}><td>{r.email}</td><td>{r.name || ""}</td><td>{issueTitle(r.issue_id)}</td><td>{r.consent ? "Yes" : "No"}</td><td>{new Date(r.created_at).toLocaleDateString("en-CA")}</td></tr>
          )) : <tr><td colSpan={5} className="meta">No sign-ups yet.</td></tr>}
        </tbody></table>
        <div className="row" style={{ marginTop: 12 }}>
          {from > 0 && <button className="btn ghost small" onClick={() => setFrom(from - PAGE)}>‹ Newer</button>}
          {from + PAGE < count && <button className="btn ghost small" onClick={() => setFrom(from + PAGE)}>Older ›</button>}
        </div>
      </div>
    </div>
  );
}
