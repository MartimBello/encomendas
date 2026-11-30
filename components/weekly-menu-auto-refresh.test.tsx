import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeeklyMenuAutoRefresh } from "@/components/weekly-menu-auto-refresh";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

describe("WeeklyMenuAutoRefresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockReset();
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("refreshes an open weekly menu every five minutes", () => {
    render(<WeeklyMenuAutoRefresh />);

    act(() => vi.advanceTimersByTime(5 * 60 * 1000));

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes when the app returns after being in the background", () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    render(<WeeklyMenuAutoRefresh />);

    act(() => vi.advanceTimersByTime(5 * 60 * 1000));
    expect(refresh).not.toHaveBeenCalled();

    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    fireEvent(document, new Event("visibilitychange"));

    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
