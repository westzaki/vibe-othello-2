import type {
  CpuLevel,
  DiscColor,
  DiscCounts,
  GameConfig,
  GameResult,
} from "../domain/game";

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

export type GameRecordActor =
  | "human"
  | "cpu"
  | "localBlack"
  | "localWhite";

export type GameRecordPlayedAction =
  | { kind: "move"; squareIndex: number }
  | { kind: "pass" };

export interface GameRecordAction {
  ply: number;
  actor: GameRecordActor;
  color: DiscColor;
  action: GameRecordPlayedAction;
  beforeSnapshot: BoardSnapshot;
  afterSnapshot: BoardSnapshot;
}

export interface GameRecordV1 {
  version: 1;
  recordId: string;
  config: GameConfig;
  initialSnapshot: BoardSnapshot;
  actions: GameRecordAction[];
  finalResult: GameResult | null;
  completed: boolean;
}

export interface ReviewCandidate extends MoveAnalysisFacts {
  squareIndex: number;
  score: number | null;
  scoreKind: SearchScoreKind | null;
  bound: SearchBound | null;
  completedDepth: number | null;
  exact: boolean;
}

export type ReviewExplanationFact =
  | "playedBest"
  | "onlyLegalMove"
  | "takesCorner"
  | "allowsOpponentCorner"
  | "avoidsOpponentCorner"
  | "forcesPass"
  | "reducesOpponentMobility"
  | "exactOutcomeChanges"
  | "searchPrefersRecommendation"
  | "notComparable";

export interface ReviewExplanation {
  summary: string;
  detail: string | null;
  facts: ReviewExplanationFact[];
}

export type ReviewMoveAnalysisStatus = "completed" | "forced" | "failed";

export interface ReviewMoveAnalysis {
  recordId: string;
  profileId: string;
  frameIndex: number;
  ply: number;
  positionKey: string;
  sideToMove: DiscColor;
  actor: GameRecordActor;
  playedAction: Extract<GameRecordPlayedAction, { kind: "move" }>;
  playedCandidate: ReviewCandidate | null;
  bestCandidate: ReviewCandidate | null;
  playedIsBest: boolean | null;
  comparable: boolean;
  scoreGap: number | null;
  legalMoveCount: number;
  search: RankedSearchSummary | null;
  explanation: ReviewExplanation;
  status: ReviewMoveAnalysisStatus;
  error: string | null;
}

export type ReviewImportantMomentCategory = "great" | "swing" | "learn";

export interface ReviewImportantMoment {
  category: ReviewImportantMomentCategory;
  frameIndex: number;
  ply: number;
  title: string;
  summary: string;
}

export type ReviewPhase =
  | "idle"
  | "queued"
  | "analyzing"
  | "partial"
  | "completed"
  | "partiallyFailed"
  | "cancelled";

export interface ReviewStatus {
  phase: ReviewPhase;
  reviewId: string | null;
  recordId: string | null;
  profileId: string;
  totalCount: number;
  processedCount: number;
  succeededCount: number;
  failedCount: number;
  forcedCount: number;
  cacheHitCount: number;
  currentFrameIndex: number | null;
  results: ReviewMoveAnalysis[];
  importantMoments: ReviewImportantMoment[];
  totalElapsedMs: number;
  maxFrameElapsedMs: number;
}

export type EngineRequestPayload =
  | {
      command: "init";
      config: GameConfig;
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
    }
  | {
      command: "getGameRecord";
    }
  | {
      command: "startReview";
      record: GameRecordV1;
    }
  | {
      command: "getReviewStatus";
      reviewId?: string;
      recordId?: string;
    }
  | {
      command: "cancelReview";
      reviewId: string;
      recordId: string;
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
  gameRecord?: GameRecordV1;
  reviewStatus?: ReviewStatus;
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
