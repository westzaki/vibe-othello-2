import { HashRouter, Navigate, Route, Routes, useNavigate } from "react-router";

import type { GameConfig } from "../domain/game";
import { GameScreen } from "../screens/game/GameScreen";
import { OpeningScreen } from "../screens/opening/OpeningScreen";
import { AppLayout } from "./layouts/AppLayout";
import { GameFlowProvider, useGameFlow } from "./providers/GameFlowProvider";

function OpeningRoute() {
  const navigate = useNavigate();
  const { startGame } = useGameFlow();

  function handleStart(config: GameConfig) {
    startGame(config);
    void navigate("/game");
  }

  return <OpeningScreen onStart={handleStart} />;
}

function GameRoute() {
  const navigate = useNavigate();
  const { activeConfig, leaveGame } = useGameFlow();

  if (activeConfig === null) {
    return <Navigate to="/" replace />;
  }

  function handleExit() {
    leaveGame();
    void navigate("/");
  }

  return <GameScreen config={activeConfig} onExit={handleExit} />;
}

export default function App() {
  return (
    <HashRouter>
      <GameFlowProvider>
        <Routes>
          <Route element={<AppLayout />}>
            <Route index element={<OpeningRoute />} />
            <Route path="game" element={<GameRoute />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </GameFlowProvider>
    </HashRouter>
  );
}
