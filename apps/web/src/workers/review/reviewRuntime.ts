import type {
  WasmCore,
  WasmEvaluationArtifact,
  WasmPosition,
} from "@vibe-othello/wasm-core";

import {
  REVIEW_PROFILE,
  REVIEW_PROFILE_ID,
} from "../../domain/difficultyProfiles";
import type { GameConfig } from "../../domain/game";
import { analyzePosition } from "../analysis/positionAnalysis";
import type {
  BoardSnapshot,
  GameRecordAction,
  GameRecordActor,
  GameRecordV1,
  PositionAnalysis,
  ReviewCandidate,
  ReviewStatus,
} from "../protocol";
import {
  loadCoreFromAssets,
  loadDefaultEvaluationArtifact,
} from "../runtimeAssets";
import { boardSnapshotFromQuery } from "../snapshot";
import {
  failedReviewAnalysis,
  forcedReviewAnalysis,
  reviewAnalysisFromPosition,
  selectImportantMoments,
} from "./reviewAnalysis";

interface ReviewTarget {
  frameIndex: number;
  action: GameRecordAction & { action: { kind: "move"; squareIndex: number } };
  position: WasmPosition;
}

interface PreparedReview {
  record: GameRecordV1;
  targets: ReviewTarget[];
  forcedResults: ReviewStatus["results"];
  totalCount: number;
}

interface ReviewJob {
  reviewId: string;
  recordId: string;
  cancelled: boolean;
}

export interface ReviewRuntimeOptions {
  loadCore?: () => Promise<WasmCore>;
  loadEvaluationArtifact?: (
    engine: WasmCore,
  ) => Promise<WasmEvaluationArtifact>;
  newReviewId?: () => string;
  yieldControl?: () => Promise<void>;
  now?: () => number;
}

export class ReviewRuntime {
  private readonly loadCore: () => Promise<WasmCore>;
  private readonly loadEvaluationArtifact: (
    engine: WasmCore,
  ) => Promise<WasmEvaluationArtifact>;
  private readonly newReviewId: () => string;
  private readonly yieldControl: () => Promise<void>;
  private readonly now: () => number;
  private core: WasmCore | null = null;
  private artifact: WasmEvaluationArtifact | null = null;
  private artifactPromise: Promise<WasmEvaluationArtifact> | null = null;
  private activeJob: ReviewJob | null = null;
  private status: ReviewStatus = idleReviewStatus();
  private readonly cache = new Map<string, PositionAnalysis>();

  constructor({
    loadCore = loadCoreFromAssets,
    loadEvaluationArtifact = loadDefaultEvaluationArtifact,
    newReviewId = createReviewId,
    yieldControl = yieldToEventLoop,
    now = () => performance.now(),
  }: ReviewRuntimeOptions = {}) {
    this.loadCore = loadCore;
    this.loadEvaluationArtifact = loadEvaluationArtifact;
    this.newReviewId = newReviewId;
    this.yieldControl = yieldControl;
    this.now = now;
  }

  async startReview(inputRecord: GameRecordV1): Promise<ReviewStatus> {
    const engine = await this.getCore();
    const record = structuredClone(inputRecord);
    const prepared = prepareReview(engine, record);
    const reviewId = this.newReviewId();
    if (reviewId.trim() === "") {
      throw new Error("Review id must not be empty.");
    }

    if (this.activeJob !== null) {
      this.activeJob.cancelled = true;
    }
    const job: ReviewJob = {
      reviewId,
      recordId: record.recordId,
      cancelled: false,
    };
    this.activeJob = job;
    this.status = {
      phase: "queued",
      reviewId,
      recordId: record.recordId,
      profileId: REVIEW_PROFILE_ID,
      totalCount: prepared.totalCount,
      processedCount: prepared.forcedResults.length,
      succeededCount: prepared.forcedResults.length,
      failedCount: 0,
      forcedCount: prepared.forcedResults.length,
      cacheHitCount: 0,
      currentFrameIndex: null,
      results: [...prepared.forcedResults],
      importantMoments: [],
      totalElapsedMs: 0,
      maxFrameElapsedMs: 0,
    };
    const queuedStatus = cloneStatus(this.status);
    void this.runJob(job, prepared.targets);
    return queuedStatus;
  }

