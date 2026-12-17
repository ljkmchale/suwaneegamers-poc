import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/siteUrl";

// The portal is members-only, so crawlers are pointed at the pages a signed-out
// visitor can actually read. Everything else redirects to the sign-in gate, and
// the admin and API surfaces are kept out of indexes entirely.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/platform", "/terms-of-use", "/privacy-policy"],
        disallow: ["/admin", "/api/", "/signin"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
