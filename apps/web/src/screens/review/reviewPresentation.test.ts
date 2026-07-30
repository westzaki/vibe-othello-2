import { describe, expect, it } from "vitest";

import type {
  BoardSnapshot,
  GameRecordAction,
  GameRecordV1,
  ReviewMoveAnalysis,
  ReviewStatus,
} from "../../workers/protocol";
import {
  countReviewTargets,
  findFreshAnalysis,
  markersForFrame,
  presentFrame,
  reviewProgressText,
  snapshotAtFrame,
} from "./reviewPresentation";

function snapshot(positionKey: string, sideToMove: "black" | "white"): BoardSnapshot {
  return {
    positionKey,
    cells: Array.from({ length: 64 }, () => null),
    sideToMove,
    legalMoves: [19, 20],
    hasLegalMove: true,
    isTerminal: false,
    discCounts: { black: 2, white: 2 },
    result: null,
  };
}

function action(
  ply: number,
  actor: GameRecordAction["actor"],
  color: "black" | "white",
  played: GameRecordAction["action"],
): GameRecordAction {
  return {
    ply,
    actor,
    color,
    action: played,
    beforeSnapshot: snapshot(`${color}:before-${ply}`, color),
    afterSnapshot: snapshot(
      `${color === "black" ? "white" : "black"}:after-${ply}`,
      color === "black" ? "white" : "black",
    ),
  };
}

function record(
  actions: GameRecordAction[],
  config: GameRecordV1["config"] = {
    mode: "cpu",
    humanColor: "black",
    difficulty: 3,
    coachEnabled: true,
  },
): GameRecordV1 {
  return {
    version: 1,
    recordId: "record-1",
    config,
    initialSnapshot: snapshot("black:initial", "black"),
    actions,
    finalResult: { black: 35, white: 29, winner: "black" },
    completed: true,
  };
}

function analysis(
  sourceRecord: GameRecordV1,
  frameIndex: number,
  overrides: Partial<ReviewMoveAnalysis> = {},
): ReviewMoveAnalysis {
  const sourceAction = sourceRecord.actions[frameIndex - 1];
  if (sourceAction === undefined || sourceAction.action.kind !== "move") {
    throw new Error("analysis fixture requires a move action");
  }
  const candidate = {
    squareIndex: sourceAction.action.squareIndex,
    score: 8,
    scoreKind: "heuristic" as const,
    bound: "exact" as const,
    completedDepth: 4,
    exact: false,
    flippedCount: 1,
    opponentLegalMoveCount: 3,
    takesCorner: false,
    allowsOpponentCorner: false,
    avoidsCornerRisk: false,
    forcesPass: false,
    minimizesOpponentMobility: true,
  };
  return {
    recordId: sourceRecord.recordId,
    profileId: "review-v1",
    frameIndex,
    ply: sourceAction.ply,
    positionKey: sourceAction.beforeSnapshot.positionKey,
    sideToMove: sourceAction.color,
    actor: sourceAction.actor,
    playedAction: sourceAction.action,
    playedCandidate: candidate,
    bestCandidate: candidate,
    playedIsBest: true,
    comparable: true,
    scoreGap: 0,
    legalMoveCount: 2,
    search: {
      score: 8,
      scoreKind: "heuristic",
      bound: "exact",
      completedDepth: 4,
      nodes: 100n,
      elapsedMs: 5,
      stopped: false,
      exact: false,
      candidateCount: 2,
    },
    explanation: {
      summary: "おすすめどおりの手です。",
      detail: "相手の置ける場所を少なく抑えました。",
      facts: ["playedBest"],
    },
    status: "completed",
    error: null,
    ...overrides,
  };
}

function status(
  sourceRecord: GameRecordV1,
  results: ReviewMoveAnalysis[],
  overrides: Partial<ReviewStatus> = {},
): ReviewStatus {
  return {
    phase: "completed",
    reviewId: "review-1",
    recordId: sourceRecord.recordId,
    profileId: "review-v1",
    totalCount: results.length,
    processedCount: results.length,
    succeededCount: results.length,
    failedCount: 0,
    forcedCount: 0,
    cacheHitCount: 0,
    currentFrameIndex: null,
    results,
    importantMoments: [],
    totalElapsedMs: 10,
    maxFrameElapsedMs: 10,
    ...overrides,
  };
}

