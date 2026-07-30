import type {
  WasmApplyMoveResult,
  WasmCore,
  WasmEvaluationArtifact,
  WasmPosition,
  WasmPositionQuery,
  WasmRootAnalysisResult,
} from "@vibe-othello/wasm-core";
import { describe, expect, it, vi } from "vitest";

import type {
  GameRecordAction,
  GameRecordV1,
  ReviewStatus,
} from "../protocol";
import { boardSnapshotFromQuery, positionKeyFromPosition } from "../snapshot";
import { ReviewRuntime } from "./reviewRuntime";

const p0: WasmPosition = { player: 1n, opponent: 2n, sideToMove: "black" };
const p1: WasmPosition = { player: 4n, opponent: 3n, sideToMove: "white" };
const p2: WasmPosition = { player: 8n, opponent: 7n, sideToMove: "black" };
const p3: WasmPosition = { player: 0n, opponent: 15n, sideToMove: "white" };
const alt0: WasmPosition = { player: 16n, opponent: 3n, sideToMove: "white" };
const alt1: WasmPosition = { player: 32n, opponent: 7n, sideToMove: "black" };

describe("ReviewRuntime", () => {
  it("replays once through the engine and analyzes both local sides while skipping forced search", async () => {
    const fixture = reviewFixture("twoPlayers");
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact: async () => fixture.artifact,
      newReviewId: () => "review-local",
    });

    const queued = await runtime.startReview(fixture.record);
    expect(queued).toMatchObject({
      phase: "queued",
      totalCount: 3,
      processedCount: 1,
      forcedCount: 1,
    });
    const completed = await waitForFinished(runtime, queued);

    expect(completed).toMatchObject({
      phase: "completed",
      processedCount: 3,
      succeededCount: 3,
      failedCount: 0,
    });
    expect(completed.results.map((result) => [result.frameIndex, result.status]))
      .toEqual([
        [1, "completed"],
        [2, "completed"],
        [3, "forced"],
      ]);
    expect(fixture.analyzeRootMoves).toHaveBeenCalledTimes(2);
    expect(fixture.analyzeRootMoves).toHaveBeenCalledWith(
      expect.anything(),
      {
        limits: { maxDepth: 4, maxNodes: 100_000, maxTimeMs: 100 },
        preset: "normal",
        exactEndgameEmpties: 0,
      },
      64,
    );
  });

  it("analyzes only human moves in a CPU record", async () => {
    const fixture = reviewFixture("cpu");
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact: async () => fixture.artifact,
      newReviewId: () => "review-cpu",
    });

    const queued = await runtime.startReview(fixture.record);
    const completed = await waitForFinished(runtime, queued);

    expect(completed.totalCount).toBe(2);
    expect(completed.results.map((result) => result.frameIndex)).toEqual([1, 3]);
    expect(fixture.analyzeRootMoves).toHaveBeenCalledOnce();
  });

  it("selects only the human White moves when the CPU plays Black", async () => {
    const fixture = reviewFixture("cpu");
    fixture.record.config = {
      mode: "cpu",
      humanColor: "white",
      difficulty: 5,
      coachEnabled: false,
    };
    fixture.record.actions[0]!.actor = "cpu";
    fixture.record.actions[1]!.actor = "human";
    fixture.record.actions[2]!.actor = "cpu";
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact: async () => fixture.artifact,
      newReviewId: () => "review-cpu-white",
    });

    const queued = await runtime.startReview(fixture.record);
    const completed = await waitForFinished(runtime, queued);

    expect(completed.totalCount).toBe(1);
    expect(completed.results.map((result) => result.frameIndex)).toEqual([2]);
    expect(fixture.analyzeRootMoves).toHaveBeenCalledOnce();
  });

  it("replays a recorded pass through the engine without searching it", async () => {
    const fixture = passReviewFixture();
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact: async () => fixture.artifact,
      newReviewId: () => "review-pass",
    });

    const queued = await runtime.startReview(fixture.record);
    const completed = await waitForFinished(runtime, queued);

    expect(fixture.applyPass).toHaveBeenCalledOnce();
    expect(fixture.analyzeRootMoves).toHaveBeenCalledOnce();
    expect(completed.totalCount).toBe(2);
    expect(completed.results.map((result) => result.frameIndex)).toEqual([1, 3]);
  });

  it("continues after one position fails and reports partial failure", async () => {
    const fixture = reviewFixture("twoPlayers");
    fixture.analyzeRootMoves.mockImplementation(
      (position: WasmPosition) => {
        if (positionKeyFromPosition(position) === positionKeyFromPosition(p1)) {
          throw new Error("one frame failed");
        }
        return rootResult(position);
      },
    );
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact: async () => fixture.artifact,
      newReviewId: () => "review-partial",
    });

    const queued = await runtime.startReview(fixture.record);
    const completed = await waitForFinished(runtime, queued);

    expect(completed).toMatchObject({
      phase: "partiallyFailed",
      processedCount: 3,
      succeededCount: 2,
      failedCount: 1,
    });
    expect(completed.results.find((result) => result.frameIndex === 2))
      .toMatchObject({ status: "failed", error: "one frame failed" });
  });

  it("publishes a partial result before continuing to the next position", async () => {
    const fixture = reviewFixture("twoPlayers");
    const releases: Array<() => void> = [];
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact: async () => fixture.artifact,
      newReviewId: () => "review-progress",
      yieldControl: () =>
        new Promise<void>((resolve) => {
          releases.push(resolve);
        }),
    });

    const queued = await runtime.startReview(fixture.record);
    expect(queued).toMatchObject({ phase: "queued", processedCount: 1 });
    expect(releases).toHaveLength(1);
    releases.shift()?.();

    await vi.waitFor(() => {
      expect(
        runtime.getReviewStatus("review-progress", fixture.record.recordId),
      ).toMatchObject({
        phase: "partial",
        processedCount: 2,
        succeededCount: 2,
      });
    });
    const partial = runtime.getReviewStatus(
      "review-progress",
      fixture.record.recordId,
    );
    expect(partial.results.map((result) => result.frameIndex)).toEqual([1, 3]);
    expect(releases).toHaveLength(1);
    releases.shift()?.();

    await expectFinished(runtime, queued);
  });

  it("fails one job once when the artifact cannot load and retries on the next job", async () => {
    const fixture = reviewFixture("twoPlayers");
    const loadEvaluationArtifact = vi
      .fn()
      .mockRejectedValueOnce(new Error("artifact missing"))
      .mockResolvedValue(fixture.artifact);
    let reviewAttempt = 0;
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact,
      newReviewId: () => `review-no-artifact-${++reviewAttempt}`,
    });

    const queued = await runtime.startReview(fixture.record);
    const completed = await waitForFinished(runtime, queued);

    expect(completed).toMatchObject({
      phase: "partiallyFailed",
      processedCount: 3,
      succeededCount: 1,
      failedCount: 2,
    });
    expect(completed.results.find((result) => result.frameIndex === 1))
      .toMatchObject({ status: "failed", error: "artifact missing" });
    expect(completed.results.find((result) => result.frameIndex === 2))
      .toMatchObject({ status: "failed", error: "artifact missing" });
    expect(loadEvaluationArtifact).toHaveBeenCalledOnce();

    const retryQueued = await runtime.startReview(fixture.record);
    const retried = await waitForFinished(runtime, retryQueued);

    expect(retried).toMatchObject({
      phase: "completed",
      processedCount: 3,
      succeededCount: 3,
      failedCount: 0,
    });
    expect(loadEvaluationArtifact).toHaveBeenCalledTimes(2);
  });

  it("cancels before the next finite search and rejects stale lifecycle ids", async () => {
    const fixture = reviewFixture("twoPlayers");
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact: async () => fixture.artifact,
      newReviewId: () => "review-cancel",
    });

    const queued = await runtime.startReview(fixture.record);
    const cancelled = runtime.cancelReview("review-cancel", fixture.record.recordId);

    expect(cancelled.phase).toBe("cancelled");
    expect(() => runtime.getReviewStatus("stale", fixture.record.recordId)).toThrow(
      "Review request is stale.",
    );
    await new Promise((resolve) => globalThis.setTimeout(resolve, 5));
    expect(fixture.analyzeRootMoves).not.toHaveBeenCalled();
    expect(runtime.getReviewStatus(queued.reviewId ?? undefined, queued.recordId ?? undefined).phase)
      .toBe("cancelled");
  });

  it("reuses successful position analysis only for the same record and profile", async () => {
    const fixture = reviewFixture("twoPlayers");
    const ids = ["review-first", "review-second"];
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact: async () => fixture.artifact,
      newReviewId: () => ids.shift() ?? "unexpected",
    });

    const first = await runtime.startReview(fixture.record);
    await waitForFinished(runtime, first);
    const second = await runtime.startReview(fixture.record);
    const completed = await waitForFinished(runtime, second);

    expect(fixture.analyzeRootMoves).toHaveBeenCalledTimes(2);
    expect(completed.cacheHitCount).toBe(2);
  });

  it("rejects a stale or incomplete replay before starting analysis", async () => {
    const fixture = reviewFixture("twoPlayers");
    const runtime = new ReviewRuntime({
      loadCore: async () => fixture.engine,
      loadEvaluationArtifact: async () => fixture.artifact,
    });
    const invalid = structuredClone(fixture.record);
    invalid.actions[1]!.beforeSnapshot.positionKey = "white:stale";

    await expect(runtime.startReview(invalid)).rejects.toThrow(
      "snapshot does not match engine replay",
    );
    await expect(
      runtime.startReview({ ...fixture.record, completed: false }),
    ).rejects.toThrow("completed GameRecordV1");
  });
});

