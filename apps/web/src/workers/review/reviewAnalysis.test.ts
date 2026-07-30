import { describe, expect, it } from "vitest";

import type { ReviewCandidate, ReviewMoveAnalysis } from "../protocol";
import type { ReviewComparisonInput } from "./reviewAnalysis";
import {
  comparableReviewScoreGap,
  selectImportantMoments,
} from "./reviewAnalysis";

describe("comparableReviewScoreGap", () => {
  it("compares legal, fresh exact-bound candidates at the same depth and perspective", () => {
    expect(comparableReviewScoreGap(comparison())).toBe(4);
  });

  it.each([
    ["record", { played: { recordId: "other" } }],
    ["position", { best: { positionKey: "other" } }],
    ["side", { best: { sideToMove: "white" as const } }],
    ["bound", { played: { candidate: candidate({ bound: "lower" }) } }],
    [
      "score kind",
      { played: { candidate: candidate({ scoreKind: "exactDiscDiff" }) } },
    ],
    ["depth", { best: { candidate: candidate({ completedDepth: 3, score: 5 }) } }],
    [
      "incomplete depth",
      {
        played: { candidate: candidate({ completedDepth: 0 }) },
        best: { candidate: candidate({ completedDepth: 0, score: 5 }) },
      },
    ],
    ["stopped", { played: { searchStopped: true } }],
    ["illegal", { best: { legal: false } }],
    ["stale", { played: { stale: true } }],
  ])("does not compare candidates with mismatched %s", (_name, overrides) => {
    expect(comparableReviewScoreGap(comparison(overrides))).toBeNull();
  });
});

describe("selectImportantMoments", () => {
  it("selects at most one distinct frame for each supported category", () => {
    const analyses = [
      reviewAnalysis(1, {
        playedIsBest: true,
        playedCandidate: candidate({ squareIndex: 0, takesCorner: true }),
        bestCandidate: candidate({ squareIndex: 0, takesCorner: true }),
        scoreGap: 0,
      }),
      reviewAnalysis(2, {
        scoreGap: 8,
        playedCandidate: candidate({ squareIndex: 19, score: -4 }),
        bestCandidate: candidate({ squareIndex: 26, score: 4 }),
      }),
      reviewAnalysis(3, {
        scoreGap: 3,
        playedCandidate: candidate({
          squareIndex: 20,
          score: 0,
          allowsOpponentCorner: true,
          opponentLegalMoveCount: 6,
        }),
        bestCandidate: candidate({
          squareIndex: 21,
          score: 3,
          allowsOpponentCorner: false,
          opponentLegalMoveCount: 2,
        }),
      }),
    ];

    const moments = selectImportantMoments(analyses);

    expect(moments.map((moment) => moment.category)).toEqual([
      "great",
      "swing",
      "learn",
    ]);
    expect(moments[1]?.title).toBe("エンジン評価で差が出た手");
    expect(new Set(moments.map((moment) => moment.frameIndex)).size).toBe(3);
  });

  it("does not invent important moments for forced, failed, or tiny-gap moves", () => {
    expect(
      selectImportantMoments([
        reviewAnalysis(1, { status: "forced", playedIsBest: true }),
        reviewAnalysis(2, { status: "failed", playedIsBest: null }),
        reviewAnalysis(3, { scoreGap: 1 }),
      ]),
    ).toEqual([]);
  });
});

function comparison(
  overrides: {
    played?: Partial<ReviewComparisonInput["played"]>;
    best?: Partial<ReviewComparisonInput["best"]>;
  } = {},
): ReviewComparisonInput {
  const base = {
    recordId: "record",
    positionKey: "black:position",
    perspective: "sideToMove" as const,
    sideToMove: "black" as const,
    legal: true,
    stale: false,
    searchStopped: false,
  };
  return {
    played: {
      ...base,
      candidate: candidate({ score: 1 }),
      ...overrides.played,
    },
    best: {
      ...base,
      candidate: candidate({ squareIndex: 26, score: 5 }),
      ...overrides.best,
    },
  };
}

function candidate(overrides: Partial<ReviewCandidate> = {}): ReviewCandidate {
  return {
    squareIndex: 19,
    score: 1,
    scoreKind: "heuristic",
    bound: "exact",
    completedDepth: 4,
    exact: false,
    flippedCount: 1,
    opponentLegalMoveCount: 3,
    takesCorner: false,
    allowsOpponentCorner: false,
    avoidsCornerRisk: false,
    forcesPass: false,
    minimizesOpponentMobility: false,
    ...overrides,
  };
}

function reviewAnalysis(
  frameIndex: number,
  overrides: Partial<ReviewMoveAnalysis> = {},
): ReviewMoveAnalysis {
  return {
    recordId: "record",
    profileId: "review",
    frameIndex,
    ply: frameIndex,
    positionKey: `position-${frameIndex}`,
    sideToMove: "black",
    actor: "human",
    playedAction: { kind: "move", squareIndex: 19 },
    playedCandidate: candidate({ score: 0 }),
    bestCandidate: candidate({ squareIndex: 26, score: 1 }),
    playedIsBest: false,
    comparable: true,
    scoreGap: 1,
    legalMoveCount: 2,
    search: null,
    explanation: { summary: `手 ${frameIndex}`, detail: null, facts: [] },
    status: "completed",
    error: null,
    ...overrides,
  };
}
