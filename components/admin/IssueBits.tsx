"use client";
import { useEffect, useRef, useState } from "react";
import type { Issue } from "@/lib/types";
import { useAdmin } from "./AdminContext";

export function Pills({ i }: { i: Issue }) {
  return (
    <span className="a-pills">
      <span className={"a-pill " + (i.published ? "ok" : "mute")}>{i.published ? "Live" : "Draft"}</span>
      <span className={"a-pill " + (i.pages_ready ? "blue" : "amber")} title={i.pages_ready ? "Opens fast" : "Readers wait for the full PDF — use Speed up"}>{i.pages_ready ? "⚡ Fast" : "Slow"}</span>
      {i.featured && <span className="a-pill plum">★ Featured</span>}
    </span>
  );
}

// "⋯" menu with the quick actions
export function RowMenu({ i }: { i: Issue }) {
  const { patchIssue, deleteIssue, speedUp, speed, openShare, openLinks, toast } = useAdmin();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const act = async (fn: () => Promise<unknown> | void) => { setOpen(false); await fn(); };
  const flip = (k: "published" | "requires_email" | "featured" | "unlisted", msg: string) => act(async () => { if (await patchIssue(i.id, { [k]: !i[k] })) toast(msg); });
  return (
    <div className="a-menu" ref={ref}>
      <button type="button" className="btn ghost small" aria-haspopup="menu" aria-expanded={open} aria-label={`More actions for ${i.title}`} onClick={() => setOpen(!open)}>⋯</button>
      {open && (
        <div className="a-menulist" role="menu">
          <button role="menuitem" type="button" onClick={() => flip("published", i.published ? "Unpublished" : "Published")}>{i.published ? "Unpublish" : "Publish"}</button>
          <button role="menuitem" type="button" onClick={() => flip("requires_email", i.requires_email ? "Now open to all" : "Now asks for email")}>{i.requires_email ? "Make open to all" : "Require email"}</button>
          <button role="menuitem" type="button" onClick={() => flip("featured", i.featured ? "No longer featured" : "Featured on the home page")}>{i.featured ? "Stop featuring" : "Feature on home page"}</button>
          <button role="menuitem" type="button" onClick={() => flip("unlisted", i.unlisted ? "Shown in the library" : "Hidden from the library")}>{i.unlisted ? "Show in library" : "Hide from library"}</button>
          <hr />
          <button role="menuitem" type="button" onClick={() => act(() => openLinks(i))}>Links &amp; videos</button>
          <button role="menuitem" type="button" onClick={() => act(() => openShare(i))}>Share / embed</button>
          {!i.pages_ready && <button role="menuitem" type="button" disabled={speed.running} onClick={() => act(() => speedUp([i]))}>⚡ Speed up</button>}
          <a role="menuitem" href={`/read?issue=${encodeURIComponent(i.slug)}`} target="_blank" rel="noopener" onClick={() => setOpen(false)}>View as reader ↗</a>
          <hr />
          <button role="menuitem" type="button" className="danger" onClick={() => act(() => deleteIssue(i))}>Delete</button>
        </div>
      )}
    </div>
  );
}
