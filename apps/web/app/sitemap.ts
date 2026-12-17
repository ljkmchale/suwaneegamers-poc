import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/siteUrl";

// Only the pages readable without signing in; the rest of the portal is gated.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/platform`, changeFrequency: "monthly", priority: 1 },
    { url: `${SITE_URL}/terms-of-use`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/privacy-policy`, changeFrequency: "yearly", priority: 0.2 },
  ];
}
