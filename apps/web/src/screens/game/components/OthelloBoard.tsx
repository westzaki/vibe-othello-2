import type { CSSProperties } from "react";

import { primeGameAudio } from "../../../audio/gameAudio";
import type { BoardCell, BoardSnapshot } from "../../../workers/protocol";
import type { DiscColorChange } from "../model/boardMoveFeedback";
import { useBoardMoveFeedback } from "../model/useBoardMoveFeedback";
import styles from "./OthelloBoard.module.css";

const BOARD_SIZE = 8;
const DISPLAY_SQUARES = Array.from({ length: 64 }, (_, displayIndex) => {
  const displayRank = Math.floor(displayIndex / BOARD_SIZE);
  const file = displayIndex % BOARD_SIZE;
  const rank = BOARD_SIZE - 1 - displayRank;
  return rank * BOARD_SIZE + file;
});

interface OthelloBoardProps {
  snapshot: BoardSnapshot | null;
  interactive: boolean;
  soundEnabled: boolean;
  reducedMotion: boolean;
  onPlay: (squareIndex: number) => void;
}

export function OthelloBoard({
  snapshot,
  interactive,
  soundEnabled,
  reducedMotion,
  onPlay,
}: OthelloBoardProps) {
  const feedback = useBoardMoveFeedback(
    snapshot,
    soundEnabled,
    reducedMotion,
  );
  const legalMoves = new Set(snapshot?.legalMoves ?? []);
  const colorChanges = new Map(
    feedback?.colorChanges.map((disc) => [disc.squareIndex, disc]) ?? [],
  );

  return (
    <div className={styles.frame}>
      <div className={styles.board} role="grid" aria-label="オセロ盤">
        {DISPLAY_SQUARES.map((squareIndex) => (
          <BoardSquare
            key={squareIndex}
            cell={snapshot?.cells[squareIndex] ?? null}
            legal={legalMoves.has(squareIndex)}
            interactive={interactive}
            squareIndex={squareIndex}
            placed={feedback?.placedSquare === squareIndex}
            colorChange={colorChanges.get(squareIndex)}
            soundEnabled={soundEnabled}
            onPlay={onPlay}
          />
        ))}
      </div>
    </div>
  );
}

interface BoardSquareProps {
  cell: BoardCell;
  legal: boolean;
  interactive: boolean;
  squareIndex: number;
  placed: boolean;
  colorChange: DiscColorChange | undefined;
  soundEnabled: boolean;
  onPlay: (squareIndex: number) => void;
}

function BoardSquare({
  cell,
  legal,
  interactive,
  squareIndex,
  placed,
  colorChange,
  soundEnabled,
  onPlay,
}: BoardSquareProps) {
  const coordinate = coordinateFromSquareIndex(squareIndex);
  const playable = interactive && legal;
  const cellLabel = cell === "black" ? "黒石" : cell === "white" ? "白石" : "空きマス";

  return (
    <button
      className={`${styles.square} ${playable ? styles.squarePlayable : ""}`}
      type="button"
      role="gridcell"
      aria-label={`${coordinate} ${playable ? "置けます" : cellLabel}`}
      disabled={!playable}
      onClick={() => {
        if (soundEnabled) {
          primeGameAudio();
        }
        onPlay(squareIndex);
      }}
    >
      {cell !== null ? (
        <Disc
          key={discRenderKey(cell, placed, colorChange)}
          cell={cell}
          placed={placed}
          colorChange={colorChange}
        />
      ) : null}
      {cell === null && playable ? (
        <span className={styles.legalMarker} aria-hidden="true">
          <i />
        </span>
      ) : null}
    </button>
  );
}

interface DiscProps {
  cell: Exclude<BoardCell, null>;
  placed: boolean;
  colorChange: DiscColorChange | undefined;
}

function Disc({ cell, placed, colorChange }: DiscProps) {
  if (colorChange !== undefined) {
    return (
      <span
        className={`${styles.disc} ${styles.discColorChanging}`}
        style={
          {
            "--color-change-delay": `${colorChange.delayMs}ms`,
          } as CSSProperties
        }
        data-disc-animation="color-change"
        data-color-change-delay={colorChange.delayMs}
        aria-hidden="true"
      >
        <span
          className={`${styles.discFace} ${styles.discColorOld} ${styles[discClass(colorChange.from)]}`}
        />
        <span
          className={`${styles.discFace} ${styles.discColorNew} ${styles[discClass(cell)]}`}
        />
      </span>
    );
  }

  return (
    <span
      className={`${styles.disc} ${placed ? styles.discPlaced : ""}`}
      data-disc-animation={placed ? "placed" : undefined}
      aria-hidden="true"
    >
      <span className={`${styles.discFace} ${styles[discClass(cell)]}`} />
    </span>
  );
}

function discRenderKey(
  cell: Exclude<BoardCell, null>,
  placed: boolean,
  colorChange: DiscColorChange | undefined,
): string {
  if (colorChange !== undefined) {
    return `color-change-${colorChange.from}-${colorChange.to}-${colorChange.delayMs}`;
  }
  return placed ? `placed-${cell}` : `static-${cell}`;
}

function coordinateFromSquareIndex(squareIndex: number): string {
  const file = String.fromCharCode("a".charCodeAt(0) + (squareIndex % BOARD_SIZE));
  const rank = Math.floor(squareIndex / BOARD_SIZE) + 1;
  return `${file}${rank}`;
}

function discClass(cell: Exclude<BoardCell, null>): string {
  return cell === "black" ? "discBlack" : "discWhite";
}
