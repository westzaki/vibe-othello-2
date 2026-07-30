import type {
  WasmCore,
  WasmEvaluationArtifact,
  WasmOpponentMoveResult,
  WasmPosition,
} from "@vibe-othello/wasm-core";

import { COACH_PROFILE, difficultyProfile } from "../domain/difficultyProfiles";
import type { DiscColor, GameConfig } from "../domain/game";
import type {
  BoardSnapshot,
  CoachAnalysisResult,
  CpuLevel,
  CpuMoveResult,
  CpuSearchSummary,
  EngineRequestPayload,
  GameRecordAction,
  GameRecordActor,
  GameRecordV1,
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
type GameRecordResult = { gameRecord: GameRecordV1 };
type GameHistoryEntry = {
  kind: "move" | "pass";
  position: WasmPosition;
  gamePly: number;
  actionIndex: number;
};
export type EngineDispatchResult =
  | BoardSnapshot
  | CpuMoveResult
  | CoachAnalysisResult
  | PositionEvaluationResult
  | GameRecordResult;

export interface EngineRuntimeOptions {
  loadCore?: () => Promise<WasmCore>;
  loadEvaluationArtifact?: (
    engine: WasmCore,
  ) => Promise<WasmEvaluationArtifact>;
  newGameSeed?: () => bigint;
  newRecordId?: () => string;
}

export class EngineRuntime {
  private readonly loadCore: () => Promise<WasmCore>;
  private readonly loadEvaluationArtifact: (
    engine: WasmCore,
  ) => Promise<WasmEvaluationArtifact>;
  private readonly newGameSeed: () => bigint;
  private readonly newRecordId: () => string;
  private core: WasmCore | null = null;
  private currentPosition: WasmPosition | null = null;
  private defaultEvaluationArtifact: WasmEvaluationArtifact | null = null;
  private defaultEvaluationArtifactPromise: Promise<WasmEvaluationArtifact> | null = null;
  private gameSeed: bigint;
  private gamePly = 0;
  private requestQueue: Promise<void> = Promise.resolve();
  private gameHistory: GameHistoryEntry[] = [];
  private gameRecord: GameRecordV1 | null = null;

  constructor({
    loadCore = loadCoreFromAssets,
    loadEvaluationArtifact = loadDefaultEvaluationArtifact,
    newGameSeed = createGameSeed,
    newRecordId = createRecordId,
  }: EngineRuntimeOptions = {}) {
    this.loadCore = loadCore;
    this.loadEvaluationArtifact = loadEvaluationArtifact;
    this.newGameSeed = newGameSeed;
    this.newRecordId = newRecordId;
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
        return this.initialize(request.config);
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
      case "getGameRecord":
        return this.getGameRecord();
      default:
        throw new Error(`Unsupported game engine command: ${request.command}.`);
    }
  }

  private async initialize(config: GameConfig): Promise<BoardSnapshot> {
    const engine = await this.getCore();
    if (this.currentPosition === null) {
      this.currentPosition = engine.initialPosition();
      this.gameSeed = this.newGameSeed();
      this.gamePly = 0;
      this.gameHistory = [];
      const initialSnapshot = snapshotFromPosition(engine, this.currentPosition);
      this.gameRecord = createGameRecord(
        this.newRecordId(),
        config,
        initialSnapshot,
      );
      return initialSnapshot;
    }
    if (this.gameRecord === null || !sameGameConfig(this.gameRecord.config, config)) {
      throw new Error("The engine is already initialized for a different game.");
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
    const snapshot = snapshotFromPosition(engine, this.currentPosition);
    const config = this.ensureGameRecord().config;
    this.gameRecord = createGameRecord(this.newRecordId(), config, snapshot);
    return snapshot;
  }

  private async applyMove(squareIndex: number): Promise<BoardSnapshot> {
    const engine = await this.getCore();
    const position = this.ensureCurrentPosition(engine);
    const record = this.ensureGameRecord();
    if (
      record.config.mode === "cpu" &&
      position.sideToMove !== record.config.humanColor
    ) {
      throw new Error("A human move was requested during the configured CPU turn.");
    }
    const beforeSnapshot = snapshotFromPosition(engine, position);
    const result = engine.applyMove(position, squareIndex);
    const afterSnapshot = boardSnapshotFromQuery(result.position, result);
    this.commitAction(
      "move",
      position,
      beforeSnapshot,
      afterSnapshot,
      actorForSide(record.config, position.sideToMove),
      { kind: "move", squareIndex },
    );
    this.currentPosition = result.position;
    this.gamePly += 1;
    return afterSnapshot;
  }

  private async applyPass(): Promise<BoardSnapshot> {
    const engine = await this.getCore();
    const position = this.ensureCurrentPosition(engine);
    const beforeSnapshot = snapshotFromPosition(engine, position);
    const result = engine.applyPass(position);
    const afterSnapshot = boardSnapshotFromQuery(result.position, result);
    this.commitAction(
      "pass",
      position,
      beforeSnapshot,
      afterSnapshot,
      actorForSide(this.ensureGameRecord().config, position.sideToMove),
      { kind: "pass" },
    );
    this.currentPosition = result.position;
    this.gamePly += 1;
    return afterSnapshot;
  }

  private async cpuMove(difficulty: CpuLevel): Promise<CpuMoveResult> {
    const engine = await this.getCore();
    const positionBefore = this.ensureCurrentPosition(engine);
    const record = this.ensureGameRecord();
    if (
      record.config.mode !== "cpu" ||
      positionBefore.sideToMove === record.config.humanColor
    ) {
      throw new Error("CPU move was requested outside the configured CPU turn.");
    }
    if (difficulty !== record.config.difficulty) {
      throw new Error("CPU move difficulty does not match the active game.");
    }
    const queryBefore = engine.queryPosition(positionBefore);
    const beforeSnapshot = boardSnapshotFromQuery(positionBefore, queryBefore);
    if (queryBefore.isTerminal) {
      throw new Error("Cannot run CPU move on a terminal position.");
    }

    const sideToMoveBefore = positionBefore.sideToMove;
    if (!queryBefore.hasLegalMove) {
      const passResult = engine.applyPass(positionBefore);
      const afterSnapshot = boardSnapshotFromQuery(passResult.position, passResult);
      this.commitAction(
        "pass",
        positionBefore,
        beforeSnapshot,
        afterSnapshot,
        "cpu",
        { kind: "pass" },
      );
      this.currentPosition = passResult.position;
      this.gamePly += 1;
      return {
        snapshot: afterSnapshot,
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
      const afterSnapshot = boardSnapshotFromQuery(passResult.position, passResult);
      this.commitAction(
        "pass",
        positionBefore,
        beforeSnapshot,
        afterSnapshot,
        "cpu",
        { kind: "pass" },
      );
      this.currentPosition = passResult.position;
      this.gamePly += 1;
      return {
        snapshot: afterSnapshot,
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
    const afterSnapshot = boardSnapshotFromQuery(moveResult.position, moveResult);
    this.commitAction(
      "move",
      positionBefore,
      beforeSnapshot,
      afterSnapshot,
      "cpu",
      { kind: "move", squareIndex },
    );
    this.currentPosition = moveResult.position;
    this.gamePly += 1;
    return {
      snapshot: afterSnapshot,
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
    const record = this.ensureGameRecord();
    record.actions.splice(entry.actionIndex);
    this.defaultEvaluationArtifact?.resetSearchSession();
    const snapshot = snapshotFromPosition(engine, this.currentPosition);
    record.completed = snapshot.isTerminal;
    record.finalResult = cloneGameResult(snapshot.result);
    return snapshot;
  }

  private commitAction(
    kind: GameHistoryEntry["kind"],
    position: WasmPosition,
    beforeSnapshot: BoardSnapshot,
    afterSnapshot: BoardSnapshot,
    actor: GameRecordActor,
    action: GameRecordAction["action"],
  ): void {
    const record = this.ensureGameRecord();
    this.gameHistory.push({
      kind,
      position: { ...position },
      gamePly: this.gamePly,
      actionIndex: record.actions.length,
    });
    record.actions.push({
      ply: this.gamePly + 1,
      actor,
      color: position.sideToMove,
      action: { ...action },
      beforeSnapshot: cloneBoardSnapshot(beforeSnapshot),
      afterSnapshot: cloneBoardSnapshot(afterSnapshot),
    });
    record.completed = afterSnapshot.isTerminal;
    record.finalResult = cloneGameResult(afterSnapshot.result);
  }

  private async getGameRecord(): Promise<GameRecordResult> {
    await this.getCore();
    return { gameRecord: cloneGameRecord(this.ensureGameRecord()) };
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

  private ensureGameRecord(): GameRecordV1 {
    if (this.gameRecord === null) {
      throw new Error("The game record is not initialized.");
    }
    return this.gameRecord;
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

function createRecordId(): string {
  return globalThis.crypto.randomUUID();
}

function createGameRecord(
  recordId: string,
  config: GameConfig,
  initialSnapshot: BoardSnapshot,
): GameRecordV1 {
  if (recordId.trim() === "") {
    throw new Error("Game record id must not be empty.");
  }
  return {
    version: 1,
    recordId,
    config: cloneGameConfig(config),
    initialSnapshot: cloneBoardSnapshot(initialSnapshot),
    actions: [],
    finalResult: cloneGameResult(initialSnapshot.result),
    completed: initialSnapshot.isTerminal,
  };
}

function actorForSide(config: GameConfig, color: DiscColor): GameRecordActor {
  if (config.mode === "cpu") {
    return color === config.humanColor ? "human" : "cpu";
  }
  return color === "black" ? "localBlack" : "localWhite";
}

function sameGameConfig(left: GameConfig, right: GameConfig): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function cloneGameConfig(config: GameConfig): GameConfig {
  return config.mode === "twoPlayers" ? { mode: "twoPlayers" } : { ...config };
}

function cloneGameRecord(record: GameRecordV1): GameRecordV1 {
  return {
    version: 1,
    recordId: record.recordId,
    config: cloneGameConfig(record.config),
    initialSnapshot: cloneBoardSnapshot(record.initialSnapshot),
    actions: record.actions.map((action) => ({
      ...action,
      action: { ...action.action },
      beforeSnapshot: cloneBoardSnapshot(action.beforeSnapshot),
      afterSnapshot: cloneBoardSnapshot(action.afterSnapshot),
    })),
    finalResult: cloneGameResult(record.finalResult),
    completed: record.completed,
  };
}

function cloneBoardSnapshot(snapshot: BoardSnapshot): BoardSnapshot {
  return {
    ...snapshot,
    cells: [...snapshot.cells],
    legalMoves: [...snapshot.legalMoves],
    discCounts: { ...snapshot.discCounts },
    result: cloneGameResult(snapshot.result),
  };
}

function cloneGameResult<T extends GameRecordV1["finalResult"]>(result: T): T {
  return (result === null ? null : { ...result }) as T;
}
