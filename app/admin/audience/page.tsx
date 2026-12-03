"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { issueHref, nfmt, shortName, useAdmin } from "@/components/admin/AdminContext";
import { sb } from "@/lib/supabase";
import { mins } from "@/lib/util";

export default function AudiencePage() {
  const sp = useSearchParams();
  const router = useRouter();
  const { data, mag, setMag } = useAdmin();
  const tab = sp.get("tab") === "emails" ? "emails" : "stats";
  return (
    <div>
      <div className="a-head">
        <div><h1>Audience</h1><p>Who is reading, what they click, and the emails you’ve collected.</p></div>
        <div className="a-actions">
          <label className="sr" htmlFor="audMag">Magazine</label>
          <select id="audMag" value={mag} onChange={(e) => setMag(e.target.value)} style={{ width: "auto" }}>
            <option value="all">All magazines</option>{data.pubs.map((p) => <option key={p.id} value={p.slug}>{shortName(p)}</option>)}
          </select>
        </div>
      </div>
      <div className="a-tabs" role="tablist" aria-label="Audience sections">
        <button role="tab" type="button" aria-selected={tab === "stats"} className={tab === "stats" ? "on" : ""} onClick={() => router.replace("/admin/audience")}>Reader stats</button>
        <button role="tab" type="button" aria-selected={tab === "emails"} className={tab === "emails" ? "on" : ""} onClick={() => router.replace("/admin/audience?tab=emails")}>Email list</button>
      </div>
      {tab === "stats" ? <Stats /> : <Emails />}
    </div>
  );
}

