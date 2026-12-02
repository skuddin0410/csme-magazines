import { unstable_cache } from "next/cache";
import Library from "@/components/Library";
import { serverClient } from "@/lib/supabase";
import type { Issue, Popular, Publication } from "@/lib/types";

// Magazines and issues are cached for 30 seconds, so new or edited issues appear within half a minute.
const loadLibrary = unstable_cache(
  async () => {
    const sb = serverClient();
    const [p, i, pop] = await Promise.all([
      sb.from("publications").select("*").order("sort_order"),
      sb.from("issues")
        .select("id,slug,title,description,issue_date,cover_url,publication_id,created_at,page_count,featured,cover_story_title,cover_story_text,topics")
        .eq("published", true).eq("unlisted", false)
        .order("issue_date", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }),
      sb.rpc("popular_issues", { lim: 20 }),
    ]);
    if (p.error || i.error) throw new Error((p.error || i.error)!.message);
    return { pubs: (p.data || []) as Publication[], issues: (i.data || []) as Issue[], popular: (pop.data || []) as Popular[] };
  },
  ["library-v1"],
  { revalidate: 30 }
);

export default async function Home({ searchParams }: { searchParams: Promise<{ mag?: string }> }) {
  const { mag } = await searchParams;
  let data: Awaited<ReturnType<typeof loadLibrary>> | null = null;
  try { data = await loadLibrary(); } catch { data = null; }
  return <Library pubs={data?.pubs || []} issues={data?.issues || []} popular={data?.popular || []} failed={!data} initialMag={mag || "all"} />;
}
