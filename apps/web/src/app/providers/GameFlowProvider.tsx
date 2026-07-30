import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import type { PropsWithChildren } from "react";

import {
  DEFAULT_GAME_SETUP_DRAFT,
  type GameConfig,
  type GameSetupDraft,
} from "../../domain/game";
import type { GameRecordV1 } from "../../workers/protocol";

interface GameFlowContextValue {
  activeConfig: GameConfig | null;
  completedRecord: GameRecordV1 | null;
  setupDraft: GameSetupDraft;
  setSetupDraft: (draft: GameSetupDraft) => void;
  startGame: (config: GameConfig) => void;
  openReview: (record: GameRecordV1) => void;
  clearReview: () => void;
  leaveGame: () => void;
}

const GameFlowContext = createContext<GameFlowContextValue | null>(null);

export function GameFlowProvider({ children }: PropsWithChildren) {
  const [activeConfig, setActiveConfig] = useState<GameConfig | null>(null);
  const [completedRecord, setCompletedRecord] =
    useState<GameRecordV1 | null>(null);
  const [setupDraft, setSetupDraft] = useState<GameSetupDraft>(
    DEFAULT_GAME_SETUP_DRAFT,
  );
  const startGame = useCallback((config: GameConfig) => {
    setActiveConfig(config);
    setCompletedRecord(null);
  }, []);
  const openReview = useCallback((record: GameRecordV1) => {
    setActiveConfig(record.config);
    setCompletedRecord(record);
  }, []);
  const clearReview = useCallback(() => {
    setCompletedRecord(null);
  }, []);
  const leaveGame = useCallback(() => {
    setActiveConfig(null);
    setCompletedRecord(null);
  }, []);
  const value = useMemo<GameFlowContextValue>(
    () => ({
      activeConfig,
      completedRecord,
      setupDraft,
      setSetupDraft,
      startGame,
      openReview,
      clearReview,
      leaveGame,
    }),
    [
      activeConfig,
      clearReview,
      completedRecord,
      leaveGame,
      openReview,
      setupDraft,
      startGame,
    ],
  );

  return <GameFlowContext value={value}>{children}</GameFlowContext>;
}

export function useGameFlow(): GameFlowContextValue {
  const context = useContext(GameFlowContext);
  if (context === null) {
    throw new Error("useGameFlow must be used inside GameFlowProvider.");
  }
  return context;
}
