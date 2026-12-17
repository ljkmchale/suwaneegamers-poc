import { beforeEach, describe, expect, it } from "vitest";
import { allowRequest, resetRateLimits } from "@/lib/rateLimit";

describe("allowRequest", () => {
  beforeEach(resetRateLimits);

  it("allows up to the limit then refuses within the window", () => {
    for (let i = 0; i < 3; i++) expect(allowRequest("a", 3, 1000, 0)).toBe(true);
    expect(allowRequest("a", 3, 1000, 10)).toBe(false);
  });

  it("tracks clients independently", () => {
    for (let i = 0; i < 3; i++) allowRequest("a", 3, 1000, 0);
    expect(allowRequest("a", 3, 1000, 10)).toBe(false);
    expect(allowRequest("b", 3, 1000, 10)).toBe(true);
  });

  it("starts a fresh window once the old one expires", () => {
    for (let i = 0; i < 4; i++) allowRequest("a", 3, 1000, 0);
    expect(allowRequest("a", 3, 1000, 1000)).toBe(true);
  });
});
