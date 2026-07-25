declare module "@vibe-othello/wasm-core" {
  export type WasmSideToMove = "black" | "white";

  export interface WasmPosition {
    player: bigint;
    opponent: bigint;
    sideToMove: WasmSideToMove;
  }

  export interface WasmPositionQuery {
    legalMoves: bigint;
    hasLegalMove: boolean;
    isTerminal: boolean;
  }

  export interface WasmApplyMoveResult extends WasmPositionQuery {
    position: WasmPosition;
    flipped: bigint;
  }

  export interface WasmSearchLimits {
    maxDepth?: number;
    maxNodes?: number;
    maxTimeMs?: number;
  }

  export interface WasmOpponentSearchLimits extends WasmSearchLimits {
    maxDepth: number;
  }

  export type WasmSearchPreset = "easy" | "normal" | "hard";
  export type WasmSearchBound = "exact" | "lower" | "upper";
  export type WasmSearchScoreKind =
    | "unavailable"
    | "heuristic"
    | "exactDiscDiff"
    | "winLossDraw";
  export type WasmCornerPreference = "none" | "searched-best" | "probabilistic";

  export interface WasmSearchResult {
    hasBestMove: boolean;
    bestMoveSquare: number | null;
    isPass: boolean;
    score: number;
    completedDepth: number;
    nodes: bigint;
    elapsedMs: number;
    stopped: boolean;
    exact: boolean;
    probcutEnabled: boolean;
    scoreKind: WasmSearchScoreKind;
    bound: WasmSearchBound;
  }

  export interface WasmOpponentConfig {
    limits: WasmOpponentSearchLimits;
    preset: WasmSearchPreset;
    exactEndgameEmpties: number;
    bestMoveProbabilityPermille: number;
    candidateRankLimit: number;
    candidatePercentPermille: number;
    cornerPreference: WasmCornerPreference;
    cornerPreferencePermille: number;
    flipCountPreferencePermille: number;
  }

  export interface WasmAnalysisConfig {
    limits: WasmOpponentSearchLimits;
    preset: WasmSearchPreset;
    exactEndgameEmpties: number;
  }

  export interface WasmRootMove {
    score: number;
    completedDepth: number;
    square: number;
    exact: boolean;
    bound: WasmSearchBound;
    scoreKind: WasmSearchScoreKind;
  }

  export interface WasmRootAnalysisResult extends WasmSearchResult {
    candidates: WasmRootMove[];
  }

  export interface WasmOpponentMoveResult extends WasmSearchResult {
    selectedRank: number;
    candidateCount: number;
  }

  export class WasmEvaluationArtifact {
    private constructor();
    evaluatePosition(position: WasmPosition): number;
    searchBestMove(position: WasmPosition, limits: WasmSearchLimits): WasmSearchResult;
    searchBestMoveWithPreset(
      position: WasmPosition,
      limits: WasmSearchLimits,
      preset: WasmSearchPreset,
      exactEndgameEmpties?: number,
    ): WasmSearchResult;
    chooseOpponentMove(
      position: WasmPosition,
      config: WasmOpponentConfig,
      randomSeed: bigint,
      ply: number,
    ): WasmOpponentMoveResult;
    analyzeRootMoves(
      position: WasmPosition,
      config: WasmAnalysisConfig,
      maxCandidates?: number,
    ): WasmRootAnalysisResult;
    setSearchSessionReuse(retain: boolean): void;
    resetSearchSession(): void;
    free(): void;
  }

  export interface EmscriptenModule {
    HEAPU8: Uint8Array;
    [name: string]: unknown;
  }

  export interface EmscriptenModuleOptions {
    locateFile?: (path: string, prefix?: string) => string;
  }

  export type EmscriptenModuleFactory = (
    options?: EmscriptenModuleOptions,
  ) => EmscriptenModule | Promise<EmscriptenModule>;

  export class WasmCore {
    static create(
      createModuleOrModule:
        | EmscriptenModule
        | Promise<EmscriptenModule>
        | (() => EmscriptenModule | Promise<EmscriptenModule>),
    ): Promise<WasmCore>;

    initialPosition(): WasmPosition;
    queryPosition(position: WasmPosition): WasmPositionQuery;
    applyMove(position: WasmPosition, squareIndex: number): WasmApplyMoveResult;
    applyPass(position: WasmPosition): WasmApplyMoveResult;
    loadEvaluationArtifact(
      manifestText: string,
      weightsBytes: Uint8Array | ArrayBuffer,
    ): WasmEvaluationArtifact;
  }
}