  getReviewStatus(reviewId?: string, recordId?: string): ReviewStatus {
    this.assertFreshRequest(reviewId, recordId);
    return cloneStatus(this.status);
  }

  cancelReview(reviewId: string, recordId: string): ReviewStatus {
    this.assertFreshRequest(reviewId, recordId);
    if (this.status.phase === "idle") {
      return cloneStatus(this.status);
    }
    if (this.activeJob !== null) {
      this.activeJob.cancelled = true;
      this.activeJob = null;
    }
    if (!isFinished(this.status.phase)) {
      this.status.phase = "cancelled";
      this.status.currentFrameIndex = null;
    }
    return cloneStatus(this.status);
  }

  private async runJob(job: ReviewJob, targets: ReviewTarget[]): Promise<void> {
    await this.yieldControl();
    if (!this.isActive(job)) return;

    if (targets.length === 0) {
      this.finish(job);
      return;
    }

    let engine: WasmCore;
    let artifact: WasmEvaluationArtifact;
    try {
      engine = await this.getCore();
      artifact = await this.getArtifact(engine);
    } catch (error) {
      await this.failRemainingTargets(job, targets, error);
      this.finish(job);
      return;
    }

    for (const target of targets) {
      if (!this.isActive(job)) return;
      this.status.phase =
        this.status.processedCount === 0 ? "analyzing" : "partial";
      this.status.currentFrameIndex = target.frameIndex;
      const startedAt = this.now();
      try {
        const cacheKey = reviewCacheKey(
          job.recordId,
          target.action.beforeSnapshot.positionKey,
        );
        let analysis = this.cache.get(cacheKey);
        if (analysis === undefined) {
          analysis = analyzePosition(
            engine,
            artifact,
            target.position,
            REVIEW_PROFILE,
            64,
          );
          if (
            analysis.positionKey !== target.action.beforeSnapshot.positionKey
          ) {
            throw new Error("Review analysis returned a stale position.");
          }
          this.cache.set(cacheKey, analysis);
        } else {
          this.status.cacheHitCount += 1;
        }
        if (!this.isActive(job)) return;
        this.status.results.push(
          reviewAnalysisFromPosition(
            job.recordId,
            REVIEW_PROFILE_ID,
            target.frameIndex,
            target.action,
            analysis,
          ),
        );
        this.status.succeededCount += 1;
      } catch (error) {
        if (!this.isActive(job)) return;
        this.status.results.push(
          failedReviewAnalysis(
            job.recordId,
            REVIEW_PROFILE_ID,
            target.frameIndex,
            target.action,
            error,
          ),
        );
        this.status.failedCount += 1;
      }

      const elapsedMs = Math.max(0, this.now() - startedAt);
      this.status.totalElapsedMs += elapsedMs;
      this.status.maxFrameElapsedMs = Math.max(
        this.status.maxFrameElapsedMs,
        elapsedMs,
      );
      this.status.processedCount += 1;
      this.status.currentFrameIndex = null;
      this.status.results.sort((left, right) => left.frameIndex - right.frameIndex);
      this.status.importantMoments = selectImportantMoments(this.status.results);

      if (this.status.processedCount < this.status.totalCount) {
        this.status.phase = "partial";
        await this.yieldControl();
      }
    }

    this.finish(job);
  }

  private async failRemainingTargets(
    job: ReviewJob,
    targets: readonly ReviewTarget[],
    error: unknown,
  ): Promise<void> {
    for (const target of targets) {
      if (!this.isActive(job)) return;
      this.status.phase =
        this.status.processedCount === 0 ? "analyzing" : "partial";
      this.status.currentFrameIndex = target.frameIndex;
      this.status.results.push(
        failedReviewAnalysis(
          job.recordId,
          REVIEW_PROFILE_ID,
          target.frameIndex,
          target.action,
          error,
        ),
      );
      this.status.failedCount += 1;
      this.status.processedCount += 1;
      this.status.currentFrameIndex = null;
      this.status.results.sort((left, right) => left.frameIndex - right.frameIndex);
      if (this.status.processedCount < this.status.totalCount) {
        await this.yieldControl();
      }
    }
  }

