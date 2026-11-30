import { describe, expect, it } from "vitest";
import { devVerifyAllowed } from "@/lib/devVerify";

const TOKEN = "a".repeat(40);
const base = {
  nodeEnv: "development" as string | undefined,
  expectedToken: TOKEN as string | undefined,
  suppliedToken: TOKEN as string | null,
  host: "localhost:3000" as string | null,
  headers: new Headers(),
};

describe("devVerifyAllowed", () => {
  it("allows a local development request with the right token", () => {
    expect(devVerifyAllowed(base)).toBe(true);
    expect(devVerifyAllowed({ ...base, host: "127.0.0.1:3000" })).toBe(true);
  });

  it("is never allowed outside development", () => {
    for (const nodeEnv of ["production", "test", undefined]) expect(devVerifyAllowed({ ...base, nodeEnv })).toBe(false);
  });

  it("needs a long configured token that matches exactly", () => {
    expect(devVerifyAllowed({ ...base, expectedToken: undefined })).toBe(false);
    expect(devVerifyAllowed({ ...base, expectedToken: "short", suppliedToken: "short" })).toBe(false);
    expect(devVerifyAllowed({ ...base, suppliedToken: null })).toBe(false);
    expect(devVerifyAllowed({ ...base, suppliedToken: "b".repeat(40) })).toBe(false);
    expect(devVerifyAllowed({ ...base, suppliedToken: TOKEN + "x" })).toBe(false);
  });

  it("rejects non-local hosts and anything that came through a proxy or tunnel", () => {
    expect(devVerifyAllowed({ ...base, host: "www.suwaneegamers.net" })).toBe(false);
    expect(devVerifyAllowed({ ...base, host: "192.168.4.25:3000" })).toBe(false);
    expect(devVerifyAllowed({ ...base, host: null })).toBe(false);
    for (const name of ["cf-connecting-ip", "cf-ray", "x-real-ip", "forwarded"]) {
      expect(devVerifyAllowed({ ...base, headers: new Headers({ [name]: "1" }) })).toBe(false);
    }
    expect(devVerifyAllowed({ ...base, headers: new Headers({ "x-forwarded-for": "203.0.113.9" }) })).toBe(false);
    expect(devVerifyAllowed({ ...base, headers: new Headers({ "x-forwarded-for": "203.0.113.9, 127.0.0.1" }) })).toBe(false);
    expect(devVerifyAllowed({ ...base, headers: new Headers({ "x-forwarded-for": "192.168.4.30" }) })).toBe(false);
    expect(devVerifyAllowed({ ...base, headers: new Headers({ "x-forwarded-host": "www.suwaneegamers.net" }) })).toBe(false);
  });

  it("accepts the loopback forwarding headers Next adds itself", () => {
    const headers = new Headers({ "x-forwarded-for": "::1", "x-forwarded-host": "localhost:3000", "x-forwarded-port": "3000", "x-forwarded-proto": "http" });
    expect(devVerifyAllowed({ ...base, headers })).toBe(true);
    expect(devVerifyAllowed({ ...base, headers: new Headers({ "x-forwarded-for": "::ffff:127.0.0.1" }) })).toBe(true);
  });
});
