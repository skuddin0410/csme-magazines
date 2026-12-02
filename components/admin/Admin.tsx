"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { openStoredPdf, makePages, Paused } from "@/lib/adminPdf";
import { sb } from "@/lib/supabase";
import type { Issue, Publication } from "@/lib/types";
import { fmtDate, nf } from "@/lib/util";
import { EditIssueModal, NewIssueModal, ShareModal } from "./IssueForms";
import LinkEditor from "./LinkEditor";
import { ReadersView, StatsView } from "./Stats";

export type Stat = { issue_id: string; opens?: number; unique_visits?: number; page_views?: number; total_seconds?: number; link_clicks?: number; video_plays?: number; embedded_opens?: number };
export type RCount = { issue_id: string; unique_emails?: number };
export type Data = { pubs: Publication[]; issues: Issue[]; stats: Record<string, Stat>; rcounts: Record<string, RCount> };
export type Toast = (t: string) => void;

// ---------- sign in ----------
export default function Admin() {
  const [view, setView] = useState<"loading" | "login" | "app">("loading");
  const [who, setWho] = useState("");
  const [msg, setMsg] = useState("");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");

  const boot = useCallback(async () => {
    const { data: { session } } = await sb().auth.getSession();
    if (!session) { setView("login"); return; }
    const { data: ok } = await sb().rpc("am_i_admin");
    if (!ok) { await sb().auth.signOut(); setView("login"); setMsg("This account is not an admin."); return; }
    setWho(session.user.email || ""); setView("app");
  }, []);
  useEffect(() => { boot(); }, [boot]);

  // stop the browser opening a PDF that is dropped just outside a drop box
  useEffect(() => {
    const stop = (e: Event) => { const t = e.target as HTMLElement; if (!t.closest || !t.closest(".drop")) e.preventDefault(); };
    window.addEventListener("dragover", stop); window.addEventListener("drop", stop);
    return () => { window.removeEventListener("dragover", stop); window.removeEventListener("drop", stop); };
  }, []);

  if (view === "loading") return <div className="mag adm" />;
  if (view === "login") return (
    <div className="mag adm">
      <div className="login">
        <img src="/assets/csme-logo.png" alt="CanadianSME Business Magazine" style={{ height: 30, marginBottom: 18 }} /><h1>Magazine Admin</h1>
        <p className="meta">Sign in to upload and manage issues.</p>
        <form onSubmit={async (e) => {
          e.preventDefault(); setMsg("Signing in…");
          const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password: pass });
          if (error) { setMsg(error.message); return; }
          setMsg(""); boot();
        }}>
          <label>Email</label><input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          <label>Password</label><input type="password" required autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
          <div style={{ marginTop: 18 }}><button className="btn" type="submit">Sign in</button></div>
          <div className="status">{msg}</div>
        </form>
      </div>
    </div>
  );
  return <Dashboard who={who} onLogout={async () => { await sb().auth.signOut(); location.reload(); }} />;
}

