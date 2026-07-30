import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type {
  BoardSnapshot,
  GameRecordAction,
  GameRecordV1,
  ReviewMoveAnalysis,
  ReviewStatus,
} from "../../workers/protocol";
import { ReviewScreen, type ReviewClient } from "./ReviewScreen";

const boardRenderMock = vi.hoisted(() => vi.fn());

vi.mock("../game/components/OthelloBoard", () => ({
  OthelloBoard: (props: {
    snapshot: BoardSnapshot;
    markers: readonly { squareIndex: number; kind: string; label: string }[];
    moveFeedbackEnabled: boolean;
    interactive: boolean;
    soundEnabled: boolean;
  }) => {
    boardRenderMock(props);
    return (
      <div
        data-testid="review-board"
        data-position-key={props.snapshot.positionKey}
        data-static={String(!props.moveFeedbackEnabled)}
        data-interactive={String(props.interactive)}
        data-sound={String(props.soundEnabled)}
      >
        {props.markers.map((marker) => (
          <span key={`${marker.kind}-${marker.squareIndex}`}>
            {marker.label}:{marker.squareIndex}
          </span>
        ))}
      </div>
    );
  },
}));

function snapshot(positionKey: string, sideToMove: "black" | "white"): BoardSnapshot {
  return {
    positionKey,
    cells: Array.from({ length: 64 }, () => null),
    sideToMove,
    legalMoves: [19, 20],
    hasLegalMove: true,
    isTerminal: false,
    discCounts: { black: 2, white: 2 },
    result: null,
  };
}

function action(
  ply: number,
  actor: GameRecordAction["actor"],
  color: "black" | "white",
  played: GameRecordAction["action"],
): GameRecordAction {
  return {
    ply,
    actor,
    color,
    action: played,
    beforeSnapshot: snapshot(`${color}:before-${ply}`, color),
    afterSnapshot: snapshot(
      `${color === "black" ? "white" : "black"}:after-${ply}`,
      color === "black" ? "white" : "black",
    ),
  };
}

function completedRecord(): GameRecordV1 {
  return {
    version: 1,
    recordId: "record-1",
    config: {
      mode: "cpu",
      humanColor: "black",
      difficulty: 4,
      coachEnabled: true,
    },
    initialSnapshot: snapshot("black:initial", "black"),
    actions: [
      action(1, "human", "black", { kind: "move", squareIndex: 19 }),
      action(2, "cpu", "white", { kind: "move", squareIndex: 20 }),
      action(3, "human", "black", { kind: "pass" }),
    ],
    finalResult: { black: 35, white: 29, winner: "black" },
    completed: true,
  };
}

function analysis(source: GameRecordV1): ReviewMoveAnalysis {
  const sourceAction = source.actions[0];
  if (sourceAction === undefined || sourceAction.action.kind !== "move") {
    throw new Error("fixture requires a first move");
  }
  const playedCandidate = {
    squareIndex: sourceAction.action.squareIndex,
    score: 2,
    scoreKind: "heuristic" as const,
    bound: "exact" as const,
    completedDepth: 4,
    exact: false,
    flippedCount: 1,
    opponentLegalMoveCount: 5,
    takesCorner: false,
    allowsOpponentCorner: true,
    avoidsCornerRisk: false,
    forcesPass: false,
    minimizesOpponentMobility: false,
  };
  return {
    recordId: source.recordId,
    profileId: "review-v1",
    frameIndex: 1,
    ply: 1,
    positionKey: sourceAction.beforeSnapshot.positionKey,
    sideToMove: "black",
    actor: "human",
    playedAction: sourceAction.action,
    playedCandidate,
    bestCandidate: {
      ...playedCandidate,
      squareIndex: 20,
      score: 7,
      allowsOpponentCorner: false,
      avoidsCornerRisk: true,
    },
    playedIsBest: false,
    comparable: true,
    scoreGap: 5,
    legalMoveCount: 2,
    search: {
      score: 7,
      scoreKind: "heuristic",
      bound: "exact",
      completedDepth: 4,
      nodes: 200n,
      elapsedMs: 8,
      stopped: false,
      exact: false,
      candidateCount: 2,
    },
    explanation: {
      summary: "おすすめ手なら、相手へ角を渡す危険を避けられました。",
      detail: "未校正のエンジン評価では、おすすめ手が高く評価されています。",
      facts: ["avoidsOpponentCorner"],
    },
    status: "completed",
    error: null,
  };
}

