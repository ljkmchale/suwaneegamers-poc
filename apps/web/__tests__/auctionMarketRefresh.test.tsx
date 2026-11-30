// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { AuctionMarket } from "@/app/(site)/wow-forever/economy/AuctionMarket";

const live = { source: "scan" as const, days: ["2026-11-29", "2026-11-30"], items: [] };
const sample = { ...live, source: "sample" as const };
const visibility = (state: "visible" | "hidden") => Object.defineProperty(document, "visibilityState", { configurable: true, value: state });

describe("AuctionMarket auto-refresh", () => {
  beforeEach(() => { vi.useFakeTimers(); refresh.mockClear(); visibility("visible"); });
  afterEach(() => { vi.useRealTimers(); });

  it("re-reads live market data every ten minutes while the tab is visible", () => {
    render(<AuctionMarket storageKey="k" market={live} />);
    act(() => { vi.advanceTimersByTime(9 * 60_000); });
    expect(refresh).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("does not refresh while the tab is hidden, and catches up when it returns", () => {
    render(<AuctionMarket storageKey="k" market={live} />);
    visibility("hidden");
    act(() => { vi.advanceTimersByTime(30 * 60_000); });
    expect(refresh).not.toHaveBeenCalled();
    visibility("visible");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("leaves sample data alone", () => {
    render(<AuctionMarket storageKey="k" market={sample} />);
    act(() => { vi.advanceTimersByTime(60 * 60_000); });
    expect(refresh).not.toHaveBeenCalled();
  });
});