  private finish(job: ReviewJob): void {
    if (!this.isActive(job)) return;
    this.status.phase =
      this.status.failedCount === 0 ? "completed" : "partiallyFailed";
    this.status.currentFrameIndex = null;
    this.status.importantMoments = selectImportantMoments(this.status.results);
    this.activeJob = null;
  }

  private isActive(job: ReviewJob): boolean {
    return this.activeJob === job && !job.cancelled;
  }

  private assertFreshRequest(reviewId?: string, recordId?: string): void {
    if (this.status.phase === "idle") {
      if (reviewId !== undefined || recordId !== undefined) {
        throw new Error("No review analysis is active.");
      }
      return;
    }
    if (
      (reviewId !== undefined && reviewId !== this.status.reviewId) ||
      (recordId !== undefined && recordId !== this.status.recordId)
    ) {
      throw new Error("Review request is stale.");
    }
  }

  private async getCore(): Promise<WasmCore> {
    if (this.core === null) {
      this.core = await this.loadCore();
    }
    return this.core;
  }

  private async getArtifact(engine: WasmCore): Promise<WasmEvaluationArtifact> {
    if (this.artifact !== null) return this.artifact;
    if (this.artifactPromise === null) {
      this.artifactPromise = this.loadEvaluationArtifact(engine)
        .then((artifact) => {
          this.artifact = artifact;
          return artifact;
        })
        .catch((error: unknown) => {
          this.artifactPromise = null;
          throw error;
        });
    }
    return this.artifactPromise;
  }
}

function prepareReview(engine: WasmCore, record: GameRecordV1): PreparedReview {
  validateRecordHeader(record);
  let position = engine.initialPosition();
  let currentSnapshot = boardSnapshotFromQuery(
    position,
    engine.queryPosition(position),
  );
  assertSnapshotMatches(currentSnapshot, record.initialSnapshot, "initial");

  const targets: ReviewTarget[] = [];
  const forcedResults: ReviewStatus["results"] = [];
  let totalCount = 0;

  record.actions.forEach((action, index) => {
    const frameIndex = index + 1;
    if (action.ply !== frameIndex) {
      throw new Error("Game record plies must be contiguous.");
    }
    if (currentSnapshot.isTerminal) {
      throw new Error("Game record contains an action after the terminal position.");
    }
    assertSnapshotMatches(
      currentSnapshot,
      action.beforeSnapshot,
      `before ply ${action.ply}`,
    );
    validateRecordedActor(record.config, action);
    if (action.color !== position.sideToMove) {
      throw new Error(`Game record color does not match ply ${action.ply}.`);
    }

    const positionBefore = { ...position };
    const eligible = action.actor !== "cpu" && action.action.kind === "move";
    const applied =
      action.action.kind === "move"
        ? engine.applyMove(position, action.action.squareIndex)
        : engine.applyPass(position);
    const afterSnapshot = boardSnapshotFromQuery(applied.position, applied);
    assertSnapshotMatches(
      afterSnapshot,
      action.afterSnapshot,
      `after ply ${action.ply}`,
    );

    if (eligible && action.action.kind === "move") {
      totalCount += 1;
      const moveAction = action as ReviewTarget["action"];
      if (currentSnapshot.legalMoves.length === 1) {
        forcedResults.push(
          forcedReviewAnalysis(
            record.recordId,
            REVIEW_PROFILE_ID,
            frameIndex,
            moveAction,
            forcedCandidate(action.action.squareIndex, applied),
          ),
        );
      } else {
        targets.push({
          frameIndex,
          action: moveAction,
          position: positionBefore,
        });
      }
    }

    position = applied.position;
    currentSnapshot = afterSnapshot;
  });

  if (!currentSnapshot.isTerminal || currentSnapshot.result === null) {
    throw new Error("Completed game record does not end in a terminal position.");
  }
  if (JSON.stringify(currentSnapshot.result) !== JSON.stringify(record.finalResult)) {
    throw new Error("Game record final result does not match its terminal position.");
  }

  return { record, targets, forcedResults, totalCount };
}

