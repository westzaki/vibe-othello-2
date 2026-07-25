import styles from "../GameScreen.module.css";
import type { GameSessionState } from "../model/gameSessionReducer";

interface GameStatusBannerProps {
  state: GameSessionState;
}

export function GameStatusBanner({ state }: GameStatusBannerProps) {
  if (
    state.phase === "ready" ||
    (state.phase === "working" && state.operation === "pass")
  ) {
    return null;
  }

  let icon = "…";
  let message = "準備中…";
  let detail: string | null = null;
  let busy = true;

  if (state.phase === "failed") {
    icon = "💦";
    message = "読み込めませんでした";
    detail = state.error;
    busy = false;
  } else if (state.phase === "working") {
    if (state.operation === "cpu") {
      icon = "🤖";
      message = "CPUが考えています…";
    } else if (state.operation === "reset") {
      message = "準備中…";
    } else {
      icon = "↻";
      message = "反映中…";
    }
  }

  return (
    <div
      className={`${styles.statusBanner} ${busy ? styles.statusBusy : ""}`}
      aria-live="polite"
      aria-atomic="true"
    >
      <span className={styles.statusIcon} aria-hidden="true">
        {icon}
      </span>
      <span>
        <strong>{message}</strong>
        {detail ? <small>{detail}</small> : null}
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
