import type { KeyboardEvent } from "react";

import type { DiscColor, GameConfig } from "../../../domain/game";
import styles from "../GameScreen.module.css";
import { passNotice, resultTitleForConfig } from "../model/gamePresentation";
import type { GameSessionState } from "../model/gameSessionReducer";

interface ResultActions {
  reviewAvailable?: boolean;
  onReview?: () => void;
  onRestart: () => void;
  onUndo?: () => void;
  onExit: () => void;
}

interface GameEventOverlayProps {
  state: GameSessionState;
  config: GameConfig;
  resultActions?: ResultActions;
  onConfirmPass?: () => void;
}

export function GameEventOverlay({
  state,
  config,
  resultActions,
  onConfirmPass,
}: GameEventOverlayProps) {
  const snapshot = state.snapshot;
  const passing = state.phase === "working" && state.operation === "pass";

  if (passing && snapshot !== null && resultActions === undefined) {
    const notice = passNotice(config, snapshot.sideToMove);
    return (
      <div className={styles.passOverlay}>
        <section
          className={styles.passAnnouncement}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pass-dialog-title"
          onKeyDown={keepFocusInDialog}
        >
          <span className={styles.passLabel}>PASS</span>
          <strong id="pass-dialog-title">{notice}</strong>
          <button
            className={styles.passConfirmButton}
            type="button"
            autoFocus
            onClick={onConfirmPass}
          >
            OK
          </button>
        </section>
      </div>
    );
  }

  const result = snapshot?.result ?? null;
  if (state.phase !== "ready" || result === null || resultActions === undefined) {
    return null;
  }
  const reviewReady = resultActions.onReview !== undefined;
  const showReview = reviewReady || resultActions.reviewAvailable === true;

  return (
    <div className={styles.resultBackdrop}>
      <section
        className={styles.resultDialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-result-title"
        onKeyDown={keepFocusInDialog}
      >
        <div className={styles.confetti} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <span className={styles.gameResultIcon} aria-hidden="true">
          {result.winner === "draw" ? "🤝" : "🏆"}
        </span>
        <h2 id="game-result-title">{resultTitleForConfig(result, config)}</h2>

        <div
          className={styles.resultScoreboard}
          aria-label={`最終スコア 黒 ${result.black}、白 ${result.white}`}
        >
          <ResultScore color="black" score={result.black} winner={result.winner} />
          <b aria-hidden="true">−</b>
          <ResultScore color="white" score={result.white} winner={result.winner} />
        </div>

        {showReview ? (
          <button
            className={styles.primaryResultButton}
            type="button"
            autoFocus={reviewReady}
            disabled={!reviewReady}
            onClick={resultActions.onReview}
          >
            {reviewReady ? "対局をふりかえる" : "ふりかえりを準備中"}
          </button>
        ) : null}
        <button
          className={
            showReview
              ? `${styles.secondaryResultButton} ${styles.restartResultButton}`
              : styles.primaryResultButton
          }
          type="button"
          autoFocus={!reviewReady}
          onClick={resultActions.onRestart}
        >
          ↻ もう一度
        </button>
        {resultActions.onUndo ? (
          <button
            className={styles.undoResultButton}
            type="button"
            onClick={resultActions.onUndo}
          >
            ↶ まった
          </button>
        ) : null}
        <button
          className={styles.secondaryResultButton}
          type="button"
          onClick={resultActions.onExit}
        >
          対戦設定
        </button>
      </section>
    </div>
  );
}

function keepFocusInDialog(event: KeyboardEvent<HTMLElement>) {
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
