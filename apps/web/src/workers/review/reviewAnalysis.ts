import type {
  GameRecordAction,
  PositionAnalysis,
  PositionAnalysisCandidate,
  ReviewCandidate,
  ReviewExplanation,
  ReviewImportantMoment,
  ReviewMoveAnalysis,
} from "../protocol";

export const REVIEW_TINY_SCORE_GAP = 1;
export const REVIEW_LARGE_SCORE_GAP = 4;
export const REVIEW_MOBILITY_DIFFERENCE = 3;

interface ComparisonSide {
  recordId: string;
  positionKey: string;
  perspective: "sideToMove";
  sideToMove: "black" | "white";
  candidate: ReviewCandidate;
  legal: boolean;
  stale: boolean;
  searchStopped: boolean;
}

export interface ReviewComparisonInput {
  played: ComparisonSide;
  best: ComparisonSide;
}

export function comparableReviewScoreGap(
  input: ReviewComparisonInput,
): number | null {
  const { played, best } = input;
  if (
    played.recordId !== best.recordId ||
    played.positionKey !== best.positionKey ||
    played.perspective !== best.perspective ||
    played.sideToMove !== best.sideToMove ||
    !played.legal ||
    !best.legal ||
    played.stale ||
    best.stale ||
    played.searchStopped ||
    best.searchStopped
  ) {
    return null;
  }

  const playedCandidate = played.candidate;
  const bestCandidate = best.candidate;
  if (
    playedCandidate.score === null ||
    bestCandidate.score === null ||
    playedCandidate.scoreKind === null ||
    bestCandidate.scoreKind === null ||
    playedCandidate.scoreKind === "unavailable" ||
    playedCandidate.scoreKind !== bestCandidate.scoreKind ||
    playedCandidate.bound !== "exact" ||
    bestCandidate.bound !== "exact" ||
    playedCandidate.completedDepth === null ||
    playedCandidate.completedDepth <= 0 ||
    playedCandidate.completedDepth !== bestCandidate.completedDepth ||
    playedCandidate.exact !== bestCandidate.exact
  ) {
    return null;
  }

  return bestCandidate.score - playedCandidate.score;
}

export function reviewAnalysisFromPosition(
  recordId: string,
  profileId: string,
  frameIndex: number,
  action: GameRecordAction,
  analysis: PositionAnalysis,
): ReviewMoveAnalysis {
  if (action.action.kind !== "move") {
    throw new Error("Review position analysis requires a played move.");
  }
  const playedSquareIndex = action.action.squareIndex;
  if (
    analysis.positionKey !== action.beforeSnapshot.positionKey ||
    analysis.sideToMove !== action.color ||
    analysis.perspective !== "sideToMove"
  ) {
    throw new Error("Review position analysis does not match the recorded position.");
  }
  if (analysis.candidates.length !== analysis.search.candidateCount) {
    throw new Error("Review position analysis did not report every legal move.");
  }

  const best = analysis.candidates[0];
  const played = analysis.candidates.find(
    (candidate) => candidate.squareIndex === playedSquareIndex,
  );
  if (best === undefined || played === undefined) {
    throw new Error("Review position analysis omitted the best or played move.");
  }

  const bestCandidate = reviewCandidate(best);
  const playedCandidate = reviewCandidate(played);
  const comparisonBase = {
    recordId,
    positionKey: analysis.positionKey,
    perspective: analysis.perspective,
    sideToMove: analysis.sideToMove,
    legal: true,
    stale: false,
    searchStopped: analysis.search.stopped,
  } as const;
  const scoreGap = comparableReviewScoreGap({
    played: { ...comparisonBase, candidate: playedCandidate },
    best: { ...comparisonBase, candidate: bestCandidate },
  });
  const playedIsBest = playedCandidate.squareIndex === bestCandidate.squareIndex;
  const explanation = explanationForMove(
    playedCandidate,
    bestCandidate,
    playedIsBest,
    scoreGap,
  );

  return {
    recordId,
    profileId,
    frameIndex,
    ply: action.ply,
    positionKey: analysis.positionKey,
    sideToMove: analysis.sideToMove,
    actor: action.actor,
    playedAction: action.action,
    playedCandidate,
    bestCandidate,
    playedIsBest,
    comparable: scoreGap !== null,
    scoreGap,
    legalMoveCount: analysis.search.candidateCount,
    search: { ...analysis.search },
    explanation,
    status: "completed",
    error: null,
  };
}

