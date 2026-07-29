import {
  createContext,
  useContext,
  useMemo,
} from "react";
import type { PropsWithChildren } from "react";

import { useStoredBooleanSetting } from "./useStoredBooleanSetting";

export const SOUND_SETTING_STORAGE_KEY = "vibe-othello.sound-enabled";

interface SoundSettingsContextValue {
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
}

const SoundSettingsContext = createContext<SoundSettingsContextValue | null>(null);

export function SoundSettingsProvider({ children }: PropsWithChildren) {
  const [soundEnabled, setSoundEnabled] = useStoredBooleanSetting(
    SOUND_SETTING_STORAGE_KEY,
  );
  const value = useMemo(
    () => ({ soundEnabled, setSoundEnabled }),
    [setSoundEnabled, soundEnabled],
  );

  return (
    <SoundSettingsContext value={value}>{children}</SoundSettingsContext>
  );
}

export function useSoundSettings(): SoundSettingsContextValue {
  const context = useContext(SoundSettingsContext);
  if (context === null) {
    throw new Error("useSoundSettings must be used inside SoundSettingsProvider.");
  }
  return context;
}
