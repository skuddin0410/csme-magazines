import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import Reader from "@/components/Reader";
import { serverClient } from "@/lib/supabase";

type SP = Promise<{ issue?: string; page?: string; embed?: string }>;

// Title and cover for link previews (LinkedIn, WhatsApp, Slack…)
const issueMeta = unstable_cache(
  async (slug: string) => {
    const { data, error } = await serverClient().from("issues")
      .select("title,description,cover_url,cover_story_title,publications(name)")
      .eq("slug", slug).eq("published", true).maybeSingle();
    if (error) throw new Error(error.message); // never remember a failed lookup
    return data as null | { title: string; description?: string | null; cover_url?: string | null; cover_story_title?: string | null; publications?: { name?: string } | null };
  },
  ["issue-meta-v1"],
  { revalidate: 300 }
);

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const { issue } = await searchParams;
  if (!issue) return { title: "Reading…" };
  const m = await issueMeta(issue).catch(() => null);
  if (!m) return { title: "Reading…" };
  const title = `${m.title} · ${m.publications?.name || "CanadianSME Magazines"}`;
  const description = m.cover_story_title || m.description || `Read ${m.title} online.`;
  const images = m.cover_url ? [{ url: m.cover_url }] : undefined;
  return { title, description, openGraph: { title, description, images, type: "article" }, twitter: { card: "summary_large_image", title, description, images: m.cover_url ? [m.cover_url] : undefined } };
}

export default async function ReadPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return <Reader slug={sp.issue || ""} startPage={parseInt(sp.page || "1", 10) || 1} embedParam={sp.embed === "1"} />;
}