export function forcedReviewAnalysis(
  recordId: string,
  profileId: string,
  frameIndex: number,
  action: GameRecordAction,
  candidate: ReviewCandidate,
): ReviewMoveAnalysis {
  if (action.action.kind !== "move") {
    throw new Error("Forced review analysis requires a played move.");
  }
  return {
    recordId,
    profileId,
    frameIndex,
    ply: action.ply,
    positionKey: action.beforeSnapshot.positionKey,
    sideToMove: action.color,
    actor: action.actor,
    playedAction: action.action,
    playedCandidate: candidate,
    bestCandidate: candidate,
    playedIsBest: true,
    comparable: false,
    scoreGap: null,
    legalMoveCount: 1,
    search: null,
    explanation: {
      summary: "ここは置ける場所が1か所だけでした。",
      detail: null,
      facts: ["onlyLegalMove"],
    },
    status: "forced",
    error: null,
  };
}

export function failedReviewAnalysis(
  recordId: string,
  profileId: string,
  frameIndex: number,
  action: GameRecordAction,
  error: unknown,
): ReviewMoveAnalysis {
  if (action.action.kind !== "move") {
    throw new Error("Failed review analysis requires a played move.");
  }
  return {
    recordId,
    profileId,
    frameIndex,
    ply: action.ply,
    positionKey: action.beforeSnapshot.positionKey,
    sideToMove: action.color,
    actor: action.actor,
    playedAction: action.action,
    playedCandidate: null,
    bestCandidate: null,
    playedIsBest: null,
    comparable: false,
    scoreGap: null,
    legalMoveCount: action.beforeSnapshot.legalMoves.length,
    search: null,
    explanation: {
      summary: "この局面のおすすめ手は詳しく確認できませんでした。",
      detail: "棋譜はそのまま最後まで見ることができます。",
      facts: ["notComparable"],
    },
    status: "failed",
    error: errorMessage(error),
  };
}

export function selectImportantMoments(
  analyses: readonly ReviewMoveAnalysis[],
): ReviewImportantMoment[] {
  const usable = analyses.filter(
    (analysis) =>
      analysis.status === "completed" &&
      analysis.playedCandidate !== null &&
      analysis.bestCandidate !== null,
  );
  const selectedFrames = new Set<number>();
  const moments: ReviewImportantMoment[] = [];

  const great = highestRated(
    usable.filter((analysis) => analysis.playedIsBest === true),
    greatRating,
  );
  if (great !== null) {
    selectedFrames.add(great.frameIndex);
    moments.push({
      category: "great",
      frameIndex: great.frameIndex,
      ply: great.ply,
      title: "とてもよかった手",
      summary: great.explanation.summary,
    });
  }

  const swing = highestRated(
    usable.filter(
      (analysis) =>
        !selectedFrames.has(analysis.frameIndex) &&
        analysis.playedIsBest === false &&
        (exactOutcomeChanges(analysis) ||
          (analysis.scoreGap ?? 0) >= REVIEW_LARGE_SCORE_GAP),
    ),
    swingRating,
  );
  if (swing !== null) {
    selectedFrames.add(swing.frameIndex);
    moments.push({
      category: "swing",
      frameIndex: swing.frameIndex,
      ply: swing.ply,
      title: exactOutcomeChanges(swing)
        ? "流れが大きく変わった手"
        : "エンジン評価で差が出た手",
      summary: swing.explanation.summary,
    });
  }

  const learn = highestRated(
    usable.filter(
      (analysis) =>
        !selectedFrames.has(analysis.frameIndex) &&
        analysis.playedIsBest === false &&
        learnRating(analysis) > 0,
    ),
    learnRating,
  );
  if (learn !== null) {
    moments.push({
      category: "learn",
      frameIndex: learn.frameIndex,
      ply: learn.ply,
      title: "次に覚えたい手",
      summary: learn.explanation.summary,
    });
  }

  return moments;
}

function reviewCandidate(candidate: PositionAnalysisCandidate): ReviewCandidate {
  return { ...candidate };
}

