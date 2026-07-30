import { colorLabel, type DiscColor, type GameConfig } from "../../domain/game";
import type {
  BoardSnapshot,
  GameRecordAction,
  GameRecordV1,
  ReviewMoveAnalysis,
  ReviewStatus,
} from "../../workers/protocol";
import type { BoardMarker } from "../game/components/OthelloBoard";
import { coordinateFromSquareIndex } from "../game/model/gamePresentation";

export type ReviewFrameState =
  | "initial"
  | "pass"
  | "notTargeted"
  | "waiting"
  | "analyzing"
  | "completed"
  | "forced"
  | "failed"
  | "unavailable";

export interface ReviewFramePresentation {
  title: string;
  playedLabel: string;
  recommendedLabel: string;
  badge: string | null;
  badgeTone: "good" | "learn" | "neutral" | null;
  summary: string;
  detail: string | null;
  searchNote: string | null;
  state: ReviewFrameState;
}

export function snapshotAtFrame(
  record: GameRecordV1,
  frameIndex: number,
): BoardSnapshot {
  const action = actionAtFrame(
    record,
    Math.min(frameIndex, record.actions.length),
  );
  return action?.afterSnapshot ?? record.initialSnapshot;
}

export function actionAtFrame(
  record: GameRecordV1,
  frameIndex: number,
): GameRecordAction | null {
  return frameIndex <= 0 ? null : (record.actions[frameIndex - 1] ?? null);
}

export function playerLabelForReview(
  config: GameConfig,
  color: DiscColor,
): string {
  if (config.mode === "twoPlayers") {
    return color === "black" ? "プレイヤー1" : "プレイヤー2";
  }
  return config.humanColor === color ? "あなた" : "CPU";
}

export function resultTitle(record: GameRecordV1): string {
  const result = record.finalResult;
  if (result === null || result.winner === "draw") {
    return result === null ? "対局終了" : "引き分け";
  }
  return `${playerLabelForReview(record.config, result.winner)}（${colorLabel(
    result.winner,
  )}）の勝ち`;
}

export function frameTimelineLabel(
  record: GameRecordV1,
  frameIndex: number,
): string {
  const action = actionAtFrame(record, frameIndex);
  if (action === null) {
    return "対局開始の局面へ移動";
  }
  const actor = `${playerLabelForReview(record.config, action.color)}（${colorLabel(
    action.color,
  )}）`;
  const played =
    action.action.kind === "pass"
      ? "パス"
      : coordinateFromSquareIndex(action.action.squareIndex);
  return `${action.ply}手目、${actor}の${played}へ移動`;
}

export function findFreshAnalysis(
  record: GameRecordV1,
  status: ReviewStatus | null,
  frameIndex: number,
): ReviewMoveAnalysis | null {
  const action = actionAtFrame(record, frameIndex);
  if (
    action === null ||
    action.action.kind !== "move" ||
    !isReviewTarget(record, action) ||
    status === null ||
    status.recordId !== record.recordId
  ) {
    return null;
  }
  const analysis = status.results.find(
    (candidate) => candidate.frameIndex === frameIndex,
  );
  if (
    analysis === undefined ||
    analysis.recordId !== record.recordId ||
    analysis.profileId !== status.profileId ||
    analysis.ply !== action.ply ||
    analysis.positionKey !== action.beforeSnapshot.positionKey ||
    analysis.sideToMove !== action.color ||
    analysis.actor !== action.actor ||
    analysis.playedAction.squareIndex !== action.action.squareIndex
  ) {
    return null;
  }
  return analysis;
}

export function markersForFrame(
  record: GameRecordV1,
  status: ReviewStatus | null,
  frameIndex: number,
): readonly BoardMarker[] {
  const action = actionAtFrame(record, frameIndex);
  if (action === null || action.action.kind !== "move") {
    return [];
  }
  const analysis = findFreshAnalysis(record, status, frameIndex);
  const recommendedSquare =
    analysis?.status === "failed"
      ? null
      : (analysis?.bestCandidate?.squareIndex ?? null);
  if (recommendedSquare === action.action.squareIndex) {
    return [
      {
        squareIndex: action.action.squareIndex,
        kind: "both",
        label: "✓",
        ariaLabel: "実戦手とおすすめ手が同じ",
      },
    ];
  }

  const markers: BoardMarker[] = [
    {
      squareIndex: action.action.squareIndex,
      kind: "played",
      label: "実",
      ariaLabel: "実際に打った場所",
    },
  ];
  if (recommendedSquare !== null) {
    markers.push({
      squareIndex: recommendedSquare,
      kind: "recommended",
      label: "推",
      ariaLabel: "おすすめの場所",
    });
  }
  return markers;
}

