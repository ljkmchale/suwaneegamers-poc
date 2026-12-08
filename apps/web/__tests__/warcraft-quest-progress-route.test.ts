import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "../app/api/wow-forever/quest-progress/route";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  load: vi.fn(),
  blocked: vi.fn(),
}));

vi.mock("next/cache", () => ({ unstable_cache: (callback: unknown) => callback }));
vi.mock("@/lib/adminSession", () => ({ getAdminSession: async () => ({ isAdmin: false }) }));
vi.mock("@/lib/userSession", () => ({ getUserSession: mocks.session }));
vi.mock("@/lib/memberBlocks", () => ({ isMemberBlocked: mocks.blocked }));
vi.mock("@/lib/warcraftInvitations", () => ({ getWarcraftProfileId: (email: string) => email.split("@")[0] }));
vi.mock("@/lib/warcraftQuestProgress", () => ({ loadWarcraftQuestProgress: mocks.load }));
vi.mock("@/lib/wowForever", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/wowForever")>(),
  getWarcraftHub: () => ({ groups: [{
    id: "group-a",
    members: { larry: "Larry", another: "Another" },
    players: [{ name: "Larry", character: "Xikar Lionmaine" }],
  }] }),
}));

const request = () => new Request("http://localhost/api/wow-forever/quest-progress?group=group-a&player=Larry");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.blocked.mockReturnValue(false);
});

it("rejects anonymous visitors and people outside the party before contacting Blizzard", async () => {
  mocks.session.mockResolvedValueOnce({}).mockResolvedValueOnce({ email: "outsider@example.com" });
  expect((await GET(request())).status).toBe(401);
  expect((await GET(request())).status).toBe(404);
  expect(mocks.load).not.toHaveBeenCalled();
});

it("returns private progress for a character visible to the signed-in party member", async () => {
  mocks.session.mockResolvedValue({ email: "another@example.com" });
  mocks.load.mockResolvedValue({ completed: 1, areas: [], unassigned: [] });
  const response = await GET(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(mocks.load).toHaveBeenCalledWith("Xikar Lionmaine");
});

it("returns the dungeon snapshot for the selected character", async () => {
  mocks.session.mockResolvedValue({ email: "another@example.com" });
  const dungeon = { active: [1], completed: [2], earlierSteps: {} };
  mocks.load.mockResolvedValue({ completed: 1, areas: [], unassigned: [], dungeon });
  const response = await GET(new Request(request().url + "&view=dungeons"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(dungeon);
});
