import {
  createContext,
  useContext,
  useMemo,
} from "react";
import type { PropsWithChildren } from "react";

import { useStoredBooleanSetting } from "./useStoredBooleanSetting";

export const UNDO_SETTING_STORAGE_KEY = "vibe-othello.undo-enabled";

interface UndoSettingsContextValue {
  undoEnabled: boolean;
  setUndoEnabled: (enabled: boolean) => void;
}

const UndoSettingsContext = createContext<UndoSettingsContextValue | null>(null);

export function UndoSettingsProvider({ children }: PropsWithChildren) {
  const [undoEnabled, setUndoEnabled] = useStoredBooleanSetting(
    UNDO_SETTING_STORAGE_KEY,
  );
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
