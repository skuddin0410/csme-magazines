"use client";
// The flip-book reader. The page-flip library draws the book itself, so the
// book area is driven directly (outside React) after the page shell renders.
import { useEffect, useRef } from "react";
import { EMAIL_LATER, EMAIL_LATER_SECONDS, SUPABASE_KEY, SUPABASE_URL, siteUrl } from "@/lib/config";
import { isRemoved, linksByPage, removedOf } from "@/lib/links";
import { loadPdfjs, pdfLinks, thumbStrip, type PdfDoc, type ThumbStrip } from "@/lib/pdf";
import { sb } from "@/lib/supabase";
import type { Hot } from "@/lib/types";
import { fmtDate, videoEmbed } from "@/lib/util";

type Props = { slug: string; startPage: number; embedParam: boolean };

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export default function Reader({ slug, startPage, embedParam }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current!;
    const $ = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector<T>("#" + id)!;
    const cleanups: (() => void)[] = [];
    const on = (t: EventTarget, ev: string, fn: EventListener) => { t.addEventListener(ev, fn); cleanups.push(() => t.removeEventListener(ev, fn)); };
    let alive = true;

    const EMBED = embedParam || window.self !== window.top;
    // When embedded in another page, tell the server which page that is. The server (open-issue) decides
    // which sites may skip the email prompt; if it says no, the email form is shown as usual.
    const embedFrom = (() => {
      if (window.self === window.top) return "";
      try { const o = (window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins; if (o && o.length) return o[o.length - 1]; } catch { /* */ }
      try { return document.referrer ? new URL(document.referrer).origin : ""; } catch { return ""; }
    })();
    if (EMBED) root.classList.add("embed");
    const store = {
      get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
      set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    };
    let sessionId: string | null = null;
    try { sessionId = sessionStorage.getItem("mag_sid"); } catch { /* */ }
    if (!sessionId) { sessionId = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2); try { sessionStorage.setItem("mag_sid", sessionId); } catch { /* */ } }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let issue: any, pdf: PdfDoc = null, flip: any = null, pageCount = 0, aspect = 11 / 8.5, pdfUrl = "";
    let strip: ThumbStrip | null = null, pageUrls: string[] | null = null, thumbUrls: string[] | null = null;
    const rendered: Record<number, Promise<string>> = {};
    const hotsByPage: Record<number, Hot[]> = {}, pdfLinksByPage: Record<number, Hot[]> = {};
    let readerEmail = store.get("mag_reader_email");

    const toast = (t: string) => { const el = $("toast"); el.textContent = t; el.style.display = "block"; clearTimeout((toast as unknown as { t: number }).t); (toast as unknown as { t: number }).t = window.setTimeout(() => (el.style.display = "none"), 2200); };

    // ---------- stats ----------
    function track(kind: string, extra: Record<string, unknown> = {}) {
      if (!issue) return;
      const body = JSON.stringify({ issue_id: issue.id, session_id: sessionId, kind, embedded: EMBED,
        reader_email: readerEmail || null, referrer: (document.referrer || "").slice(0, 2000) || null, ...extra });
      fetch(SUPABASE_URL + "/rest/v1/events", { method: "POST", keepalive: true,
        headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json", Prefer: "return=minimal" }, body }).catch(() => {});
    }
    let viewStart = Date.now(), viewPages: number[] = [];
    function flushView() {
      const secs = Math.min(3600, Math.round((Date.now() - viewStart) / 1000));
      if (secs >= 1) viewPages.forEach((p) => track("page_view", { page_number: p, seconds: Math.round(secs / viewPages.length) }));
      viewStart = Date.now();
    }
    on(window, "pagehide", flushView);
    on(document, "visibilitychange", () => { if (document.visibilityState === "hidden") flushView(); else viewStart = Date.now(); });

    // ---------- start ----------
    async function start() {
      if (!slug) { $("msg").textContent = "No issue selected."; return; }
      const { data, error } = await sb().from("issues").select("id,slug,title,description,issue_date,cover_url,requires_email,allow_download,page_count,page_width,page_height,pdf_links,publications(name,slug,accent_color)")
        .eq("slug", slug).eq("published", true).maybeSingle();
      if (!alive) return;
      if (error || !data) { $("msg").textContent = "Sorry, this issue could not be found."; return; }
      issue = data;
      if (issue.page_width && issue.page_height) aspect = issue.page_height / issue.page_width;
      document.title = `${issue.title} · ${issue.publications.name}`;
      if (issue.publications.accent_color) root.style.setProperty("--accent", issue.publications.accent_color);
      $("title").innerHTML = `<b>${esc(issue.publications.name)}</b><small>${esc(issue.title)}${issue.issue_date ? " · " + esc(fmtDate(issue.issue_date)) : ""}</small>`;
      const hs = await sb().from("hotspots").select("*").eq("issue_id", issue.id);
      ((hs.data || []) as Hot[]).forEach((h) => (hotsByPage[h.page_number!] ||= []).push(h));
      if (issue.requires_email && !readerEmail && !embedFrom) showGate(); else openIssue(readerEmail);
    }

    function showGate() {
      $("msg").textContent = "";
      $("gcover").style.backgroundImage = `url('${issue.cover_url || ""}')`;
      $("gkicker").textContent = issue.publications.name;
      $("gtitle").textContent = issue.title;
      $("gate").style.display = "flex";
      $<HTMLFormElement>("gform").onsubmit = async (e) => {
        e.preventDefault();
        const email = $<HTMLInputElement>("gemail").value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { $("gerr").textContent = "Please enter a valid email address."; return; }
        $<HTMLButtonElement>("gsubmit").disabled = true; $("gerr").textContent = "";
        const ok = await openIssue(email, $<HTMLInputElement>("gname").value.trim(), $<HTMLInputElement>("gconsent").checked);
        if (ok) { readerEmail = email.toLowerCase(); store.set("mag_reader_email", readerEmail); $("gate").style.display = "none"; }
        else $<HTMLButtonElement>("gsubmit").disabled = false;
      };
    }

    async function openIssue(email: string | null, name?: string, consent?: boolean) {
      $("msg").textContent = "Opening issue…";
      let res: Response;
      try {
        res = await fetch(SUPABASE_URL + "/functions/v1/open-issue", { method: "POST",
          headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ issue_id: issue.id, email: email || "", name: name || null, consent: !!consent, embed_from: embedFrom }) });
      } catch { $("gerr").textContent = "Connection problem. Please try again."; $("msg").textContent = ""; return false; }
      const out = await res.json().catch(() => ({}));
      if (!alive) return false;
      if (!res.ok) {
        if (issue.requires_email && $("gate").style.display !== "none") { $("gerr").textContent = out.error || "Something went wrong."; $("msg").textContent = ""; }
        else if (issue.requires_email) { readerEmail = null; showGate(); }
        else $("msg").textContent = out.error || "Could not open this issue.";
        return false;
      }
      if (out.pages && out.pages.length) { thumbUrls = out.thumbs || null; loadImages(out.url, out.pages); } else loadPdf(out.url);
      inviteLater();
      return true;
    }

    // ---------- the invitation to leave an email, after a while ----------
    // Only counts time while the issue is open and in view. Never blocks reading, and stays away for 30 days once closed.
    function inviteLater() {
      if (issue.requires_email || EMBED || readerEmail || !EMAIL_LATER.includes(issue.publications.slug)) return;
      if (Date.now() - Number(store.get("mag_invite_closed") || 0) < 30 * 864e5) return;
      let secs = 0;
      const timer = window.setInterval(() => {
        if (document.visibilityState !== "visible") return;
        secs++;
        if (secs < EMAIL_LATER_SECONDS || $("zoom").classList.contains("on") || $("vmodal").classList.contains("on")) return;
        clearInterval(timer);
        showInvite();
      }, 1000);
      cleanups.push(() => clearInterval(timer));
    }
    function closeInvite() { $("invite").style.display = "none"; store.set("mag_invite_closed", String(Date.now())); }
    function showInvite() {
      $("invite").style.display = "block";
      $("iclose").onclick = closeInvite;
      $("ilater").onclick = closeInvite;
      $<HTMLFormElement>("iform").onsubmit = async (e) => {
        e.preventDefault();
        const email = $<HTMLInputElement>("iemail").value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { $("ierr").textContent = "Please enter a valid email address."; return; }
        $<HTMLButtonElement>("isubmit").disabled = true; $("ierr").textContent = "";
        let ok = false;
        try {
          ok = (await fetch(SUPABASE_URL + "/functions/v1/open-issue", { method: "POST",
            headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
            body: JSON.stringify({ issue_id: issue.id, email, consent: true }) })).ok;
        } catch { /* no connection */ }
        if (!alive) return;
        $<HTMLButtonElement>("isubmit").disabled = false;
        if (!ok) { $("ierr").textContent = "Connection problem. Please try again."; return; }
        readerEmail = email.toLowerCase(); store.set("mag_reader_email", readerEmail);
        $("invite").style.display = "none"; toast("Thank you! We'll email you the next issue.");
      };
    }

    // ---------- the book ----------
    // Fast mode: ready-made page pictures (only the pages being read are downloaded)
    function loadImages(url: string, pages: string[]) {
      pdfUrl = url; pageUrls = pages; pageCount = pages.length;
      Object.entries(linksByPage(issue.pdf_links)).forEach(([n, l]) => { pdfLinksByPage[+n] = l; });
      for (let n = 1; n <= pageCount; n++) if (!pdfLinksByPage[n]) pdfLinksByPage[n] = [];
      $("rfoot").style.display = "flex";
      $<HTMLInputElement>("slider").max = String(pageCount);
      if (issue.allow_download) $("dlBtn").style.display = "";
      buildBook();
      track("open");
    }
    async function loadPdf(url: string) {
      pdfUrl = url;
      try {
        const pdfjs = await loadPdfjs();
        pdf = await pdfjs.getDocument({ url, disableAutoFetch: false }).promise;
      } catch { $("msg").textContent = "Could not load this issue. Please refresh."; return; }
      if (!alive) return;
      pageCount = pdf.numPages;
      const p1 = await pdf.getPage(1); const v = p1.getViewport({ scale: 1 }); aspect = v.height / v.width;
      $("rfoot").style.display = "flex";
      $<HTMLInputElement>("slider").max = String(pageCount);
      if (issue.allow_download) $("dlBtn").style.display = "";
      buildBook();
      track("open");
    }

    function bookSize() {
      const st = $("stage"), W = st.clientWidth - (innerWidth < 680 ? 12 : 112), H = st.clientHeight - 30;
      const portrait = W < 700 || W / H < (2 / aspect) * 0.8;
      const pw = portrait ? Math.min(W, H / aspect) : Math.min(W / 2, H / aspect);
      return { pw: Math.floor(pw), ph: Math.floor(pw * aspect), portrait };
    }

    async function buildBook() {
      const { PageFlip } = await import("page-flip");
      if (!alive) return;
      $("msg").textContent = "";
      const book = $("book");
      book.innerHTML = "";
      for (let n = 1; n <= pageCount; n++) {
        const d = document.createElement("div");
        d.className = "page"; d.dataset.n = String(n);
        if (n === 1 || n === pageCount) d.dataset.density = "hard";
        d.innerHTML = `<div class="ploading">Page ${n}</div><div class="hots"></div>`;
        book.appendChild(d);
      }
      const s = bookSize();
      book.style.width = (s.portrait ? s.pw : s.pw * 2) + "px";
      flip = new PageFlip(book, {
        width: s.pw, height: s.ph, size: "stretch" as never, minWidth: 200, maxWidth: s.pw, minHeight: 260, maxHeight: s.ph,
        showCover: true, usePortrait: true, mobileScrollSupport: false, maxShadowOpacity: 0.35, flippingTime: 700, clickEventForward: true,
      });
      flip.loadFromHTML(book.querySelectorAll(".page"));
      flip.on("flip", onFlip);
      flip.on("changeOrientation", () => onFlip());
      if (startPage > 1 && startPage <= pageCount) flip.turnToPage(startPage - 1);
      onFlip();
      on(window, "resize", debounce(resizeBook, 250));
    }

    function resizeBook() {
      if (!flip) return;
      const s = bookSize();
      $("book").style.width = (s.portrait ? s.pw : s.pw * 2) + "px";
      flip.getSettings().maxWidth = s.pw; flip.getSettings().maxHeight = s.ph;
      flip.update();
    }

    function visiblePages() {
      const i = flip.getCurrentPageIndex() + 1;
      if (flip.getOrientation() === "portrait" || i === 1) return [i];
      const left = i % 2 === 0 ? i : i - 1;
      return [left, left + 1].filter((n) => n >= 1 && n <= pageCount);
    }

    function onFlip() {
      flushView();
      const vis = visiblePages();
      viewPages = vis;
      $("pcount").textContent = (vis.length > 1 ? `${vis[0]}–${vis[1]}` : vis[0]) + " / " + pageCount;
      const c = vis[0];
      $<HTMLInputElement>("slider").value = String(c); $("sliderLbl").textContent = "Page " + c;
      if (strip) strip.setActive(vis);
      syncInlineVideos(vis);
      for (let n = c - 2; n <= c + 5; n++) if (n >= 1 && n <= pageCount) renderPage(n);
      if (!EMBED) history.replaceState(history.state, "", `/read?issue=${encodeURIComponent(slug)}${c > 1 ? "&page=" + c : ""}`);
    }

    async function renderPage(n: number, forZoom?: boolean): Promise<string> {
      if (pageUrls) {
        const src = pageUrls[n - 1];
        if (forZoom) return src;
        if (n in rendered) return rendered[n];
        rendered[n] = new Promise((resolve) => {
          const img = new Image(); img.className = "pimg"; img.alt = `Page ${n}`; img.draggable = false; img.decoding = "async";
          img.onload = () => {
            const el = root.querySelector(`.page[data-n="${n}"]`);
            if (el) { el.querySelector(".ploading")?.replaceWith(img); fillHots(el.querySelector(".hots")!, n); if (viewPages.includes(n)) syncInlineVideos(viewPages); }
            resolve(src);
          };
          img.onerror = () => { delete rendered[n]; resolve(src); };
          img.src = src;
        });
        return rendered[n];
      }
      if (!forZoom && n in rendered) return rendered[n];
      const job = (async () => {
        const page = await pdf.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const targetW = forZoom ? Math.min(2800, 1400 * (devicePixelRatio || 1)) : Math.min(1800, bookSize().pw * Math.min(2, devicePixelRatio || 1) * 1.15);
        const vp = page.getViewport({ scale: targetW / base.width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
        await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
        const src = await new Promise<string>((r) => canvas.toBlob((b) => r(URL.createObjectURL(b!)), "image/jpeg", 0.88));
        if (!pdfLinksByPage[n]) {
          const removed = removedOf(issue.pdf_links);
          // links read live from the PDF, plus saved ones the PDF itself doesn't have (contents links, reused ad links, kept links)
          const saved = (linksByPage(issue.pdf_links)[n] || []).filter((h) => h.src === "contents" || h.src === "reused" || h.kept);
          pdfLinksByPage[n] = [...(await pdfLinks(pdf, page)).filter((h) => !isRemoved(removed, n, h)), ...saved];
        }
        if (forZoom) return src;
        const el = root.querySelector(`.page[data-n="${n}"]`);
        if (el) {
          const img = new Image(); img.className = "pimg"; img.alt = `Page ${n}`; img.src = src; img.draggable = false;
          el.querySelector(".ploading")?.replaceWith(img);
          fillHots(el.querySelector(".hots")!, n);
          if (viewPages.includes(n)) syncInlineVideos(viewPages);
        }
        return src;
      })();
      if (!forZoom) rendered[n] = job;
      return job;
    }

    function fillHots(layer: HTMLElement, n: number, inZoom?: boolean) {
      const list = [...(pdfLinksByPage[n] || []), ...(hotsByPage[n] || [])];
      layer.innerHTML = "";
      list.forEach((h) => {
        const pos = { left: h.x * 100 + "%", top: h.y * 100 + "%", width: h.w * 100 + "%", height: h.h * 100 + "%" };
        let el: HTMLElement;
        if (h.kind === "page") {
          const b = document.createElement("button"); b.type = "button"; b.className = "hot page";
          b.title = h.label || `Go to page ${h.target_page}`;
          b.onclick = (e) => { e.stopPropagation(); if (inZoom) $("zoom").classList.remove("on"); track("page_jump", { page_number: n, url: "page:" + h.target_page }); goTo(h.target_page!, true); };
          el = b;
        } else if (h.kind === "video") {
          const onPage = !inZoom && (h.video_mode === "inline" || h.video_mode === "autoplay");
          const b = document.createElement("button"); b.type = "button"; b.className = "hot video" + (onPage ? " inline" : "");
          b.title = h.label || "Play video";
          if (onPage) { b.dataset.vurl = h.url || ""; b.dataset.mode = h.video_mode || ""; }
          b.onclick = (e) => { e.stopPropagation(); if (onPage) mountInline(b, n, false); else playVideo(h.url!, n); };
          el = b;
        } else {
          const a = document.createElement("a"); a.className = "hot";
          a.href = h.url || "#"; a.target = "_blank"; a.rel = "noopener"; a.title = h.label || h.url || "";
          a.onclick = () => track("link_click", { page_number: n, url: h.url });
          el = a;
        }
        Object.assign(el.style, pos);
        layer.appendChild(el);
      });
    }

    // Videos that play right on the page
    function mountInline(btn: HTMLElement, n: number, auto: boolean) {
      const layer = btn.parentElement; if (!layer) return;
      const vurl = btn.dataset.vurl || "";
      if ([...layer.querySelectorAll<HTMLElement>(".inline-vid")].some((x) => x.dataset.for === vurl)) return;
      const v = videoEmbed(vurl); if (!v) { window.open(vurl, "_blank", "noopener"); return; }
      let src = v.src;
      if (auto && v.type === "iframe") src += (src.includes("?") ? "&" : "?") + (src.includes("vimeo") ? "muted=1" : "mute=1");
      const box = document.createElement("div"); box.className = "inline-vid"; box.dataset.for = vurl;
      Object.assign(box.style, { left: btn.style.left, top: btn.style.top, width: btn.style.width, height: btn.style.height });
      box.innerHTML = v.type === "video" ? `<video src="${esc(src)}" controls autoplay playsinline ${auto ? "muted loop" : ""}></video>`
        : `<iframe src="${esc(src)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen></iframe>`;
      layer.appendChild(box);
      track("video_play", { page_number: n, url: vurl });
    }
    function syncInlineVideos(vis: number[]) {
      root.querySelectorAll<HTMLElement>(".page").forEach((p) => {
        const n = +p.dataset.n!, shown = vis.includes(n);
        if (!shown) p.querySelectorAll(".inline-vid").forEach((x) => x.remove());
        else p.querySelectorAll<HTMLElement>('.hot.inline[data-mode="autoplay"]').forEach((b) => mountInline(b, n, true));
      });
    }
    function goTo(n: number, animate?: boolean) {
      if (!flip || !n) return;
      n = Math.max(1, Math.min(pageCount, n));
      if (animate && Math.abs(n - visiblePages()[0]) <= 2) flip.flip(n - 1); else flip.turnToPage(n - 1);
    }

    function playVideo(url: string, n: number) {
      const v = videoEmbed(url);
      if (!v) { window.open(url, "_blank", "noopener"); return; }
      track("video_play", { page_number: n, url });
      $("vholder").innerHTML = v.type === "video" ? `<video src="${esc(v.src)}" controls autoplay playsinline></video>`
        : `<iframe src="${esc(v.src)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen></iframe>`;
      $("vmodal").classList.add("on");
    }
    function closeVideo() { $("vmodal").classList.remove("on"); $("vholder").innerHTML = ""; }
    $("vclose").onclick = closeVideo;
    $("vmodal").onclick = (e) => { if ((e.target as HTMLElement).id === "vmodal") closeVideo(); };

    // ---------- zoom ----------
    let zoomPage = 1;
    async function openZoom(n: number) {
      zoomPage = Math.max(1, Math.min(pageCount, n));
      $("zoom").classList.add("on"); $<HTMLImageElement>("zimg").removeAttribute("src"); $("zhots").innerHTML = "";
      const src = await renderPage(zoomPage, true);
      $<HTMLImageElement>("zimg").src = src; fillHots($("zhots"), zoomPage, true);
    }
    $("zoomBtn").onclick = () => { if (pdf || pageUrls) openZoom(visiblePages()[0]); };
    $("zclose").onclick = () => $("zoom").classList.remove("on");
    $("zprev").onclick = () => openZoom(zoomPage - 1);
    $("znext").onclick = () => openZoom(zoomPage + 1);

    // ---------- controls ----------
    $("prev").onclick = () => flip && flip.flipPrev();
    $("next").onclick = () => flip && flip.flipNext();
    $("bprev").onclick = () => flip && flip.flipPrev();
    $("bnext").onclick = () => flip && flip.flipNext();
    $("slider").oninput = () => { $("sliderLbl").textContent = "Page " + $<HTMLInputElement>("slider").value; };
    $("slider").onchange = () => goTo(+$<HTMLInputElement>("slider").value);
    $("pagesBtn").onclick = () => {
      const d = $("drawer"); d.classList.toggle("on");
      if (d.classList.contains("on") && !strip) strip = thumbStrip(d, pdf, { width: 64, aspect, urls: thumbUrls || pageUrls, count: pageCount, onPick: (n) => goTo(n) });
      if (strip && flip) strip.setActive(visiblePages());
      resizeBook();
    };
    $("dlBtn").onclick = () => {
      if (!pdfUrl) return;
      track("download", {});
      const name = (issue.title || "magazine").replace(/[^a-z0-9]+/gi, "-") + ".pdf";
      const a = document.createElement("a"); a.href = pdfUrl + (pdfUrl.includes("?") ? "&" : "?") + "download=" + encodeURIComponent(name); a.click();
    };
    on(window, "keydown", ((e: KeyboardEvent) => {
      if (e.key === "Escape") { closeVideo(); $("zoom").classList.remove("on"); if ($("invite").style.display === "block") closeInvite(); }
      if ((e.target as HTMLElement).id === "iemail") return; // typing an address must not turn pages
      if (!flip || $("zoom").classList.contains("on") || $("vmodal").classList.contains("on")) return;
      if (e.key === "ArrowRight") flip.flipNext();
      if (e.key === "ArrowLeft") flip.flipPrev();
    }) as EventListener);
    $("fsBtn").onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); };
    $("shareBtn").onclick = async () => {
      const link = `${siteUrl()}/read?issue=${encodeURIComponent(slug)}`;
      if (navigator.share && innerWidth < 700) { navigator.share({ title: document.title, url: link }).catch(() => {}); return; }
      try { await navigator.clipboard.writeText(link); toast("Link copied"); } catch { prompt("Copy this link:", link); }
    };
    function debounce(f: () => void, ms: number) { let t: number; return () => { clearTimeout(t); t = window.setTimeout(f, ms); }; }

    start();
    return () => {
      alive = false; flushView();
      cleanups.forEach((c) => c());
      strip?.destroy();
      try { flip?.destroy(); } catch { /* already gone */ }
      pdf?.destroy?.();
    };
  }, [slug, startPage, embedParam]);

  return (
    <div className="mag reader" ref={rootRef}>
      <div className="rbar">
        <a className="full-only" href="/" title="CanadianSME Magazines"><img src="/assets/roundel-180.png" alt="CanadianSME" style={{ height: 28, width: 28, display: "block" }} /></a>
        <a className="rbtn full-only" href="/" title="All magazines">← Library</a>
        <div className="title" id="title" />
        <button className="rbtn" id="bprev" aria-label="Previous page">‹</button><span className="pcount" id="pcount" /><button className="rbtn" id="bnext" aria-label="Next page">›</button>
        <button className="rbtn" id="zoomBtn" title="Zoom in to read">Zoom</button>
        <button className="rbtn" id="dlBtn" title="Download PDF" style={{ display: "none" }}>Download</button>
        <button className="rbtn" id="shareBtn" title="Copy link">Share</button>
        <button className="rbtn" id="fsBtn" title="Full screen">⛶</button>
      </div>
      <div className="stage" id="stage">
        <button className="nav prev" id="prev" aria-label="Previous page">‹</button>
        <div id="book" />
        <button className="nav next" id="next" aria-label="Next page">›</button>
        <div className="msg" id="msg">Loading…</div>
      </div>
      <div className="drawer" id="drawer" />
      <div className="rfoot" id="rfoot" style={{ display: "none" }}>
        <button className="rbtn" id="pagesBtn" title="Show all pages">▦ Pages</button>
        <input type="range" id="slider" min="1" max="1" defaultValue="1" aria-label="Go to page" />
        <span className="pjump" id="sliderLbl" />
      </div>

      <div className="gate" id="gate" style={{ display: "none" }}>
        <div className="gatebox">
          <div className="gcover" id="gcover" />
          <form id="gform" noValidate>
            <div className="kicker" id="gkicker" />
            <h2 id="gtitle" />
            <p>Enter your email to read this issue for free.</p>
            <label htmlFor="gname">Your name (optional)</label>
            <input type="text" id="gname" autoComplete="name" />
            <label htmlFor="gemail">Email address</label>
            <input type="email" id="gemail" required autoComplete="email" placeholder="you@company.com" />
            <div className="consent"><input type="checkbox" id="gconsent" defaultChecked /> <span>Send me new issues and news from CanadianSME Media Group. You can unsubscribe at any time.</span></div>
            <button className="btn" type="submit" id="gsubmit">Read the issue →</button>
            <div className="err" id="gerr" />
          </form>
        </div>
      </div>

      <section className="invite" id="invite" aria-label="Get the next issue by email" style={{ display: "none" }}>
        <button className="x" id="iclose" type="button" aria-label="Close">✕</button>
        <form id="iform" noValidate>
          <h2>Enjoying this issue?</h2>
          <p>Get the next one free by email.</p>
          <label htmlFor="iemail">Email address</label>
          <input type="email" id="iemail" required autoComplete="email" placeholder="you@company.com" />
          <div className="err" id="ierr" role="alert" />
          <div className="row"><button className="btn" type="submit" id="isubmit">Send me new issues</button><button className="later" id="ilater" type="button">Not now</button></div>
          <small>New issues and news from CanadianSME Media Group. You can unsubscribe at any time.</small>
        </form>
      </section>

      <div className="modal" id="vmodal"><div className="vbox"><button className="x" id="vclose" aria-label="Close">✕</button><div id="vholder" style={{ width: "100%", height: "100%" }} /></div></div>
      <div className="zoom" id="zoom">
        <div className="zbar"><button className="rbtn" id="zprev">‹</button><button className="rbtn" id="znext">›</button><button className="rbtn" id="zclose">Close ✕</button></div>
        <div className="zin"><img id="zimg" alt="" /><div className="hots" id="zhots" /></div>
      </div>
      <div className="toast" id="toast" />
    </div>
  );
}
