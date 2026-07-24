import {
  colorLabel,
  difficultyLabel,
  type DiscColor,
  type GameConfig,
  type GameResult,
} from "../../../domain/game";
import styles from "../GameScreen.module.css";
import { modeLabel, resultTitle } from "../model/gamePresentation";
import type { GameSessionState } from "../model/gameSessionReducer";

interface GameSidePanelProps {
  config: GameConfig;
  state: GameSessionState;
  onRestart: () => void;
  onExit: () => void;
}

export function GameSidePanel({ config, state, onRestart, onExit }: GameSidePanelProps) {
  const result = state.snapshot?.result ?? null;

  return (
    <aside className={styles.sidePanel} aria-label="ゲーム情報">
      {result !== null ? (
        <ResultPanel result={result} onRestart={onRestart} onExit={onExit} />
      ) : (
        <>
          <div className={styles.panelHeading}>
            <span aria-hidden="true">🎲</span>
            <div>
              <small>GAME INFO</small>
              <h2>ゲーム情報</h2>
            </div>
          </div>
          <dl className={styles.infoList}>
            <div>
              <dt>対戦モード</dt>
              <dd>{modeLabel(config)}</dd>
            </div>
            {config.mode === "cpu" ? (
              <>
                <div>
                  <dt>あなたの色</dt>
                  <dd>
                    <span
                      className={`${styles.tinyDisc} ${styles[tinyDiscClass(config.humanColor)]}`}
                      aria-hidden="true"
                    />
                    {colorLabel(config.humanColor)}
                  </dd>
                </div>
                <div>
                  <dt>CPUレベル</dt>
                  <dd>{difficultyLabel(config.difficulty)}</dd>
                </div>
              </>
            ) : null}
          </dl>

          <div className={styles.tip}>
            <span aria-hidden="true">💡</span>
            <p>相手の石をはさむと、自分の色にひっくり返せるよ。</p>
          </div>

          <button
            className={styles.restartButton}
            type="button"
            disabled={state.phase === "initializing" || state.phase === "working"}
            onClick={onRestart}
          >
            <span aria-hidden="true">↻</span>
            はじめから
          </button>
        </>
      )}
    </aside>
  );
}

interface ResultPanelProps {
  result: GameResult;
  onRestart: () => void;
  onExit: () => void;
}

function ResultPanel({ result, onRestart, onExit }: ResultPanelProps) {
  return (
    <div className={styles.resultPanel} aria-live="assertive">
      <div className={styles.confetti} aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      <span className={styles.resultIcon} aria-hidden="true">
        {result.winner === "draw" ? "🤝" : "🏆"}
      </span>
      <small>GAME FINISH!</small>
      <h2>{resultTitle(result)}</h2>
      <p className={styles.finalScore}>
        <span>
          黒 <strong>{result.black}</strong>
        </span>
        <b>−</b>
        <span>
          <strong>{result.white}</strong> 白
        </span>
      </p>
      <button className={styles.primaryResultButton} type="button" onClick={onRestart}>
        ↻ もう一度あそぶ
      </button>
      <button className={styles.secondaryResultButton} type="button" onClick={onExit}>
        設定を変える
      </button>
    </div>
  );
}

function tinyDiscClass(color: DiscColor): string {
  return color === "black" ? "tinyDiscBlack" : "tinyDiscWhite";
}