function reviewStatus(
  source: GameRecordV1,
  phase: ReviewStatus["phase"] = "completed",
): ReviewStatus {
  const moveAnalysis = analysis(source);
  const processed = phase === "queued" ? 0 : 1;
  return {
    phase,
    reviewId: "review-1",
    recordId: source.recordId,
    profileId: "review-v1",
    totalCount: 1,
    processedCount: processed,
    succeededCount: processed,
    failedCount: 0,
    forcedCount: 0,
    cacheHitCount: 0,
    currentFrameIndex: phase === "queued" ? 1 : null,
    results: processed === 0 ? [] : [moveAnalysis],
    importantMoments:
      processed === 0
        ? []
        : [
            {
              category: "learn",
              frameIndex: 1,
              ply: 1,
              title: "角を渡さない手",
              summary: "相手が角へ置けるかを確認してみよう。",
            },
          ],
    totalElapsedMs: processed * 8,
    maxFrameElapsedMs: processed * 8,
  };
}

function clientWithStart(startResult: ReviewStatus) {
  const startReview = vi.fn<ReviewClient["startReview"]>();
  startReview.mockResolvedValue(startResult);
  const getReviewStatus = vi.fn<ReviewClient["getReviewStatus"]>();
  getReviewStatus.mockResolvedValue(startResult);
  const cancelReview = vi.fn<ReviewClient["cancelReview"]>();
  cancelReview.mockResolvedValue({ ...startResult, phase: "cancelled" });
  const dispose = vi.fn<ReviewClient["dispose"]>();
  return {
    startReview,
    getReviewStatus,
    cancelReview,
    dispose,
  } satisfies ReviewClient;
}

