import type {
  CoachAnalysis,
  CoachCandidate,
  PositionAnalysis,
  PositionAnalysisCandidate,
} from "../protocol";

const NEAR_CANDIDATE_MAX_SCORE_GAP = 2;

export function coachAnalysisFromPosition(analysis: PositionAnalysis): CoachAnalysis {
  const best = analysis.candidates[0];
  if (best === undefined) {
    throw new Error("Coach analysis requires at least one candidate.");
  }

  const selected = [
    best,
    ...analysis.candidates
      .slice(1, 2)
      .filter((candidate) => isNearSecondCandidate(best, candidate)),
  ];

  return {
    positionKey: analysis.positionKey,
    perspective: analysis.perspective,
    sideToMove: analysis.sideToMove,
    candidates: selected.map(
      (candidate, index) =>
        ({
          ...candidate,
          rank: (index + 1) as 1 | 2,
          scoreGap: best.score - candidate.score,
        }) satisfies CoachCandidate,
    ),
    search: analysis.search,
  };
}

function isNearSecondCandidate(
  best: PositionAnalysisCandidate,
  candidate: PositionAnalysisCandidate,
): boolean {
  return (
    best.bound === "exact" &&
    candidate.bound === "exact" &&
    best.scoreKind === candidate.scoreKind &&
    best.completedDepth === candidate.completedDepth &&
    best.score - candidate.score <= NEAR_CANDIDATE_MAX_SCORE_GAP
  );
}
