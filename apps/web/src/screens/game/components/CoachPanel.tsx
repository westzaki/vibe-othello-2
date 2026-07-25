import type {
  CoachCandidate,
  SearchScoreKind,
  SearchSummary,
} from "../../../workers/protocol";
import styles from "../GameScreen.module.css";
import { coordinateFromSquareIndex } from "../model/gamePresentation";
import type { CoachState } from "../model/useGameSession";

interface CoachPanelProps {
  coachState: CoachState;
  canAskCoach: boolean;
  onAskCoach: () => void;
}

export function CoachPanel({ coachState, canAskCoach, onAskCoach }: CoachPanelProps) {
  const analyzing = coachState.phase === "analyzing";

  return (
    <section className={styles.coachPanel} aria-labelledby="coach-title">
      <div className={styles.coachHeading}>
        <span aria-hidden="true">🧑‍🏫</span>
        <div>
          <small>COACH</small>
          <h3 id="coach-title">コーチに聞く</h3>
        </div>
      </div>

      <button
        className={styles.coachButton}
        type="button"
        disabled={!canAskCoach || analyzing}
        onClick={onAskCoach}
      >
        {analyzing
          ? "コーチが考え中…"
          : coachState.phase === "ready"
            ? "もう一度コーチに聞く"
            : "おすすめの手を教えて"}
      </button>

      <div className={styles.coachResult} aria-live="polite">
        {analyzing ? <p>強いエンジンで候補手を比べています。</p> : null}
        {coachState.phase === "idle" && !canAskCoach ? (
          <p>あなたの手番になったらコーチに聞けます。</p>
        ) : null}
        {coachState.phase === "idle" && canAskCoach ? (
          <p>迷ったときに押すと、おすすめの場所と理由を説明します。</p>
        ) : null}
        {coachState.phase === "failed" ? (
          <p className={styles.coachError}>{coachState.error}</p>
        ) : null}
        {coachState.phase === "ready" ? (
          <>
            <p className={styles.coachSearchNote}>
              {coachSearchNote(coachState.analysis.search)}
            </p>
            <ol className={styles.coachCandidates}>
              {coachState.analysis.candidates.map((candidate) => (
                <CoachCandidateCard key={candidate.rank} candidate={candidate} />
              ))}
            </ol>
          </>
        ) : null}
      </div>
    </section>
  );
}

function CoachCandidateCard({ candidate }: { candidate: CoachCandidate }) {
  const coordinate = coordinateFromSquareIndex(candidate.squareIndex);
  const reasons = coachReasons(candidate);

  return (
    <li
      className={
        candidate.rank === 1 ? styles.coachCandidatePrimary : styles.coachCandidateSecondary
      }
    >
      <div className={styles.coachCandidateTitle}>
        <span>{candidate.rank}</span>
        <strong>
          {candidate.rank === 1 ? "第一候補" : "もう一つの候補"}：{coordinate}
        </strong>
      </div>
      {candidate.rank === 2 ? <small>第一候補と評価が近い手です。</small> : null}
      {reasons.map((reason) => (
        <p key={reason}>{reason}</p>
      ))}
    </li>
  );
}

function coachReasons(candidate: CoachCandidate): string[] {
  const reasons: string[] = [];

  const outcome = exactOutcome(candidate.score, candidate.scoreKind, candidate.exact);
  if (outcome !== null) {
    reasons.push(outcome);
  }
  if (candidate.takesCorner) {
    reasons.push("ひっくり返されない角を確保できます。");
  }
  if (candidate.forcesPass) {
    reasons.push("相手に置ける場所がなくなり、続けて自分の手番にできます。");
  } else if (candidate.minimizesOpponentMobility) {
    reasons.push(
      `相手の次の置き場所を${candidate.opponentLegalMoveCount}か所に抑えられます。`,
    );
  }
  if (candidate.avoidsCornerRisk) {
    reasons.push("ほかの手より、次に相手へ角を渡す危険を避けられます。");
  }
  if (reasons.length === 0) {
    reasons.push("すぐの石数だけでなく、その先の展開まで読んだ評価が高い手です。");
  }

  return reasons.slice(0, 2);
}

function coachSearchNote(search: SearchSummary): string {
  if (search.exact && search.scoreKind === "exactDiscDiff") {
    return "終局まで読み切った結果です";
  }
  if (search.exact && search.scoreKind === "winLossDraw") {
    return "勝敗まで読み切った結果です";
  }
  return `深さ${search.completedDepth}まで読んだ結果です`;
}

function exactOutcome(
  score: number,
  scoreKind: SearchScoreKind,
  exact: boolean,
): string | null {
  if (!exact) {
    return null;
  }
  if (scoreKind === "winLossDraw") {
    if (score > 0) {
      return "終局まで正しく進むと、勝てる読みです。";
    }
    if (score === 0) {
      return "終局まで正しく進むと、引き分けにできる読みです。";
    }
    return "厳しい局面ですが、勝敗まで読んだ中でもっとも粘れる手です。";
  }
  if (scoreKind !== "exactDiscDiff") {
    return null;
  }
  if (score > 0) {
    return `終局まで正しく進むと、${score}石差で勝つ読みです。`;
  }
  if (score === 0) {
    return "終局まで正しく進むと、引き分けになる読みです。";
  }
  return `厳しい局面ですが、最終的な差を${Math.abs(score)}石に抑える手です。`;
}
