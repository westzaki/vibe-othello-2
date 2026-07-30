import { memo, type CSSProperties } from "react";

import { primeGameAudio } from "../../../audio/gameAudio";
import type { BoardCell, BoardSnapshot } from "../../../workers/protocol";
import type { DiscColorChange } from "../model/boardMoveFeedback";
import { useBoardMoveFeedback } from "../model/useBoardMoveFeedback";
import styles from "./OthelloBoard.module.css";
import { coordinateFromSquareIndex } from "../model/gamePresentation";

const BOARD_SIZE = 8;
const DISPLAY_SQUARES = Array.from({ length: 64 }, (_, displayIndex) => {
  const displayRank = Math.floor(displayIndex / BOARD_SIZE);
  const file = displayIndex % BOARD_SIZE;
  const rank = BOARD_SIZE - 1 - displayRank;
  return rank * BOARD_SIZE + file;
});

export type BoardMarkerKind = "played" | "recommended" | "both";

export interface BoardMarker {
  squareIndex: number;
  kind: BoardMarkerKind;
  label: string;
  ariaLabel: string;
}

interface OthelloBoardProps {
  snapshot: BoardSnapshot | null;
  interactive: boolean;
  soundEnabled: boolean;
  reducedMotion: boolean;
  coachCandidates?: readonly { squareIndex: number; rank: 1 | 2 }[];
  markers?: readonly BoardMarker[];
  moveFeedbackEnabled?: boolean;
  onPlay: (squareIndex: number) => void;
}

export const OthelloBoard = memo(function OthelloBoard({
  snapshot,
  interactive,
  soundEnabled,
  reducedMotion,
  coachCandidates = [],
  markers = [],
  moveFeedbackEnabled = true,
  onPlay,
}: OthelloBoardProps) {
  if (!moveFeedbackEnabled) {
    return (
      <BoardContent
        snapshot={snapshot}
        interactive={interactive}
        coachCandidates={coachCandidates}
        markers={markers}
        feedback={null}
        soundEnabled={soundEnabled}
        onPlay={onPlay}
      />
    );
  }

  return (
    <AnimatedBoard
      snapshot={snapshot}
      interactive={interactive}
      soundEnabled={soundEnabled}
      reducedMotion={reducedMotion}
      coachCandidates={coachCandidates}
      markers={markers}
      onPlay={onPlay}
    />
  );
});

function AnimatedBoard({
  snapshot,
  interactive,
  soundEnabled,
  reducedMotion,
  coachCandidates,
  markers,
  onPlay,
}: Required<
  Pick<
    OthelloBoardProps,
    | "interactive"
    | "soundEnabled"
    | "reducedMotion"
    | "coachCandidates"
    | "markers"
    | "onPlay"
  >
> &
  Pick<OthelloBoardProps, "snapshot">) {
  const feedback = useBoardMoveFeedback(snapshot, soundEnabled, reducedMotion);

  return (
    <BoardContent
      snapshot={snapshot}
      interactive={interactive}
      coachCandidates={coachCandidates}
      markers={markers}
      feedback={feedback}
      soundEnabled={soundEnabled}
      onPlay={onPlay}
    />
  );
}

interface BoardContentProps {
  snapshot: BoardSnapshot | null;
  interactive: boolean;
  coachCandidates: readonly { squareIndex: number; rank: 1 | 2 }[];
  markers: readonly BoardMarker[];
  feedback: ReturnType<typeof useBoardMoveFeedback>;
  soundEnabled: boolean;
  onPlay: (squareIndex: number) => void;
}

function BoardContent({
  snapshot,
  interactive,
  coachCandidates,
  markers,
  feedback,
  soundEnabled,
  onPlay,
}: BoardContentProps) {
  const legalMoves = new Set(snapshot?.legalMoves ?? []);
  const colorChanges = new Map(
    feedback?.colorChanges.map((disc) => [disc.squareIndex, disc]) ?? [],
  );
  const coachRanks = new Map(
    coachCandidates.map((candidate) => [candidate.squareIndex, candidate.rank]),
  );
  const markersBySquare = new Map(
    markers.map((marker) => [marker.squareIndex, marker]),
  );

  return (
    <div className={styles.frame}>
      <div className={styles.board} role="group" aria-label="オセロ盤">
        {DISPLAY_SQUARES.map((squareIndex) => (
          <BoardSquare
            key={squareIndex}
            cell={snapshot?.cells[squareIndex] ?? null}
            legal={legalMoves.has(squareIndex)}
            interactive={interactive}
            coachRank={coachRanks.get(squareIndex) ?? null}
            marker={markersBySquare.get(squareIndex) ?? null}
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
  coachRank: 1 | 2 | null;
  marker: BoardMarker | null;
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
  coachRank,
  marker,
  squareIndex,
  placed,
  colorChange,
  soundEnabled,
  onPlay,
}: BoardSquareProps) {
  const coordinate = coordinateFromSquareIndex(squareIndex);
  const playable = interactive && legal;
  const cellLabel = cell === "black" ? "黒石" : cell === "white" ? "白石" : "空きマス";
  const coachLabel =
    coachRank === 1 ? " コーチの第一候補" : coachRank === 2 ? " コーチの第二候補" : "";
  const markerLabel = marker === null ? "" : `、${marker.ariaLabel}`;

  return (
    <button
      className={`${styles.square} ${playable ? styles.squarePlayable : ""} ${
        coachRank === 1
          ? styles.squareCoachPrimary
          : coachRank === 2
            ? styles.squareCoachSecondary
            : ""
      } ${marker === null ? "" : styles[markerSquareClass(marker.kind)]}`}
      type="button"
      data-playable={playable ? "true" : undefined}
      aria-label={`${coordinate} ${
        playable ? "置けます" : cellLabel
      }${coachLabel}${markerLabel}`}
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
      {cell === null && coachRank !== null ? (
        <span
          className={`${styles.coachMarker} ${
            coachRank === 1 ? styles.coachMarkerPrimary : styles.coachMarkerSecondary
          }`}
          aria-hidden="true"
        >
          {coachRank}
        </span>
      ) : null}
      {cell === null && playable && coachRank === null ? (
        <span className={styles.legalMarker} aria-hidden="true">
          <i />
        </span>
      ) : null}
      {marker !== null ? (
        <span
          className={`${styles.boardMarker} ${styles[markerClass(marker.kind)]}`}
          aria-hidden="true"
        >
          {marker.label}
        </span>
      ) : null}
    </button>
  );
}

function markerSquareClass(kind: BoardMarkerKind): string {
  if (kind === "played") {
    return "squareMarkerPlayed";
  }
  if (kind === "recommended") {
    return "squareMarkerRecommended";
  }
  return "squareMarkerBoth";
}

function markerClass(kind: BoardMarkerKind): string {
  if (kind === "played") {
    return "boardMarkerPlayed";
  }
  if (kind === "recommended") {
    return "boardMarkerRecommended";
  }
  return "boardMarkerBoth";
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

function discClass(cell: Exclude<BoardCell, null>): string {
  return cell === "black" ? "discBlack" : "discWhite";
}
