import { createContext, useContext, useState } from "react";
import type { PropsWithChildren } from "react";

import type { GameConfig } from "../../domain/game";

interface GameFlowContextValue {
  activeConfig: GameConfig | null;
  startGame: (config: GameConfig) => void;
  leaveGame: () => void;
}

const GameFlowContext = createContext<GameFlowContextValue | null>(null);

export function GameFlowProvider({ children }: PropsWithChildren) {
  const [activeConfig, setActiveConfig] = useState<GameConfig | null>(null);

  const value: GameFlowContextValue = {
    activeConfig,
    startGame: (config) => setActiveConfig(config),
    leaveGame: () => setActiveConfig(null),
  };

  return <GameFlowContext value={value}>{children}</GameFlowContext>;
}

export function useGameFlow(): GameFlowContextValue {
  const context = useContext(GameFlowContext);
  if (context === null) {
    throw new Error("useGameFlow must be used inside GameFlowProvider.");
  }
  return context;
}
