import type { NextConfig } from "next";

/**
 * QUOTIENT_ENV is explicit: "demo" (local, fictional data), "staging" (hosted, test accounts only) or
 * "production". Anything other than production is kept out of search engines at the HTTP layer as well
 * as in robots.txt, so a leaked staging URL is not indexed.
 */
const env = process.env.QUOTIENT_ENV ?? "demo";
const nonProduction = env !== "production";

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  poweredByHeader: false,
  async headers() {
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    return [{ source: "/:path*", headers: nonProduction ? [...common, { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] : common }];
  },
};
export default nextConfig;
