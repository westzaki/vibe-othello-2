import { describe, expect, it } from "vitest";

import type { PositionAnalysis, PositionAnalysisCandidate } from "../protocol";
import { coachAnalysisFromPosition } from "./coachAnalysis";

describe("coachAnalysisFromPosition", () => {
  it("keeps a close second candidate only when its score is comparable", () => {
    const analysis = positionAnalysis([
      candidate(19, 4),
      candidate(26, 2),
      candidate(37, 2),
    ]);

    const coach = coachAnalysisFromPosition(analysis);

    expect(coach.positionKey).toBe(analysis.positionKey);
    expect(coach.perspective).toBe("sideToMove");
    expect(coach.candidates).toMatchObject([
      { rank: 1, squareIndex: 19, scoreGap: 0 },
      { rank: 2, squareIndex: 26, scoreGap: 2 },
    ]);
  });

  it.each([
    { second: candidate(26, 1), reason: "score gap" },
    { second: candidate(26, 2, { bound: "upper" }), reason: "bound" },
    { second: candidate(26, 2, { completedDepth: 4 }), reason: "depth" },
    { second: candidate(26, 2, { scoreKind: "exactDiscDiff" }), reason: "score kind" },
  ])("omits a second candidate with an incomparable $reason", ({ second }) => {
    const coach = coachAnalysisFromPosition(positionAnalysis([candidate(19, 4), second]));

    expect(coach.candidates).toHaveLength(1);
  });
});

function positionAnalysis(candidates: PositionAnalysisCandidate[]): PositionAnalysis {
  return {
    positionKey: "black:0000000810000000:0000001008000000",
    perspective: "sideToMove",
    sideToMove: "black",
    candidates,
    search: {
      score: candidates[0]?.score ?? 0,
      scoreKind: "heuristic",
      bound: "exact",
      completedDepth: 5,
      nodes: 100n,
      elapsedMs: 10,
      stopped: false,
      exact: false,
      candidateCount: candidates.length,
    },
  };
}

function candidate(
  squareIndex: number,
  score: number,
  overrides: Partial<PositionAnalysisCandidate> = {},
): PositionAnalysisCandidate {
  return {
    squareIndex,
    score,
    scoreKind: "heuristic",
    bound: "exact",
    completedDepth: 5,
    exact: false,
    flippedCount: 1,
    opponentLegalMoveCount: 3,
    takesCorner: false,
    allowsOpponentCorner: false,
    avoidsCornerRisk: false,
    forcesPass: false,
    minimizesOpponentMobility: true,
    ...overrides,
  };
}
