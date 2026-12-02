import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "./config";

let browserClient: SupabaseClient | null = null;

/** One shared Supabase client in the browser (keeps the admin sign-in session). */
export function sb(): SupabaseClient {
  if (typeof window === "undefined") return serverClient();
  if (!browserClient) browserClient = createClient(SUPABASE_URL, SUPABASE_KEY);
  return browserClient;
}

/** A fresh, session-less client for server-side page rendering. */
export function serverClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}
