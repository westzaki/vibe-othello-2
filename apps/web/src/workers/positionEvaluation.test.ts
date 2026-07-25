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
      value: 18,
      kind: "exactDiscDiff",
    });
  });
});
