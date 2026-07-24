import type { BoardCell, BoardSnapshot } from "../../../workers/protocol";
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
  onPlay: (squareIndex: number) => void;
}

export function OthelloBoard({ snapshot, interactive, onPlay }: OthelloBoardProps) {
  const legalMoves = new Set(snapshot?.legalMoves ?? []);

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
  onPlay: (squareIndex: number) => void;
}

function BoardSquare({ cell, legal, interactive, squareIndex, onPlay }: BoardSquareProps) {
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
      onClick={() => onPlay(squareIndex)}
    >
      {cell !== null ? <span className={`${styles.disc} ${styles[discClass(cell)]}`} /> : null}
      {cell === null && playable ? (
        <span className={styles.legalMarker} aria-hidden="true">
          <i />
        </span>
      ) : null}
    </button>
  );
}

function coordinateFromSquareIndex(squareIndex: number): string {
  const file = String.fromCharCode("a".charCodeAt(0) + (squareIndex % BOARD_SIZE));
  const rank = Math.floor(squareIndex / BOARD_SIZE) + 1;
  return `${file}${rank}`;
}

function discClass(cell: Exclude<BoardCell, null>): string {
  return cell === "black" ? "discBlack" : "discWhite";
}
