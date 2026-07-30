import {
  createContext,
  useContext,
  useMemo,
} from "react";
import type { PropsWithChildren } from "react";

import { useStoredBooleanSetting } from "./useStoredBooleanSetting";

export const EVALUATION_BAR_SETTING_STORAGE_KEY =
  "vibe-othello.evaluation-bar-visible";

interface EvaluationBarSettingsContextValue {
  evaluationBarVisible: boolean;
  setEvaluationBarVisible: (visible: boolean) => void;
}

const EvaluationBarSettingsContext =
  createContext<EvaluationBarSettingsContextValue | null>(null);

export function EvaluationBarSettingsProvider({ children }: PropsWithChildren) {
  const [evaluationBarVisible, setEvaluationBarVisible] =
    useStoredBooleanSetting(
      EVALUATION_BAR_SETTING_STORAGE_KEY,
    );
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
