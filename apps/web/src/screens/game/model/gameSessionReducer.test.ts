import { describe, expect, it } from "vitest";

import type { BoardSnapshot } from "../../../workers/protocol";
import { gameSessionReducer, initialGameSessionState } from "./gameSessionReducer";

const snapshot: BoardSnapshot = {
  positionKey: "black:initial",
  cells: Array.from({ length: 64 }, () => null),
  sideToMove: "black",
  legalMoves: [19, 26, 37, 44],
  hasLegalMove: true,
  isTerminal: false,
  discCounts: { black: 2, white: 2 },
  result: null,
};

describe("gameSessionReducer", () => {
  it("keeps related async state in a single transition", () => {
    const working = gameSessionReducer(initialGameSessionState, {
      type: "operationStarted",
      operation: "cpu",
      snapshot,
    });

    expect(working).toMatchObject({ phase: "working", operation: "cpu", snapshot });

    const ready = gameSessionReducer(working, { type: "snapshotReady", snapshot });
    expect(ready).toMatchObject({ phase: "ready", snapshot, error: null });
  });

  it("preserves the last snapshot when an operation fails", () => {
    const ready = gameSessionReducer(initialGameSessionState, {
      type: "snapshotReady",
      snapshot,
    });
    const failed = gameSessionReducer(ready, { type: "failed", error: "boom" });

    expect(failed).toMatchObject({ phase: "failed", snapshot, error: "boom" });
  });
});
