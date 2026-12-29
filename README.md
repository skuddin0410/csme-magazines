# CanadianSME Magazines (Next.js)

Digital magazine library, flip-book reader and admin for CanadianSME, rebuilt in Next.js.
It uses the same Supabase project as the old HTML version — no database changes.

## Pages

| Address | What it is |
|---|---|
| `/` | Library (server-rendered so search engines see every issue) |
| `/read?issue=<slug>` | Flip-book reader (`&page=5` opens a page, `&embed=1` for embeds) |
| `/admin` | Dashboard — what needs attention, most read, all magazines |
| `/admin/issues` | All issues, filtered by magazine / status; `/admin/issues/<id>` is one issue (details, links & videos, share, stats, replace PDF) |
| `/admin/upload` | Upload a new issue in four steps |
| `/admin/audience` | Reader stats, ad-click report and the email list |
| `/admin/magazines` | Magazine names, colours and order |

Old addresses (`read.html`, `admin.html`, `index.html`) redirect to the new ones, so shared
links and embeds already on other websites keep working.

## Asking for an email

Each issue has "Ask for email first" on or off. Magazines listed in `EMAIL_LATER` (`lib/config.ts`, now Indigenous SME) open
straight away; after 90 seconds of reading a small invitation asks for an email. Readers can close it and read on; it stays
away for 30 days. Emails land in Audience as usual.

## Run locally

```
npm install
npm run dev
```

## Deploy on AWS Amplify

Connect this repository and branch in Amplify Hosting. `amplify.yml` holds the build settings.
Optional environment variables are listed in `.env.example`.

## Where things live

- `app/` — pages (`page.tsx` library, `read/`, `admin/`) and styles (`scoped.css` is the original design, scoped per page)
- `components/` — `Library`, `Reader`, `admin/*` (`AdminContext` holds sign-in, data and the speed-up job for every admin screen)
- `lib/` — Supabase client, settings, PDF helpers
- `public/vendor/pdf.worker.min.js` — pdf.js worker (must match `pdfjs-dist` 3.11.174)
