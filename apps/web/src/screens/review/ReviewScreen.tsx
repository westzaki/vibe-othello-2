import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useState,
} from "react";

import { useReducedMotion } from "../../app/providers/ReducedMotionProvider";
import { colorLabel } from "../../domain/game";
import {
  createReviewWorkerClient,
  type ReviewEngineClient,
} from "../../engine/workerClient";
import type {
  GameRecordV1,
  ReviewImportantMoment,
  ReviewStatus,
} from "../../workers/protocol";
import { OthelloBoard } from "../game/components/OthelloBoard";
import { coordinateFromSquareIndex } from "../game/model/gamePresentation";
import {
  actionAtFrame,
  countReviewTargets,
  frameTimelineLabel,
  isReviewFinished,
  isReviewRunning,
  markersForFrame,
  playerLabelForReview,
  presentFrame,
  resultTitle,
  reviewProgressText,
  snapshotAtFrame,
} from "./reviewPresentation";
import styles from "./ReviewScreen.module.css";

const REVIEW_POLL_INTERVAL_MS = 120;
const NOOP_PLAY = () => {};

export type ReviewClient = ReviewEngineClient;

export type ReviewClientFactory = () => ReviewClient;

const DEFAULT_CREATE_CLIENT: ReviewClientFactory = createReviewWorkerClient;

interface ReviewScreenProps {
  record: GameRecordV1;
  onPlayAgain: () => void;
  onBackToSettings: () => void;
  createClient?: ReviewClientFactory;
}

