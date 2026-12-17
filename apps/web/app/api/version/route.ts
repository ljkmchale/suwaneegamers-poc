import { NextResponse, type NextRequest } from "next/server";
import { isVerifiedCloudflareRequest } from "@/lib/cloudflareSecurity";

export const dynamic = "force-dynamic";

// Build identity is for our own deploy checks, which call the origin directly.
// A request that arrived through Cloudflare is the public internet, so it only
// learns that the site is up — not the commit, branch or build time.
export function GET(request: NextRequest) {
  const headers = { "Cache-Control": "no-store, must-revalidate" };
  if (isVerifiedCloudflareRequest(request.headers)) {
    return NextResponse.json({ ok: true }, { headers });
  }
  return NextResponse.json(
    {
      version: process.env.SUWANEE_BUILD_VERSION ?? "development",
      buildId: process.env.SUWANEE_BUILD_ID ?? "unknown",
      commit: process.env.SUWANEE_BUILD_COMMIT ?? "unknown",
      branch: process.env.SUWANEE_BUILD_BRANCH ?? "unknown",
      dirty: process.env.SUWANEE_BUILD_DIRTY === "true",
      builtAt: process.env.SUWANEE_BUILD_TIME ?? "unknown",
      environment: process.env.NODE_ENV ?? "unknown",
    },
    { headers },
  );
}
