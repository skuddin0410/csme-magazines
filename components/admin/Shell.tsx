"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { AdminProvider, nfmt, shortName, useAdmin } from "./AdminContext";
import { ShareModal } from "./IssueForms";
import ContentsModal from "./ContentsModal";
import LinkEditor from "./LinkEditor";
import ReuseModal from "./ReuseModal";

// ---------- sign in, then the admin area ----------
export default function Shell({ children }: { children: React.ReactNode }) {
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

  if (view === "loading") return <div className="mag adm adm2" />;
  if (view === "login") return (
    <div className="mag adm adm2">
      <div className="login">
        <img src="/assets/csme-logo.png" alt="CanadianSME Business Magazine" style={{ height: 30, marginBottom: 18 }} /><h1>Magazine Admin</h1>
        <p className="meta">Sign in to upload and manage issues.</p>
        <form onSubmit={async (e) => {
          e.preventDefault(); setMsg("Signing in…");
          const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password: pass });
          if (error) { setMsg(error.message); return; }
          setMsg(""); boot();
        }}>
          <label htmlFor="lemail">Email</label><input id="lemail" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          <label htmlFor="lpass">Password</label><input id="lpass" type="password" required autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} />
          <div style={{ marginTop: 18 }}><button className="btn" type="submit">Sign in</button></div>
          <div className="status" role="status">{msg}</div>
        </form>
      </div>
    </div>
  );
  return (
    <AdminProvider who={who}>
      <div className="mag adm adm2">
        <div className="a-layout">
          <Suspense fallback={<aside className="a-side" />}><Sidebar /></Suspense>
          <main className="a-main"><Suspense fallback={<p className="meta">Loading…</p>}>{children}</Suspense></main>
        </div>
        <SpeedBar />
        <Modals />
      </div>
    </AdminProvider>
  );
}

// ---------- side menu ----------
const I = {
  dash: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1" /><rect x="14" y="3" width="7" height="5" rx="1" /><rect x="14" y="12" width="7" height="9" rx="1" /><rect x="3" y="16" width="7" height="5" rx="1" /></svg>,
  issues: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6c-2-1.5-5-2-8-1.5V19c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5C17 4 14 4.5 12 6zm0 0v14.5" /></svg>,
  upload: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m-5 5 5-5 5 5M4 20h16" /></svg>,
  mags: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="7" height="16" rx="1" /><rect x="14" y="4" width="7" height="16" rx="1" /></svg>,
  stats: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10m6 10V4m6 16v-7m4 7H2" /></svg>,
  mail: <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>,
};

function Sidebar() {
  const { who, data, mag, setMag, signOut } = useAdmin();
  const path = usePathname();
  const tabParam = useSearchParams().get("tab") || "";
  const isOn = (href: string) => {
    const [p, q] = href.split("?");
    if (p === "/admin") return path === "/admin";
    if (p === "/admin/audience") return path === p && (q ? tabParam === "emails" : tabParam !== "emails");
    if (p === "/admin/issues") return path.startsWith(p);
    return path.startsWith(p);
  };
  const count = mag === "all" ? data.issues.length : data.issues.filter((i) => data.pubs.find((p) => p.id === i.publication_id)?.slug === mag).length;
  const N = (href: string, icon: React.ReactNode, label: string, extra?: React.ReactNode) => (
    <Link href={href} className={"a-nav" + (isOn(href) ? " on" : "")} aria-current={isOn(href) ? "page" : undefined}>{icon}<span>{label}</span>{extra}</Link>
  );
  return (
    <aside className="a-side">
      <Link href="/admin" className="a-brand"><img src="/assets/roundel-180.png" alt="" width={30} height={30} /><span><b>CanadianSME</b><small>Magazine admin</small></span></Link>
      <label className="a-sec" htmlFor="workingOn">Working on</label>
      <select id="workingOn" className="a-mag" value={mag} onChange={(e) => setMag(e.target.value)}>
        <option value="all">All magazines ({data.pubs.length})</option>
        {data.pubs.map((p) => <option key={p.id} value={p.slug}>{shortName(p)}</option>)}
      </select>
      <nav className="a-navs" aria-label="Admin">
        <div className="a-sec">Overview</div>
        {N("/admin", I.dash, "Dashboard")}
        <div className="a-sec">Publishing</div>
        {N("/admin/issues", I.issues, "Issues", <em>{nfmt(count)}</em>)}
        {N("/admin/upload", I.upload, "Upload issue")}
        {N("/admin/magazines", I.mags, "Magazines", <em>{data.pubs.length}</em>)}
        <div className="a-sec">Audience</div>
        {N("/admin/audience", I.stats, "Reader stats")}
        {N("/admin/audience?tab=emails", I.mail, "Email list")}
      </nav>
      <div className="a-who">{who}<br /><button type="button" onClick={signOut}>Sign out</button> · <a href="/" target="_blank" rel="noopener">View library ↗</a></div>
    </aside>
  );
}

// ---------- the speed-up progress stays visible on every screen ----------
function SpeedBar() {
  const { speed, pauseSpeed } = useAdmin();
  if (!speed.running) return null;
  return (
    <div className="a-speed" role="status">
      <b>{speed.mode === "links" ? "🔗 Finding links, contents and repeated ads…" : "⚡ Speeding up issues…"}</b> <span className="meta">Keep this tab open — you can keep working.</span>
      <div className="a-bar"><div style={{ width: speed.pct.toFixed(1) + "%" }} /></div>
      <div className="meta">{speed.text}</div>
      <button className="btn ghost small" type="button" onClick={pauseSpeed}>Pause</button>
    </div>
  );
}

function Modals() {
  const { sharing, linking, closeShare, closeLinks, toast, loadAll, contentsFor, reuseScope } = useAdmin();
  return (
    <>
      {contentsFor && <ContentsModal key={contentsFor.id} issue={contentsFor} />}
      {reuseScope && <ReuseModal key={reuseScope} scope={reuseScope} />}
      {sharing && <ShareModal issue={sharing} toast={toast} onClose={closeShare} />}
      {linking && <LinkEditor issue={linking} toast={toast} onClose={() => { closeLinks(); loadAll(); }} />}
    </>
  );
}
