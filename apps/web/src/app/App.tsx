import { useEffect } from "react";
import {
  HashRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router";

import { primeGameAudio } from "../audio/gameAudio";
import type { GameConfig } from "../domain/game";
import { GameScreen } from "../screens/game/GameScreen";
import { OpeningScreen } from "../screens/opening/OpeningScreen";
import { ReviewScreen } from "../screens/review/ReviewScreen";
import { SettingsScreen } from "../screens/settings/SettingsScreen";
import { AppLayout } from "./layouts/AppLayout";
import {
  EvaluationBarSettingsProvider,
  useEvaluationBarSettings,
} from "./providers/EvaluationBarSettingsProvider";
import { GameFlowProvider, useGameFlow } from "./providers/GameFlowProvider";
import { ReducedMotionProvider } from "./providers/ReducedMotionProvider";
import {
  SoundSettingsProvider,
  useSoundSettings,
} from "./providers/SoundSettingsProvider";
import {
  UndoSettingsProvider,
  useUndoSettings,
} from "./providers/UndoSettingsProvider";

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
  const { evaluationBarVisible, setEvaluationBarVisible } =
    useEvaluationBarSettings();
  const { undoEnabled, setUndoEnabled } = useUndoSettings();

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
      evaluationBarVisible={evaluationBarVisible}
      onEvaluationBarVisibleChange={setEvaluationBarVisible}
      undoEnabled={undoEnabled}
      onUndoEnabledChange={setUndoEnabled}
      onBack={() => void navigate("/")}
    />
  );
}

function GameRoute() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    activeConfig,
    completedRecord,
    leaveGame,
    openReview,
    startGame,
  } = useGameFlow();
  const { soundEnabled } = useSoundSettings();
  const { evaluationBarVisible } = useEvaluationBarSettings();
  const { undoEnabled } = useUndoSettings();

  const replayRequested =
    (
      location.state as {
        replayRequested?: unknown;
      } | null
    )?.replayRequested === true;

  useEffect(() => {
    if (replayRequested && completedRecord !== null) {
      startGame(completedRecord.config);
    }
  }, [completedRecord, replayRequested, startGame]);

  if (completedRecord !== null && !replayRequested) {
    return <Navigate to="/review" replace />;
  }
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
      evaluationBarVisible={evaluationBarVisible}
      undoEnabled={undoEnabled}
      onExit={handleExit}
      onReview={(record) => {
        openReview(record);
        void navigate("/review", { replace: true });
      }}
    />
  );
}

function ReviewRoute() {
  const navigate = useNavigate();
  const { completedRecord, leaveGame } = useGameFlow();

  if (completedRecord === null) {
    return <Navigate to="/" replace />;
  }

  return (
    <ReviewScreen
      record={completedRecord}
      onPlayAgain={() => {
        void navigate("/game", {
          replace: true,
          state: { replayRequested: true },
        });
      }}
      onBackToSettings={() => {
        leaveGame();
        void navigate("/");
      }}
    />
  );
}

export default function App() {
  return (
    <HashRouter>
      <ReducedMotionProvider>
        <EvaluationBarSettingsProvider>
          <SoundSettingsProvider>
            <UndoSettingsProvider>
              <GameFlowProvider>
                <Routes>
                  <Route element={<AppLayout />}>
                    <Route index element={<OpeningRoute />} />
                    <Route path="settings" element={<SettingsRoute />} />
                    <Route path="game" element={<GameRoute />} />
                    <Route path="review" element={<ReviewRoute />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Routes>
              </GameFlowProvider>
            </UndoSettingsProvider>
          </SoundSettingsProvider>
        </EvaluationBarSettingsProvider>
      </ReducedMotionProvider>
    </HashRouter>
  );
}
