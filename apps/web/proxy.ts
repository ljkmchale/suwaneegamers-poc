import { NextResponse, type NextRequest } from "next/server";
import { getIronSession } from "iron-session";
import { SESSION_OPTIONS, type AdminSessionData } from "@/lib/adminSession";
import { USER_SESSION_OPTIONS, isSignedIn, type UserSessionData } from "@/lib/userSession";
import { automaticallyBlockThreat, clientIpFromHeaders, isSuspiciousPath, recordSecurityEvent } from "@/lib/securityLog";
import { isVerifiedCloudflareRequest } from "@/lib/cloudflareSecurity";
import { isMemberBlocked } from "@/lib/memberBlocks";
import {
  createMemberBlockReviewToken,
  MEMBER_BLOCK_REVIEW_COOKIE,
  MEMBER_BLOCK_REVIEW_TTL_SECONDS,
} from "@/lib/memberBlockReviewIdentity";
import { ACQUISITION_COOKIE } from "@/lib/authRedirect";
import { isCanadianSignInPath } from "@/lib/geoAccess";
import { isPublicMediaUrlPath } from "@/lib/publicMedia";

// Reachable without a signed-in visitor. Everything else — pages and APIs alike
// — requires Google sign-in.
const PUBLIC_PATHS = [
  "/signin", // the gate itself
  "/platform", // public, shareable tour linked from the sign-in gate
  "/terms-of-use", // must be readable before a visitor can consent at the gate
  "/privacy-policy", // privacy practices must be readable before Google sign-in
  "/robots.txt", // crawlers must be able to read the rules before they index anything
  "/sitemap.xml", // lists only the pages above that a signed-out visitor can read
  "/api/auth/", // the sign-in round trip
  "/api/analytics/events", // visit beacon; it also fires on the sign-in page
  "/api/myra/health/summary", // sanitized capability status used by Myra herself
  "/api/version", // non-sensitive identity of the production bundle actually serving
  // Local-development verification sign-in. NODE_ENV is fixed at build time, so a production
  // bundle never lists it, and the route itself also 404s anywhere but local development.
  ...(process.env.NODE_ENV === "development" ? ["/api/dev-verify"] : []),
];

// Server-to-server callers that carry their own bearer secret and have no
// browser session: the LiveKit agent posting metrics, and the content scheduler.
const MACHINE_PATHS = [
  "/api/livekit/analytics",
  "/api/livekit/feedback",
  "/api/livekit/metrics",
  "/api/content-scheduler/",
  "/api/myra/health/monitor",
  // Serves both signed-in members in /advents_of_harmony and the voice agent's
  // search_knowledge_base tool, so it authorizes both cases inside the route
  // rather than here. It is NOT public — see app/api/brain/ask/route.ts.
  "/api/brain/ask",
];

// An entry ending in "/" covers everything beneath it; anything else must match
// exactly. Without that rule "/api/brain/ask" would also exempt
// "/api/brain/ask-stream", which has no authorization of its own.
function isPublicPath(pathname: string): boolean {
  return [...PUBLIC_PATHS, ...MACHINE_PATHS].some((entry) =>
    entry.endsWith("/") ? pathname.startsWith(entry) : pathname === entry,
  );
}

// Mirrors lib/googleOAuth.ts and lib/discordOAuth.ts: sign-in is only
// *enforced* once at least one provider has real credentials, so a server
// with no OAuth configured is never locked out of itself.
function anyAuthProviderConfigured(): boolean {
  return (
    Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) ||
    Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET)
  );
}

// This is a small, US-based tabletop group. Fresh/anonymous traffic from
// outside the US is almost never a real prospective member — it's scanners,
// bots, and link-preview crawlers. A member who is ALREADY signed in (any
// provider) or logged in as admin is never affected by this, from anywhere —
// it only stops new, unauthenticated visitors from outside the US at the door.
const GEO_BLOCK_ALLOWED_COUNTRY = "US";

// Reachable regardless of country: legal pages (kept globally readable for
// compliance), the version endpoint, Myra's own health check, and every
// server-to-server MACHINE_PATHS caller (its own bearer secret already
// authorizes it, and it may not even arrive via Cloudflare with a country
// header at all — blocking it by country would just break internal automation).
const GEO_BLOCK_EXEMPT_PATHS = [
  "/terms-of-use",
  "/privacy-policy",
  "/robots.txt",
  "/sitemap.xml",
  "/api/version",
  "/api/myra/health/summary",
  ...MACHINE_PATHS,
];

function isGeoBlockExempt(pathname: string): boolean {
  // The sign-in gate's own artwork must load wherever the gate itself does.
  if (isPublicMediaUrlPath(pathname)) return true;
  return GEO_BLOCK_EXEMPT_PATHS.some((entry) =>
    entry.endsWith("/") ? pathname.startsWith(entry) : pathname === entry,
  );
}

