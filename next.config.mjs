/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false, // the page-flip book is built once per page load
  images: { unoptimized: true },
  // Old addresses keep working (links shared earlier and embeds on other sites)
  async redirects() {
    return [
      { source: "/index.html", destination: "/", permanent: true },
      { source: "/read.html", destination: "/read", permanent: true },
      { source: "/admin.html", destination: "/admin", permanent: true },
    ];
  },
  async headers() {
    return [
      // The reader can be embedded on canadiansme.ca and other sites
      { source: "/read", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }] },
      { source: "/admin", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "X-Robots-Tag", value: "noindex" }] },
      { source: "/admin/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "X-Robots-Tag", value: "noindex" }] },
      { source: "/vendor/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
  webpack(config) {
    // pdf.js has optional Node-only extras that the browser never uses
    config.resolve.alias = { ...config.resolve.alias, canvas: false };
    return config;
  },
};

export default nextConfig;
