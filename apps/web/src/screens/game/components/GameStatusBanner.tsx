import { colorLabel, type GameConfig } from "../../../domain/game";
import styles from "../GameScreen.module.css";
import { playerLabel, resultTitle } from "../model/gamePresentation";
import type { GameSessionState } from "../model/gameSessionReducer";

interface GameStatusBannerProps {
  state: GameSessionState;
  config: GameConfig;
}

export function GameStatusBanner({ state, config }: GameStatusBannerProps) {
  const snapshot = state.snapshot;
  const result = snapshot?.result ?? null;
  let icon = "✨";
  let message = "ゲームを準備しています…";
  let detail = "ちょっとだけ待ってね";
  let busy = true;

  if (state.phase === "failed") {
    icon = "💦";
    message = "ゲームを準備できませんでした";
    detail = state.error;
    busy = false;
  } else if (result !== null) {
    icon = result.winner === "draw" ? "🤝" : "🎉";
    message = resultTitle(result);
    detail = `黒 ${result.black} − ${result.white} 白`;
    busy = false;
  } else if (state.phase === "working") {
    if (state.operation === "cpu") {
      icon = "🤖";
      message = "CPUが考えています…";
      detail = "どこに置こうかな？";
    } else if (state.operation === "pass") {
      icon = "↪";
      message = "置ける場所がないのでパスします";
      detail = "次の手番へ進みます";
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
    <div className={`${styles.statusBanner} ${busy ? styles.statusBusy : ""}`} aria-live="polite">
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
