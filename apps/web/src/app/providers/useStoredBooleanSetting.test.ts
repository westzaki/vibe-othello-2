import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  readStoredBooleanSetting,
  useStoredBooleanSetting,
} from "./useStoredBooleanSetting";

const STORAGE_KEY = "vibe-othello.test-setting";
const storedValues = new Map<string, string>();

Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: {
    clear: () => storedValues.clear(),
    getItem: (key: string) => storedValues.get(key) ?? null,
    key: (index: number) => Array.from(storedValues.keys())[index] ?? null,
    get length() {
      return storedValues.size;
    },
    removeItem: (key: string) => storedValues.delete(key),
    setItem: (key: string, value: string) => storedValues.set(key, value),
  } satisfies Storage,
});

describe("useStoredBooleanSetting", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("defaults to on and restores a stored off value", () => {
    expect(readStoredBooleanSetting(STORAGE_KEY)).toBe(true);

    window.localStorage.setItem(STORAGE_KEY, "off");

    expect(readStoredBooleanSetting(STORAGE_KEY)).toBe(false);
  });

  it("uses the on/off storage format", () => {
    const { result } = renderHook(() => useStoredBooleanSetting(STORAGE_KEY));

    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("off");

    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("on");
  });

  it("fails open when storage reads or writes throw", () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    const setItem = vi
      .spyOn(window.localStorage, "setItem")
      .mockImplementation(() => {
        throw new Error("storage unavailable");
      });

    const { result } = renderHook(() => useStoredBooleanSetting(STORAGE_KEY));
    expect(result.current[0]).toBe(true);

    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    expect(setItem).toHaveBeenCalledWith(STORAGE_KEY, "off");
  });

  it("defaults to on without a browser window", () => {
    vi.stubGlobal("window", undefined);

    expect(readStoredBooleanSetting(STORAGE_KEY)).toBe(true);
  });
});
