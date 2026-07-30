import { type DiscColor, type GameConfig } from "../../../domain/game";
import type { BoardSnapshot } from "../../../workers/protocol";
import styles from "../GameScreen.module.css";
import { playerLabel } from "../model/gamePresentation";

interface PlayerScoreboardProps {
  config: GameConfig;
  snapshot: BoardSnapshot | null;
  turnReady: boolean;
}

export function PlayerScoreboard({
  config,
  snapshot,
  turnReady,
}: PlayerScoreboardProps) {
  return (
    <section className={styles.players} aria-label="プレイヤーとスコア">
      <p className={styles.visuallyHidden} aria-live="polite" aria-atomic="true">
        {turnReady && snapshot && !snapshot.isTerminal
          ? `${playerLabel(config, snapshot.sideToMove)}の手番`
          : ""}
      </p>
      <PlayerCard
        color="black"
        label={playerLabel(config, "black")}
        compactLabel={compactPlayerLabel(config, "black")}
        count={snapshot?.discCounts.black ?? "—"}
        active={
          turnReady &&
          snapshot?.sideToMove === "black" &&
          !snapshot.isTerminal
        }
      />
      <div className={styles.versus} aria-hidden="true">
        VS
      </div>
      <PlayerCard
        color="white"
        label={playerLabel(config, "white")}
        compactLabel={compactPlayerLabel(config, "white")}
        count={snapshot?.discCounts.white ?? "—"}
        active={
          turnReady &&
          snapshot?.sideToMove === "white" &&
          !snapshot.isTerminal
        }
      />
    </section>
  );
}

interface PlayerCardProps {
  color: DiscColor;
  label: string;
  compactLabel: string;
  count: number | string;
  active: boolean;
}

function PlayerCard({
  color,
  label,
  compactLabel,
  count,
  active,
}: PlayerCardProps) {
  return (
    <article className={`${styles.playerCard} ${active ? styles.playerActive : ""}`}>
      <span
        className={`${styles.playerDisc} ${styles[playerDiscClass(color)]}`}
        aria-hidden="true"
      />
      <div className={styles.playerName}>
        <strong className={styles.playerNameFull}>{label}</strong>
        <strong className={styles.playerNameCompact} aria-hidden="true">
          {compactLabel}
        </strong>
      </div>
      <strong className={styles.score}>{count}</strong>
      {active ? <span className={styles.turnFlag}>手番</span> : null}
    </article>
  );
}

function compactPlayerLabel(config: GameConfig, color: DiscColor): string {
  if (config.mode === "twoPlayers") {
    return color === "black" ? "P1" : "P2";
  }
  return playerLabel(config, color);
}

function playerDiscClass(color: DiscColor): string {
  return color === "black" ? "playerDiscBlack" : "playerDiscWhite";
}
