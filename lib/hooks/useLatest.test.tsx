// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { useEffect, useLayoutEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { useLatest } from "./useLatest";

describe("useLatest", () => {
  it("keeps one identity and calls the latest function from effects", () => {
    const seen: { fn: unknown; value: string; layout: string }[] = [];
    function Probe({ trigger, value }: { trigger: number; value: string }) {
      const read = useLatest(() => value);
      const [layoutRead, setLayoutRead] = useState("");
      useLayoutEffect(() => setLayoutRead(read()), [trigger, read]);
      useEffect(() => {
        seen.push({ fn: read, value: read(), layout: layoutRead });
      }, [trigger, read, layoutRead]);
      return null;
    }
    const { rerender } = render(<Probe trigger={1} value="a" />);
    rerender(<Probe trigger={1} value="b" />); // not a trigger: the effects don't re-run
    rerender(<Probe trigger={2} value="c" />);
    expect(new Set(seen.map((s) => s.fn)).size).toBe(1);
    expect(seen.at(-1)).toMatchObject({ value: "c", layout: "c" });
    expect(seen.some((s) => s.value === "b")).toBe(false);
  });
});