function Stats() {
  const { data, inMag, pubOf, loadAll, toast } = useAdmin();
  useEffect(() => { loadAll(); }, [loadAll]); // fresh numbers each visit
  const { issues, stats, rcounts } = data;
  const mine = issues.filter(inMag);
  const tot = (k: "opens" | "unique_visits" | "page_views" | "total_seconds" | "link_clicks" | "video_plays" | "embedded_opens") => mine.reduce((a, i) => a + Number(stats[i.id]?.[k] || 0), 0);
  const emails = mine.reduce((a, i) => a + Number(rcounts[i.id]?.unique_emails || 0), 0);
  const opens = tot("opens"), emb = tot("embedded_opens");
  const embPct = opens ? Math.round((emb / opens) * 100) : 0;
  const rows = [...mine].sort((a, b) => Number(stats[b.id]?.opens || 0) - Number(stats[a.id]?.opens || 0));

  async function adReport() {
    toast("Preparing the ad report…");
    const ids = mine.map((i) => i.id);
    const all: { issue_id: string; kind: string; url: string; clicks: number }[] = [];
    for (let k = 0; k < ids.length; k += 100) {
      const { data: d, error } = await sb().from("issue_top_links").select("*").in("issue_id", ids.slice(k, k + 100));
      if (error) return toast(error.message);
      all.push(...(d || []));
    }
    const { data: hs } = await sb().from("hotspots").select("issue_id,url,label");
    const label = Object.fromEntries(((hs || []) as { issue_id: string; url: string; label: string }[]).filter((h) => h.label).map((h) => [h.issue_id + h.url, h.label]));
    const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Magazine", "Issue", "Type", "Label", "Link / video", "Clicks"].map(cell).join(",")].concat(
      all.sort((a, b) => b.clicks - a.clicks).map((r) => { const i = issues.find((x) => x.id === r.issue_id);
        return [pubOf(i!)?.name, i?.title, r.kind === "video_play" ? "Video" : "Link", label[r.issue_id + r.url], r.url, r.clicks].map(cell).join(","); }));
    download(lines, "ad-clicks");
  }

  return (
    <div>
      <div className="a-kpis">
        <div className="a-kpi"><span>Issue opens</span><b>{nfmt(opens)}</b><small>{nfmt(tot("unique_visits"))} unique visits</small></div>
        <div className="a-kpi"><span>Page views</span><b>{nfmt(tot("page_views"))}</b><small>Avg. reading time {mins(tot("unique_visits") ? tot("total_seconds") / tot("unique_visits") : 0)}</small></div>
        <div className="a-kpi"><span>Emails collected</span><b>{nfmt(emails)}</b><small><Link href="/admin/audience?tab=emails">See the list →</Link></small></div>
        <div className="a-kpi"><span>Ad &amp; video clicks</span><b>{nfmt(tot("link_clicks") + tot("video_plays"))}</b><small>{nfmt(tot("link_clicks"))} links · {nfmt(tot("video_plays"))} videos</small></div>
      </div>
      <div className="a-row">
        <section className="a-card a-tablewrap" style={{ flex: "3 1 480px" }}>
          <h2>Issues by readers</h2>
          <table className="a-table">
            <thead><tr><th>Issue</th><th>Magazine</th><th className="n">Opens</th><th className="n">Unique</th><th className="n">Emails</th><th className="n">Avg. time</th><th className="n">Clicks</th><th /></tr></thead>
            <tbody>{rows.map((i) => { const s = stats[i.id] || {}; return (
              <tr key={i.id}><td><b>{i.title}</b></td><td>{shortName(pubOf(i))}</td><td className="n"><b>{nfmt(s.opens)}</b></td><td className="n">{nfmt(s.unique_visits)}</td><td className="n">{nfmt(rcounts[i.id]?.unique_emails)}</td>
                <td className="n">{mins(s.unique_visits ? (s.total_seconds || 0) / s.unique_visits : 0)}</td><td className="n">{nfmt(Number(s.link_clicks || 0) + Number(s.video_plays || 0))}</td>
                <td className="n"><Link href={issueHref(i, "stats")}>Report →</Link></td></tr>
            ); })}</tbody>
          </table>
          {!rows.length && <p className="a-empty">No issues yet.</p>}
        </section>
        <section className="a-card" style={{ flex: "2 1 300px" }}>
          <h2>Where readers open issues</h2>
          <p className="meta" style={{ marginTop: 0 }}>Your library link vs. embeds on other websites</p>
          <div className="a-split"><div style={{ width: 100 - embPct + "%" }} /><div style={{ width: embPct + "%" }} /></div>
          <div className="a-splitkey"><span><i className="k1" /> Library link {opens ? 100 - embPct : 0}%</span><span><i className="k2" /> Embeds {embPct}%</span></div>
          <h3>Ad report for sponsors</h3>
          <p className="meta" style={{ marginTop: 0 }}>Clicks on every ad and video, ready to send to advertisers.</p>
          <button className="btn ghost small" type="button" onClick={adReport}>Download ad report (CSV)</button>
        </section>
      </div>
    </div>
  );
}

type ReaderRow = { email: string; name?: string | null; consent: boolean; created_at: string; issue_id: string };
const PAGE = 500;

