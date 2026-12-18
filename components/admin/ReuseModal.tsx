"use client";
// Repeated ads: finds pages that are the same ad in different issues and offers to copy the ad's
// links to the copies that don't have them.
import { useEffect, useMemo, useState } from "react";
import { fingerprintsOf, linkAddress } from "@/lib/links";
import { applyMatches, findMatches, loadAllHotspots, type Match } from "@/lib/reuse";
import { useAdmin, shortName } from "./AdminContext";

const SHOW = 400; // rows shown at once (all selected ones are still added)

export default function ReuseModal({ scope }: { scope: string }) {
  const { data, pubOf, closeReuse, setIssueLinks, toast, findLinks, speed } = useAdmin();
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [state, setState] = useState<{ phase: "loading" | "ready" | "saving" | "error"; text: string }>({ phase: "loading", text: "Comparing pages across issues…" });
  const one = scope === "all" ? null : data.issues.find((i) => i.id === scope) || null;
  const label = (id: string) => { const i = data.issues.find((x) => x.id === id); return i ? `${shortName(pubOf(i))} · ${i.title}` : ""; };
  const slugOf = (id: string) => data.issues.find((x) => x.id === id)?.slug || "";
  const notScanned = data.issues.filter((i) => i.pdf_path && !Object.keys(fingerprintsOf(i.pdf_links)).length);

  useEffect(() => {
    let alive = true;
    loadAllHotspots().then((hs) => {
      if (!alive) return;
      const m = findMatches(data.issues, hs, (i) => `${shortName(pubOf(i))} · ${i.title}`, scope === "all" ? {} : { focus: scope });
      setMatches(m); setState({ phase: "ready", text: "" });
    }).catch((e) => { if (alive) setState({ phase: "error", text: "Could not load links: " + (e as Error).message }); });
    return () => { alive = false; };
  }, [data.issues, pubOf, scope]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && state.phase !== "saving") closeReuse(); };
    window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc);
  }, [closeReuse, state.phase]);

  const chosen = useMemo(() => (matches || []).filter((_, k) => !off.has(k)), [matches, off]);
  const issuesHit = new Set(chosen.map((m) => m.targetId)).size;
  const toggle = (k: number) => setOff((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  async function add() {
    setState({ phase: "saving", text: `Adding ${chosen.length} links…` });
    try {
      const saved = await applyMatches(chosen, data.issues);
      Object.entries(saved).forEach(([id, pl]) => setIssueLinks(id, pl));
      toast(`Added ${chosen.length} ad link${chosen.length === 1 ? "" : "s"} to ${Object.keys(saved).length} issue${Object.keys(saved).length === 1 ? "" : "s"}`);
      closeReuse();
    } catch (e) { setState({ phase: "ready", text: "Could not save: " + (e as Error).message }); }
  }

  return (
    <div className="overlay on" role="dialog" aria-modal="true" aria-label="Repeated ads" onClick={(e) => { if (e.target === e.currentTarget && state.phase !== "saving") closeReuse(); }}>
      <div className="panel wide">
        <div className="a-cardhead">
          <div><h2>Repeated ads{one ? ` — ${one.title}` : " — all issues"}</h2>
            <p className="meta" style={{ margin: 0 }}>Pages that are the same ad in different issues. Where one copy has links and another doesn’t, the links can be copied across.</p></div>
          <button type="button" className="btn ghost small" aria-label="Close" disabled={state.phase === "saving"} onClick={closeReuse}>✕</button>
        </div>

        {notScanned.length > 0 && (
          <div className="a-warn" style={{ margin: "12px 0" }}>
            <b>{notScanned.length} issue{notScanned.length === 1 ? " hasn’t" : "s haven’t"} been scanned yet, so {notScanned.length === 1 ? "its" : "their"} pages can’t be compared</b>
            <span>Scan them first (it runs in the background), then open this window again to find more matches.</span>
            <button type="button" className="btn small" disabled={speed.running} onClick={() => { findLinks(notScanned); closeReuse(); }}>{speed.running ? "A scan is already running…" : `Scan ${notScanned.length} issue${notScanned.length === 1 ? "" : "s"} now`}</button>
          </div>
        )}

        {state.phase === "loading" && <p className="meta" role="status">{state.text}</p>}
        {state.phase === "error" && <p className="a-err" role="alert">{state.text}</p>}
        {matches && state.phase !== "loading" && (matches.length ? <>
          <p style={{ margin: "10px 0" }}><b>{matches.length}</b> link{matches.length === 1 ? "" : "s"} can be added to <b>{new Set(matches.map((m) => m.targetId)).size}</b> issue{new Set(matches.map((m) => m.targetId)).size === 1 ? "" : "s"}. Untick any that look wrong — “View page” opens the page so you can check.</p>
          <label className="a-inline"><input type="checkbox" checked={!off.size} onChange={(e) => setOff(e.target.checked ? new Set() : new Set(matches.map((_, k) => k)))} /> Select all</label>
          <div className="a-tablewrap a-reusetable"><table className="a-table">
            <thead><tr><th /><th>Add to</th><th>Link</th><th>Copied from</th><th /></tr></thead>
            <tbody>{matches.slice(0, SHOW).map((m, k) => (
              <tr key={k}>
                <td><input type="checkbox" checked={!off.has(k)} aria-label="Add this link" onChange={() => toggle(k)} /></td>
                <td><b>{label(m.targetId)}</b><small className="meta"> · p.{m.targetPage}</small></td>
                <td className="a-url">{m.link.label ? <b>{m.link.label} </b> : null}<small className="meta">{linkAddress(m.link)}</small></td>
                <td><small>{m.from}</small>{m.distance > 3 ? <small className="meta"> · similar</small> : null}</td>
                <td className="n"><a href={`/read?issue=${encodeURIComponent(slugOf(m.targetId))}&page=${m.targetPage}`} target="_blank" rel="noopener">View page ↗</a></td>
              </tr>
            ))}</tbody>
          </table></div>
          {matches.length > SHOW && <p className="meta">Showing the first {SHOW} of {matches.length}. All selected links are added.</p>}
        </> : <p className="a-empty">No repeated ads found{one ? " for this issue" : ""} — every copy of each ad already has its links{notScanned.length ? ", among the issues scanned so far" : ""}.</p>)}

        {state.text && state.phase !== "loading" && state.phase !== "error" && <p className="status" role="status">{state.text}</p>}
        <div className="a-formfoot">
          <button type="button" className="btn" disabled={state.phase !== "ready" || !chosen.length} onClick={add}>{state.phase === "saving" ? "Adding…" : `Add ${chosen.length} link${chosen.length === 1 ? "" : "s"}${issuesHit > 1 ? ` to ${issuesHit} issues` : ""}`}</button>
          <button type="button" className="btn ghost" disabled={state.phase === "saving"} onClick={closeReuse}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
