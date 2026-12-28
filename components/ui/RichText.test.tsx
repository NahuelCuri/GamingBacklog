// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RichText } from "./RichText";

afterEach(cleanup);

const isOpen = (el: HTMLElement) => el.getAttribute("aria-expanded") === "true";

describe("RichText", () => {
  it("is covered at first", () => {
    render(<RichText text="The >!butler!< did it" />);
    const s = screen.getByRole("button", { name: "Spoiler, show" });
    expect(isOpen(s)).toBe(false);
    expect(s.textContent).toBe("butler");
  });

  it("toggles on click, Enter and Space", () => {
    render(<RichText text=">!butler!<" />);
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
    render(<RichText text=">!a!< and >!b!<" />);
    const [a, b] = screen.getAllByRole("button");
    fireEvent.click(a);
    expect(isOpen(a)).toBe(true);
    expect(isOpen(b)).toBe(false);
  });

  it("renders no button when covered", () => {
    const { container } = render(<RichText text="x >!a!<" covered />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.textContent).toBe("x a");
    expect(container.querySelector("[tabindex]")).toBeNull();
  });

  it("keeps clicks and keys from a parent", () => {
    const onClick = vi.fn();
    const onKeyDown = vi.fn();
    render(
      <div onClick={onClick} onKeyDown={onKeyDown}>
        <RichText text=">!a!<" />
      </div>,
    );
    const s = screen.getByRole("button");
    fireEvent.click(s);
    fireEvent.keyDown(s, { key: "Enter" });
    fireEvent.keyDown(s, { key: " " });
    expect(onClick).not.toHaveBeenCalled();
    expect(onKeyDown).not.toHaveBeenCalled();
  });

  it("renders bold, lists and blank lines", () => {
    const { container } = render(<RichText text={"**Great** run\n\n- one\n* two\nend"} />);
    expect(container.querySelector("strong")?.textContent).toBe("Great");
    expect(container.querySelectorAll("ul")).toHaveLength(1);
    expect([...container.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["one", "two"]);
    const lines = [...container.querySelectorAll(":scope > div")];
    expect(lines.map((d) => d.textContent)).toEqual(["Great run", "", "end"]);
    expect(lines[1].querySelector("br")).toBeTruthy();
  });

  it("opens every piece of a spoiler with one click", () => {
    render(<RichText text={">!- a\n- b!< and >!c!<"} />);
    const [a, b, c] = screen.getAllByRole("button");
    fireEvent.click(b);
    expect(isOpen(a)).toBe(true);
    expect(isOpen(b)).toBe(true);
    expect(isOpen(c)).toBe(false);
    fireEvent.click(a);
    expect(isOpen(b)).toBe(false);
  });

  it("keeps bold inside a spoiler in one bar", () => {
    render(<RichText text=">!the **butler** did!<" />);
    const s = screen.getByRole("button");
    expect(s.textContent).toBe("the butler did");
    expect(s.querySelector("strong")?.textContent).toBe("butler");
  });

  it("closes the spoilers when the text changes", () => {
    const { rerender } = render(<RichText text=">!a!<" />);
    fireEvent.click(screen.getByRole("button"));
    rerender(<RichText text=">!b!<" />);
    expect(isOpen(screen.getByRole("button"))).toBe(false);
  });

  it("renders no button when covered over several lines", () => {
    const { container } = render(<RichText text={">!a\n- **b**\n\nc!<"} covered />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector("[tabindex]")).toBeNull();
    expect(container.textContent).toBe("abc");
  });
});
