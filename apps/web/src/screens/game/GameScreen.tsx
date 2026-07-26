import { useReducedMotion } from "../../app/providers/ReducedMotionProvider";
import { isHumanColor, type GameConfig } from "../../domain/game";
import { CoachPanel } from "./components/CoachPanel";
import { GameEventOverlay } from "./components/GameEventOverlay";
import { GameStatusBanner } from "./components/GameStatusBanner";
import { EvaluationBar } from "./components/EvaluationBar";
import { OthelloBoard } from "./components/OthelloBoard";
import { PlayerScoreboard } from "./components/PlayerScoreboard";
import styles from "./GameScreen.module.css";
import { useGameSession } from "./model/useGameSession";

interface GameScreenProps {
  config: GameConfig;
  soundEnabled: boolean;
  evaluationBarVisible: boolean;
  onExit: () => void;
}

export function GameScreen({
  config,
  soundEnabled,
  evaluationBarVisible,
  onExit,
}: GameScreenProps) {
  const reducedMotion = useReducedMotion();
  const {
    state,
    coachState,
    evaluationState,
    previousEvaluation,
    lastHumanMoveEvaluationComparison,
    play,
    restart,
    askCoach,
  } = useGameSession(config, {
    reducedMotion,
    evaluationEnabled: evaluationBarVisible,
  });
  const snapshot = state.snapshot;
  const evaluation =
    evaluationState.phase === "ready" &&
    evaluationState.evaluation.positionKey === snapshot?.positionKey
      ? evaluationState.evaluation
      : null;
  const evaluationComparison =
    config.mode === "cpu" && lastHumanMoveEvaluationComparison !== null
      ? lastHumanMoveEvaluationComparison
      : evaluation !== null && previousEvaluation !== null
        ? { previous: previousEvaluation, current: evaluation }
        : null;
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
          <button
            className={styles.iconButton}
            type="button"
            aria-label="対戦設定に戻る"
            title="対戦設定に戻る"
            onClick={onExit}
          >
            <span aria-hidden="true">←</span>
          </button>
          <div className={styles.brand}>
            <span className={`${styles.brandDisc} ${styles.brandDiscBlack}`} />
            <strong>Vibe Othello</strong>
            <span className={`${styles.brandDisc} ${styles.brandDiscWhite}`} />
          </div>
          <div className={styles.headerActions}>
            <span className={styles.modeBadge}>
              {config.mode === "cpu" ? `CPU・Lv${config.difficulty}` : "ふたり"}
            </span>
            <button
              className={styles.iconButton}
              type="button"
              aria-label="はじめから"
              title="はじめから"
              disabled={
                state.phase === "initializing" ||
                state.phase === "working" ||
                coachState.phase === "analyzing"
              }
              onClick={() => void restart()}
            >
              <span aria-hidden="true">↻</span>
            </button>
          </div>
        </header>

        <PlayerScoreboard
          config={config}
          snapshot={snapshot}
          turnReady={state.phase === "ready"}
        />
        {evaluationBarVisible ? (
          <EvaluationBar
            config={config}
            evaluation={evaluation}
            comparison={evaluationComparison}
            loading={evaluationState.phase === "loading"}
            failed={evaluationState.phase === "failed"}
          />
        ) : null}
        <GameStatusBanner state={state} />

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

        {config.mode === "cpu" && config.coachEnabled ? (
          <div className={styles.coachArea}>
            <CoachPanel
              coachState={coachState}
              canAskCoach={canAskCoach}
              onAskCoach={() => void askCoach()}
            />
          </div>
        ) : null}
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
