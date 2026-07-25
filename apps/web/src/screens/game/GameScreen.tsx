import { useReducedMotion } from "../../app/providers/ReducedMotionProvider";
import { isHumanColor, type GameConfig } from "../../domain/game";
import { GameEventOverlay } from "./components/GameEventOverlay";
import { GameSidePanel } from "./components/GameSidePanel";
import { GameStatusBanner } from "./components/GameStatusBanner";
import { OthelloBoard } from "./components/OthelloBoard";
import { PlayerScoreboard } from "./components/PlayerScoreboard";
import styles from "./GameScreen.module.css";
import { boardHint, modeLabel } from "./model/gamePresentation";
import { useGameSession } from "./model/useGameSession";

interface GameScreenProps {
  config: GameConfig;
  soundEnabled: boolean;
  onExit: () => void;
}

export function GameScreen({ config, soundEnabled, onExit }: GameScreenProps) {
  const reducedMotion = useReducedMotion();
  const { state, coachState, play, restart, askCoach } = useGameSession(config, {
    reducedMotion,
  });
  const snapshot = state.snapshot;
  const resultVisible = state.phase === "ready" && snapshot?.result !== null;
  const humanTurn =
    snapshot !== null &&
    !snapshot.isTerminal &&
    snapshot.hasLegalMove &&
    isHumanColor(config, snapshot.sideToMove);
  const canAskCoach =
    config.mode === "cpu" && config.coachEnabled && state.phase === "ready" && humanTurn;
  const interactive =
    state.phase === "ready" && humanTurn && coachState.phase !== "analyzing";
  const coachCandidates =
    coachState.phase === "ready" ? coachState.analysis.candidates : [];

  return (
    <main className={styles.page}>
      <div
        inert={resultVisible ? true : undefined}
        aria-hidden={resultVisible ? true : undefined}
      >
        <header className={styles.header}>
          <button className={styles.backButton} type="button" onClick={onExit}>
            <span aria-hidden="true">←</span>
            オープニングにもどる
          </button>
          <div className={styles.brand}>
            <span className={`${styles.brandDisc} ${styles.brandDiscBlack}`} />
            <strong>Vibe Othello</strong>
            <span className={`${styles.brandDisc} ${styles.brandDiscWhite}`} />
          </div>
          <span className={styles.modeBadge}>{modeLabel(config)}</span>
        </header>

        <PlayerScoreboard config={config} snapshot={snapshot} />
        <GameStatusBanner state={state} config={config} />

        <div className={styles.gameLayout}>
          <div className={styles.boardColumn}>
            <div className={styles.boardStage}>
              <OthelloBoard
                snapshot={snapshot}
                interactive={interactive}
                soundEnabled={soundEnabled}
                reducedMotion={reducedMotion}
                coachCandidates={coachCandidates}
                onPlay={(squareIndex) => void play(squareIndex)}
              />
              <GameEventOverlay state={state} config={config} />
            </div>
            <p className={styles.boardHint}>
              {interactive
                ? "黄色いマークをタップして石を置こう"
                : boardHint(state, config)}
            </p>
          </div>

          <GameSidePanel
            config={config}
            state={state}
            coachState={coachState}
            canAskCoach={canAskCoach}
            onAskCoach={() => void askCoach()}
            onRestart={() => void restart()}
          />
        </div>
      </div>

      {resultVisible ? (
        <GameEventOverlay
          state={state}
          config={config}
          resultActions={{
            onRestart: () => void restart(),
            onExit,
          }}
        />
      ) : null}
    </main>
  );
}
