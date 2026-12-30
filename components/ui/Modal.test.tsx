// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Modal } from "./Modal";

afterEach(cleanup);

function Opener({ onParentClick }: { onParentClick: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div onClick={onParentClick} style={{ transform: "translateX(10px)" }}>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <Modal label="Test dialog" onClose={() => setOpen(false)}>
          <p>Body</p>
        </Modal>
      )}
    </div>
  );
}

function open() {
  const onParentClick = vi.fn();
  render(<Opener onParentClick={onParentClick} />);
  const opener = screen.getByRole("button", { name: "Open" });
  opener.focus();
  fireEvent.click(opener);
  onParentClick.mockClear();
  const dialog = screen.getByRole("dialog", { name: "Test dialog" });
  const overlay = dialog.parentElement;
  if (!overlay) throw new Error("no overlay");
  return { opener, dialog, overlay, onParentClick };
}

describe("Modal", () => {
  it("covers the window from inside a transformed element", () => {
    const { overlay } = open();
    expect(overlay.parentElement).toBe(document.body);
  });

  it("Escape closes it and focus returns to the opener", async () => {
    const { opener, dialog } = open();
    await waitFor(() => expect(document.activeElement).toBe(dialog));
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("a click on the panel stays in the dialog", () => {
    const { onParentClick } = open();
    fireEvent.click(screen.getByText("Body"));
    expect(screen.queryByRole("dialog")).not.toBeNull();
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it("a backdrop click closes it without reaching the parents", () => {
    const { overlay, onParentClick } = open();
    fireEvent.click(overlay);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onParentClick).not.toHaveBeenCalled();
  });
});
