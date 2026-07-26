import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import type { PropsWithChildren } from "react";

export const UNDO_SETTING_STORAGE_KEY = "vibe-othello.undo-enabled";

interface UndoSettingsContextValue {
  undoEnabled: boolean;
  setUndoEnabled: (enabled: boolean) => void;
}

const UndoSettingsContext = createContext<UndoSettingsContextValue | null>(null);

export function UndoSettingsProvider({ children }: PropsWithChildren) {
  const [undoEnabled, setUndoEnabledState] = useState(readStoredUndoSetting);
  const setUndoEnabled = useCallback((enabled: boolean) => {
    setUndoEnabledState(enabled);
    storeUndoSetting(enabled);
  }, []);
  const value = useMemo(
    () => ({ undoEnabled, setUndoEnabled }),
    [setUndoEnabled, undoEnabled],
  );

  return <UndoSettingsContext value={value}>{children}</UndoSettingsContext>;
}

export function useUndoSettings(): UndoSettingsContextValue {
  const context = useContext(UndoSettingsContext);
  if (context === null) {
    throw new Error("useUndoSettings must be used inside UndoSettingsProvider.");
  }
  return context;
}

function readStoredUndoSetting(): boolean {
  if (typeof window === "undefined") {
    return true;
  }

  try {
    return window.localStorage.getItem(UNDO_SETTING_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

function storeUndoSetting(enabled: boolean): void {
  try {
    window.localStorage.setItem(UNDO_SETTING_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // Storage can be unavailable in privacy modes. Keep the in-memory setting working.
  }
}
