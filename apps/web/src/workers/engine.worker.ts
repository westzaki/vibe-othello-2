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
  CpuSearchSummary,
  CpuLevel,
  CpuMoveResult,
  EngineRequest,
  EngineResponse,
  PositionEvaluation,
} from "./protocol";
import { coachAnalysisFromPosition } from "./analysis/coachAnalysis";
import { analyzePosition } from "./analysis/positionAnalysis";
import {
  exactDiscDifferenceEvaluation,
  heuristicEvaluationFromRelativeScore,
} from "./positionEvaluation";
import { boardSnapshotFromQuery, indexesFromBitboard } from "./snapshot";

type WorkerGlobal = {
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<EngineRequest>) => void,
  ) => void;
  postMessage: (message: EngineResponse) => void;
};

type GeneratedModuleImport =
  | EmscriptenModuleFactory
  | {
      default?: EmscriptenModuleFactory;
    };

type PositionEvaluationResult = { evaluation: PositionEvaluation };
type DispatchResult =
  | BoardSnapshot
  | CpuMoveResult
  | CoachAnalysisResult
  | PositionEvaluationResult;
type JsonObject = Record<string, unknown>;

const workerGlobal = self as unknown as WorkerGlobal;
let core: WasmCore | null = null;
let currentPosition: WasmPosition | null = null;
let defaultEvaluationArtifact: WasmEvaluationArtifact | null = null;
let defaultEvaluationArtifactPromise: Promise<WasmEvaluationArtifact> | null = null;
let requestQueue: Promise<void> = Promise.resolve();
let gameSeed = newGameSeed();
let gamePly = 0;

workerGlobal.addEventListener("message", (event) => {
  if (event.data.command === "evaluatePosition") {
    void handleRequest(event.data);
    return;
  }
  requestQueue = requestQueue.then(() => handleRequest(event.data)).catch(() => undefined);
});

async function handleRequest(request: EngineRequest): Promise<void> {
  try {
    const result = await dispatchRequest(request);
    if ("evaluation" in result) {
      workerGlobal.postMessage({
        id: request.id,
        command: request.command,
        ok: true,
        evaluation: result.evaluation,
      });
      return;
    }

    const snapshot = "snapshot" in result ? result.snapshot : result;
    workerGlobal.postMessage({
      id: request.id,
      command: request.command,
      ok: true,
      snapshot,
      ...("cpuMove" in result ? { cpuMove: result.cpuMove } : {}),
      ...("coachAnalysis" in result ? { coachAnalysis: result.coachAnalysis } : {}),
    });
  } catch (error) {
    workerGlobal.postMessage({
      id: request.id,
      command: request.command,
      ok: false,
      error: {
        message: toAppErrorMessage(error),
      },
    });
  }
}

async function dispatchRequest(request: EngineRequest): Promise<DispatchResult> {
  switch (request.command) {
    case "init":
      return initialize();
    case "reset":
      return reset();
    case "applyMove":
      return applyMove(request.squareIndex);
    case "applyPass":
      return applyPass();
    case "cpuMove":
      return cpuMove(request.difficulty);
    case "analyzeCoach":
      return analyzeCoach();
    case "evaluatePosition":
      return evaluatePosition();
  }
}

async function initialize(): Promise<BoardSnapshot> {
  const engine = await getCore();
  if (currentPosition === null) {
    currentPosition = engine.initialPosition();
    gameSeed = newGameSeed();
    gamePly = 0;
  }
  return snapshotFromPosition(engine, currentPosition);
}

async function reset(): Promise<BoardSnapshot> {
  const engine = await getCore();
  defaultEvaluationArtifact?.resetSearchSession();
  currentPosition = engine.initialPosition();
  gameSeed = newGameSeed();
  gamePly = 0;
  return snapshotFromPosition(engine, currentPosition);
}

