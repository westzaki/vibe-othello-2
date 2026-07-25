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

interface GameFlowContextValue {
  activeConfig: GameConfig | null;
  setupDraft: GameSetupDraft;
  setSetupDraft: (draft: GameSetupDraft) => void;
  startGame: (config: GameConfig) => void;
  leaveGame: () => void;
}

const GameFlowContext = createContext<GameFlowContextValue | null>(null);

export function GameFlowProvider({ children }: PropsWithChildren) {
  const [activeConfig, setActiveConfig] = useState<GameConfig | null>(null);
  const [setupDraft, setSetupDraft] = useState<GameSetupDraft>(
    DEFAULT_GAME_SETUP_DRAFT,
  );
  const startGame = useCallback((config: GameConfig) => {
    setActiveConfig(config);
  }, []);
  const leaveGame = useCallback(() => {
    setActiveConfig(null);
  }, []);
  const value = useMemo<GameFlowContextValue>(
    () => ({
      activeConfig,
      setupDraft,
      setSetupDraft,
      startGame,
      leaveGame,
    }),
    [activeConfig, leaveGame, setupDraft, startGame],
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