function explanationForMove(
  played: ReviewCandidate,
  best: ReviewCandidate,
  playedIsBest: boolean,
  scoreGap: number | null,
): ReviewExplanation {
  if (playedIsBest) {
    if (played.takesCorner) {
      return explanation(
        "おすすめどおりの手です。角を取ることができました。",
        ["playedBest", "takesCorner"],
      );
    }
    if (played.forcesPass) {
      return explanation(
        "おすすめどおりの手です。相手をパスさせることができました。",
        ["playedBest", "forcesPass"],
      );
    }
    if (played.minimizesOpponentMobility) {
      return explanation(
        "おすすめどおりの手です。相手の置ける場所も少なく抑えられました。",
        ["playedBest", "reducesOpponentMobility"],
      );
    }
    return explanation("おすすめどおりの手です。", ["playedBest"]);
  }

  const exactChange = exactOutcomeChangesCandidates(played, best);
  if (exactChange) {
    const result = outcome(best.score ?? 0) === 0 ? "引き分け" : "勝ち";
    return explanation(
      `終局まで読み切ると、おすすめ手なら${result}を保てました。`,
      ["exactOutcomeChanges", "searchPrefersRecommendation"],
    );
  }
  if (played.allowsOpponentCorner && !best.allowsOpponentCorner) {
    return explanation(
      `この手では相手が角へ置けます。おすすめの${squareLabel(best.squareIndex)}なら、角を渡さずに進められました。`,
      ["allowsOpponentCorner", "avoidsOpponentCorner"],
    );
  }
  if (best.forcesPass && !played.forcesPass) {
    return explanation(
      `おすすめの${squareLabel(best.squareIndex)}なら、相手をパスさせられました。`,
      ["forcesPass", "searchPrefersRecommendation"],
    );
  }
  const mobilityDifference =
    played.opponentLegalMoveCount - best.opponentLegalMoveCount;
  if (mobilityDifference >= REVIEW_MOBILITY_DIFFERENCE) {
    return explanation(
      `おすすめ手なら、相手の置ける場所を${played.opponentLegalMoveCount}か所から${best.opponentLegalMoveCount}か所に減らせます。`,
      ["reducesOpponentMobility", "searchPrefersRecommendation"],
    );
  }
  if (scoreGap === null) {
    return {
      summary:
        "おすすめ手は確認できましたが、実際の手との評価差は正確に比べられませんでした。",
      detail: "探索条件がそろった値だけを比較しています。",
      facts: ["notComparable"],
    };
  }
  if (scoreGap <= REVIEW_TINY_SCORE_GAP) {
    return explanation(
      "実際の手も、おすすめ手とほぼ同じように評価されています。",
      ["searchPrefersRecommendation"],
    );
  }
  return explanation(
    "数手先まで読むと、おすすめ手の方が高く評価されています。",
    ["searchPrefersRecommendation"],
    "すぐに返せる石数だけでは決まらない局面です。",
  );
}

function explanation(
  summary: string,
  facts: ReviewExplanation["facts"],
  detail: string | null = null,
): ReviewExplanation {
  return { summary, detail, facts };
}

function exactOutcomeChanges(analysis: ReviewMoveAnalysis): boolean {
  return (
    analysis.playedCandidate !== null &&
    analysis.bestCandidate !== null &&
    exactOutcomeChangesCandidates(
      analysis.playedCandidate,
      analysis.bestCandidate,
    )
  );
}

function exactOutcomeChangesCandidates(
  played: ReviewCandidate,
  best: ReviewCandidate,
): boolean {
  return (
    played.exact &&
    best.exact &&
    played.score !== null &&
    best.score !== null &&
    played.scoreKind === best.scoreKind &&
    (played.scoreKind === "exactDiscDiff" ||
      played.scoreKind === "winLossDraw") &&
    outcome(played.score) !== outcome(best.score)
  );
}

function outcome(score: number): -1 | 0 | 1 {
  return score === 0 ? 0 : score > 0 ? 1 : -1;
}

function greatRating(analysis: ReviewMoveAnalysis): number {
  const candidate = analysis.playedCandidate;
  if (candidate === null) {
    return 0;
  }
  if (candidate.exact && (candidate.score ?? -1) >= 0) return 100;
  if (candidate.takesCorner) return 80;
  if (candidate.forcesPass) return 70;
  if (candidate.minimizesOpponentMobility) return 60;
  return 10;
}

function swingRating(analysis: ReviewMoveAnalysis): number {
  return exactOutcomeChanges(analysis)
    ? 1_000 + (analysis.scoreGap ?? 0)
    : analysis.scoreGap ?? 0;
}

function learnRating(analysis: ReviewMoveAnalysis): number {
  const played = analysis.playedCandidate;
  const best = analysis.bestCandidate;
  if (played === null || best === null) return 0;
  if (played.allowsOpponentCorner && !best.allowsOpponentCorner) return 100;
  if (best.forcesPass && !played.forcesPass) return 80;
  const mobilityDifference =
    played.opponentLegalMoveCount - best.opponentLegalMoveCount;
  if (mobilityDifference >= REVIEW_MOBILITY_DIFFERENCE) {
    return 60 + mobilityDifference;
  }
  return (analysis.scoreGap ?? 0) >= 2 ? analysis.scoreGap ?? 0 : 0;
}

function highestRated(
  analyses: readonly ReviewMoveAnalysis[],
  rating: (analysis: ReviewMoveAnalysis) => number,
): ReviewMoveAnalysis | null {
  return analyses.reduce<ReviewMoveAnalysis | null>((best, analysis) => {
    if (best === null) return analysis;
    const difference = rating(analysis) - rating(best);
    return difference > 0 ||
      (difference === 0 && analysis.frameIndex < best.frameIndex)
      ? analysis
      : best;
  }, null);
}

function squareLabel(squareIndex: number): string {
  return `${String.fromCharCode("a".charCodeAt(0) + (squareIndex % 8))}${Math.floor(squareIndex / 8) + 1}`;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  return "Review analysis failed with an unknown error.";
}