function validateRecordHeader(record: GameRecordV1): void {
  if (
    record.version !== 1 ||
    record.recordId.trim() === "" ||
    !record.completed ||
    record.finalResult === null
  ) {
    throw new Error("Review analysis requires a completed GameRecordV1.");
  }
}

function validateRecordedActor(
  config: GameConfig,
  action: GameRecordAction,
): void {
  const expected = actorForSide(config, action.color);
  if (action.actor !== expected) {
    throw new Error(`Game record actor does not match ply ${action.ply}.`);
  }
}

function actorForSide(
  config: GameConfig,
  color: "black" | "white",
): GameRecordActor {
  if (config.mode === "cpu") {
    return color === config.humanColor ? "human" : "cpu";
  }
  return color === "black" ? "localBlack" : "localWhite";
}

function forcedCandidate(
  squareIndex: number,
  applied: ReturnType<WasmCore["applyMove"]>,
): ReviewCandidate {
  const cornerMask =
    (1n << 0n) | (1n << 7n) | (1n << 56n) | (1n << 63n);
  return {
    squareIndex,
    score: null,
    scoreKind: null,
    bound: null,
    completedDepth: null,
    exact: false,
    flippedCount: bitCount(applied.flipped),
    opponentLegalMoveCount: bitCount(applied.legalMoves),
    takesCorner: ((1n << BigInt(squareIndex)) & cornerMask) !== 0n,
    allowsOpponentCorner: (applied.legalMoves & cornerMask) !== 0n,
    avoidsCornerRisk: false,
    forcesPass: !applied.hasLegalMove && !applied.isTerminal,
    minimizesOpponentMobility: true,
  };
}

function assertSnapshotMatches(
  actual: BoardSnapshot,
  recorded: BoardSnapshot,
  description: string,
): void {
  if (
    actual.positionKey !== recorded.positionKey ||
    actual.sideToMove !== recorded.sideToMove ||
    actual.hasLegalMove !== recorded.hasLegalMove ||
    actual.isTerminal !== recorded.isTerminal ||
    actual.cells.some((cell, index) => cell !== recorded.cells[index]) ||
    actual.legalMoves.length !== recorded.legalMoves.length ||
    actual.legalMoves.some((move, index) => move !== recorded.legalMoves[index]) ||
    actual.discCounts.black !== recorded.discCounts.black ||
    actual.discCounts.white !== recorded.discCounts.white ||
    JSON.stringify(actual.result) !== JSON.stringify(recorded.result)
  ) {
    throw new Error(`Game record ${description} snapshot does not match engine replay.`);
  }
}

function reviewCacheKey(recordId: string, positionKey: string): string {
  return `${recordId}|${positionKey}|${REVIEW_PROFILE_ID}`;
}

function bitCount(bits: bigint): number {
  let remaining = bits;
  let count = 0;
  while (remaining !== 0n) {
    remaining &= remaining - 1n;
    count += 1;
  }
  return count;
}

function idleReviewStatus(): ReviewStatus {
  return {
    phase: "idle",
    reviewId: null,
    recordId: null,
    profileId: REVIEW_PROFILE_ID,
    totalCount: 0,
    processedCount: 0,
    succeededCount: 0,
    failedCount: 0,
    forcedCount: 0,
    cacheHitCount: 0,
    currentFrameIndex: null,
    results: [],
    importantMoments: [],
    totalElapsedMs: 0,
    maxFrameElapsedMs: 0,
  };
}

function cloneStatus(status: ReviewStatus): ReviewStatus {
  return structuredClone(status);
}

function isFinished(phase: ReviewStatus["phase"]): boolean {
  return (
    phase === "completed" ||
    phase === "partiallyFailed" ||
    phase === "cancelled"
  );
}

function createReviewId(): string {
  return globalThis.crypto.randomUUID();
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}
