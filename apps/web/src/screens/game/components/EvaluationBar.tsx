import type { PositionEvaluation } from "../../../workers/protocol";
import styles from "../GameScreen.module.css";

const MAX_DISC_DIFFERENCE = 64;
const HEURISTIC_CURVE_SCALE = 16;

interface EvaluationBarProps {
  evaluation: PositionEvaluation | null;
  loading: boolean;
  failed: boolean;
}

export function EvaluationBar({
  evaluation,
  loading,
  failed,
}: EvaluationBarProps) {
  const copy = evaluationCopy(evaluation, loading, failed);
  const blackShare = blackShareForEvaluation(evaluation);

  return (
    <section className={styles.evaluation} aria-label="形勢判断">
      <div className={styles.evaluationHeading}>
        <span>POSITION</span>
        <strong>{copy.summary}</strong>
        <small>{copy.detail}</small>
      </div>
      <div
        className={styles.evaluationMeter}
        role="meter"
        aria-label="形勢判断（黒視点）"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(blackShare)}
        aria-valuetext={`${copy.summary}、${copy.detail}`}
      >
        <span
          className={styles.evaluationBlack}
          style={{ width: `${blackShare}%` }}
        />
        <span
          className={styles.evaluationWhite}
          style={{ width: `${100 - blackShare}%` }}
        />
        <i className={styles.evaluationCenter} aria-hidden="true" />
      </div>
      <div className={styles.evaluationLabels} aria-hidden="true">
        <span>
          <i className={`${styles.tinyDisc} ${styles.tinyDiscBlack}`} />
          黒
        </span>
        <span>
          白
          <i className={`${styles.tinyDisc} ${styles.tinyDiscWhite}`} />
        </span>
      </div>
    </section>
  );
}

interface EvaluationCopy {
  summary: string;
  detail: string;
}

export function evaluationCopy(
  evaluation: PositionEvaluation | null,
  loading: boolean,
  failed: boolean,
): EvaluationCopy {
  if (evaluation === null) {
    return failed
      ? { summary: "形勢を表示できません", detail: "対局は続けられます" }
      : {
          summary: "形勢を計算中",
          detail: loading ? "読み込み中" : "準備中",
        };
  }

  if (evaluation.kind === "heuristic") {
    return {
      summary: advantageDirection(evaluation.value),
      detail: `形勢値 ${signedValue(evaluation.value)}`,
    };
  }

  return {
    summary: discDifferenceLabel(evaluation.value),
    detail:
      evaluation.kind === "exactDiscDiff" ? "最終石差" : "予想石差",
  };
}

export function blackShareForEvaluation(
  evaluation: PositionEvaluation | null,
): number {
  if (evaluation === null) {
    return 50;
  }

  if (evaluation.kind === "heuristic") {
    return (
      50 +
      (Math.atan(evaluation.value / HEURISTIC_CURVE_SCALE) / Math.PI) * 100
    );
  }

  const boundedValue = Math.max(
    -MAX_DISC_DIFFERENCE,
    Math.min(MAX_DISC_DIFFERENCE, evaluation.value),
  );
  return (
    ((MAX_DISC_DIFFERENCE + boundedValue) /
      (MAX_DISC_DIFFERENCE * 2)) *
    100
  );
}

function advantageDirection(value: number): string {
  if (value === 0) {
    return "互角";
  }
  return value > 0 ? "黒優勢" : "白優勢";
}

function discDifferenceLabel(value: number): string {
  if (value === 0) {
    return "引き分け";
  }
  return `${value > 0 ? "黒" : "白"} +${Math.abs(value)}`;
}

function signedValue(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}
