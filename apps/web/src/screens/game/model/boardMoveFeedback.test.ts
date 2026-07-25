import { describe, expect, it } from "vitest";

import type { BoardCell, BoardSnapshot } from "../../../workers/protocol";
import {
  boardMoveFeedbackDurationMs,
  COLOR_CHANGE_DISTANCE_STAGGER_MS,
  COLOR_CHANGE_DURATION_MS,
  COLOR_CHANGE_START_DELAY_MS,
  createBoardMoveFeedback,
} from "./boardMoveFeedback";

function snapshot(cells: BoardCell[]): BoardSnapshot {
  return {
    positionKey: "black:test",
    cells,
    sideToMove: "black",
    legalMoves: [],
    hasLegalMove: false,
    isTerminal: false,
    discCounts: { black: 2, white: 2 },
    result: null,
  };
}

function cells(entries: Array<[number, Exclude<BoardCell, null>]>): BoardCell[] {
  const result: BoardCell[] = Array.from({ length: 64 }, () => null);
  entries.forEach(([squareIndex, color]) => {
    result[squareIndex] = color;
  });
  return result;
}

describe("createBoardMoveFeedback", () => {
  it("finds the placed disc and staggers color changes from near to far", () => {
    const previous = snapshot(
      cells([
        [1, "white"],
        [2, "white"],
        [9, "white"],
        [10, "black"],
      ]),
    );
    const current = snapshot(
      cells([
        [0, "black"],
        [1, "black"],
        [2, "black"],
        [9, "black"],
        [10, "black"],
      ]),
    );

    expect(createBoardMoveFeedback(previous, current)).toEqual({
      placedSquare: 0,
      colorChanges: [
        {
          squareIndex: 1,
          from: "white",
          to: "black",
          delayMs: COLOR_CHANGE_START_DELAY_MS,
        },
        {
          squareIndex: 9,
          from: "white",
          to: "black",
          delayMs: COLOR_CHANGE_START_DELAY_MS,
        },
        {
          squareIndex: 2,
          from: "white",
          to: "black",
          delayMs:
            COLOR_CHANGE_START_DELAY_MS + COLOR_CHANGE_DISTANCE_STAGGER_MS,
        },
      ],
    });
    expect(boardMoveFeedbackDurationMs(previous, current)).toBe(
      COLOR_CHANGE_START_DELAY_MS +
        COLOR_CHANGE_DISTANCE_STAGGER_MS +
        COLOR_CHANGE_DURATION_MS,
    );
  });

  it("does not animate initial load, pass, or reset snapshots", () => {
    const initial = snapshot(cells([[27, "white"], [28, "black"]]));
    const reset = snapshot(cells([[27, "white"], [28, "black"]]));
    const later = snapshot(cells([[19, "black"], [27, "black"], [28, "black"]]));

    expect(createBoardMoveFeedback(null, initial)).toBeNull();
    expect(createBoardMoveFeedback(initial, { ...initial })).toBeNull();
    expect(createBoardMoveFeedback(later, reset)).toBeNull();
    expect(boardMoveFeedbackDurationMs(initial, { ...initial })).toBe(0);
  });

  it("rejects board differences that cannot represent one legal move", () => {
    const previous = snapshot(cells([[1, "white"]]));
    const twoPlacements = snapshot(
      cells([[0, "black"], [1, "black"], [2, "black"]]),
    );
    const mismatchPrevious = snapshot(cells([[1, "black"]]));
    const mismatchedChange = snapshot(
      cells([[0, "black"], [1, "white"]]),
    );

    expect(createBoardMoveFeedback(previous, twoPlacements)).toBeNull();
    expect(
      createBoardMoveFeedback(mismatchPrevious, mismatchedChange),
    ).toBeNull();
  });
});