export function presentFrame(
  record: GameRecordV1,
  status: ReviewStatus | null,
  frameIndex: number,
): ReviewFramePresentation {
  const action = actionAtFrame(record, frameIndex);
  if (action === null) {
    return {
      title: "対局開始",
      playedLabel: "—",
      recommendedLabel: "—",
      badge: null,
      badgeTone: null,
      summary: "対局開始の局面です。次の手へ進んで、対局をふりかえりましょう。",
      detail: null,
      searchNote: null,
      state: "initial",
    };
  }

  const title = `${action.ply}手目：${playerLabelForReview(
    record.config,
    action.color,
  )}（${colorLabel(action.color)}）`;
  if (action.action.kind === "pass") {
    return {
      title,
      playedLabel: "パス",
      recommendedLabel: "—",
      badge: "パス",
      badgeTone: "neutral",
      summary: "置ける場所がなかったため、パスになりました。",
      detail: null,
      searchNote: null,
      state: "pass",
    };
  }

  const playedLabel = coordinateFromSquareIndex(action.action.squareIndex);
  if (!isReviewTarget(record, action)) {
    return {
      title,
      playedLabel,
      recommendedLabel: "—",
      badge: "解析対象外",
      badgeTone: "neutral",
      summary:
        "CPUが打った手です。CPU戦では、あなたが打った手を中心に解析します。",
      detail: null,
      searchNote: null,
      state: "notTargeted",
    };
  }

  const analysis = findFreshAnalysis(record, status, frameIndex);
  if (analysis === null) {
    const analyzing = isReviewRunning(status) && status?.currentFrameIndex === frameIndex;
    const unavailable = status !== null && isReviewFinished(status);
    return {
      title,
      playedLabel,
      recommendedLabel: unavailable ? "確認できませんでした" : "解析待ち",
      badge: null,
      badgeTone: null,
      summary: unavailable
        ? "この手は詳しく比較できませんでした。棋譜はそのまま見ることができます。"
        : analyzing
          ? "この手を解析しています。完了すると、おすすめ手を表示します。"
          : "解析待ちです。棋譜は先に進められます。",
      detail: null,
      searchNote: null,
      state: unavailable ? "unavailable" : analyzing ? "analyzing" : "waiting",
    };
  }

  if (analysis.status === "failed") {
    return {
      title,
      playedLabel,
      recommendedLabel: "確認できませんでした",
      badge: "解析できませんでした",
      badgeTone: "neutral",
      summary:
        "この局面の解析に失敗しました。棋譜はそのまま見ることができます。",
      detail: null,
      searchNote: null,
      state: "failed",
    };
  }

  if (analysis.status === "forced") {
    return {
      title,
      playedLabel,
      recommendedLabel:
        analysis.bestCandidate === null
          ? playedLabel
          : coordinateFromSquareIndex(analysis.bestCandidate.squareIndex),
      badge: "ここだけ",
      badgeTone: "neutral",
      summary: "ここは置ける場所が1か所だけでした。",
      detail: null,
      searchNote: null,
      state: "forced",
    };
  }

  const recommendedLabel =
    analysis.bestCandidate === null
      ? "確認できませんでした"
      : coordinateFromSquareIndex(analysis.bestCandidate.squareIndex);
  const sameMove = analysis.playedIsBest === true;
  const comparable = analysis.comparable;
  return {
    title,
    playedLabel,
    recommendedLabel,
    badge: sameMove
      ? "おすすめどおり"
      : comparable
        ? "別の手が候補"
        : "おすすめを確認",
    badgeTone: sameMove ? "good" : comparable ? "learn" : "neutral",
    summary:
      !sameMove && !comparable
        ? "おすすめ手は確認できましたが、実際の手との評価差は正確に比べられませんでした。"
        : analysis.explanation.summary,
    detail: analysis.explanation.detail,
    searchNote: searchNote(analysis),
    state: "completed",
  };
}

export function reviewProgressText(
  status: ReviewStatus | null,
  fallbackTotal: number,
  failedToStart: boolean,
): string {
  if (failedToStart) {
    return "解析を始められませんでした。棋譜はそのまま見ることができます。";
  }
  if (status === null || status.phase === "idle" || status.phase === "queued") {
    return "解析の準備をしています。棋譜は先に見ることができます。";
  }
  const total = status.totalCount || fallbackTotal;
  const progress = `${status.processedCount} / ${total}局面を解析しました。`;
  if (status.phase === "completed") {
    return `${progress} 解析が完了しました。`;
  }
  if (status.phase === "partiallyFailed") {
    return `${progress} 一部の手は詳しく解析できませんでした。`;
  }
  if (status.phase === "cancelled") {
    return `${progress} 解析を停止しました。完了した手は見ることができます。`;
  }
  return `${progress} 完了した手から見ることができます。`;
}

export function countReviewTargets(record: GameRecordV1): number {
  return record.actions.filter((action) => isReviewTarget(record, action)).length;
}

export function isReviewRunning(status: ReviewStatus | null): boolean {
  return (
    status?.phase === "queued" ||
    status?.phase === "analyzing" ||
    status?.phase === "partial"
  );
}

export function isReviewFinished(status: ReviewStatus): boolean {
  return (
    status.phase === "completed" ||
    status.phase === "partiallyFailed" ||
    status.phase === "cancelled"
  );
}

function isReviewTarget(record: GameRecordV1, action: GameRecordAction): boolean {
  if (action.action.kind === "pass") {
    return false;
  }
  return record.config.mode === "twoPlayers" || action.actor === "human";
}

function searchNote(analysis: ReviewMoveAnalysis): string | null {
  const search = analysis.search;
  if (search === null) {
    return null;
  }
  if (search.exact) {
    return `終局まで読み切りました（深さ${search.completedDepth}）。`;
  }
  if (search.stopped) {
    return `深さ${search.completedDepth}まで、時間内に確認できた範囲です。`;
  }
  return `深さ${search.completedDepth}まで確認しました。`;
}
