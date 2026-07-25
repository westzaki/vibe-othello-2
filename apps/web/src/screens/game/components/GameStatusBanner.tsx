import { colorLabel, type GameConfig } from "../../../domain/game";
import styles from "../GameScreen.module.css";
import {
  passNotice,
  playerLabel,
} from "../model/gamePresentation";
import type { GameSessionState } from "../model/gameSessionReducer";

interface GameStatusBannerProps {
  state: GameSessionState;
  config: GameConfig;
}

export function GameStatusBanner({ state, config }: GameStatusBannerProps) {
  const snapshot = state.snapshot;
  const result = snapshot?.result ?? null;

  if (state.phase === "ready" && result !== null) {
    return null;
  }

  let icon = "✨";
  let message = "ゲームを準備しています…";
  let detail = "ちょっとだけ待ってね";
  let busy = true;
  const pass = state.phase === "working" && state.operation === "pass";

  if (state.phase === "failed") {
    icon = "💦";
    message = "ゲームを準備できませんでした";
    detail = state.error;
    busy = false;
  } else if (state.phase === "working") {
    if (state.operation === "cpu") {
      icon = "🤖";
      message = "CPUが考えています…";
      detail = "どこに置こうかな？";
    } else if (state.operation === "pass") {
      icon = "PASS";
      const notice = state.snapshot
        ? passNotice(config, state.snapshot.sideToMove)
        : { message: "パスです", detail: "次の手番へ進みます" };
      message = notice.message;
      detail = notice.detail;
    } else if (state.operation === "reset") {
      message = "盤面を並べ直しています…";
      detail = "新しいゲームの準備中";
    } else {
      message = "石をひっくり返しています…";
      detail = "ナイスムーブ！";
    }
  } else if (state.phase === "ready" && snapshot !== null) {
    busy = false;
    const actor = playerLabel(config, snapshot.sideToMove);
    icon = snapshot.sideToMove === "black" ? "●" : "○";
    message = `${actor}の番です`;
    detail = `${colorLabel(snapshot.sideToMove)}の石を置いてね`;
  }

  return (
    <div
      className={`${styles.statusBanner} ${busy ? styles.statusBusy : ""} ${pass ? styles.statusPass : ""}`}
      aria-hidden={pass ? true : undefined}
      aria-live={pass ? undefined : "polite"}
      aria-atomic="true"
    >
      <span className={styles.statusIcon} aria-hidden="true">
        {icon}
      </span>
      <span>
        <strong>{message}</strong>
        <small>{detail}</small>
      </span>
      {busy ? (
        <span className={styles.thinkingDots} aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : null}
    </div>
  );
}
