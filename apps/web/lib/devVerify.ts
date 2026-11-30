import { timingSafeEqual } from "node:crypto";

// Dev-only sign-in that lets an automated assistant look at the members-only site while it
// runs on a developer's own machine. It must be impossible to reach in production, so every
// condition below has to hold at once; any failure is indistinguishable from a missing route.

export const DEV_VERIFY_HEADER = "x-dev-verify-token";
export const DEV_VERIFY_EMAIL = "dev-verify@localhost.invalid";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const LOOPBACK_ADDRESSES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
// Only ever present when a request came through a CDN or tunnel, never straight to localhost.
const TUNNEL_HEADERS = ["cf-connecting-ip", "cf-ray", "x-real-ip", "forwarded"];

export type DevVerifyRequest = {
  nodeEnv: string | undefined;
  expectedToken: string | undefined;
  suppliedToken: string | null;
  host: string | null;
  headers: { has(name: string): boolean; get(name: string): string | null };
};

const hostnameOf = (value: string | null) => (value ?? "").trim().toLowerCase().replace(/:\d+$/, "");

export function devVerifyAllowed({ nodeEnv, expectedToken, suppliedToken, host, headers }: DevVerifyRequest): boolean {
  if (nodeEnv !== "development") return false;
  if (!expectedToken || expectedToken.length < 32 || !suppliedToken) return false;
  if (!LOCAL_HOSTS.has(hostnameOf(host))) return false;
  if (TUNNEL_HEADERS.some(name => headers.has(name))) return false;
  // Next adds x-forwarded-* itself from the socket, so these are fine when they are all local.
  // A remote caller or a real proxy shows up as a non-loopback address or host.
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor && !forwardedFor.split(",").every(address => LOOPBACK_ADDRESSES.has(address.trim().toLowerCase()))) return false;
  const forwardedHost = headers.get("x-forwarded-host");
  if (forwardedHost && !LOCAL_HOSTS.has(hostnameOf(forwardedHost))) return false;
  const expected = Buffer.from(expectedToken);
  const supplied = Buffer.from(suppliedToken);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}
