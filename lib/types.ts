export type Publication = {
  id: string;
  slug: string;
  name: string;
  short_name?: string | null;
  accent_color?: string | null;
  sort_order?: number | null;
  [k: string]: unknown;
};

export type Issue = {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  issue_date?: string | null;
  cover_url?: string | null;
  publication_id: string;
  created_at?: string;
  page_count?: number | null;
  page_width?: number | null;
  page_height?: number | null;
  featured?: boolean;
  cover_story_title?: string | null;
  cover_story_text?: string | null;
  topics?: string[] | null;
  published?: boolean;
  unlisted?: boolean;
  requires_email?: boolean;
  allow_download?: boolean;
  pages_ready?: boolean;
  pdf_path?: string | null;
  /** Links found in the PDF, by page number ("1", "2"…), plus "_removed": links the admin turned off */
  pdf_links?: Record<string, unknown> | null;
  [k: string]: unknown;
};

/** A clickable area on a page (from the hotspots table or read from the PDF). */
export type Hot = {
  id?: string;
  issue_id?: string;
  page_number?: number;
  x: number; y: number; w: number; h: number;
  kind: "link" | "page" | "video";
  url?: string | null;
  target_page?: number | null;
  video_mode?: "overlay" | "inline" | "autoplay" | null;
  label?: string | null;
  fromPdf?: boolean;
  /** where an automatic link came from: a real link in the PDF, or an address printed as text */
  src?: "pdf" | "text" | "contents" | "reused";
  /** for reused ad links: where the link was copied from, e.g. "SMB AI · October 2026 · p.12" */
  from?: string;
  /** kept from an earlier version of the PDF because the new one does not have it */
  kept?: boolean;
};

export type Popular = { issue_id: string; avg_seconds?: number | null };
