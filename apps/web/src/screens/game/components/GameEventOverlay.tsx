import type { KeyboardEvent } from "react";

import type { DiscColor, GameConfig } from "../../../domain/game";
import styles from "../GameScreen.module.css";
import { passNotice, resultTitleForConfig } from "../model/gamePresentation";
import type { GameSessionState } from "../model/gameSessionReducer";

interface ResultActions {
  onRestart: () => void;
  onExit: () => void;
}

interface GameEventOverlayProps {
  state: GameSessionState;
  config: GameConfig;
  resultActions?: ResultActions;
}

export function GameEventOverlay({
  state,
  config,
  resultActions,
}: GameEventOverlayProps) {
  const snapshot = state.snapshot;
  const passing = state.phase === "working" && state.operation === "pass";

  if (passing && snapshot !== null && resultActions === undefined) {
    const notice = passNotice(config, snapshot.sideToMove);
    return (
      <div className={styles.passOverlay} role="alert" aria-atomic="true">
        <div className={styles.passAnnouncement}>
          <span className={styles.passLabel}>PASS</span>
          <strong>{notice.message}</strong>
          <small>{notice.detail}</small>
        </div>
      </div>
    );
  }

  const result = snapshot?.result ?? null;
  if (state.phase !== "ready" || result === null || resultActions === undefined) {
    return null;
  }

  return (
    <div className={styles.resultBackdrop}>
      <section
        className={styles.resultDialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-result-title"
        aria-describedby="game-result-detail"
        onKeyDown={keepFocusInResult}
      >
        <div className={styles.confetti} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <span className={styles.gameOverLabel}>GAME OVER</span>
        <span className={styles.gameResultIcon} aria-hidden="true">
          {result.winner === "draw" ? "🤝" : "🏆"}
        </span>
        <h2 id="game-result-title">{resultTitleForConfig(result, config)}</h2>
        <p id="game-result-detail">対局終了・最終スコア</p>

        <div
          className={styles.resultScoreboard}
          aria-label={`最終スコア 黒 ${result.black}、白 ${result.white}`}
        >
          <ResultScore color="black" score={result.black} winner={result.winner} />
          <b aria-hidden="true">−</b>
          <ResultScore color="white" score={result.white} winner={result.winner} />
        </div>

        <button
          className={styles.primaryResultButton}
          type="button"
          autoFocus
          onClick={resultActions.onRestart}
        >
          ↻ もう一度あそぶ
        </button>
        <button
          className={styles.secondaryResultButton}
          type="button"
          onClick={resultActions.onExit}
        >
          対戦設定を変える
        </button>
      </section>
    </div>
  );
}

function keepFocusInResult(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab") {
    return;
  }

  const buttons = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
  );
  if (buttons.length === 0) {
    event.preventDefault();
    return;
  }

  const firstButton = buttons[0];
  const lastButton = buttons[buttons.length - 1];
  if (event.shiftKey && document.activeElement === firstButton) {
    event.preventDefault();
    lastButton.focus();
  } else if (!event.shiftKey && document.activeElement === lastButton) {
    event.preventDefault();
    firstButton.focus();
  }
}

interface ResultScoreProps {
  color: DiscColor;
  score: number;
  winner: DiscColor | "draw";
}

function ResultScore({ color, score, winner }: ResultScoreProps) {
  const won = winner === color;
  return (
    <div className={`${styles.resultScoreCard} ${won ? styles.resultScoreWinner : ""}`}>
      {won ? <span className={styles.winnerBadge}>WIN</span> : null}
      <span
        className={`${styles.resultScoreDisc} ${styles[resultScoreDiscClass(color)]}`}
        aria-hidden="true"
      />
      <small>{color === "black" ? "黒" : "白"}</small>
      <strong>{score}</strong>
    </div>
  );
}

function resultScoreDiscClass(color: DiscColor): string {
  return color === "black" ? "resultScoreDiscBlack" : "resultScoreDiscWhite";
}