describe("review presentation", () => {
  it("replays the initial and after-action snapshots without rebuilding rules", () => {
    const source = record([action(1, "human", "black", { kind: "move", squareIndex: 19 })]);

    expect(snapshotAtFrame(source, 0)).toBe(source.initialSnapshot);
    expect(snapshotAtFrame(source, 1)).toBe(source.actions[0]?.afterSnapshot);
    expect(snapshotAtFrame(source, 99)).toBe(source.actions[0]?.afterSnapshot);
  });

  it("shows played, recommended, and combined markers", () => {
    const source = record([action(1, "human", "black", { kind: "move", squareIndex: 19 })]);
    const playedOnly = markersForFrame(source, null, 1);
    const alternative = analysis(source, 1, {
      playedIsBest: false,
      bestCandidate: {
        ...analysis(source, 1).bestCandidate!,
        squareIndex: 20,
      },
    });

    expect(playedOnly).toEqual([
      expect.objectContaining({ squareIndex: 19, kind: "played", label: "実" }),
    ]);
    expect(markersForFrame(source, status(source, [alternative]), 1)).toEqual([
      expect.objectContaining({ squareIndex: 19, kind: "played" }),
      expect.objectContaining({ squareIndex: 20, kind: "recommended" }),
    ]);
    expect(
      markersForFrame(source, status(source, [analysis(source, 1)]), 1),
    ).toEqual([
      expect.objectContaining({ squareIndex: 19, kind: "both", label: "✓" }),
    ]);
  });

  it("rejects analysis whose record or position facts are stale", () => {
    const source = record([action(1, "human", "black", { kind: "move", squareIndex: 19 })]);
    const stale = analysis(source, 1, { positionKey: "black:other-position" });
    const staleProfile = analysis(source, 1, { profileId: "review-other" });

    expect(findFreshAnalysis(source, status(source, [stale]), 1)).toBeNull();
    expect(
      findFreshAnalysis(source, status(source, [staleProfile]), 1),
    ).toBeNull();
    expect(presentFrame(source, status(source, [stale]), 1).state).toBe(
      "unavailable",
    );
  });

  it("uses gentle copy for pass, forced, failure, and incomparable results", () => {
    const passRecord = record([action(1, "human", "black", { kind: "pass" })]);
    expect(presentFrame(passRecord, null, 1).summary).toBe(
      "置ける場所がなかったため、パスになりました。",
    );

    const moveRecord = record([action(1, "human", "black", { kind: "move", squareIndex: 19 })]);
    const forced = analysis(moveRecord, 1, {
      status: "forced",
      legalMoveCount: 1,
      search: null,
    });
    expect(presentFrame(moveRecord, status(moveRecord, [forced]), 1)).toEqual(
      expect.objectContaining({
        state: "forced",
        summary: "ここは置ける場所が1か所だけでした。",
      }),
    );

    const failed = analysis(moveRecord, 1, {
      status: "failed",
      playedCandidate: null,
      bestCandidate: null,
      playedIsBest: null,
      comparable: false,
      search: null,
      error: "search failed",
    });
    expect(presentFrame(moveRecord, status(moveRecord, [failed]), 1).summary).toContain(
      "棋譜はそのまま見ることができます",
    );

    const incomparable = analysis(moveRecord, 1, {
      playedIsBest: false,
      comparable: false,
      scoreGap: null,
    });
    expect(
      presentFrame(moveRecord, status(moveRecord, [incomparable]), 1).summary,
    ).toBe(
      "おすすめ手は確認できましたが、実際の手との評価差は正確に比べられませんでした。",
    );
  });

  it("analyzes only human moves in CPU games and both colors locally", () => {
    const actions = [
      action(1, "human", "black", { kind: "move", squareIndex: 19 }),
      action(2, "cpu", "white", { kind: "move", squareIndex: 20 }),
      action(3, "human", "black", { kind: "pass" }),
    ];

    expect(countReviewTargets(record(actions))).toBe(1);
    expect(
      countReviewTargets(record(actions, { mode: "twoPlayers" })),
    ).toBe(2);
    expect(presentFrame(record(actions), null, 2).state).toBe("notTargeted");
  });

  it("announces partial, completed, failed, and cancelled progress", () => {
    const source = record([action(1, "human", "black", { kind: "move", squareIndex: 19 })]);
    const complete = status(source, [analysis(source, 1)]);

    expect(reviewProgressText({ ...complete, phase: "partial" }, 1, false)).toContain(
      "完了した手から",
    );
    expect(reviewProgressText(complete, 1, false)).toContain("解析が完了");
    expect(
      reviewProgressText({ ...complete, phase: "partiallyFailed" }, 1, false),
    ).toContain("一部の手");
    expect(
      reviewProgressText({ ...complete, phase: "cancelled" }, 1, false),
    ).toContain("解析を停止");
    expect(reviewProgressText(null, 1, true)).toContain("棋譜はそのまま");
  });
});
