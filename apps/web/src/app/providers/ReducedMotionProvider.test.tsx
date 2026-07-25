import type { PropsWithChildren } from "react";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { stubReducedMotion } from "../../test/matchMedia";
import {
  REDUCED_MOTION_MEDIA_QUERY,
  ReducedMotionProvider,
  useReducedMotion,
} from "./ReducedMotionProvider";

describe("ReducedMotionProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shares the operating system motion preference", () => {
    stubReducedMotion(true);
    const wrapper = ({ children }: PropsWithChildren) => (
      <ReducedMotionProvider>{children}</ReducedMotionProvider>
    );

    const { result } = renderHook(() => useReducedMotion(), { wrapper });

    expect(result.current).toBe(true);
    expect(window.matchMedia).toHaveBeenCalledWith(REDUCED_MOTION_MEDIA_QUERY);
  });
});
