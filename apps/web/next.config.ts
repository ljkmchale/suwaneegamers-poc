import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Agent SDK spawns the Claude Code binary, so it must stay un-bundled.
  serverExternalPackages: ["better-sqlite3", "@anthropic-ai/claude-agent-sdk"],
  distDir: process.env.NEXT_DIST_DIR || ".next",
  devIndicators: false,
  // Don't advertise the framework to scanners.
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
  images: {
    // Keep optimized images for 1 hour instead of the default 1 year, so
    // sync-script image updates are visible in production within an hour
    // without needing a rebuild.
    minimumCacheTTL: 3600,
  },
  async headers() {
    // Deliberately empty. Both media trees — images and session audio — now
    // live outside public/ and are served by route handlers
    // (app/media/images/[...segments] and app/media/session-audio/[...segments])
    // that set Cache-Control per status: success responses are cacheable, but
    // 404s send no-store so a CDN can never pin a stale "not found".
    //
    // Do not add a blanket `source: "/media/..."` rule here. It would apply to
    // those route handlers' responses too and force the cacheable directive
    // onto 404s — which is exactly how a missing image stayed broken behind
    // Cloudflare even after a redeploy.
    //
    // The headers below are security-only and never touch Cache-Control, so they
    // are safe on every path. No X-Frame-Options/CSP frame rule: this site is
    // embedded by and embeds sibling *.suwaneegamers.net apps. HSTS omits
    // includeSubDomains because some subdomains (kb.) are still plain http.
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
};

export default nextConfig;
