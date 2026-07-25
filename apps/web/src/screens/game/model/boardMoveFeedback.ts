import type { BoardCell, BoardSnapshot } from "../../../workers/protocol";

const BOARD_SIZE = 8;

export const COLOR_CHANGE_START_DELAY_MS = 115;
export const COLOR_CHANGE_DISTANCE_STAGGER_MS = 24;
export const COLOR_CHANGE_DURATION_MS = 330;

type DiscColor = Exclude<BoardCell, null>;

export interface DiscColorChange {
  squareIndex: number;
  from: DiscColor;
  to: DiscColor;
  delayMs: number;
}

export interface BoardMoveFeedback {
  placedSquare: number;
  colorChanges: DiscColorChange[];
}

export function createBoardMoveFeedback(
  previous: BoardSnapshot | null,
  current: BoardSnapshot,
): BoardMoveFeedback | null {
  if (previous === null || previous.cells.length !== current.cells.length) {
    return null;
  }

  const placedSquares: number[] = [];
  const changedDiscs: Array<Omit<DiscColorChange, "delayMs">> = [];
  let removedDisc = false;

  current.cells.forEach((cell, squareIndex) => {
    const previousCell = previous.cells[squareIndex];
    if (previousCell === cell) {
      return;
    }

    if (previousCell === null && cell !== null) {
      placedSquares.push(squareIndex);
      return;
    }

    if (previousCell !== null && cell === null) {
      removedDisc = true;
      return;
    }

    if (previousCell !== null && cell !== null) {
      changedDiscs.push({ squareIndex, from: previousCell, to: cell });
    }
  });

  if (removedDisc || placedSquares.length !== 1 || changedDiscs.length === 0) {
    return null;
  }

  const placedSquare = placedSquares[0];
  const placedColor = current.cells[placedSquare];
  if (
    placedColor === null ||
    changedDiscs.some((disc) => disc.to !== placedColor)
  ) {
    return null;
  }

  const colorChanges = changedDiscs
    .map((disc) => ({
      ...disc,
      distance: distanceFrom(placedSquare, disc.squareIndex),
    }))
    .sort(
      (left, right) =>
        left.distance - right.distance || left.squareIndex - right.squareIndex,
    )
    .map(({ distance, ...disc }) => ({
      ...disc,
      delayMs:
        COLOR_CHANGE_START_DELAY_MS +
        (distance - 1) * COLOR_CHANGE_DISTANCE_STAGGER_MS,
    }));

  return { placedSquare, colorChanges };
}

export function boardMoveFeedbackDurationMs(
  previous: BoardSnapshot | null,
  current: BoardSnapshot,
): number {
  const feedback = createBoardMoveFeedback(previous, current);
  const lastColorChange = feedback?.colorChanges.at(-1);
  return lastColorChange === undefined
    ? 0
    : lastColorChange.delayMs + COLOR_CHANGE_DURATION_MS;
}

export function collapseBoardMoveFeedbackDelays(
  feedback: BoardMoveFeedback,
): BoardMoveFeedback {
  return {
    ...feedback,
    colorChanges: feedback.colorChanges.map((disc) => ({
      ...disc,
      delayMs: 0,
    })),
  };
}

function distanceFrom(origin: number, target: number): number {
  const originFile = origin % BOARD_SIZE;
  const originRank = Math.floor(origin / BOARD_SIZE);
  const targetFile = target % BOARD_SIZE;
  const targetRank = Math.floor(target / BOARD_SIZE);
  return Math.max(
    Math.abs(originFile - targetFile),
    Math.abs(originRank - targetRank),
  );
}
