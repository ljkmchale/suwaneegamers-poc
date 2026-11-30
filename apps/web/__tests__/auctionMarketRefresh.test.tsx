// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { AuctionMarket, msUntilNextRefresh } from "@/app/(site)/wow-forever/economy/AuctionMarket";

const live = { source: "scan" as const, days: ["2026-11-29", "2026-11-30"], items: [] };
const sample = { ...live, source: "sample" as const };
const visibility = (state: "visible" | "hidden") => Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
const at = (hh: number, mm: number, ss = 0) => new Date(2026, 10, 30, hh, mm, ss);

describe("msUntilNextRefresh", () => {
  it("targets :32 past the hour, just after the :31 pull", () => {
    expect(msUntilNextRefresh(at(19, 15), 0)).toBe(17 * 60_000);
    expect(msUntilNextRefresh(at(19, 40), 0)).toBe(52 * 60_000);
  });
  it("adds a short spread so tabs do not all refresh together", () => {
    expect(msUntilNextRefresh(at(19, 15), 0.5)).toBe(17 * 60_000 + 22_000);
  });
  it("rolls to the next hour once :32 has passed", () => {
    expect(msUntilNextRefresh(at(19, 32, 30), 0)).toBe(59 * 60_000 + 30_000);
  });
});

describe("AuctionMarket auto-refresh", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(at(19, 15)); vi.spyOn(Math, "random").mockReturnValue(0); refresh.mockClear(); visibility("visible"); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("re-reads live market data just after each scheduled pull, hour after hour", () => {
    render(<AuctionMarket storageKey="k" market={live} />);
    act(() => { vi.advanceTimersByTime(16 * 60_000); });
    expect(refresh).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(60_000); }); // 19:32
    expect(refresh).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(60 * 60_000); }); // 20:32
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("does not refresh while the tab is hidden, and catches up when it returns", () => {
    render(<AuctionMarket storageKey="k" market={live} />);
    visibility("hidden");
    act(() => { vi.advanceTimersByTime(90 * 60_000); });
    expect(refresh).not.toHaveBeenCalled();
    visibility("visible");
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("leaves sample data alone", () => {
    render(<AuctionMarket storageKey="k" market={sample} />);
    act(() => { vi.advanceTimersByTime(3 * 60 * 60_000); });
    expect(refresh).not.toHaveBeenCalled();
  });
});
