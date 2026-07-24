import {
  isCpuColor,
  type DiscColor,
  type GameConfig,
} from "../../../domain/game";
import type { BoardSnapshot } from "../../../workers/protocol";
import styles from "../GameScreen.module.css";
import { playerLabel } from "../model/gamePresentation";

interface PlayerScoreboardProps {
  config: GameConfig;
  snapshot: BoardSnapshot | null;
}

export function PlayerScoreboard({ config, snapshot }: PlayerScoreboardProps) {
  return (
    <section className={styles.players} aria-label="プレイヤーとスコア">
      <PlayerCard
        color="black"
        label={playerLabel(config, "black")}
        count={snapshot?.discCounts.black ?? "—"}
        active={snapshot?.sideToMove === "black" && !snapshot.isTerminal}
        cpu={isCpuColor(config, "black")}
      />
      <div className={styles.versus} aria-hidden="true">
        VS
      </div>
      <PlayerCard
        color="white"
        label={playerLabel(config, "white")}
        count={snapshot?.discCounts.white ?? "—"}
        active={snapshot?.sideToMove === "white" && !snapshot.isTerminal}
        cpu={isCpuColor(config, "white")}
      />
    </section>
  );
}

interface PlayerCardProps {
  color: DiscColor;
  label: string;
  count: number | string;
  active: boolean;
  cpu: boolean;
}

function PlayerCard({ color, label, count, active, cpu }: PlayerCardProps) {
  return (
    <article className={`${styles.playerCard} ${active ? styles.playerActive : ""}`}>
      <span
        className={`${styles.playerDisc} ${styles[playerDiscClass(color)]}`}
        aria-hidden="true"
      />
      <div className={styles.playerName}>
        <small>{cpu ? "COMPUTER" : "PLAYER"}</small>
        <strong>{label}</strong>
      </div>
      <strong className={styles.score}>{count}</strong>
      {active ? <span className={styles.turnFlag}>TURN</span> : null}
    </article>
  );
}

function playerDiscClass(color: DiscColor): string {
  return color === "black" ? "playerDiscBlack" : "playerDiscWhite";
}
