"use client";
import Link from "next/link";
import { useState } from "react";
import { shortName, useAdmin } from "@/components/admin/AdminContext";
import { sb } from "@/lib/supabase";
import type { Publication } from "@/lib/types";
import { slugify } from "@/lib/util";

export default function MagazinesPage() {
  const { data, loadAll, toast } = useAdmin();
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <div className="a-head">
        <div><h1>Magazines</h1><p>Names, colours and order used across the library, the reader and this admin.</p></div>
        <div className="a-actions"><button className="btn" type="button" onClick={() => setAdding(true)}>+ Add magazine</button></div>
      </div>
      {adding && <MagForm key="new" onDone={async (saved) => { setAdding(false); if (saved) { await loadAll(); toast("Magazine added"); } }} />}
      <div className="a-maglist">
        {data.pubs.map((p) => <MagRow key={p.id} p={p} count={data.issues.filter((i) => i.publication_id === p.id).length} />)}
      </div>
      {!data.pubs.length && <p className="a-empty">{data.loaded ? "No magazines yet." : "Loading…"}</p>}
    </div>
  );
}

function MagRow({ p, count }: { p: Publication; count: number }) {
  const { loadAll, toast, setMag } = useAdmin();
  const [edit, setEdit] = useState(false);
  if (edit) return <MagForm p={p} onDone={async (saved) => { setEdit(false); if (saved) { await loadAll(); toast("Saved"); } }} />;
  return (
    <div className="a-card a-magrow">
      <span className="a-swatch big" style={{ background: (p.accent_color as string) || "#002364" }} />
      <div className="a-grow"><b>{p.name}</b><small>{shortName(p)}{p.tagline ? " · " + p.tagline : ""}</small><small className="meta">/{p.slug} · {count} issue{count === 1 ? "" : "s"}</small></div>
      <div className="a-actions">
        <Link className="btn ghost small" href={`/admin/issues?mag=${p.slug}`} onClick={() => setMag(p.slug)}>See issues</Link>
        <a className="btn ghost small" href={`/?mag=${p.slug}`} target="_blank" rel="noopener">Library page ↗</a>
        <button className="btn small" type="button" onClick={() => setEdit(true)}>Edit</button>
      </div>
    </div>
  );
}

function MagForm({ p, onDone }: { p?: Publication; onDone: (saved: boolean) => void }) {
  const { data } = useAdmin();
  const [f, setF] = useState({ name: p?.name || "", short: (p?.short_name as string) || "", tagline: (p?.tagline as string) || "",
    color: (p?.accent_color as string) || "#002364", order: String(p?.sort_order ?? (data.pubs.length + 1)) });
  const [status, setStatus] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF((x) => ({ ...x, [k]: e.target.value })); setStatus(""); };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) { setStatus("Please enter the magazine name."); return; }
    if (!/^#[0-9a-f]{6}$/i.test(f.color)) { setStatus("Colour must look like #004FB8."); return; }
    const row = { name: f.name.trim(), short_name: f.short.trim() || null, tagline: f.tagline.trim() || null, accent_color: f.color, sort_order: parseInt(f.order, 10) || 0 };
    setStatus("Saving…");
    let error;
    if (p) ({ error } = await sb().from("publications").update(row).eq("id", p.id));
    else {
      const slug = slugify(f.short || f.name);
      if (data.pubs.some((x) => x.slug === slug)) { setStatus("A magazine with that name already exists."); return; }
      ({ error } = await sb().from("publications").insert({ ...row, slug }));
    }
    if (error) { setStatus("Could not save: " + error.message); return; }
    onDone(true);
  }
  return (
    <form className="a-card" onSubmit={save}>
      <h2>{p ? "Edit " + p.name : "Add a magazine"}</h2>
      <div className="a-grid2">
        <div><label htmlFor="mName">Full name</label><input id="mName" type="text" required value={f.name} onChange={set("name")} placeholder="e.g. Startup Growth Magazine" /></div>
        <div><label htmlFor="mShort">Short name (buttons and filters)</label><input id="mShort" type="text" value={f.short} onChange={set("short")} placeholder="e.g. Startup Growth" /></div>
        <div><label htmlFor="mTag">Tagline</label><input id="mTag" type="text" value={f.tagline} onChange={set("tagline")} /></div>
        <div className="a-grid2" style={{ gap: "0 12px" }}>
          <div><label htmlFor="mColor">Colour</label><div className="a-color"><input id="mColor" type="color" value={f.color} onChange={set("color")} aria-label="Pick colour" /><input type="text" value={f.color} onChange={set("color")} aria-label="Colour code" /></div></div>
          <div><label htmlFor="mOrder">Order</label><input id="mOrder" type="number" min="0" value={f.order} onChange={set("order")} /></div>
        </div>
      </div>
      {!p && <p className="meta">The web address name (/{slugify(f.short || f.name) || "…"}) is made from the name and can’t be changed later.</p>}
      <div className="a-formfoot"><button className="btn" type="submit">Save</button><button className="btn ghost" type="button" onClick={() => onDone(false)}>Cancel</button><span className="status" role="status">{status}</span></div>
    </form>
  );
}
