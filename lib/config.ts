// Settings for the magazine platform.
// The Supabase URL and publishable key are safe to be public.
// Override them in AWS Amplify → Environment variables if they ever change.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://sjxxehyzetahrlocnwet.supabase.co";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_8hf5_TYvgn-_BTLqXUMC1A_U9RxBeB8";
export const SITE_NAME = "CanadianSME Magazines";
// The public address readers use. Share links and embed codes always use it, whichever
// address the admin is opened on (e.g. the Amplify test address), so a link never changes.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://read.canadiansme.ca").replace(/\/$/, "");

const isLocal = (h: string) => h === "localhost" || h === "127.0.0.1" || h.endsWith(".local");
export const siteUrl = () => (typeof window !== "undefined" && isLocal(window.location.hostname) ? window.location.origin : SITE_URL);

// Magazines whose issues open without the email form. Instead, readers get a small invitation to leave their
// email after they have been reading for a while. They can close it and read on.
export const EMAIL_LATER = ["indigenous-sme"];
export const EMAIL_LATER_SECONDS = 90;
