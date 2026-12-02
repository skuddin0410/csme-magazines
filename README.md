# CanadianSME Magazines (Next.js)

Digital magazine library, flip-book reader and admin for CanadianSME, rebuilt in Next.js.
It uses the same Supabase project as the old HTML version — no database changes.

## Pages

| Address | What it is |
|---|---|
| `/` | Library (server-rendered so search engines see every issue) |
| `/read?issue=<slug>` | Flip-book reader (`&page=5` opens a page, `&embed=1` for embeds) |
| `/admin` | Upload issues, links & videos editor, reader stats, email list |

Old addresses (`read.html`, `admin.html`, `index.html`) redirect to the new ones, so shared
links and embeds already on other websites keep working.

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
- `components/` — `Library`, `Reader`, `admin/*`
- `lib/` — Supabase client, settings, PDF helpers
- `public/vendor/pdf.worker.min.js` — pdf.js worker (must match `pdfjs-dist` 3.11.174)
