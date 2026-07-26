import { WasmCore } from "@vibe-othello/wasm-core";
import type {
  EmscriptenModule,
  EmscriptenModuleFactory,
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
import { boardSnapshotFromQuery, indexesFromBitboard } from "./snapshot";

type GeneratedModuleImport =
  | EmscriptenModuleFactory
  | {
      default?: EmscriptenModuleFactory;
    };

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

type JsonObject = Record<string, unknown>;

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

async function loadCoreFromAssets(): Promise<WasmCore> {
  const baseUrl = import.meta.env.BASE_URL;
  const moduleUrl = `${baseUrl}wasm/vibe_othello_wasm_module.mjs`;

  let imported: GeneratedModuleImport;
  try {
    imported = (await import(/* @vite-ignore */ moduleUrl)) as GeneratedModuleImport;
  } catch (error) {
    throw new Error(
      [
        `WASM runtime module was not found at ${moduleUrl}.`,
        "Build vibe_othello_wasm_module and copy the generated .mjs and .wasm files into apps/web/public/wasm/.",
        error instanceof Error ? `Original error: ${error.message}` : undefined,
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  const createModule = typeof imported === "function" ? imported : imported.default;
  if (typeof createModule !== "function") {
    throw new Error(`WASM runtime module at ${moduleUrl} does not export an Emscripten factory.`);
  }

  return WasmCore.create(async (): Promise<EmscriptenModule> => {
    try {
      return await createModule({
        locateFile: (path) => `${baseUrl}wasm/${path}`,
      });
    } catch (error) {
      throw new Error(
        [
          "WASM runtime module loaded, but engine initialization failed.",
          `Expected companion file at ${baseUrl}wasm/vibe_othello_wasm_module.wasm.`,
          error instanceof Error ? `Original error: ${error.message}` : undefined,
        ]
          .filter(Boolean)
          .join(" "),
      );
    }
  });
}

async function loadDefaultEvaluationArtifact(engine: WasmCore): Promise<WasmEvaluationArtifact> {
  const evalRootUrl = new URL(
    "eval/",
    new URL(import.meta.env.BASE_URL, globalThis.location.origin),
  );
  const defaultPointerUrl = new URL("default-artifact.json", evalRootUrl);
  const pointerText = await fetchText(defaultPointerUrl, "default evaluation artifact pointer");
  const pointer = parseJsonObject(pointerText, "default evaluation artifact pointer");
  const manifestPath = requiredStringField(
    pointer,
    "artifact_manifest",
    "default evaluation artifact pointer",
  );

  const manifestUrl = new URL(manifestPath, evalRootUrl);
  const manifestText = await fetchText(manifestUrl, "evaluation artifact manifest");
  const manifest = parseJsonObject(manifestText, "evaluation artifact manifest");
  const weightsPath = requiredStringField(manifest, "weights_file", "evaluation artifact manifest");

  const weightsUrl = new URL(weightsPath, manifestUrl);
  const weightsBytes = await fetchBytes(weightsUrl, "evaluation artifact weights");
  const artifact = engine.loadEvaluationArtifact(manifestText, weightsBytes);
  artifact.setSearchSessionReuse(true);
  return artifact;
}

async function fetchText(url: URL, description: string): Promise<string> {
  const response = await fetchReadable(url, description);
  return response.text();
}

async function fetchBytes(url: URL, description: string): Promise<Uint8Array> {
  const response = await fetchReadable(url, description);
  return new Uint8Array(await response.arrayBuffer());
}

async function fetchReadable(url: URL, description: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error(
      [
        `Failed to fetch ${description} from ${url.href}.`,
        error instanceof Error ? `Original error: ${error.message}` : undefined,
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  if (!response.ok) {
    throw new Error(
      `Failed to fetch ${description} from ${url.href}: ${response.status} ${response.statusText}`,
    );
  }
  return response;
}

function parseJsonObject(text: string, description: string): JsonObject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      [
        `Failed to parse ${description} as JSON.`,
        error instanceof Error ? `Original error: ${error.message}` : undefined,
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${description} must be a JSON object.`);
  }
  return parsed as JsonObject;
}

function requiredStringField(object: JsonObject, fieldName: string, description: string): string {
  const value = object[fieldName];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${description} is missing string field "${fieldName}".`);
  }
  return value;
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
