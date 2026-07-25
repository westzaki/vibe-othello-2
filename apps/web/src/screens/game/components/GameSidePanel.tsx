import {
  colorLabel,
  difficultyLabel,
  type DiscColor,
  type GameConfig,
} from "../../../domain/game";
import styles from "../GameScreen.module.css";
import { modeLabel } from "../model/gamePresentation";
import type { GameSessionState } from "../model/gameSessionReducer";

interface GameSidePanelProps {
  config: GameConfig;
  state: GameSessionState;
  onRestart: () => void;
}

export function GameSidePanel({ config, state, onRestart }: GameSidePanelProps) {
  return (
    <aside className={styles.sidePanel} aria-label="ゲーム情報">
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
    </aside>
  );
}

function tinyDiscClass(color: DiscColor): string {
  return color === "black" ? "tinyDiscBlack" : "tinyDiscWhite";
}
