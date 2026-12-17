import { describe, expect, it } from "vitest";
import { isPublicImagePath, isPublicMediaUrlPath } from "@/lib/publicMedia";

describe("public media allowlist", () => {
  it("allows the sign-in artwork, logos and the public tour images", () => {
    expect(isPublicImagePath("signin/party-in-step.webp")).toBe(true);
    expect(isPublicImagePath("suwaneegamers-logo.png")).toBe(true);
    expect(isPublicImagePath("battle-scene.webp")).toBe(true);
    expect(isPublicMediaUrlPath("/media/images/signin/one-living-world.webp")).toBe(true);
  });

  it("keeps member photos and everything else private", () => {
    for (const rel of [
      "larry-mchale.webp",
      "emma-cooper-clean.webp",
      "ty-cooper-clean.webp",
      "cloudflare.PNG",
      "dungeon-masters/anything.webp",
      "pantheon/diverra.webp",
    ]) {
      expect(isPublicImagePath(rel)).toBe(false);
    }
    expect(isPublicMediaUrlPath("/media/session-audio/x.mp3")).toBe(false);
  });

  it("cannot be tricked with traversal, dotfiles or encoding", () => {
    expect(isPublicImagePath("signin/../larry-mchale.webp")).toBe(false);
    expect(isPublicImagePath("signin/%2e%2e/larry-mchale.webp")).toBe(false);
    expect(isPublicImagePath("signin/.drive-cache.json")).toBe(false);
    expect(isPublicImagePath("%E0%A4%A")).toBe(false);
  });

  it("matches case-insensitively only for files that are public anyway", () => {
    expect(isPublicImagePath("SIGNIN/party-in-step.webp")).toBe(true);
    expect(isPublicImagePath("Larry-McHale.webp")).toBe(false);
  });
});
