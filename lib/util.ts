export const fmtDate = (d?: string | null) =>
  d ? new Date(d + (String(d).length === 10 ? "T12:00:00" : "")).toLocaleDateString("en-CA", { year: "numeric", month: "long" }) : "";

export type Embed = { type: "iframe" | "video"; src: string };

/** Turn a YouTube / Vimeo / MP4 address into something we can play. */
export function videoEmbed(url?: string | null): Embed | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const h = u.hostname.replace(/^www\.|^m\./, "");
    if (h === "youtu.be") return { type: "iframe", src: `https://www.youtube.com/embed/${u.pathname.slice(1)}?autoplay=1&rel=0` };
    if (h.endsWith("youtube.com")) {
      let id = u.searchParams.get("v");
      if (!id) { const m = u.pathname.match(/\/(embed|shorts|live)\/([^/?]+)/); if (m) id = m[2]; }
      if (id) return { type: "iframe", src: `https://www.youtube.com/embed/${id}?autoplay=1&rel=0` };
    }
    if (h === "vimeo.com" || h === "player.vimeo.com") {
      const m = u.pathname.match(/(\d{5,})/);
      if (m) return { type: "iframe", src: `https://player.vimeo.com/video/${m[1]}?autoplay=1` };
    }
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(u.pathname)) return { type: "video", src: url };
    if (h.endsWith("spotify.com") || h.endsWith("podbean.com") || h.endsWith("buzzsprout.com")) return { type: "iframe", src: url };
  } catch { /* not a URL */ }
  return null;
}
export const isVideoUrl = (url: string) => !!videoEmbed(url) && !/spotify|podbean|buzzsprout/.test(url);

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120);

export const nf = (n: unknown) => Number(n || 0).toLocaleString("en-CA");
export const mins = (s: number) => { s = Math.round(s || 0); return s < 60 ? s + "s" : Math.floor(s / 60) + "m " + String(s % 60).padStart(2, "0") + "s"; };

export const TOPIC_NAMES = ["Leadership", "Finance", "Technology", "Marketing", "Growth"] as const;