function Emails() {
  const { data, inMag, mag, pubOf, toast } = useAdmin();
  const [q, setQ] = useState(""), [query, setQuery] = useState("");
  const [newsOnly, setNewsOnly] = useState(false);
  const [from, setFrom] = useState(0);
  const [rows, setRows] = useState<ReaderRow[] | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState("");
  const ids = useMemo(() => data.issues.filter(inMag).map((i) => i.id), [data.issues, inMag]);

  useEffect(() => { setFrom(0); }, [mag, query, newsOnly]);
  useEffect(() => {
    if (!data.loaded) return;
    if (mag !== "all" && !ids.length) { setRows([]); setCount(0); return; }
    let req = sb().from("readers").select("email,name,consent,created_at,issue_id", { count: "exact" }).order("created_at", { ascending: false }).range(from, from + PAGE - 1);
    if (query) req = req.ilike("email", `%${query}%`);
    if (newsOnly) req = req.eq("consent", true);
    if (mag !== "all") req = req.in("issue_id", ids);
    let alive = true;
    req.then(({ data: d, count: c, error: e }) => {
      if (!alive) return;
      if (e) { setError(e.message); return; }
      setError(""); setRows((d || []) as ReaderRow[]); setCount(c || 0);
    });
    return () => { alive = false; };
  }, [from, query, newsOnly, mag, ids, data.loaded]);

  const issueTitle = (id: string) => { const i = data.issues.find((x) => x.id === id); return i ? `${shortName(pubOf(i))} · ${i.title}` : ""; };

  async function exportCsv() {
    toast("Preparing download…");
    const all: ReaderRow[] = [];
    for (let f = 0; ; f += 1000) {
      let req = sb().from("readers").select("email,name,consent,created_at,issue_id").order("created_at").range(f, f + 999);
      if (newsOnly) req = req.eq("consent", true);
      if (mag !== "all") req = req.in("issue_id", ids);
      if (query) req = req.ilike("email", `%${query}%`);
      const { data: d, error: e } = await req;
      if (e) return toast(e.message);
      all.push(...(d as ReaderRow[])); if (d.length < 1000) break;
    }
    const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    download([["Email", "Name", "Magazine", "Issue", "Wants news", "Signed up"].map(cell).join(",")].concat(all.map((r) => {
      const i = data.issues.find((x) => x.id === r.issue_id);
      return [r.email, r.name, i ? pubOf(i)?.name : "", i?.title, r.consent ? "Yes" : "No", r.created_at.slice(0, 10)].map(cell).join(",");
    })), mag === "all" ? "magazine-readers" : `${mag}-readers`);
  }

  if (error) return <p className="a-err">{error}</p>;
  return (
    <div>
      <div className="a-tools">
        <label className="sr" htmlFor="esearch">Search email</label>
        <input id="esearch" type="search" placeholder="Search email…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") setQuery(q.trim()); }} />
        <button className="btn ghost small" type="button" onClick={() => setQuery(q.trim())}>Search</button>
        <label className="a-inline"><input type="checkbox" checked={newsOnly} onChange={(e) => setNewsOnly(e.target.checked)} /> Only people who want news</label>
        <button className="btn" type="button" style={{ marginLeft: "auto" }} onClick={exportCsv}>Download CSV</button>
      </div>
      <section className="a-card a-tablewrap" style={{ padding: 0 }}>
        <table className="a-table">
          <thead><tr><th>Email</th><th>Name</th><th>Magazine · issue</th><th>Wants news</th><th>Signed up</th></tr></thead>
          <tbody>{(rows || []).map((r, k) => (
            <tr key={k}><td>{r.email}</td><td>{r.name || ""}</td><td>{issueTitle(r.issue_id)}</td><td><span className={"a-pill " + (r.consent ? "ok" : "mute")}>{r.consent ? "Yes" : "No"}</span></td><td>{new Date(r.created_at).toLocaleDateString("en-CA")}</td></tr>
          ))}</tbody>
        </table>
        {rows && !rows.length && <p className="a-empty" style={{ padding: 18 }}>No sign-ups {query || newsOnly || mag !== "all" ? "match" : "yet"}.</p>}
        {rows === null && <p className="meta" style={{ padding: 18 }}>Loading…</p>}
        <div className="a-tablefoot">
          <span>{nfmt(count)} sign-up{count === 1 ? "" : "s"} {query || newsOnly || mag !== "all" ? "matching" : "in total"}</span>
          <span className="a-actions">
            {from > 0 && <button className="btn ghost small" type="button" onClick={() => setFrom(from - PAGE)}>‹ Newer</button>}
            {from + PAGE < count && <button className="btn ghost small" type="button" onClick={() => setFrom(from + PAGE)}>Older ›</button>}
          </span>
        </div>
      </section>
    </div>
  );
}

function download(lines: string[], name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\n")], { type: "text/csv" }));
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
}
