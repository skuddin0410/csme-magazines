// Settings for the magazine platform.
// The Supabase URL and publishable key are safe to be public.
// Override them in AWS Amplify → Environment variables if they ever change.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://sjxxehyzetahrlocnwet.supabase.co";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_KEY || "sb_publishable_8hf5_TYvgn-_BTLqXUMC1A_U9RxBeB8";
export const SITE_NAME = "CanadianSME Magazines";
// Leave empty to use the address the site is opened on, e.g. "https://read.canadiansme.ca"
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");

export const siteUrl = () => SITE_URL || (typeof window !== "undefined" ? window.location.origin : "");
