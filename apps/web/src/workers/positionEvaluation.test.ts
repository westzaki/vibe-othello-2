import { describe, expect, it } from "vitest";

import {
  exactDiscDifferenceEvaluation,
  heuristicEvaluationFromRelativeScore,
} from "./positionEvaluation";

describe("heuristicEvaluationFromRelativeScore", () => {
  it("keeps Black-to-move scores and reverses White-to-move scores", () => {
    const position = { player: 0n, opponent: 0n, sideToMove: "black" as const };

    expect(heuristicEvaluationFromRelativeScore(position, 7)).toMatchObject({
      perspective: "black",
      sideToMove: "black",
      occupiedCount: 0,
      value: 7,
      kind: "heuristic",
    });
    expect(
      heuristicEvaluationFromRelativeScore(
        { ...position, sideToMove: "white" },
        7,
      ).value,
    ).toBe(-7);
  });
});

describe("exactDiscDifferenceEvaluation", () => {
  it("reports the final absolute-color disc difference", () => {
    const evaluation = exactDiscDifferenceEvaluation(
      { player: 0n, opponent: 0n, sideToMove: "white" },
      41,
      23,
    );

    expect(evaluation).toMatchObject({
      perspective: "black",
      sideToMove: "white",
      occupiedCount: 64,
      value: 18,
      kind: "exactDiscDiff",
    });
  });

  it("counts occupied squares for display-phase policy", () => {
    const evaluation = heuristicEvaluationFromRelativeScore(
      {
        player: (1n << 2n) | (1n << 7n),
        opponent: (1n << 11n) | (1n << 19n) | (1n << 31n),
        sideToMove: "black",
      },
      4,
    );

    expect(evaluation.occupiedCount).toBe(5);
  });
});
