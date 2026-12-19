// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VisibilityPicker } from "./VisibilityPicker";

afterEach(cleanup);

describe("VisibilityPicker", () => {
  it("checks nothing and shows the default line without a value", () => {
    render(<VisibilityPicker value={undefined} onChange={vi.fn()} />);
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["Only me", "Friends", "Public"]);
    expect(radios.every((r) => r.getAttribute("aria-checked") === "false")).toBe(true);
    expect(screen.getByText("Uses the library default.")).toBeTruthy();
    expect(screen.getByText("What friends and visitors see is set in Settings → Sharing.")).toBeTruthy();
  });

  it("calls onChange with the clicked visibility and checks the value", () => {
    const onChange = vi.fn();
    render(<VisibilityPicker value="public" onChange={onChange} />);
    expect(screen.getByRole("radio", { name: "Public" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText("Uses the library default.")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Friends" }));
    expect(onChange).toHaveBeenCalledWith("friends");
  });
});
