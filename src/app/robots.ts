import type { MetadataRoute } from "next";

/** Only production may be indexed, and even there private areas and supplier links never are. */
export default function robots(): MetadataRoute.Robots {
  if (process.env.QUOTIENT_ENV !== "production") return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: ["/", "/try"], disallow: ["/app", "/api", "/invite", "/supplier", "/join", "/auth"] } };
}
