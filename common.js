(function () {
  const C = window.MAG_CONFIG;
  window.sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY);
  window.siteUrl = () => (C.SITE_URL || location.origin + location.pathname.replace(/[^/]*$/, "")).replace(/\/$/, "");
  window.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  window.fmtDate = (d) => (d ? new Date(d + (String(d).length === 10 ? "T12:00:00" : "")).toLocaleDateString("en-CA", { year: "numeric", month: "long" }) : "");
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";

  // Turn a YouTube / Vimeo / MP4 address into something we can play in a popup
  window.videoEmbed = (url) => {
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
    } catch (e) {}
    return null;
  };
  window.isVideoUrl = (url) => !!window.videoEmbed(url) && !/spotify|podbean|buzzsprout/.test(url);
})();