async function applyMove(squareIndex: number): Promise<BoardSnapshot> {
  const engine = await getCore();
  const position = ensureCurrentPosition(engine);

  const result = engine.applyMove(position, squareIndex);
  currentPosition = result.position;
  gamePly += 1;
  return snapshotFromPosition(engine, currentPosition);
}

async function applyPass(): Promise<BoardSnapshot> {
  const engine = await getCore();
  const position = ensureCurrentPosition(engine);

  const result = engine.applyPass(position);
  currentPosition = result.position;
  gamePly += 1;
  return snapshotFromPosition(engine, currentPosition);
}

async function cpuMove(difficulty: CpuLevel): Promise<CpuMoveResult> {
  const engine = await getCore();
  const positionBefore = ensureCurrentPosition(engine);
  const queryBefore = engine.queryPosition(positionBefore);
  if (queryBefore.isTerminal) {
    throw new Error("Cannot run CPU move on a terminal position.");
  }

  const sideToMoveBefore = positionBefore.sideToMove;
  if (!queryBefore.hasLegalMove) {
    const passResult = engine.applyPass(positionBefore);
    currentPosition = passResult.position;
    gamePly += 1;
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

  const artifact = await getDefaultEvaluationArtifact(engine);
  const profile = difficultyProfile(difficulty);
  const searchResult = artifact.chooseOpponentMove(
    positionBefore,
    profile.engine,
    gameSeed,
    gamePly,
  );
  if (!searchResult.hasBestMove) {
    throw new Error("CPU search did not return a best move.");
  }

  const search = searchSummaryFromResult(searchResult);
  if (searchResult.isPass) {
    const passResult = engine.applyPass(positionBefore);
    currentPosition = passResult.position;
    gamePly += 1;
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
  currentPosition = moveResult.position;
  gamePly += 1;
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

async function analyzeCoach(): Promise<CoachAnalysisResult> {
  const engine = await getCore();
  const position = ensureCurrentPosition(engine);
  const artifact = await getDefaultEvaluationArtifact(engine);
  const analysis = analyzePosition(engine, artifact, position, COACH_PROFILE, 2);

  return {
    snapshot: snapshotFromPosition(engine, position),
    coachAnalysis: coachAnalysisFromPosition(analysis),
  };
}

async function evaluatePosition(): Promise<PositionEvaluationResult> {
  const engine = await getCore();
  const position = { ...ensureCurrentPosition(engine) };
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

  const artifact = await getDefaultEvaluationArtifact(engine);
  return {
    evaluation: heuristicEvaluationFromRelativeScore(
      position,
      artifact.evaluatePosition(position),
    ),
  };
}

async function getCore(): Promise<WasmCore> {
  if (core !== null) {
    return core;
  }

  core = await loadCore();
  return core;
}

function ensureCurrentPosition(engine: WasmCore): WasmPosition {
  if (currentPosition === null) {
    currentPosition = engine.initialPosition();
  }
  return currentPosition;
}

async function loadCore(): Promise<WasmCore> {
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

async function getDefaultEvaluationArtifact(engine: WasmCore): Promise<WasmEvaluationArtifact> {
  if (defaultEvaluationArtifact !== null) {
    return defaultEvaluationArtifact;
  }

  if (defaultEvaluationArtifactPromise === null) {
    defaultEvaluationArtifactPromise = loadDefaultEvaluationArtifact(engine)
      .then((artifact) => {
        defaultEvaluationArtifact = artifact;
        return artifact;
      })
      .catch((error: unknown) => {
        defaultEvaluationArtifactPromise = null;
        throw error;
      });
  }

  return defaultEvaluationArtifactPromise;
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

function snapshotFromPosition(
  engine: WasmCore,
  position: WasmPosition,
): BoardSnapshot {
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

function newGameSeed(): bigint {
  const words = new Uint32Array(2);
  globalThis.crypto.getRandomValues(words);
  return (BigInt(words[1]) << 32n) | BigInt(words[0]);
}

function toAppErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  return "Engine worker failed with an unknown error.";
}
