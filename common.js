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

  // Links already inside the PDF: website links and "go to page" (table of contents) links
  window.pdfLinks = async (pdf, page) => {
    const base = page.getViewport({ scale: 1 });
    const anns = await page.getAnnotations({ intent: "display" }).catch(() => []);
    const out = [];
    for (const a of anns) {
      if (a.subtype !== "Link") continue;
      const [x1, y1, x2, y2] = base.convertToViewportRectangle(a.rect);
      const box = { x: Math.min(x1, x2) / base.width, y: Math.min(y1, y2) / base.height,
        w: Math.abs(x2 - x1) / base.width, h: Math.abs(y2 - y1) / base.height, fromPdf: true };
      if (box.w <= 0 || box.h <= 0) continue;
      if (a.url && /^https?:/i.test(a.url)) {
        out.push({ ...box, url: a.url, kind: isVideoUrl(a.url) ? "video" : "link", video_mode: "overlay" });
      } else if (a.dest) {
        try {
          const d = typeof a.dest === "string" ? await pdf.getDestination(a.dest) : a.dest;
          if (d && d[0] != null) {
            const idx = typeof d[0] === "number" ? d[0] : await pdf.getPageIndex(d[0]);
            out.push({ ...box, kind: "page", target_page: idx + 1 });
          }
        } catch (e) {}
      }
    }
    return out;
  };

  // A strip of small page pictures that draw themselves as they scroll into view
  window.thumbStrip = (container, pdf, opts = {}) => {
    const width = opts.width || 96, aspect = opts.aspect || 11 / 8.5;
    container.innerHTML = "";
    const els = {};
    const io = new IntersectionObserver((entries) => entries.forEach(async (en) => {
      if (!en.isIntersecting) return;
      const el = en.target; io.unobserve(el);
      if (opts.urls) {
        const im = new Image(); im.src = opts.urls[+el.dataset.n - 1]; im.alt = ""; im.style.width = width + "px"; im.style.display = "block"; im.decoding = "async";
        im.onload = () => el.querySelector(".th-img")?.replaceWith(im);
        return;
      }
      try {
        const page = await pdf.getPage(+el.dataset.n);
        const v = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: (width * 1.6) / v.width });
        const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height; c.style.width = width + "px";
        await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
        el.querySelector(".th-img").replaceWith(c);
      } catch (e) {}
    }), { root: container, rootMargin: "400px" });
    const total = opts.count || pdf.numPages;
    for (let n = 1; n <= total; n++) {
      const el = document.createElement("button");
      el.type = "button"; el.className = "thumb"; el.dataset.n = n;
      el.innerHTML = `<div class="th-img" style="width:${width}px;aspect-ratio:${1 / aspect}"></div><span class="th-n">${n}</span><span class="th-badge"></span>`;
      el.onclick = () => opts.onPick && opts.onPick(n);
      container.appendChild(el); els[n] = el; io.observe(el);
    }
    return {
      setActive(nums) { Object.values(els).forEach(e => e.classList.toggle("on", nums.includes(+e.dataset.n))); const f = els[nums[0]]; if (f && opts.scrollActive !== false) f.scrollIntoView({ block: "nearest", inline: "center" }); },
      setBadge(n, text) { if (els[n]) { const b = els[n].querySelector(".th-badge"); b.textContent = text || ""; b.style.display = text ? "block" : "none"; } }
    };
  };
})();
