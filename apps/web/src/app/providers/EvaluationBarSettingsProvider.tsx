import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import type { PropsWithChildren } from "react";

export const EVALUATION_BAR_SETTING_STORAGE_KEY =
  "vibe-othello.evaluation-bar-visible";

interface EvaluationBarSettingsContextValue {
  evaluationBarVisible: boolean;
  setEvaluationBarVisible: (visible: boolean) => void;
}

const EvaluationBarSettingsContext =
  createContext<EvaluationBarSettingsContextValue | null>(null);

export function EvaluationBarSettingsProvider({ children }: PropsWithChildren) {
  const [evaluationBarVisible, setEvaluationBarVisibleState] = useState(
    readStoredEvaluationBarSetting,
  );
  const setEvaluationBarVisible = useCallback((visible: boolean) => {
    setEvaluationBarVisibleState(visible);
    storeEvaluationBarSetting(visible);
  }, []);
  const value = useMemo(
    () => ({ evaluationBarVisible, setEvaluationBarVisible }),
    [evaluationBarVisible, setEvaluationBarVisible],
  );

  return (
    <EvaluationBarSettingsContext value={value}>
      {children}
    </EvaluationBarSettingsContext>
  );
}

export function useEvaluationBarSettings(): EvaluationBarSettingsContextValue {
  const context = useContext(EvaluationBarSettingsContext);
  if (context === null) {
    throw new Error(
      "useEvaluationBarSettings must be used inside EvaluationBarSettingsProvider.",
    );
  }
  return context;
}

function readStoredEvaluationBarSetting(): boolean {
  if (typeof window === "undefined") {
    return true;
  }

  try {
    return (
      window.localStorage.getItem(EVALUATION_BAR_SETTING_STORAGE_KEY) !== "off"
    );
  } catch {
    return true;
  }
}

function storeEvaluationBarSetting(visible: boolean): void {
  try {
    window.localStorage.setItem(
      EVALUATION_BAR_SETTING_STORAGE_KEY,
      visible ? "on" : "off",
    );
  } catch {
    // Storage can be unavailable in privacy modes. Keep the in-memory setting working.
  }
}
