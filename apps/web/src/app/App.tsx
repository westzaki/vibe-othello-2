import { HashRouter, Navigate, Route, Routes, useNavigate } from "react-router";

import { primeGameAudio } from "../audio/gameAudio";
import type { GameConfig } from "../domain/game";
import { GameScreen } from "../screens/game/GameScreen";
import { OpeningScreen } from "../screens/opening/OpeningScreen";
import { SettingsScreen } from "../screens/settings/SettingsScreen";
import { AppLayout } from "./layouts/AppLayout";
import { GameFlowProvider, useGameFlow } from "./providers/GameFlowProvider";
import { ReducedMotionProvider } from "./providers/ReducedMotionProvider";
import {
  SoundSettingsProvider,
  useSoundSettings,
} from "./providers/SoundSettingsProvider";

function OpeningRoute() {
  const navigate = useNavigate();
  const { setupDraft, setSetupDraft, startGame } = useGameFlow();
  const { soundEnabled } = useSoundSettings();

  function handleStart(config: GameConfig) {
    if (soundEnabled) {
      primeGameAudio();
    }
    startGame(config);
    void navigate("/game");
  }

  return (
    <OpeningScreen
      setupDraft={setupDraft}
      onSetupDraftChange={setSetupDraft}
      onStart={handleStart}
      onOpenSettings={() => void navigate("/settings")}
    />
  );
}

function SettingsRoute() {
  const navigate = useNavigate();
  const { soundEnabled, setSoundEnabled } = useSoundSettings();

  function handleSoundEnabledChange(enabled: boolean) {
    if (enabled) {
      primeGameAudio();
    }
    setSoundEnabled(enabled);
  }

  return (
    <SettingsScreen
      soundEnabled={soundEnabled}
      onSoundEnabledChange={handleSoundEnabledChange}
      onBack={() => void navigate("/")}
    />
  );
}

function GameRoute() {
  const navigate = useNavigate();
  const { activeConfig, leaveGame } = useGameFlow();
  const { soundEnabled } = useSoundSettings();

  if (activeConfig === null) {
    return <Navigate to="/" replace />;
  }

  function handleExit() {
    leaveGame();
    void navigate("/");
  }

  return (
    <GameScreen
      config={activeConfig}
      soundEnabled={soundEnabled}
      onExit={handleExit}
    />
  );
}

export default function App() {
  return (
    <HashRouter>
      <ReducedMotionProvider>
        <SoundSettingsProvider>
          <GameFlowProvider>
            <Routes>
              <Route element={<AppLayout />}>
                <Route index element={<OpeningRoute />} />
                <Route path="settings" element={<SettingsRoute />} />
                <Route path="game" element={<GameRoute />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </GameFlowProvider>
        </SoundSettingsProvider>
      </ReducedMotionProvider>
    </HashRouter>
  );
}
