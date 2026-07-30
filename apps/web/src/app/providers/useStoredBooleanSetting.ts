import { useCallback, useState } from "react";

export function useStoredBooleanSetting(
  storageKey: string,
): readonly [boolean, (value: boolean) => void] {
  const [value, setValueState] = useState(() =>
    readStoredBooleanSetting(storageKey),
  );
  const setValue = useCallback(
    (nextValue: boolean) => {
      setValueState(nextValue);
      storeBooleanSetting(storageKey, nextValue);
    },
    [storageKey],
  );

  return [value, setValue];
}

export function readStoredBooleanSetting(storageKey: string): boolean {
  if (typeof window === "undefined") {
    return true;
  }

  try {
    return window.localStorage.getItem(storageKey) !== "off";
  } catch {
    return true;
  }
}

function storeBooleanSetting(storageKey: string, value: boolean): void {
  try {
    window.localStorage.setItem(storageKey, value ? "on" : "off");
  } catch {
    // Storage can be unavailable in privacy modes. Keep the in-memory setting working.
  }
}
