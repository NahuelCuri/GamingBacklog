// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpoilerText } from "./SpoilerText";

afterEach(cleanup);

const isOpen = (el: HTMLElement) => el.getAttribute("aria-expanded") === "true";

describe("SpoilerText", () => {
  it("is covered at first", () => {
    render(<SpoilerText text="The >!butler!< did it" />);
    const s = screen.getByRole("button", { name: "Spoiler, show" });
    expect(isOpen(s)).toBe(false);
    expect(s.textContent).toBe("butler");
  });

  it("toggles on click, Enter and Space", () => {
    render(<SpoilerText text=">!butler!<" />);
    const s = screen.getByRole("button");
    fireEvent.click(s);
    expect(isOpen(s)).toBe(true);
    expect(s.getAttribute("aria-label")).toBeNull();
    fireEvent.keyDown(s, { key: "Enter" });
    expect(isOpen(s)).toBe(false);
    // false: the default (scrolling) was prevented.
    expect(fireEvent.keyDown(s, { key: " " })).toBe(false);
    expect(isOpen(s)).toBe(true);
  });

  it("opens each spoiler on its own", () => {
    render(<SpoilerText text=">!a!< and >!b!<" />);
    const [a, b] = screen.getAllByRole("button");
    fireEvent.click(a);
    expect(isOpen(a)).toBe(true);
    expect(isOpen(b)).toBe(false);
  });

  it("renders no button when covered", () => {
    const { container } = render(<SpoilerText text="x >!a!<" covered />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.textContent).toBe("x a");
    expect(container.querySelector("[tabindex]")).toBeNull();
  });

  it("keeps clicks and keys from a parent", () => {
    const onClick = vi.fn();
    const onKeyDown = vi.fn();
    render(
      <div onClick={onClick} onKeyDown={onKeyDown}>
        <SpoilerText text=">!a!<" />
      </div>,
    );
    const s = screen.getByRole("button");
    fireEvent.click(s);
    fireEvent.keyDown(s, { key: "Enter" });
    fireEvent.keyDown(s, { key: " " });
    expect(onClick).not.toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();
  });
});