/**
 * True when this request should be stopped for being fresh, unauthenticated,
 * non-US traffic. Only trusts cf-ipcountry when the request is verifiably
 * proxied through Cloudflare (cf-ray + cf-connecting-ip both present) — a
 * direct hit on the origin (or local dev) carries neither, so this fails
 * open rather than trusting a header anyone could forge by going around
 * Cloudflare.
 */
async function shouldGeoBlock(request: NextRequest): Promise<boolean> {
  if (isGeoBlockExempt(request.nextUrl.pathname)) return false;
  const country = request.headers.get("cf-ipcountry");
  if (!country || country === GEO_BLOCK_ALLOWED_COUNTRY) return false;
  if (!isVerifiedCloudflareRequest(request.headers)) return false;
  if (country === "CA" && isCanadianSignInPath(request.nextUrl.pathname)) return false;

  const probe = NextResponse.next();
  const [userSession, adminSession] = await Promise.all([
    getIronSession<UserSessionData>(request, probe, USER_SESSION_OPTIONS),
    getIronSession<AdminSessionData>(request, probe, SESSION_OPTIONS),
  ]);
  return !isSignedIn(userSession) && adminSession.isAdmin !== true;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // The Chronicles admin API lives outside /admin, so it needs its own gate.
  // API callers get a 401 instead of a login-page redirect.
  if (pathname.startsWith("/api/brain/admin")) {
    const response = NextResponse.next();
    const session = await getIronSession<AdminSessionData>(request, response, SESSION_OPTIONS);
    if (session.isAdmin !== true) {
      recordSecurityEvent({
        kind: "admin_request",
        path: pathname,
        method: request.method,
        ip: clientIpFromHeaders(request.headers),
        userAgent: request.headers.get("user-agent"),
      });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return response;
  }

  if (await shouldGeoBlock(request)) {
    recordSecurityEvent({
      kind: "geo_blocked",
      path: pathname,
      method: request.method,
      ip: clientIpFromHeaders(request.headers),
      userAgent: request.headers.get("user-agent"),
    });
    return new NextResponse(
      "Suwanee Gamers is a private site currently limited to visitors in the United States.",
      { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }

  if (!pathname.startsWith("/admin")) {
    // Site-wide watch: only vulnerability-scanner-looking paths are logged,
    // so normal page traffic never touches the database.
    if (isSuspiciousPath(pathname)) {
      const ip = clientIpFromHeaders(request.headers);
      recordSecurityEvent({
        kind: "suspicious_request",
        path: pathname,
        method: request.method,
        ip,
        userAgent: request.headers.get("user-agent"),
      });
      if (isVerifiedCloudflareRequest(request.headers)) await automaticallyBlockThreat(ip);
    }

    // Media files and the image optimizer sit outside the page matcher's old
    // exemptions, because photos of members and session recordings must not be
    // fetchable by guessing a URL. Only the short public allowlist is open; the
    // rest needs a signed-in session. Denied callers get a bare 404 (no redirect,
    // no acquisition cookie) so the folder can't be enumerated.
    if (anyAuthProviderConfigured() && (pathname.startsWith("/media/") || pathname === "/_next/image")) {
      const sourceUrl = pathname === "/_next/image" ? request.nextUrl.searchParams.get("url") ?? "" : pathname;
      // Next's image optimizer fetches the source file itself, through this
      // proxy, with an EMPTY header set: no cookies and no Host. It only does so
      // after /_next/image has already been authorized above, so letting that
      // one hop through is what keeps next/image working for members. A request
      // from a real client (browser, Cloudflare, curl) always carries Host.
      const optimizerSourceFetch =
        pathname.startsWith("/media/")
        && !request.headers.get("host")
        && !isVerifiedCloudflareRequest(request.headers);
      if (!optimizerSourceFetch && !isPublicMediaUrlPath(sourceUrl)) {
        const probe = NextResponse.next();
        const [userSession, adminSession] = await Promise.all([
          getIronSession<UserSessionData>(request, probe, USER_SESSION_OPTIONS),
          getIronSession<AdminSessionData>(request, probe, SESSION_OPTIONS),
        ]);
        const member = isSignedIn(userSession) && !(userSession.email && isMemberBlocked(userSession.email));
        if (!member && adminSession.isAdmin !== true) {
          return new NextResponse("Not found", {
            status: 404,
            headers: { "Cache-Control": "no-store", "content-type": "text/plain; charset=utf-8" },
          });
        }
      }
      return NextResponse.next();
    }

    if (!anyAuthProviderConfigured() || isPublicPath(pathname)) {
      const requestHeaders = new Headers(request.headers);
      if (pathname === "/terms-of-use" || pathname === "/privacy-policy") {
        requestHeaders.set("x-sg-public-legal-page", "1");
      }
      return NextResponse.next({ request: { headers: requestHeaders } });
    }

    // The whole site is members-only. This has to happen here rather than in a
    // layout: React renders the layout and the page in parallel, so a layout
    // that swaps in the sign-in screen still ships the page's rendered payload
    // in the same HTML response. Stopping the request is the only way the
    // content never leaves the server.
    const response = NextResponse.next();
    const userSession = await getIronSession<UserSessionData>(
      request,
      response,
      USER_SESSION_OPTIONS,
    );
    if (isSignedIn(userSession)) {
      // A blocked member's session is otherwise perfectly valid — this has to be
      // checked on every request, not just at sign-in, or an existing 30-day
      // session would keep working after being blocked.
      if (userSession.email && isMemberBlocked(userSession.email)) {
        const reviewToken = await createMemberBlockReviewToken(userSession.email);
        recordSecurityEvent({
          kind: "member_blocked",
          path: pathname,
          method: request.method,
          ip: clientIpFromHeaders(request.headers),
          userAgent: request.headers.get("user-agent"),
        });
        if (pathname.startsWith("/api/")) {
          const blockedApiResponse = NextResponse.json({ error: "Access revoked." }, { status: 403 });
          blockedApiResponse.cookies.delete("sg-user");
          blockedApiResponse.cookies.set(MEMBER_BLOCK_REVIEW_COOKIE, reviewToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
            maxAge: MEMBER_BLOCK_REVIEW_TTL_SECONDS,
          });
          return blockedApiResponse;
        }
        const blockedResponse = NextResponse.redirect(new URL("/signin", request.url));
        blockedResponse.cookies.delete("sg-user");
        blockedResponse.cookies.set("sg-auth-error", "blocked", {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          maxAge: 30,
        });
        blockedResponse.cookies.set(MEMBER_BLOCK_REVIEW_COOKIE, reviewToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          maxAge: MEMBER_BLOCK_REVIEW_TTL_SECONDS,
        });
        return blockedResponse;
      }
      return response;
    }

    // API callers get a status they can act on; browsers get the sign-in page,
    // carrying where they were headed so the deep link survives the round trip.
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }
    const signInUrl = new URL("/signin", request.url);
    if (pathname !== "/") signInUrl.searchParams.set("from", pathname);
    const redirectResponse = NextResponse.redirect(signInUrl);
    // Only the FIRST unauthenticated hit carries the real referrer. A browser
    // often fires a second gated request (a prefetched icon, a manifest fetch)
    // while still mid-redirect, and that one's Referer is typically blank or
    // same-origin — letting it overwrite the cookie would clobber genuine
    // attribution with a false "Direct" read.
    if (!request.cookies.has(ACQUISITION_COOKIE)) {
      const landingUrl = new URL(request.url);
      const acquisition = {
        landingPath: `${landingUrl.pathname}${landingUrl.search}`.slice(0, 500),
        referrer: (request.headers.get("referer") ?? "").slice(0, 1000),
        utmSource: landingUrl.searchParams.get("utm_source")?.slice(0, 100) ?? "",
        utmMedium: landingUrl.searchParams.get("utm_medium")?.slice(0, 100) ?? "",
        utmCampaign: landingUrl.searchParams.get("utm_campaign")?.slice(0, 160) ?? "",
      };
      redirectResponse.cookies.set(
        ACQUISITION_COOKIE,
        encodeURIComponent(JSON.stringify(acquisition)),
        {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          maxAge: 900,
        },
      );
    }
    return redirectResponse;
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-admin-path", pathname);

  // Allow password entry through
  if (pathname === "/admin/login") {
    requestHeaders.set("x-admin-login-page", "1");
    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  }

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  const session = await getIronSession<AdminSessionData>(request, response, SESSION_OPTIONS);

  if (session.isAdmin !== true) {
    // Unauthenticated hit on a protected admin route — worth a log line.
    // Authenticated admin activity is not recorded.
    recordSecurityEvent({
      kind: "admin_request",
      path: pathname,
      method: request.method,
      ip: clientIpFromHeaders(request.headers),
      userAgent: request.headers.get("user-agent"),
    });
    const loginUrl = new URL("/admin/login", request.url);
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  // /media/ and /_next/image are deliberately NOT excluded: the proxy decides who
  // may fetch member photos and session audio (see the media block above).
  matcher: ["/((?!_next/(?!image)|favicon\\.ico|images/|fonts/).*)"],
};
