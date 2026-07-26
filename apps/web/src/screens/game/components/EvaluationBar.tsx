import type { GameConfig } from "../../../domain/game";
import type { PositionEvaluation } from "../../../workers/protocol";
import styles from "../GameScreen.module.css";
import {
  evaluationChangePresentation,
  evaluationPresentation,
} from "../model/evaluationDisplay";

interface EvaluationComparison {
  previous: PositionEvaluation;
  current: PositionEvaluation;
}

interface EvaluationBarProps {
  config: GameConfig;
  evaluation: PositionEvaluation | null;
  comparison: EvaluationComparison | null;
  loading: boolean;
  failed: boolean;
}

export function EvaluationBar({
  config,
  evaluation,
  comparison,
  loading,
  failed,
}: EvaluationBarProps) {
  const presentation =
    evaluation === null ? null : evaluationPresentation(evaluation, config);
  const change =
    comparison === null
      ? null
      : evaluationChangePresentation(
          comparison.previous,
          comparison.current,
          config,
        );
  const summary =
    presentation?.summary ??
    (failed ? "形勢を表示できません" : "形勢を計算中");
  const statusDetail = failed
    ? "対局は続けられます"
    : loading
      ? "読み込み中"
      : "準備中";
  const blackShare = presentation?.blackShare ?? 50;
  const ariaValueText = [summary, change?.text].filter(Boolean).join("。 ");

  return (
    <section className={styles.evaluation} aria-label="形勢判断">
      <div className={styles.evaluationHeading}>
        <span>形勢</span>
        <strong>{summary}</strong>
        {presentation === null ? <small>{statusDetail}</small> : <i />}
      </div>
      <div
        className={styles.evaluationMeter}
        role="meter"
        aria-label="形勢判断（黒視点）"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(blackShare)}
        aria-valuetext={ariaValueText}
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
      {change === null ? null : (
        <p className={styles.evaluationChange} aria-live="polite">
          <strong aria-hidden="true">{change.indicator}</strong>
          <span>{change.text}</span>
        </p>
      )}
      {presentation === null ? null : (
        <details className={styles.evaluationDetails}>
          <summary>評価の詳細</summary>
          <span>{presentation.rawDetail}</span>
        </details>
      )}
    </section>
  );
}
