import type { GameConfig } from "../../../domain/game";
import type { PositionEvaluation } from "../../../workers/protocol";
import styles from "../GameScreen.module.css";
import {
  evaluationPresentation,
  type AdvantageStage,
} from "../model/evaluationDisplay";

interface EvaluationBarProps {
  config: GameConfig;
  evaluation: PositionEvaluation | null;
  stage: AdvantageStage | null;
  loading: boolean;
  failed: boolean;
}

export function EvaluationBar({
  config,
  evaluation,
  stage,
  loading,
  failed,
}: EvaluationBarProps) {
  const presentation =
    evaluation === null || stage === null
      ? null
      : evaluationPresentation(evaluation, config, stage);
  const summary =
    presentation?.summary ??
    (failed ? "形勢を表示できません" : "形勢を計算中");
  const statusDetail = failed
    ? "対局は続けられます"
    : loading
      ? "読み込み中"
      : "準備中";
  const blackShare = presentation?.blackShare ?? 50;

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
        aria-valuetext={summary}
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
      <div className={styles.evaluationDetailsSlot}>
        {presentation === null ? (
          <span className={styles.evaluationDetailsPlaceholder} aria-hidden="true">
            評価の詳細
          </span>
        ) : (
          <details className={styles.evaluationDetails}>
            <summary>評価の詳細</summary>
            <span>{presentation.rawDetail}</span>
          </details>
        )}
      </div>
    </section>
  );
}
