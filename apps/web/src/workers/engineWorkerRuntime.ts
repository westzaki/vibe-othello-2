import type {
  WasmCore,
  WasmEvaluationArtifact,
  WasmOpponentMoveResult,
  WasmPosition,
} from "@vibe-othello/wasm-core";

import { COACH_PROFILE, difficultyProfile } from "../domain/difficultyProfiles";
import type {
  BoardSnapshot,
  CoachAnalysisResult,
  CpuLevel,
  CpuMoveResult,
  CpuSearchSummary,
  EngineRequestPayload,
  PositionEvaluation,
} from "./protocol";
import { coachAnalysisFromPosition } from "./analysis/coachAnalysis";
import { analyzePosition } from "./analysis/positionAnalysis";
import {
  exactDiscDifferenceEvaluation,
  heuristicEvaluationFromRelativeScore,
} from "./positionEvaluation";
import {
  loadCoreFromAssets,
  loadDefaultEvaluationArtifact,
} from "./runtimeAssets";
import { boardSnapshotFromQuery, indexesFromBitboard } from "./snapshot";

type PositionEvaluationResult = { evaluation: PositionEvaluation };
type GameHistoryEntry = {
  kind: "move" | "pass";
  position: WasmPosition;
  gamePly: number;
};
export type EngineDispatchResult =
  | BoardSnapshot
  | CpuMoveResult
  | CoachAnalysisResult
  | PositionEvaluationResult;

export interface EngineRuntimeOptions {
  loadCore?: () => Promise<WasmCore>;
  loadEvaluationArtifact?: (
    engine: WasmCore,
  ) => Promise<WasmEvaluationArtifact>;
  newGameSeed?: () => bigint;
}

export class EngineRuntime {
  private readonly loadCore: () => Promise<WasmCore>;
  private readonly loadEvaluationArtifact: (
    engine: WasmCore,
  ) => Promise<WasmEvaluationArtifact>;
  private readonly newGameSeed: () => bigint;
  private core: WasmCore | null = null;
  private currentPosition: WasmPosition | null = null;
  private defaultEvaluationArtifact: WasmEvaluationArtifact | null = null;
  private defaultEvaluationArtifactPromise: Promise<WasmEvaluationArtifact> | null = null;
  private gameSeed: bigint;
  private gamePly = 0;
  private requestQueue: Promise<void> = Promise.resolve();
  private gameHistory: GameHistoryEntry[] = [];

  constructor({
    loadCore = loadCoreFromAssets,
    loadEvaluationArtifact = loadDefaultEvaluationArtifact,
    newGameSeed = createGameSeed,
  }: EngineRuntimeOptions = {}) {
    this.loadCore = loadCore;
    this.loadEvaluationArtifact = loadEvaluationArtifact;
    this.newGameSeed = newGameSeed;
    this.gameSeed = this.newGameSeed();
  }

