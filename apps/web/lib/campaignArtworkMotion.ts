const artworkMotion = new Map([
  ["a-new-adventure", {
    still: "/media/images/campaigns/a-new-adventure.webp",
    video: "/media/images/campaigns/a-new-adventure-motion-v1.mp4",
  }],
  ["bloody-endeavor", {
    still: "/media/images/campaigns/bloody-endeavor-ii.webp",
    video: "/media/images/campaigns/bloody-endeavor-ii-motion-v1.mp4",
  }],
  ["heroes-of-emberstran", {
    still: "/media/images/campaigns/heroes-of-emberstran.webp",
    video: "/media/images/campaigns/heroes-of-emberstran-smoke-v3.mp4",
  }],
  ["might-of-dragons", {
    still: "/media/images/campaigns/might-of-dragons.webp",
    video: "/media/images/campaigns/might-of-dragons-motion-v1.mp4",
  }],
  ["souls-of-destiny", {
    still: "/media/images/campaigns/souls-of-destiny.webp",
    video: "/media/images/campaigns/souls-of-destiny-motion-v2.mp4",
  }],
]);

export function getCampaignArtworkVideo(campaignId: string, still: string | undefined): string | undefined {
  const motion = artworkMotion.get(campaignId);
  return motion && motion.still === still ? motion.video : undefined;
}