describe("ReviewScreen", () => {
  it("replays every frame and exposes recommendations, pass, timeline, and important moments", async () => {
    const user = userEvent.setup();
    const source = completedRecord();
    const client = clientWithStart(reviewStatus(source));
    const onPlayAgain = vi.fn();
    const onBackToSettings = vi.fn();
    render(
      <ReviewScreen
        record={source}
        onPlayAgain={onPlayAgain}
        onBackToSettings={onBackToSettings}
        createClient={() => client}
      />,
    );

    expect(screen.getByRole("heading", { name: "対局のふりかえり" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "あなた（黒）の勝ち" })).toBeInTheDocument();
    expect(screen.getByLabelText("最終スコア 黒 35、白 29")).toBeInTheDocument();
    expect(screen.getByTestId("review-board")).toHaveAttribute(
      "data-position-key",
      "black:initial",
    );
    expect(screen.getByTestId("review-board")).toHaveAttribute("data-static", "true");
    expect(screen.getByTestId("review-board")).toHaveAttribute("data-interactive", "false");
    expect(screen.getByTestId("review-board")).toHaveAttribute("data-sound", "false");
    expect(await screen.findByText(/解析が完了しました/)).toBeInTheDocument();

    const next = screen.getByRole("button", { name: "次の手へ" });
    await user.click(next);
    expect(screen.getByRole("heading", { name: "1手目：あなた（黒）" })).toBeInTheDocument();
    expect(screen.getByText("d3", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("e3", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("実:19")).toBeInTheDocument();
    expect(screen.getByText("推:20")).toBeInTheDocument();
    expect(screen.getByText(/深さ4まで確認/)).toBeInTheDocument();

    await user.keyboard("{End}");
    expect(screen.getByText("置ける場所がなかったため、パスになりました。")).toBeInTheDocument();
    expect(screen.getByText("パス", { selector: "dd" })).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: "1手目、あなた（黒）のd3へ移動",
      }),
    );
    expect(screen.getByRole("heading", { name: "1手目：あなた（黒）" })).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", {
        name: "1手目、角を渡さない手へ移動",
      }),
    );
    expect(screen.getByText(/角を渡さない手/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "↻ 同じ設定でもう一度" }));
    expect(onPlayAgain).toHaveBeenCalledOnce();
    await user.click(screen.getAllByRole("button", { name: "対戦設定へ戻る" })[0]!);
    expect(onBackToSettings).toHaveBeenCalledOnce();
  });

  it("polls partial analysis using the review and record identity", async () => {
    const source = completedRecord();
    const queued = reviewStatus(source, "queued");
    const completed = reviewStatus(source, "completed");
    const client = clientWithStart(queued);
    client.getReviewStatus.mockResolvedValue(completed);
    const rendered = render(
      <ReviewScreen
        record={source}
        onPlayAgain={vi.fn()}
        onBackToSettings={vi.fn()}
        createClient={() => client}
      />,
    );

    expect(await screen.findByText(/解析が完了しました/)).toBeInTheDocument();
    expect(client.getReviewStatus).toHaveBeenCalledWith("review-1", "record-1");

    rendered.unmount();
    expect(client.cancelReview).not.toHaveBeenCalled();
    expect(client.dispose).toHaveBeenCalledOnce();
  });

  it("cancels an active review before disposing when the screen is left", async () => {
    const source = completedRecord();
    const queued = reviewStatus(source, "queued");
    const client = clientWithStart(queued);
    const rendered = render(
      <ReviewScreen
        record={source}
        onPlayAgain={vi.fn()}
        onBackToSettings={vi.fn()}
        createClient={() => client}
      />,
    );

    expect(
      await screen.findByText("解析が進むと、ここに大事な局面が追加されます。"),
    ).toBeInTheDocument();
    rendered.unmount();

    await waitFor(() => {
      expect(client.cancelReview).toHaveBeenCalledWith("review-1", "record-1");
      expect(client.dispose).toHaveBeenCalledOnce();
    });
  });

  it("keeps the record playable when analysis cannot start", async () => {
    const user = userEvent.setup();
    const source = completedRecord();
    const client = clientWithStart(reviewStatus(source));
    client.startReview.mockRejectedValue(new Error("worker unavailable"));
    render(
      <ReviewScreen
        record={source}
        onPlayAgain={vi.fn()}
        onBackToSettings={vi.fn()}
        createClient={() => client}
      />,
    );

    expect(await screen.findByText(/解析を始められませんでした/)).toBeInTheDocument();
    expect(
      screen.getByText(
        "解析を始められなかったため、対局のポイントを選べませんでした。",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/大きく流れを変えた局面は見つかりませんでした/),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "次の手へ" }));
    expect(screen.getByRole("heading", { name: "1手目：あなた（黒）" })).toBeInTheDocument();
    expect(screen.getByText("実:19")).toBeInTheDocument();
  });

  it("rejects a stale review status from another record", async () => {
    const source = completedRecord();
    const stale = { ...reviewStatus(source), recordId: "record-other" };
    const client = clientWithStart(stale);
    render(
      <ReviewScreen
        record={source}
        onPlayAgain={vi.fn()}
        onBackToSettings={vi.fn()}
        createClient={() => client}
      />,
    );

    expect(await screen.findByText(/解析を始められませんでした/)).toBeInTheDocument();
    expect(screen.queryByText("角を渡さない手")).not.toBeInTheDocument();
  });

  it("does not accept a polled result from a different review profile", async () => {
    const source = completedRecord();
    const queued = reviewStatus(source, "queued");
    const staleProfile = {
      ...reviewStatus(source),
      profileId: "review-v2",
    };
    const client = clientWithStart(queued);
    client.getReviewStatus.mockResolvedValue(staleProfile);
    render(
      <ReviewScreen
        record={source}
        onPlayAgain={vi.fn()}
        onBackToSettings={vi.fn()}
        createClient={() => client}
      />,
    );

    await waitFor(() => {
      expect(client.getReviewStatus).toHaveBeenCalledOnce();
    });
    expect(screen.queryByText("角を渡さない手")).not.toBeInTheDocument();
    expect(screen.getByText(/解析の準備をしています/)).toBeInTheDocument();
  });

  it("does not claim there were no turning points when detailed analysis failed", async () => {
    const source = completedRecord();
    const partialFailure: ReviewStatus = {
      ...reviewStatus(source, "partiallyFailed"),
      succeededCount: 0,
      failedCount: 1,
      results: [],
      importantMoments: [],
    };
    const client = clientWithStart(partialFailure);
    render(
      <ReviewScreen
        record={source}
        onPlayAgain={vi.fn()}
        onBackToSettings={vi.fn()}
        createClient={() => client}
      />,
    );

    expect(
      await screen.findByText(
        "一部の局面を詳しく解析できなかったため、対局のポイントを選べませんでした。",
      ),
    ).toBeInTheDocument();
  });
});
