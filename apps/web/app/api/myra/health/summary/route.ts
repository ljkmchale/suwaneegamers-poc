import { NextResponse, type NextRequest } from "next/server";
import { getMyraHealth, publicHealthSummary } from "@/lib/myraHealth";
import { isVerifiedCloudflareRequest } from "@/lib/cloudflareSecurity";

export const dynamic = "force-dynamic";

// Myra's own agent calls this on the origin and needs the full picture. A
// request that came through Cloudflare is the public internet: it gets the
// headline status only, without internal file names or edit counts.
export async function GET(request: NextRequest) {
  const external = isVerifiedCloudflareRequest(request.headers);
  try {
    const summary = publicHealthSummary(await getMyraHealth());
    if (!external) return NextResponse.json(summary);
    return NextResponse.json({
      overallStatus: summary.overallStatus,
      summary: summary.summary,
      checkedAt: summary.checkedAt,
      capabilities: summary.capabilities,
    });
  } catch {
    return NextResponse.json({ overallStatus: "unknown", summary: "Myra can respond, but her diagnostic service is unavailable.", checkedAt: new Date().toISOString(), capabilities: {} }, { status: 503 });
  }
}