// ---------- signed-in area ----------
function Dashboard({ who, onLogout }: { who: string; onLogout: () => void }) {
  const [tab, setTab] = useState<"issues" | "stats" | "readers">("issues");
  const [data, setData] = useState<Data>({ pubs: [], issues: [], stats: {}, rcounts: {} });
  const [toastText, setToastText] = useState("");
  const toastTimer = useRef<number>(0);
  const toast: Toast = useCallback((t) => { setToastText(t); clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToastText(""), 2400); }, []);

  const [newOpen, setNewOpen] = useState(false);
  const [editing, setEditing] = useState<Issue | null>(null);
  const [sharing, setSharing] = useState<Issue | null>(null);
  const [linking, setLinking] = useState<Issue | null>(null);

  const loadAll = useCallback(async () => {
    const db = sb();
    const [p, i, s, r] = await Promise.all([
      db.from("publications").select("*").order("sort_order"),
      db.from("issues").select("*").order("issue_date", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }),
      db.from("issue_stats").select("*"),
      db.from("issue_reader_counts").select("*"),
    ]);
    const next: Data = {
      pubs: (p.data || []) as Publication[], issues: (i.data || []) as Issue[],
      stats: Object.fromEntries(((s.data || []) as Stat[]).map((x) => [x.issue_id, x])),
      rcounts: Object.fromEntries(((r.data || []) as RCount[]).map((x) => [x.issue_id, x])),
    };
    setData(next);
    return next;
  }, []);
  useEffect(() => { loadAll(); }, [loadAll]);

  const patchIssue = (id: string, patch: Partial<Issue>) => setData((d) => ({ ...d, issues: d.issues.map((x) => x.id === id ? { ...x, ...patch } : x) }));

  // ---------- speed up (make page pictures for older issues) ----------
  const [speed, setSpeed] = useState({ running: false, pct: 0, text: "" });
  const stopRef = useRef(false), runningRef = useRef(false);
  async function speedUp(list: Issue[]) {
    if (runningRef.current || !list.length) return;
    runningRef.current = true; stopRef.current = false; setSpeed({ running: true, pct: 0, text: "" });
    const total = list.length; let done = 0; const failed: string[] = [];
    for (const i of list) {
      if (stopRef.current) break;
      try {
        setSpeed((s) => ({ ...s, text: `Issue ${done + 1} of ${total}: ${i.title} — downloading the PDF…` }));
        const doc = await openStoredPdf(i.pdf_path!);
        await makePages(i.id, doc, (n, N) => setSpeed({ running: true, text: `Issue ${done + 1} of ${total}: ${i.title} — page ${n} of ${N}`, pct: (done + n / N) / total * 100 }), () => stopRef.current);
        doc.destroy(); done++;
      } catch (e) {
        if (e instanceof Paused) break;
        failed.push(i.title); done++;
      }
    }
    runningRef.current = false; setSpeed({ running: false, pct: 0, text: "" });
    const fresh = await loadAll();
    const left = fresh.issues.filter((x) => !x.pages_ready && x.pdf_path).length;
    toast(stopRef.current ? `Paused. ${left} issue(s) still to speed up.` : failed.length ? `Done, but ${failed.length} issue(s) had a problem: ${failed.join(", ")}` : "All done — these issues now open fast.");
    stopRef.current = false;
  }

  async function issueAction(a: string, i: Issue) {
    if (a === "pub" || a === "gate") {
      const patch = a === "pub" ? { published: !i.published } : { requires_email: !i.requires_email };
      const { error } = await sb().from("issues").update(patch).eq("id", i.id);
      if (error) return toast("Could not save: " + error.message);
      patchIssue(i.id, patch); toast("Saved");
    }
    if (a === "share") { setSharing(i); if (!i.published) toast("Note: this issue is still a draft — publish it so readers can open it."); }
    if (a === "edit") setLinking(i);
    if (a === "speed") speedUp([i]);
    if (a === "info") setEditing(i);
    if (a === "del") {
      if (!confirm(`Delete "${i.title}"? This removes the issue, its PDF, links and stats. This cannot be undone.`)) return;
      if (i.pdf_path) await sb().storage.from("issue-pdfs").remove([i.pdf_path]);
      await sb().storage.from("covers").remove([`${i.id}.jpg`]);
      const { error } = await sb().from("issues").delete().eq("id", i.id);
      if (error) return toast("Could not delete: " + error.message);
      setData((d) => ({ ...d, issues: d.issues.filter((x) => x.id !== i.id) })); toast("Deleted");
    }
  }

  const { pubs, issues, stats, rcounts } = data;
  const slow = issues.filter((i) => !i.pages_ready && i.pdf_path);

  return (
    <div className="mag adm">
      <header className="top">
        <a className="brand" href="/" target="_blank" style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <img src="/assets/csme-logo.png" alt="CanadianSME Business Magazine" />
          <span style={{ color: "var(--muted)", fontFamily: "var(--sans)", fontSize: 14, fontWeight: 500 }}>Magazine admin</span>
        </a>
        <div className="row"><span className="meta">{who}</span><button className="btn ghost small" onClick={onLogout}>Sign out</button></div>
      </header>
      <div className="wrap">
        <div className="atabs">
          {(["issues", "stats", "readers"] as const).map((v) => (
            <button key={v} className={"tab" + (tab === v ? " on" : "")} onClick={() => setTab(v)}>{v === "issues" ? "Issues" : v === "stats" ? "Reader stats" : "Email list"}</button>
          ))}
        </div>

        {tab === "issues" && (
          <div>
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 14, flexWrap: "wrap" }}>
              <h2 style={{ fontFamily: "var(--serif)", margin: 0 }}>Issues</h2>
              <div className="row">
                {slow.length
                  ? <button className="btn ghost" disabled={speed.running} onClick={() => speedUp(slow)}>⚡ Speed up all issues ({slow.length} left)</button>
                  : <span className="pill">⚡ All issues load fast</span>}
                <button className="btn" onClick={() => setNewOpen(true)}>+ Upload new issue</button>
              </div>
            </div>
            {speed.running && (
              <div className="card"><b>Speeding up issues…</b> <span className="meta">Keep this page open. You can keep working in another tab.</span>
                <div style={{ background: "#eee", borderRadius: 99, height: 8, margin: "10px 0", overflow: "hidden" }}><div style={{ height: "100%", width: speed.pct.toFixed(1) + "%", background: "#004FB8", transition: "width .3s" }} /></div>
                <div className="meta">{speed.text}</div>
                <div style={{ marginTop: 8 }}><button className="btn ghost small" onClick={() => { stopRef.current = true; setSpeed((s) => ({ ...s, text: "Pausing after this page…" })); }}>Pause</button></div>
              </div>
            )}
            {pubs.map((p) => {
              const list = issues.filter((i) => i.publication_id === p.id);
              return (
                <div className="card" key={p.id}><b>{p.name}</b> <span className="meta">· {list.length} issue{list.length === 1 ? "" : "s"}</span>
                  <div className="ilist">
                    {list.length ? list.map((i) => {
                      const st = stats[i.id] || {}, rc = rcounts[i.id] || {};
                      const A = (a: string, label: string, cls = "btn ghost small", dis = false) => <button className={cls} disabled={dis} onClick={() => issueAction(a, i)}>{label}</button>;
                      return (
                        <div className="item" key={i.id}>
                          <div className="thumb" style={{ backgroundImage: `url('${i.cover_url || ""}')` }} />
                          <div><h4>{i.title}</h4>
                            <div className="meta">
                              <span className={"pill" + (i.published ? "" : " off")}>{i.published ? "Live" : "Draft"}</span>
                              <span className={"pill" + (i.requires_email ? "" : " off")}>{i.requires_email ? "Email required" : "Open to all"}</span>
                              {i.featured && <span className="pill">Featured</span>}
                              {i.unlisted && <span className="pill off">Hidden from library</span>}
                              {i.allow_download && <span className="pill off">Download on</span>}
                              {i.pages_ready ? <span className="pill">⚡ Fast</span> : <span className="pill off" title="Readers wait for the full PDF. Click “Speed up”.">Slow to open</span>}
                              {" "}{fmtDate(i.issue_date)} · {i.page_count || "?"} pages · {nf(st.opens)} opens · {nf(rc.unique_emails)} emails
                            </div>
                          </div>
                          <div className="acts">
                            {A("edit", "Links & videos", "btn small")}
                            {A("info", "Edit / replace PDF")}
                            {!i.pages_ready && A("speed", "⚡ Speed up", "btn ghost small", speed.running)}
                            {A("pub", i.published ? "Unpublish" : "Publish")}
                            {A("gate", i.requires_email ? "Make open" : "Require email")}
                            {A("share", "Share / embed")}
                            <a className="btn ghost small" href={`/read?issue=${encodeURIComponent(i.slug)}`} target="_blank" rel="noopener">View</a>
                            {A("del", "Delete", "btn danger small")}
                          </div>
                        </div>
                      );
                    }) : <p className="meta">No issues yet.</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {tab === "stats" && <StatsView data={data} reload={loadAll} />}
        {tab === "readers" && <ReadersView data={data} toast={toast} />}
      </div>

      {newOpen && <NewIssueModal pubs={pubs} onClose={() => setNewOpen(false)} onDone={async () => { setNewOpen(false); toast("Issue uploaded"); await loadAll(); }} />}
      {editing && <EditIssueModal issue={editing} pubs={pubs} toast={toast} onClose={() => setEditing(null)} onSaved={(patch) => { patchIssue(editing.id, patch); setEditing((e) => e ? { ...e, ...patch } : e); }} />}
      {sharing && <ShareModal issue={sharing} toast={toast} onClose={() => setSharing(null)} />}
      {linking && <LinkEditor issue={linking} toast={toast} onClose={() => setLinking(null)} />}
      <div className="toast" style={{ display: toastText ? "block" : "none" }}>{toastText}</div>
    </div>
  );
}
