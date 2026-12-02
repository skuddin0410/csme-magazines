"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { sb } from "@/lib/supabase";
import type { Issue, Popular, Publication } from "@/lib/types";
import { fmtDate } from "@/lib/util";
import { IconArrow, IconBook, IconChevron, IconMark, IconSearch, TOPICS } from "./icons";

type Props = { pubs: Publication[]; issues: Issue[]; popular: Popular[]; failed: boolean; initialMag: string };

const SAVE_KEY = "mag_saved";
const readSaved = (): string[] => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || "[]"); } catch { return []; } };
const writeSaved = (v: string[]) => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(v)); } catch { /* private mode */ } };

const shortName = (p: Partial<Publication>) =>
  p.short_name || (p.name || "").replace(/ Magazine$/, "").replace(/ Small Business$/, "").replace(/^She & Success Business$/, "She & Success");
const readUrl = (i: Issue) => "/read?issue=" + encodeURIComponent(i.slug);
const dateShort = (i: Issue) => i.issue_date ? new Date(i.issue_date + "T12:00:00").toLocaleDateString("en-CA", { month: "long", year: "numeric" }) : "";
const bg = (url?: string | null) => ({ backgroundImage: `url('${url || ""}')` });

export default function Library(props: Props) {
  const [lib, setLib] = useState({ pubs: props.pubs, issues: props.issues, popular: props.popular, failed: props.failed });
  const { pubs, issues, popular, failed } = lib;
  // If the server could not reach the database, try again from the browser
  useEffect(() => {
    if (!props.failed) return;
    const db = sb();
    Promise.all([
      db.from("publications").select("*").order("sort_order"),
      db.from("issues").select("id,slug,title,description,issue_date,cover_url,publication_id,created_at,page_count,featured,cover_story_title,cover_story_text,topics")
        .eq("published", true).eq("unlisted", false)
        .order("issue_date", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }),
      db.rpc("popular_issues", { lim: 20 }),
    ]).then(([p, i, pop]) => {
      if (p.error || i.error) { setGaveUp(true); return; }
      setLib({ pubs: p.data as Publication[], issues: i.data as Issue[], popular: (pop.data || []) as Popular[], failed: false });
    }).catch(() => setGaveUp(true));
  }, [props.failed]);
  const [gaveUp, setGaveUp] = useState(false);
  const [mag, setMag] = useState(props.initialMag);
  const [topic, setTopic] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [qInput, setQInput] = useState("");
  const [savedOnly, setSavedOnly] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [ddOpen, setDdOpen] = useState(false);
  const ddRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setSaved(readSaved()); }, []);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ddRef.current && !ddRef.current.contains(e.target as Node)) setDdOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);
  // search waits a moment after typing stops
  useEffect(() => {
    const t = setTimeout(() => {
      const v = qInput.trim();
      if (v === q) return;
      setQ(v); setSavedOnly(false); setTopic(null);
      if (v) go("all");
    }, 250);
    return () => clearTimeout(t);
  }, [qInput]); // eslint-disable-line react-hooks/exhaustive-deps

  const pubOf = (i: Issue) => pubs.find((p) => p.id === i.publication_id) || ({} as Publication);
  const edition = (i: Issue) => { const p = pubOf(i); const t = (i.title || "").replace(p.name || "@@", "").replace(/^[\s:–-]+/, "").trim(); return t || fmtDate(i.issue_date); };
  const go = (id: string) => setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);

  const pickMag = (m: string) => { setMag(m); history.replaceState(null, "", m === "all" ? "/" : "/?mag=" + m); };
  const toggleSave = (slug: string) => { const s = readSaved(); const next = s.includes(slug) ? s.filter((x) => x !== slug) : [...s, slug]; writeSaved(next); setSaved(next); };
  const clearFilters = () => { setTopic(null); setQ(""); setQInput(""); setSavedOnly(false); };
  const pickTopic = (t: string) => { setTopic(topic === t ? null : t); setSavedOnly(false); setDdOpen(false); go("all"); };

  const inMag = useMemo(() => issues.filter((i) => mag === "all" || pubOf(i).slug === mag), [issues, mag]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => {
    const ql = q.toLowerCase();
    return issues.filter((i) => {
      if (mag !== "all" && pubOf(i).slug !== mag) return false;
      if (topic && !(i.topics || []).includes(topic)) return false;
      if (savedOnly && !saved.includes(i.slug)) return false;
      if (ql) {
        const hay = [i.title, i.description, i.cover_story_title, i.cover_story_text, pubOf(i).name, ...(i.topics || [])].join(" ").toLowerCase();
        if (!ql.split(/\s+/).every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }, [issues, mag, topic, q, savedOnly, saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const names = pubs.map(shortName);
  const heroSub = names.length > 1
    ? `Digital editions of ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} — insights, stories and resources for Canadian entrepreneurs.`
    : "Digital editions of CanadianSME, She & Success, Black Business, Indigenous SME, B2B Market Insights, SMB AI and Startup Growth — insights, stories and resources for Canadian entrepreneurs.";

  const f = inMag.find((i) => i.featured) || inMag[0];

  const popList = useMemo(() => {
    const out: (Issue & { _avg?: number | null })[] = popular
      .map((x) => ({ ...(issues.find((i) => i.id === x.issue_id) as Issue), _avg: x.avg_seconds }))
      .filter((i) => i.id && inMag.some((x) => x.id === i.id));
    inMag.forEach((i) => { if (out.length < 3 && !out.find((x) => x.id === i.id)) out.push(i); });
    return out.slice(0, 3);
  }, [popular, issues, inMag]);

  const latest = mag === "all"
    ? pubs.map((p) => issues.find((x) => x.publication_id === p.id)).filter(Boolean) as Issue[]
    : inMag.slice(0, 5);
  const latestTitle = mag === "all" ? "Browse latest issues" : "Latest " + shortName(pubs.find((p) => p.slug === mag) || {}) + " issues";

  const filt = !!(topic || q || savedOnly);
  const allTitle = savedOnly ? "My saved issues" : q ? `Results for “${q}”` : topic ? topic : "All issues";
  const savedN = saved.filter((s) => issues.some((i) => i.slug === s)).length;

  return (
    <div className="lib">
      <header>
        <div className="wrap hbar">
          <Link className="logo" href="/" title="CanadianSME Magazines — home"><img src="/assets/csme-logo.png" alt="CanadianSME Business Magazine" width={195} height={34} /></Link>
          <div className="vsep" />
          <nav className="main">
            <a href="/" className="on">Home</a>
            <a href="#all" onClick={(e) => { e.preventDefault(); clearFilters(); go("all"); }}>Browse Issues</a>
            <a href="#latest" onClick={(e) => { e.preventDefault(); go("latest"); }}>Collections</a>
            <div className={"dd" + (ddOpen ? " open" : "")} ref={ddRef}>
              <button type="button" aria-expanded={ddOpen} onClick={(e) => { e.stopPropagation(); setDdOpen(!ddOpen); }}>Topics <IconChevron /></button>
              <div className="ddmenu">
                {TOPICS.map(([t, Icon]) => <button key={t} onClick={() => pickTopic(t)}><Icon style={{ width: 18, height: 18, color: "var(--navy)" }} />{t}</button>)}
              </div>
            </div>
          </nav>
          <label className="search"><IconSearch />
            <input type="search" value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Search magazines, issues, or topics..." aria-label="Search" />
          </label>
          <button className="hbtn solid" title="Issues you saved on this device" onClick={() => { setSavedOnly(!savedOnly); setTopic(null); go("all"); }}>
            <IconMark /> My Saved <span className="n">{savedN}</span>
          </button>
        </div>
      </header>

      <main>
        <section className="wrap hero">
          <h1>Your next business read starts here</h1>
          <p>{heroSub}</p>
          <div className="pills">
            <button className={"pill" + (mag === "all" ? " on" : "")} onClick={() => pickMag("all")}>All Magazines</button>
            {pubs.map((p) => <button key={p.id} className={"pill" + (mag === p.slug ? " on" : "")} onClick={() => pickMag(p.slug)}>{shortName(p)}</button>)}
          </div>
        </section>
        <div className="wrap"><hr className="sep" /></div>

        <section className="wrap top" id="top">
          <div className="feat">
            {failed ? <p className="empty">{gaveUp ? "Could not load magazines. Please refresh the page." : "Loading…"}</p>
              : !f ? <p className="empty">No issues published here yet — check back soon.</p>
              : <Featured f={f} pubName={pubOf(f).name} edition={edition(f)} saved={saved.includes(f.slug)} onSave={() => toggleSave(f.slug)} />}
          </div>
          <div className="vline" />
          <div>
            <div className="sechead"><h2>Popular reads</h2><button className="more" onClick={() => { clearFilters(); go("all"); }}>See all <IconArrow /></button></div>
            <div className="pop">
              {popList.length ? popList.map((i) => {
                const m = i._avg ? Math.max(1, Math.round(i._avg / 60)) : null;
                return (
                  <Link key={i.id} href={readUrl(i)}><div className="th" style={bg(i.cover_url)} />
                    <div><h4>{i.cover_story_title || i.title}</h4><div className="meta">{shortName(pubOf(i))}<i>·</i>{m ? m + " min read" : i.page_count ? i.page_count + " pages" : dateShort(i)}</div></div>
                  </Link>
                );
              }) : <p className="empty">Nothing here yet.</p>}
            </div>
          </div>
        </section>
        <div className="wrap"><hr className="sep" /></div>

        <section className="wrap latest" id="latest">
          <div className="sechead"><h2>{latestTitle}</h2><button className="more" onClick={() => { clearFilters(); go("all"); }}>View all issues <IconArrow /></button></div>
          <div className="cards">
            {latest.length ? latest.map((i) => (
              <div className="card" key={i.id}>
                <Link className="cv" href={readUrl(i)} style={bg(i.cover_url)} aria-label={i.title} />
                <div className="info"><span className="chip">{shortName(pubOf(i))}</span><span className="meta">{dateShort(i)}</span>
                  <h5>{i.cover_story_title || edition(i)}</h5>
                  <Link className="btn line small" href={readUrl(i)}><IconBook /> Read issue</Link></div>
              </div>
            )) : <p className="empty">No issues yet.</p>}
          </div>
        </section>
        <div className="wrap"><hr className="sep" /></div>

        <section className="wrap all" id="all">
          <div className="sechead"><h2>{allTitle}</h2>{filt && <button className="more" onClick={clearFilters}>Clear filter ✕</button>}</div>
          <div className="grid">
            {list.length ? list.map((i) => (
              <Link className="issue" key={i.id} href={readUrl(i)}>
                <div className="cover" style={bg(i.cover_url)} />
                <h6>{i.title}</h6><span className="meta">{shortName(pubOf(i))}{i.issue_date ? " · " + dateShort(i) : ""}</span>
              </Link>
            )) : <p className="empty">{savedOnly ? "You haven't saved any issues yet. Press “Save” on an issue to keep it here." : "No issues match yet."}</p>}
          </div>
        </section>
        <div className="wrap"><hr className="sep" /></div>

        <section className="wrap topics">
          <h2>Explore by topic</h2>
          <div className="tsub">Find business reads that match your goals and interests.</div>
          <div className="tlist">
            {TOPICS.map(([t, Icon]) => <button key={t} className={"topic" + (topic === t ? " on" : "")} onClick={() => pickTopic(t)}><Icon />{t}</button>)}
          </div>
        </section>
      </main>
      <footer><div className="wrap"><img src="/assets/csme-logo-white.png" alt="CanadianSME Business Magazine" width={195} height={34} /><span>© {new Date().getFullYear()} CanadianSME Media Group · Mississauga, Ontario</span></div></footer>
    </div>
  );
}

function Featured({ f, pubName, edition, saved, onSave }: { f: Issue; pubName?: string; edition: string; saved: boolean; onSave: () => void }) {
  const csT = f.cover_story_title, csX = f.cover_story_text || (!csT ? f.description : "");
  return (
    <>
      <Link className="cover" href={readUrl(f)} style={bg(f.cover_url)} aria-label={"Read " + f.title} />
      <div>
        <span className="chip up">Featured issue</span>
        <h2>{pubName || f.title}</h2>
        <p className="ed">{edition}</p>
        {(csT || csX) && <><div className="cs">Cover story</div>{csT && <h3>{csT}</h3>}{csX && <p className="cst">{csX}</p>}</>}
        <div className="actions">
          <Link className="btn solid" href={readUrl(f)}><IconBook /> Read now</Link>
          <button className="btn line" onClick={onSave}><IconMark on={saved} /> {saved ? "Saved" : "Save"}</button>
        </div>
      </div>
    </>
  );
}
