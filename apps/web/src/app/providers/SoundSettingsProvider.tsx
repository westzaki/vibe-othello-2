import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import type { PropsWithChildren } from "react";

export const SOUND_SETTING_STORAGE_KEY = "vibe-othello.sound-enabled";

interface SoundSettingsContextValue {
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
}

const SoundSettingsContext = createContext<SoundSettingsContextValue | null>(null);

export function SoundSettingsProvider({ children }: PropsWithChildren) {
  const [soundEnabled, setSoundEnabledState] = useState(readStoredSoundSetting);
  const setSoundEnabled = useCallback((enabled: boolean) => {
    setSoundEnabledState(enabled);
    storeSoundSetting(enabled);
  }, []);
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

function readStoredSoundSetting(): boolean {
  if (typeof window === "undefined") {
    return true;
  }

  try {
    return window.localStorage.getItem(SOUND_SETTING_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

function storeSoundSetting(enabled: boolean): void {
  try {
    window.localStorage.setItem(SOUND_SETTING_STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // Storage can be unavailable in privacy modes. Keep the in-memory setting working.
  }
}
