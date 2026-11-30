import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminSession";
import { DEV_VERIFY_EMAIL, DEV_VERIFY_HEADER, devVerifyAllowed } from "@/lib/devVerify";
import { getUserSession } from "@/lib/userSession";

export const dynamic = "force-dynamic";

// Local development only (see lib/devVerify.ts). Anywhere else this is a plain 404.
const notFound = () => new NextResponse(null, { status: 404 });

export async function POST(request: Request) {
  const allowed = devVerifyAllowed({
    nodeEnv: process.env.NODE_ENV,
    expectedToken: process.env.DEV_VERIFY_TOKEN,
    suppliedToken: request.headers.get(DEV_VERIFY_HEADER),
    host: request.headers.get("host"),
    headers: request.headers,
  });
  if (!allowed) return notFound();

  const user = await getUserSession();
  user.sub = "dev-verify";
  user.provider = "google";
  user.email = DEV_VERIFY_EMAIL;
  user.name = "Dev Verify";
  await user.save();

  // Admin (not edit mode) so every party is visible to the verifier.
  const admin = await getAdminSession();
  admin.isAdmin = true;
  await admin.save();

  return NextResponse.json({ ok: true });
}