  dispatch(request: EngineRequestPayload): Promise<EngineDispatchResult> {
    if (request.command === "evaluatePosition") {
      return this.execute(request);
    }

    const result = this.requestQueue.then(() => this.execute(request));
    this.requestQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async execute(
    request: EngineRequestPayload,
  ): Promise<EngineDispatchResult> {
    switch (request.command) {
      case "init":
        return this.initialize();
      case "reset":
        return this.reset();
      case "applyMove":
        return this.applyMove(request.squareIndex);
      case "applyPass":
        return this.applyPass();
      case "undo":
        return this.undo(request.targetSideToMove);
      case "cpuMove":
        return this.cpuMove(request.difficulty);
      case "analyzeCoach":
        return this.analyzeCoach();
      case "evaluatePosition":
        return this.evaluatePosition();
    }
  }

  private async initialize(): Promise<BoardSnapshot> {
    const engine = await this.getCore();
    if (this.currentPosition === null) {
      this.currentPosition = engine.initialPosition();
      this.gameSeed = this.newGameSeed();
      this.gamePly = 0;
      this.gameHistory = [];
    }
    return snapshotFromPosition(engine, this.currentPosition);
  }

  private async reset(): Promise<BoardSnapshot> {
    const engine = await this.getCore();
    this.defaultEvaluationArtifact?.resetSearchSession();
    this.currentPosition = engine.initialPosition();
    this.gameSeed = this.newGameSeed();
    this.gamePly = 0;
    this.gameHistory = [];
    return snapshotFromPosition(engine, this.currentPosition);
  }

  private async applyMove(squareIndex: number): Promise<BoardSnapshot> {
    const engine = await this.getCore();
    const position = this.ensureCurrentPosition(engine);

    const result = engine.applyMove(position, squareIndex);
    this.rememberPosition("move", position);
    this.currentPosition = result.position;
    this.gamePly += 1;
    return snapshotFromPosition(engine, this.currentPosition);
  }

  private async applyPass(): Promise<BoardSnapshot> {
    const engine = await this.getCore();
    const position = this.ensureCurrentPosition(engine);

    const result = engine.applyPass(position);
    this.rememberPosition("pass", position);
    this.currentPosition = result.position;
    this.gamePly += 1;
    return snapshotFromPosition(engine, this.currentPosition);
  }

  private async cpuMove(difficulty: CpuLevel): Promise<CpuMoveResult> {
    const engine = await this.getCore();
    const positionBefore = this.ensureCurrentPosition(engine);
    const queryBefore = engine.queryPosition(positionBefore);
    if (queryBefore.isTerminal) {
      throw new Error("Cannot run CPU move on a terminal position.");
    }

    const sideToMoveBefore = positionBefore.sideToMove;
    if (!queryBefore.hasLegalMove) {
      const passResult = engine.applyPass(positionBefore);
      this.rememberPosition("pass", positionBefore);
      this.currentPosition = passResult.position;
      this.gamePly += 1;
      return {
        snapshot: boardSnapshotFromQuery(passResult.position, passResult),
        cpuMove: {
          sideToMoveBefore,
          kind: "pass",
          squareIndex: null,
          search: null,
        },
      };
    }

    const artifact = await this.getDefaultEvaluationArtifact(engine);
    const profile = difficultyProfile(difficulty);
    const searchResult = artifact.chooseOpponentMove(
      positionBefore,
      profile.engine,
      this.gameSeed,
      this.gamePly,
    );
    if (!searchResult.hasBestMove) {
      throw new Error("CPU search did not return a best move.");
    }

    const search = searchSummaryFromResult(searchResult);
    if (searchResult.isPass) {
      const passResult = engine.applyPass(positionBefore);
      this.rememberPosition("pass", positionBefore);
      this.currentPosition = passResult.position;
      this.gamePly += 1;
      return {
        snapshot: boardSnapshotFromQuery(passResult.position, passResult),
        cpuMove: {
          sideToMoveBefore,
          kind: "pass",
          squareIndex: null,
          search,
        },
      };
    }

    const squareIndex = searchResult.bestMoveSquare;
    if (
      squareIndex === null ||
      !Number.isInteger(squareIndex) ||
      squareIndex < 0 ||
      squareIndex >= 64
    ) {
      throw new Error("CPU search returned an invalid best move square.");
    }

    const legalMoves = indexesFromBitboard(queryBefore.legalMoves);
    if (!legalMoves.includes(squareIndex)) {
      throw new Error(`CPU search returned illegal move square ${squareIndex}.`);
    }

    const moveResult = engine.applyMove(positionBefore, squareIndex);
    this.rememberPosition("move", positionBefore);
    this.currentPosition = moveResult.position;
    this.gamePly += 1;
    return {
      snapshot: boardSnapshotFromQuery(moveResult.position, moveResult),
      cpuMove: {
        sideToMoveBefore,
        kind: "move",
        squareIndex,
        search,
      },
    };
  }

  private async undo(
    targetSideToMove?: "black" | "white",
  ): Promise<BoardSnapshot> {
    const engine = await this.getCore();
    let historyIndex = -1;
    for (let index = this.gameHistory.length - 1; index >= 0; index -= 1) {
      const entry = this.gameHistory[index];
      if (
        entry.kind === "move" &&
        (targetSideToMove === undefined ||
          entry.position.sideToMove === targetSideToMove)
      ) {
        historyIndex = index;
        break;
      }
    }
    if (historyIndex < 0) {
      throw new Error("There is no move to undo.");
    }

    const entry = this.gameHistory[historyIndex];
    this.currentPosition = { ...entry.position };
    this.gamePly = entry.gamePly;
    this.gameHistory.splice(historyIndex);
    this.defaultEvaluationArtifact?.resetSearchSession();
    return snapshotFromPosition(engine, this.currentPosition);
  }

  private rememberPosition(
    kind: GameHistoryEntry["kind"],
    position: WasmPosition,
  ): void {
    this.gameHistory.push({
      kind,
      position: { ...position },
      gamePly: this.gamePly,
    });
  }

  private async analyzeCoach(): Promise<CoachAnalysisResult> {
    const engine = await this.getCore();
    const position = this.ensureCurrentPosition(engine);
    const artifact = await this.getDefaultEvaluationArtifact(engine);
    const analysis = analyzePosition(engine, artifact, position, COACH_PROFILE, 2);

    return {
      snapshot: snapshotFromPosition(engine, position),
      coachAnalysis: coachAnalysisFromPosition(analysis),
    };
  }

  private async evaluatePosition(): Promise<PositionEvaluationResult> {
    const engine = await this.getCore();
    const position = { ...this.ensureCurrentPosition(engine) };
    const snapshot = snapshotFromPosition(engine, position);

    if (snapshot.isTerminal) {
      return {
        evaluation: exactDiscDifferenceEvaluation(
          position,
          snapshot.discCounts.black,
          snapshot.discCounts.white,
        ),
      };
    }

    const artifact = await this.getDefaultEvaluationArtifact(engine);
    return {
      evaluation: heuristicEvaluationFromRelativeScore(
        position,
        artifact.evaluatePosition(position),
      ),
    };
  }

  private async getCore(): Promise<WasmCore> {
    if (this.core !== null) {
      return this.core;
    }

    this.core = await this.loadCore();
    return this.core;
  }

  private ensureCurrentPosition(engine: WasmCore): WasmPosition {
    if (this.currentPosition === null) {
      this.currentPosition = engine.initialPosition();
    }
    return this.currentPosition;
  }

  private async getDefaultEvaluationArtifact(engine: WasmCore): Promise<WasmEvaluationArtifact> {
    if (this.defaultEvaluationArtifact !== null) {
      return this.defaultEvaluationArtifact;
    }

    if (this.defaultEvaluationArtifactPromise === null) {
      this.defaultEvaluationArtifactPromise = this.loadEvaluationArtifact(engine)
        .then((artifact) => {
          this.defaultEvaluationArtifact = artifact;
          return artifact;
        })
        .catch((error: unknown) => {
          this.defaultEvaluationArtifactPromise = null;
          throw error;
        });
    }

    return this.defaultEvaluationArtifactPromise;
  }
}

function snapshotFromPosition(engine: WasmCore, position: WasmPosition): BoardSnapshot {
  return boardSnapshotFromQuery(position, engine.queryPosition(position));
}

function searchSummaryFromResult(result: WasmOpponentMoveResult): CpuSearchSummary {
  return {
    score: result.score,
    scoreKind: result.scoreKind,
    bound: result.bound,
    completedDepth: result.completedDepth,
    nodes: result.nodes,
    elapsedMs: result.elapsedMs,
    stopped: result.stopped,
    exact: result.exact,
    selectedRank: result.selectedRank,
    candidateCount: result.candidateCount,
  };
}

function createGameSeed(): bigint {
  const words = new Uint32Array(2);
  globalThis.crypto.getRandomValues(words);
  return (BigInt(words[1]) << 32n) | BigInt(words[0]);
}