async function waitForFinished(
  runtime: ReviewRuntime,
  started: ReviewStatus,
): Promise<ReviewStatus> {
  let status = started;
  await vi.waitFor(() => {
    status = runtime.getReviewStatus(
      started.reviewId ?? undefined,
      started.recordId ?? undefined,
    );
    expect(["completed", "partiallyFailed"]).toContain(status.phase);
  });
  return status;
}

async function expectFinished(
  runtime: ReviewRuntime,
  started: ReviewStatus,
): Promise<void> {
  await vi.waitFor(() => {
    expect(
      runtime.getReviewStatus(
        started.reviewId ?? undefined,
        started.recordId ?? undefined,
      ).phase,
    ).toBe("completed");
  });
}

function reviewFixture(mode: "twoPlayers" | "cpu") {
  const queries = new Map<string, WasmPositionQuery>([
    [positionKeyFromPosition(p0), query([19, 20])],
    [positionKeyFromPosition(p1), query([18, 26])],
    [positionKeyFromPosition(p2), query([17])],
    [positionKeyFromPosition(p3), query([], true)],
    [positionKeyFromPosition(alt0), query([1, 2, 3])],
    [positionKeyFromPosition(alt1), query([4, 5])],
  ]);
  const transitions = new Map<string, WasmPosition>([
    [transitionKey(p0, 19), p1],
    [transitionKey(p0, 20), alt0],
    [transitionKey(p1, 18), p2],
    [transitionKey(p1, 26), alt1],
    [transitionKey(p2, 17), p3],
  ]);
  const queryPosition = vi.fn((position: WasmPosition) => {
    const found = queries.get(positionKeyFromPosition(position));
    if (found === undefined) throw new Error("unknown position query");
    return found;
  });
  const applyMove = vi.fn((position: WasmPosition, square: number) => {
    const next = transitions.get(transitionKey(position, square));
    if (next === undefined) throw new Error(`illegal fake move ${square}`);
    return {
      position: next,
      flipped: 1n << 1n,
      ...queryPosition(next),
    } satisfies WasmApplyMoveResult;
  });
  const engine = {
    initialPosition: vi.fn(() => p0),
    queryPosition,
    applyMove,
    applyPass: vi.fn(),
  } as unknown as WasmCore;
  const analyzeRootMoves = vi.fn((position: WasmPosition) => rootResult(position));
  const artifact = {
    analyzeRootMoves,
    chooseOpponentMove: vi.fn(),
    resetSearchSession: vi.fn(),
  } as unknown as WasmEvaluationArtifact;
  const snapshots = [p0, p1, p2, p3].map((position) =>
    boardSnapshotFromQuery(position, queryPosition(position)),
  );
  const actors =
    mode === "twoPlayers"
      ? (["localBlack", "localWhite", "localBlack"] as const)
      : (["human", "cpu", "human"] as const);
  const actions: GameRecordAction[] = [19, 18, 17].map((squareIndex, index) => ({
    ply: index + 1,
    actor: actors[index]!,
    color: index % 2 === 0 ? "black" : "white",
    action: { kind: "move", squareIndex },
    beforeSnapshot: snapshots[index]!,
    afterSnapshot: snapshots[index + 1]!,
  }));
  const record: GameRecordV1 = {
    version: 1,
    recordId: `record-${mode}`,
    config:
      mode === "twoPlayers"
        ? { mode: "twoPlayers" }
        : {
            mode: "cpu",
            humanColor: "black",
            difficulty: 5,
            coachEnabled: true,
          },
    initialSnapshot: snapshots[0]!,
    actions,
    finalResult: snapshots[3]!.result,
    completed: true,
  };
  return { engine, artifact, analyzeRootMoves, record };
}

