import type { CpuLevel, DiscColor, DiscCounts, GameResult } from "../domain/game";

export type { CpuLevel, DiscColor, DiscCounts, GameResult } from "../domain/game";

export type BoardCell = DiscColor | null;

export interface BoardSnapshot {
  positionKey: string;
  cells: BoardCell[];
  sideToMove: DiscColor;
  legalMoves: number[];
  hasLegalMove: boolean;
  isTerminal: boolean;
  discCounts: DiscCounts;
  result: GameResult | null;
}

export type PositionEvaluationKind =
  | "heuristic"
  | "predictedDiscDiff"
  | "exactDiscDiff";

export interface PositionEvaluation {
  positionKey: string;
  perspective: "black";
  sideToMove: DiscColor;
  occupiedCount: number;
  value: number;
  kind: PositionEvaluationKind;
}

export interface SearchSummary {
  score: number;
  scoreKind: SearchScoreKind;
  bound: SearchBound;
  completedDepth: number;
  nodes: bigint;
  elapsedMs: number;
  stopped: boolean;
  exact: boolean;
}

export type SearchScoreKind = "unavailable" | "heuristic" | "exactDiscDiff" | "winLossDraw";
export type SearchBound = "exact" | "lower" | "upper";

export interface RankedSearchSummary extends SearchSummary {
  candidateCount: number;
}

export interface CpuSearchSummary extends RankedSearchSummary {
  selectedRank: number;
}

export interface CpuMoveSummary {
  sideToMoveBefore: DiscColor;
  kind: "move" | "pass";
  squareIndex: number | null;
  search: CpuSearchSummary | null;
}

export interface CpuMoveResult {
  snapshot: BoardSnapshot;
  cpuMove: CpuMoveSummary;
}

export interface MoveAnalysisFacts {
  flippedCount: number;
  opponentLegalMoveCount: number;
  takesCorner: boolean;
  allowsOpponentCorner: boolean;
  avoidsCornerRisk: boolean;
  forcesPass: boolean;
  minimizesOpponentMobility: boolean;
}

export interface PositionAnalysisCandidate extends MoveAnalysisFacts {
  squareIndex: number;
  score: number;
  scoreKind: SearchScoreKind;
  bound: SearchBound;
  completedDepth: number;
  exact: boolean;
}

export interface PositionAnalysis {
  positionKey: string;
  perspective: "sideToMove";
  sideToMove: DiscColor;
  candidates: PositionAnalysisCandidate[];
  search: RankedSearchSummary;
}

export interface CoachCandidate extends PositionAnalysisCandidate {
  rank: 1 | 2;
  scoreGap: number;
}

export interface CoachAnalysis extends Omit<PositionAnalysis, "candidates"> {
  candidates: CoachCandidate[];
}

export interface CoachAnalysisResult {
  snapshot: BoardSnapshot;
  coachAnalysis: CoachAnalysis;
}

export type EngineRequestPayload =
  | {
      command: "init";
    }
  | {
      command: "reset";
    }
  | {
      command: "applyMove";
      squareIndex: number;
    }
  | {
      command: "applyPass";
    }
  | {
      command: "undo";
      targetSideToMove?: DiscColor;
    }
  | {
      command: "cpuMove";
      difficulty: CpuLevel;
    }
  | {
      command: "analyzeCoach";
    }
  | {
      command: "evaluatePosition";
    };

export type EngineCommand = EngineRequestPayload["command"];
export type EngineRequest = EngineRequestPayload & { id: number };

export interface EngineSuccessResponse {
  id: number;
  command: EngineCommand;
  ok: true;
  snapshot?: BoardSnapshot;
  cpuMove?: CpuMoveSummary;
  coachAnalysis?: CoachAnalysis;
  evaluation?: PositionEvaluation;
}

export type EngineResponse =
  | EngineSuccessResponse
  | {
      id: number;
      command: EngineCommand;
      ok: false;
      error: {
        message: string;
      };
    };