export function ReviewScreen({
  record,
  onPlayAgain,
  onBackToSettings,
  createClient = DEFAULT_CREATE_CLIENT,
}: ReviewScreenProps) {
  const reducedMotion = useReducedMotion();
  const [frameIndex, setFrameIndex] = useState(0);
  const [reviewStatus, setReviewStatus] = useState<ReviewStatus | null>(null);
  const [reviewFailedToStart, setReviewFailedToStart] = useState(false);
  const lastFrameIndex = record.actions.length;
  const fallbackTargetCount = useMemo(() => countReviewTargets(record), [record]);

  useEffect(() => {
    setFrameIndex(0);
    setReviewStatus(null);
    setReviewFailedToStart(false);

    const client = createClient();
    let alive = true;
    let pollTimer: number | undefined;
    let activeReviewId: string | null = null;
    let activeProfileId: string | null = null;
    let latestPhase: ReviewStatus["phase"] = "idle";

    const clearPoll = () => {
      if (pollTimer !== undefined) {
        window.clearTimeout(pollTimer);
        pollTimer = undefined;
      }
    };

    const acceptStatus = (next: ReviewStatus): boolean => {
      if (
        !alive ||
        next.recordId !== record.recordId ||
        next.reviewId === null ||
        (activeReviewId !== null && next.reviewId !== activeReviewId) ||
        (activeProfileId !== null && next.profileId !== activeProfileId)
      ) {
        return false;
      }
      activeReviewId = next.reviewId;
      activeProfileId = next.profileId;
      latestPhase = next.phase;
      setReviewStatus(next);
      return true;
    };

    const schedulePoll = () => {
      clearPoll();
      pollTimer = window.setTimeout(() => {
        void poll();
      }, REVIEW_POLL_INTERVAL_MS);
    };

    const poll = async () => {
      if (!alive || activeReviewId === null) {
        return;
      }
      try {
        const next = await client.getReviewStatus(
          activeReviewId,
          record.recordId,
        );
        if (!acceptStatus(next)) {
          return;
        }
        if (!isReviewFinished(next)) {
          schedulePoll();
        }
      } catch {
        if (alive) {
          setReviewFailedToStart(true);
        }
      }
    };

    const start = async () => {
      try {
        const initialStatus = await client.startReview(record);
        if (!acceptStatus(initialStatus)) {
          if (alive) {
            setReviewFailedToStart(true);
          }
          return;
        }
        if (!isReviewFinished(initialStatus)) {
          schedulePoll();
        }
      } catch {
        if (alive) {
          setReviewFailedToStart(true);
        }
      }
    };
    void start();

    return () => {
      alive = false;
      clearPoll();
      if (activeReviewId !== null && isRunningPhase(latestPhase)) {
        void client
          .cancelReview(activeReviewId, record.recordId)
          .catch(() => undefined)
          .finally(() => client.dispose());
      } else {
        client.dispose();
      }
    };
  }, [createClient, record]);

  const snapshot = snapshotAtFrame(record, frameIndex);
  const frame = useMemo(
    () => presentFrame(record, reviewStatus, frameIndex),
    [frameIndex, record, reviewStatus],
  );
  const markers = useMemo(
    () => markersForFrame(record, reviewStatus, frameIndex),
    [frameIndex, record, reviewStatus],
  );
  const importantMoments = useMemo(
    () => visibleImportantMoments(reviewStatus, lastFrameIndex),
    [lastFrameIndex, reviewStatus],
  );
  const progressTotal = reviewStatus?.totalCount || fallbackTargetCount;
  const progressValue = reviewStatus?.processedCount ?? 0;
  const progressText = reviewProgressText(
    reviewStatus,
    fallbackTargetCount,
    reviewFailedToStart,
  );

  const goToFrame = (nextFrameIndex: number) => {
    setFrameIndex(Math.max(0, Math.min(lastFrameIndex, nextFrameIndex)));
  };

  const handleNavigationKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goToFrame(frameIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goToFrame(frameIndex + 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      goToFrame(0);
    } else if (event.key === "End") {
      event.preventDefault();
      goToFrame(lastFrameIndex);
    }
  };

  const finalResult = record.finalResult;

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>GAME REVIEW</span>
          <h1>対局のふりかえり</h1>
        </div>
        <button
          className={styles.backButton}
          type="button"
          onClick={onBackToSettings}
        >
          対戦設定へ戻る
        </button>
      </header>

      <section className={styles.resultCard} aria-labelledby="review-result-title">
        <div className={styles.resultHeading}>
          <span aria-hidden="true">
            {finalResult?.winner === "draw" ? "🤝" : "🏆"}
          </span>
          <div>
            <small>最終結果</small>
            <h2 id="review-result-title">{resultTitle(record)}</h2>
          </div>
        </div>
        {finalResult !== null ? (
          <div
            className={styles.finalScore}
            aria-label={`最終スコア 黒 ${finalResult.black}、白 ${finalResult.white}`}
          >
            <Score
              color="black"
              label={playerLabelForReview(record.config, "black")}
              value={finalResult.black}
            />
            <b aria-hidden="true">−</b>
            <Score
              color="white"
              label={playerLabelForReview(record.config, "white")}
              value={finalResult.white}
            />
          </div>
        ) : null}
        <div className={styles.progressArea}>
          <progress
            aria-label="ふりかえり解析の進捗"
            max={Math.max(progressTotal, 1)}
            value={
              progressTotal === 0 && reviewStatus !== null && isReviewFinished(reviewStatus)
                ? 1
                : progressValue
            }
          />
          <p role="status" aria-live="polite" aria-atomic="true">
            {progressText}
          </p>
        </div>
      </section>

      <section className={styles.currentCard} aria-labelledby="review-current-title">
        <div className={styles.currentHeading}>
          <div>
            <small>
              {frameIndex} / {lastFrameIndex}手目
            </small>
            <h2 id="review-current-title">{frame.title}</h2>
          </div>
          {frame.badge !== null ? (
            <span
              className={`${styles.frameBadge} ${
                frame.badgeTone === null
                  ? ""
                  : styles[badgeClass(frame.badgeTone)]
              }`}
            >
              {frame.badge}
            </span>
          ) : null}
        </div>
        <dl className={styles.moveComparison}>
          <div>
            <dt>
              <span className={styles.playedKey} aria-hidden="true">実</span>
              実際の手
            </dt>
            <dd>{frame.playedLabel}</dd>
          </div>
          <div>
            <dt>
              <span className={styles.recommendedKey} aria-hidden="true">推</span>
              おすすめ手
            </dt>
            <dd>{frame.recommendedLabel}</dd>
          </div>
        </dl>
        <p className={styles.explanation}>{frame.summary}</p>
        {frame.searchNote !== null ? (
          <p className={styles.searchNote}>{frame.searchNote}</p>
        ) : null}
        {frame.detail !== null ? (
          <details className={styles.details}>
            <summary>解析の詳細</summary>
            <p>{frame.detail}</p>
          </details>
        ) : null}
      </section>

      <section className={styles.boardPanel} aria-label="選択中の局面">
        <OthelloBoard
          snapshot={snapshot}
          interactive={false}
          soundEnabled={false}
          reducedMotion={reducedMotion}
          markers={markers}
          moveFeedbackEnabled={false}
          onPlay={NOOP_PLAY}
        />
        <ul className={styles.markerLegend} aria-label="盤面マーカーの凡例">
          <li><span className={styles.playedKey} aria-hidden="true">実</span>実際に打った場所</li>
          <li><span className={styles.recommendedKey} aria-hidden="true">推</span>おすすめの場所</li>
          <li><span className={styles.bothKey} aria-hidden="true">✓</span>同じ場所</li>
        </ul>
      </section>

      <nav
        className={styles.navigation}
        aria-label="棋譜の手順"
        onKeyDown={handleNavigationKey}
      >
        <button
          type="button"
          aria-label="最初の局面へ"
          aria-keyshortcuts="Home"
          disabled={frameIndex === 0}
          onClick={() => goToFrame(0)}
        >
          <span aria-hidden="true">|◀</span> 最初
        </button>
        <button
          type="button"
          aria-label="前の手へ"
          aria-keyshortcuts="ArrowLeft"
          disabled={frameIndex === 0}
          onClick={() => goToFrame(frameIndex - 1)}
        >
          <span aria-hidden="true">◀</span> 前
        </button>
        <button
          type="button"
          aria-label="次の手へ"
          aria-keyshortcuts="ArrowRight"
          disabled={frameIndex === lastFrameIndex}
          onClick={() => goToFrame(frameIndex + 1)}
        >
          次 <span aria-hidden="true">▶</span>
        </button>
        <button
          type="button"
          aria-label="最後の局面へ"
          aria-keyshortcuts="End"
          disabled={frameIndex === lastFrameIndex}
          onClick={() => goToFrame(lastFrameIndex)}
        >
          最後 <span aria-hidden="true">▶|</span>
        </button>
      </nav>

      <p className={styles.visuallyHidden} aria-live="polite" aria-atomic="true">
        {frameIndex === 0
          ? "対局開始の局面を表示しています"
          : `${frameTimelineLabel(record, frameIndex).replace("へ移動", "を表示しています")}`}
      </p>

      <section className={styles.timelineSection} aria-labelledby="review-timeline-title">
        <div className={styles.sectionHeading}>
          <h2 id="review-timeline-title">手数から選ぶ</h2>
          <small>横に動かせます</small>
        </div>
        <ol className={styles.timeline}>
          {Array.from({ length: lastFrameIndex + 1 }, (_, index) => {
            const action = actionAtFrame(record, index);
            const shortMove =
              action === null
                ? "開始"
                : action.action.kind === "pass"
                  ? "PASS"
                  : coordinateFromSquareIndex(action.action.squareIndex);
            return (
              <li key={index}>
                <button
                  type="button"
                  aria-label={frameTimelineLabel(record, index)}
                  aria-current={frameIndex === index ? "step" : undefined}
                  onClick={() => goToFrame(index)}
                >
                  <strong>{index}</strong>
                  <span>{shortMove}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <section className={styles.momentsSection} aria-labelledby="review-moments-title">
        <div className={styles.sectionHeading}>
          <h2 id="review-moments-title">対局のポイント</h2>
          <small>最大3件</small>
        </div>
        {importantMoments.length > 0 ? (
          <ul className={styles.momentList}>
            {importantMoments.map((moment) => (
              <li key={`${moment.category}-${moment.frameIndex}`}>
                <button
                  className={styles.momentCard}
                  type="button"
                  aria-label={`${moment.ply}手目、${moment.title}へ移動`}
                  onClick={() => goToFrame(moment.frameIndex)}
                >
                  <span className={styles[momentClass(moment.category)]}>
                    {moment.title}
                  </span>
                  <strong>{moment.ply}手目</strong>
                  <small>{moment.summary}</small>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.emptyMoments}>
            {reviewFailedToStart
              ? "解析を始められなかったため、対局のポイントを選べませんでした。"
              : reviewStatus === null || isReviewRunning(reviewStatus)
                ? "解析が進むと、ここに大事な局面が追加されます。"
                : reviewStatus.phase === "partiallyFailed"
                  ? "一部の局面を詳しく解析できなかったため、対局のポイントを選べませんでした。"
                  : "この対局では、特に大きく流れを変えた局面は見つかりませんでした。"}
          </p>
        )}
      </section>

      <footer className={styles.footerActions}>
        <button className={styles.playAgainButton} type="button" onClick={onPlayAgain}>
          ↻ 同じ設定でもう一度
        </button>
        <button className={styles.settingsButton} type="button" onClick={onBackToSettings}>
          対戦設定へ戻る
        </button>
      </footer>
    </main>
  );
}

interface ScoreProps {
  color: "black" | "white";
  label: string;
  value: number;
}

function Score({ color, label, value }: ScoreProps) {
  return (
    <span>
      <i className={color === "black" ? styles.blackDisc : styles.whiteDisc} aria-hidden="true" />
      <small>{label}（{colorLabel(color)}）</small>
      <strong>{value}</strong>
    </span>
  );
}

function visibleImportantMoments(
  status: ReviewStatus | null,
  lastFrameIndex: number,
): ReviewImportantMoment[] {
  if (status === null) {
    return [];
  }
  const seenFrames = new Set<number>();
  return status.importantMoments
    .filter((moment) => {
      if (
        moment.frameIndex < 1 ||
        moment.frameIndex > lastFrameIndex ||
        seenFrames.has(moment.frameIndex)
      ) {
        return false;
      }
      seenFrames.add(moment.frameIndex);
      return true;
    })
    .slice(0, 3);
}

function badgeClass(tone: NonNullable<ReturnType<typeof presentFrame>["badgeTone"]>): string {
  if (tone === "good") {
    return "frameBadgeGood";
  }
  if (tone === "learn") {
    return "frameBadgeLearn";
  }
  return "frameBadgeNeutral";
}

function momentClass(category: ReviewImportantMoment["category"]): string {
  if (category === "great") {
    return "momentGreat";
  }
  if (category === "swing") {
    return "momentSwing";
  }
  return "momentLearn";
}

function isRunningPhase(phase: ReviewStatus["phase"]): boolean {
  return phase === "queued" || phase === "analyzing" || phase === "partial";
}
