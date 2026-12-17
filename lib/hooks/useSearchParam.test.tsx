// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { useSearchParam } from "./useSearchParam";

afterEach(() => history.replaceState(null, "", "/"));

function Show({ name }: { name: string }) {
  const v = useSearchParam(name);
  return <i>{v === undefined ? "unknown" : v === null ? "missing" : v}</i>;
}

describe("useSearchParam", () => {
  it("reads the parameter, or null when the URL has none", () => {
    history.replaceState(null, "", "/?c=books");
    expect(renderHook(() => useSearchParam("c")).result.current).toBe("books");
    expect(renderHook(() => useSearchParam("other")).result.current).toBeNull();
  });

  it("is unknown (not missing) on the server", () => {
    history.replaceState(null, "", "/?c=books");
    expect(renderToString(<Show name="c" />)).toContain("unknown");
  });

  it("follows back and forward", () => {
    history.replaceState(null, "", "/?c=books");
    const { result } = renderHook(() => useSearchParam("c"));
    act(() => {
      history.pushState(null, "", "/?c=movies");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current).toBe("movies");
  });
});