function passReviewFixture() {
  const queries = new Map<string, WasmPositionQuery>([
    [positionKeyFromPosition(p0), query([19, 20])],
    [positionKeyFromPosition(p1), query([])],
    [positionKeyFromPosition(p2), query([17])],
    [positionKeyFromPosition(p3), query([], true)],
    [positionKeyFromPosition(alt0), query([1, 2])],
  ]);
  const queryPosition = vi.fn((position: WasmPosition) => {
    const found = queries.get(positionKeyFromPosition(position));
    if (found === undefined) throw new Error("unknown pass fixture position");
    return found;
  });
  const applyMove = vi.fn((position: WasmPosition, square: number) => {
    const key = transitionKey(position, square);
    const next =
      key === transitionKey(p0, 19)
        ? p1
        : key === transitionKey(p0, 20)
          ? alt0
          : key === transitionKey(p2, 17)
            ? p3
            : null;
    if (next === null) throw new Error(`illegal pass fixture move ${square}`);
    return {
      position: next,
      flipped: 2n,
      ...queryPosition(next),
    } satisfies WasmApplyMoveResult;
  });
  const applyPass = vi.fn(() => ({
    position: p2,
    flipped: 0n,
    ...queryPosition(p2),
  }));
  const engine = {
    initialPosition: vi.fn(() => p0),
    queryPosition,
    applyMove,
    applyPass,
  } as unknown as WasmCore;
  const analyzeRootMoves = vi.fn((position: WasmPosition) => rootResult(position));
  const artifact = { analyzeRootMoves } as unknown as WasmEvaluationArtifact;
  const snapshots = [p0, p1, p2, p3].map((position) =>
    boardSnapshotFromQuery(position, queryPosition(position)),
  );
  const record: GameRecordV1 = {
    version: 1,
    recordId: "record-pass",
    config: { mode: "twoPlayers" },
    initialSnapshot: snapshots[0]!,
    actions: [
      {
        ply: 1,
        actor: "localBlack",
        color: "black",
        action: { kind: "move", squareIndex: 19 },
        beforeSnapshot: snapshots[0]!,
        afterSnapshot: snapshots[1]!,
      },
      {
        ply: 2,
        actor: "localWhite",
        color: "white",
        action: { kind: "pass" },
        beforeSnapshot: snapshots[1]!,
        afterSnapshot: snapshots[2]!,
      },
      {
        ply: 3,
        actor: "localBlack",
        color: "black",
        action: { kind: "move", squareIndex: 17 },
        beforeSnapshot: snapshots[2]!,
        afterSnapshot: snapshots[3]!,
      },
    ],
    finalResult: snapshots[3]!.result,
    completed: true,
  };
  return { engine, artifact, analyzeRootMoves, applyPass, record };
}

function rootResult(position: WasmPosition): WasmRootAnalysisResult {
  const first = positionKeyFromPosition(position) === positionKeyFromPosition(p0);
  const candidates = first
    ? [rootMove(20, 5), rootMove(19, 1)]
    : [rootMove(18, 4), rootMove(26, 2)];
  return {
    hasBestMove: true,
    bestMoveSquare: candidates[0]!.square,
    isPass: false,
    score: candidates[0]!.score,
    completedDepth: 4,
    nodes: 100n,
    elapsedMs: 10,
    stopped: false,
    exact: false,
    probcutEnabled: false,
    scoreKind: "heuristic",
    bound: "exact",
    candidates,
  };
}

function rootMove(square: number, score: number) {
  return {
    square,
    score,
    completedDepth: 4,
    exact: false,
    bound: "exact" as const,
    scoreKind: "heuristic" as const,
  };
}

function query(squares: number[], terminal = false): WasmPositionQuery {
  return {
    legalMoves: squares.reduce((bits, square) => bits | (1n << BigInt(square)), 0n),
    hasLegalMove: squares.length > 0,
    isTerminal: terminal,
  };
}

function transitionKey(position: WasmPosition, square: number): string {
  return `${positionKeyFromPosition(position)}:${square}`;
}
