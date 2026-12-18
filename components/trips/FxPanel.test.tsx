// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fx from "@/lib/trips/fx";
import { FxPanel } from "./FxPanel";

vi.mock("@/lib/trips/fx", async (orig) => ({ ...(await orig<typeof import("@/lib/trips/fx")>()), fetchFx: vi.fn() }));
const fetchFx = vi.mocked(fx.fetchFx);

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  localStorage.clear();
  fetchFx.mockReset();
});
afterEach(cleanup);

describe("FxPanel", () => {
  it("loads the saved pair and shows the rate", async () => {
    fx.saveFxPref("GBP", "JPY");
    fetchFx.mockResolvedValue({ rate: 190, updated: "1 Jan 2026" });
    render(<FxPanel onClose={() => {}} />);
    expect(screen.getByText("Fetching…")).toBeTruthy();
    expect(await screen.findByText(/1 GBP = 190\.0000 JPY/)).toBeTruthy();
    expect(fetchFx).toHaveBeenCalledWith("GBP", "JPY");
    expect(screen.queryByText("Fetching…")).toBeNull();
    expect(screen.getByLabelText("Amount to convert")).toBeTruthy();
  });

  it("says so when the rate is unavailable", async () => {
    fetchFx.mockRejectedValue(new Error("http"));
    render(<FxPanel onClose={() => {}} />);
    expect(await screen.findByText(/Rate unavailable/)).toBeTruthy();
    expect(screen.queryByText("Fetching…")).toBeNull();
  });

  it("shows loading, then the new rate, after switching the pair", async () => {
    const next = deferred<{ rate: number; updated: string }>();
    fetchFx.mockResolvedValueOnce({ rate: 2, updated: "" }).mockReturnValueOnce(next.promise);
    render(<FxPanel onClose={() => {}} />);
    expect(await screen.findByText(/1 EUR = 2\.0000 USD/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Swap currencies"));
    expect(screen.getByText("Fetching…")).toBeTruthy();
    expect(screen.queryByText(/1 EUR = 2/)).toBeNull();
    await act(async () => next.resolve({ rate: 0.5, updated: "" }));
    expect(screen.getByText(/1 USD = 0\.500000 EUR/)).toBeTruthy();
    expect(screen.queryByText("Fetching…")).toBeNull();
  });

  it("ignores a late reply for the old pair", async () => {
    const old = deferred<{ rate: number; updated: string }>();
    const fresh = deferred<{ rate: number; updated: string }>();
    fetchFx.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    render(<FxPanel onClose={() => {}} />);
    fireEvent.click(screen.getByLabelText("Swap currencies"));
    await act(async () => fresh.resolve({ rate: 0.5, updated: "" }));
    await act(async () => old.resolve({ rate: 2, updated: "" }));
    expect(screen.getByText(/1 USD = 0\.500000 EUR/)).toBeTruthy();
    expect(screen.queryByText(/1 EUR = 2/)).toBeNull();
  });
});
