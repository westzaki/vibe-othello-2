import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  BoardSnapshot,
  CoachAnalysis,
  GameRecordV1,
} from "../../workers/protocol";
import { GameScreen } from "./GameScreen";

const { useGameSessionMock } = vi.hoisted(() => ({
  useGameSessionMock: vi.fn(),
}));

vi.mock("./model/useGameSession", () => ({
  useGameSession: useGameSessionMock,
}));

vi.mock("./components/OthelloBoard", () => ({
  OthelloBoard: ({
    coachCandidates,
    interactive,
  }: {
    coachCandidates: readonly { squareIndex: number; rank: 1 | 2 }[];
    interactive: boolean;
  }) => (
    <div data-testid="board" data-coach-candidates={JSON.stringify(coachCandidates)}>
      {interactive ? (
        <button type="button" data-playable="true">
          次の合法手
        </button>
      ) : null}
    </div>
  ),
}));

const snapshot: BoardSnapshot = {
  positionKey: "black:initial",
  cells: Array.from({ length: 64 }, () => null),
  sideToMove: "black",
  legalMoves: [19, 26, 37, 44],
  hasLegalMove: true,
  isTerminal: false,
  discCounts: { black: 2, white: 2 },
  result: null,
};

const analysis: CoachAnalysis = {
  positionKey: snapshot.positionKey,
  perspective: "sideToMove",
  sideToMove: "black",
  candidates: [
    {
      rank: 1,
      scoreGap: 0,
      squareIndex: 19,
      score: 12,
      scoreKind: "heuristic",
      bound: "exact",
      completedDepth: 8,
      exact: false,
      flippedCount: 1,
      opponentLegalMoveCount: 3,
      takesCorner: false,
      allowsOpponentCorner: false,
      avoidsCornerRisk: false,
      forcesPass: false,
      minimizesOpponentMobility: true,
    },
  ],
  search: {
    score: 12,
    scoreKind: "heuristic",
    bound: "exact",
    completedDepth: 8,
    nodes: 1_000n,
    elapsedMs: 20,
    stopped: false,
    exact: false,
    candidateCount: 4,
  },
};

beforeEach(() => {
  useGameSessionMock.mockReset();
});

describe("GameScreen coach integration", () => {
  it("prepares review without stealing focus when the completed record arrives", async () => {
    const user = userEvent.setup();
    const onReview = vi.fn();
    const onExit = vi.fn();
    const terminalSnapshot: BoardSnapshot = {
      ...snapshot,
      positionKey: "black:terminal-review",
      legalMoves: [],
      hasLegalMove: false,
      isTerminal: true,
      discCounts: { black: 36, white: 28 },
      result: { black: 36, white: 28, winner: "black" },
    };
    const completedRecord: GameRecordV1 = {
      version: 1,
      recordId: "record-result",
      config: { mode: "twoPlayers" },
      initialSnapshot: terminalSnapshot,
      actions: [],
      finalResult: terminalSnapshot.result,
      completed: true,
    };
    const baseSession = {
      state: { phase: "ready", snapshot: terminalSnapshot, error: null },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn().mockResolvedValue(undefined),
      undo: vi.fn(),
      canUndo: false,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    };
    useGameSessionMock.mockReturnValue({
      ...baseSession,
      completedRecord: null,
    });

    const rendered = render(
      <GameScreen
        config={{ mode: "twoPlayers" }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={onExit}
        onReview={onReview}
      />,
    );

    const preparing = screen.getByRole("button", {
      name: "ふりかえりを準備中",
    });
    expect(preparing).toBeDisabled();
    expect(screen.getByRole("button", { name: "↻ もう一度" })).toHaveFocus();

    const exit = screen.getByRole("button", { name: "対戦設定" });
    exit.focus();
    expect(exit).toHaveFocus();

    useGameSessionMock.mockReturnValue({
      ...baseSession,
      completedRecord,
    });
    rendered.rerender(
      <GameScreen
        config={{ mode: "twoPlayers" }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={onExit}
        onReview={onReview}
      />,
    );

    const review = screen.getByRole("button", { name: "対局をふりかえる" });
    expect(review).toBeEnabled();
    expect(exit).toHaveFocus();
    await user.click(review);
    expect(onReview).toHaveBeenCalledWith(completedRecord);
  });

  it("keeps coach candidates on the board and the coach panel below it", () => {
    useGameSessionMock.mockReturnValue({
      state: { phase: "ready", snapshot, error: null },
      coachState: { phase: "ready", analysis },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn(),
      undo: vi.fn(),
      canUndo: false,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });

    render(
      <GameScreen
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: true }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByTestId("board")).toHaveAttribute(
      "data-coach-candidates",
      JSON.stringify(analysis.candidates),
    );
    expect(screen.getByRole("heading", { name: "コーチに聞く" })).toBeInTheDocument();
  });

  it("disables restart while the coach is analyzing", () => {
    useGameSessionMock.mockReturnValue({
      state: { phase: "ready", snapshot, error: null },
      coachState: { phase: "analyzing" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn(),
      undo: vi.fn(),
      canUndo: false,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });

    render(
      <GameScreen
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: true }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "はじめから" })).toBeDisabled();
  });

  it("keeps CPU thinking feedback inside the board stage", () => {
    useGameSessionMock.mockReturnValue({
      state: {
        phase: "working",
        operation: "cpu",
        snapshot,
        error: null,
      },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn(),
      undo: vi.fn(),
      canUndo: false,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });

    render(
      <GameScreen
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: false }}
        soundEnabled
        evaluationBarVisible={false}
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByTestId("board").parentElement).toContainElement(
      screen.getByText("CPUが考えています…"),
    );
  });

  it("shows undo only when enabled and always offers resignation", async () => {
    const user = userEvent.setup();
    const undo = vi.fn();
    const onExit = vi.fn();
    useGameSessionMock.mockReturnValue({
      state: { phase: "ready", snapshot, error: null },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn(),
      undo,
      canUndo: true,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });

    const rendered = render(
      <GameScreen
        config={{ mode: "twoPlayers" }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={onExit}
      />,
    );

    await user.click(screen.getByRole("button", { name: "まった" }));
    expect(undo).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "まいった" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(onExit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "対戦設定に戻る" }));
    expect(onExit).toHaveBeenCalledOnce();
    expect(screen.getByTestId("board")).toBeInTheDocument();

    rendered.rerender(
      <GameScreen
        config={{ mode: "twoPlayers" }}
        soundEnabled
        evaluationBarVisible
        undoEnabled={false}
        onExit={onExit}
      />,
    );
    expect(screen.queryByRole("button", { name: "まった" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "まいった" })).toBeInTheDocument();
  });

  it("confirms before restarting a game that has progressed", async () => {
    const user = userEvent.setup();
    let finishRestart: (() => void) | undefined;
    const restart = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishRestart = resolve;
        }),
    );
    useGameSessionMock.mockReturnValue({
      state: {
        phase: "ready",
        snapshot: {
          ...snapshot,
          positionKey: "white:after-move",
          discCounts: { black: 4, white: 1 },
        },
        error: null,
      },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart,
      undo: vi.fn(),
      canUndo: true,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });

    render(
      <GameScreen
        config={{ mode: "twoPlayers" }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    const restartButton = screen.getByRole("button", { name: "はじめから" });
    await user.click(restartButton);
    expect(restart).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveAccessibleName(
      "はじめからやり直しますか？",
    );

    await user.click(screen.getByRole("button", { name: "対局を続ける" }));
    expect(restartButton).toHaveFocus();

    await user.click(restartButton);
    await user.click(screen.getByRole("button", { name: "この対局をやり直す" }));
    expect(restart).toHaveBeenCalledOnce();
    expect(restartButton).not.toHaveFocus();

    finishRestart?.();
    await waitFor(() => expect(restartButton).toHaveFocus());
  });

  it("keeps terminal results behind an open resignation confirmation", async () => {
    const user = userEvent.setup();
    useGameSessionMock.mockReturnValue({
      state: {
        phase: "working",
        operation: "cpu",
        snapshot: {
          ...snapshot,
          positionKey: "white:before-terminal-cpu-move",
          sideToMove: "white",
          discCounts: { black: 30, white: 33 },
        },
        error: null,
      },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn().mockResolvedValue(undefined),
      undo: vi.fn(),
      canUndo: true,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });

    const rendered = render(
      <GameScreen
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: false }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "まいった" }));
    const confirmation = screen.getByRole("alertdialog", {
      name: "対戦をおわりますか？",
    });
    expect(confirmation).toContainElement(document.activeElement as HTMLElement);

    useGameSessionMock.mockReturnValue({
      state: {
        phase: "ready",
        snapshot: {
          ...snapshot,
          positionKey: "black:terminal",
          legalMoves: [],
          hasLegalMove: false,
          isTerminal: true,
          discCounts: { black: 30, white: 34 },
          result: { black: 30, white: 34, winner: "white" },
        },
        error: null,
      },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn().mockResolvedValue(undefined),
      undo: vi.fn(),
      canUndo: true,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });
    rendered.rerender(
      <GameScreen
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: false }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByRole("alertdialog")).toBe(confirmation);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "↻ もう一度" })).not.toBeInTheDocument();
    expect(confirmation).toContainElement(document.activeElement as HTMLElement);

    await user.click(screen.getByRole("button", { name: "対局を続ける" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "↻ もう一度" })).toHaveFocus();
  });

  it("mounts a pending pass dialog only after resignation confirmation closes", async () => {
    const user = userEvent.setup();
    useGameSessionMock.mockReturnValue({
      state: {
        phase: "working",
        operation: "cpu",
        snapshot: {
          ...snapshot,
          positionKey: "white:before-pass-cpu-move",
          sideToMove: "white",
          discCounts: { black: 16, white: 12 },
        },
        error: null,
      },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn().mockResolvedValue(undefined),
      undo: vi.fn(),
      canUndo: true,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });

    const rendered = render(
      <GameScreen
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: false }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "まいった" }));
    const confirmation = screen.getByRole("alertdialog", {
      name: "対戦をおわりますか？",
    });

    useGameSessionMock.mockReturnValue({
      state: {
        phase: "working",
        operation: "pass",
        snapshot: {
          ...snapshot,
          positionKey: "black:must-pass",
          legalMoves: [],
          hasLegalMove: false,
          discCounts: { black: 14, white: 15 },
        },
        error: null,
      },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn().mockResolvedValue(undefined),
      undo: vi.fn(),
      canUndo: true,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });
    rendered.rerender(
      <GameScreen
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: false }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByRole("alertdialog")).toBe(confirmation);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "OK" })).not.toBeInTheDocument();
    expect(confirmation).toContainElement(document.activeElement as HTMLElement);

    await user.click(screen.getByRole("button", { name: "対局を続ける" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(
      screen.getByRole("dialog", { name: "あなた（黒）はパス" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "OK" })).toHaveFocus();
  });

  it("makes the game behind the pass dialog inert and restores move focus", async () => {
    const user = userEvent.setup();
    const confirmPass = vi.fn();
    useGameSessionMock.mockReturnValue({
      state: {
        phase: "working",
        operation: "pass",
        snapshot: { ...snapshot, hasLegalMove: false, legalMoves: [] },
        error: null,
      },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn(),
      undo: vi.fn(),
      canUndo: true,
      confirmPass,
      askCoach: vi.fn(),
    });

    const rendered = render(
      <GameScreen
        config={{ mode: "twoPlayers" }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByRole("dialog")).toHaveAccessibleName(
      "プレイヤー1（黒）はパス",
    );
    expect(
      screen.getByRole("navigation", { name: "対局メニュー", hidden: true })
        .parentElement,
    ).toHaveAttribute("inert");
    expect(screen.getByTestId("board").parentElement).toHaveAttribute("inert");

    await user.click(screen.getByRole("button", { name: "OK" }));
    expect(confirmPass).toHaveBeenCalledOnce();
    useGameSessionMock.mockReturnValue({
      state: {
        phase: "ready",
        snapshot: { ...snapshot, sideToMove: "white" },
        error: null,
      },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn(),
      undo: vi.fn(),
      canUndo: true,
      confirmPass,
      askCoach: vi.fn(),
    });
    rendered.rerender(
      <GameScreen
        config={{ mode: "twoPlayers" }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "次の合法手" })).toHaveFocus();
  });

  it("does not show coach controls when coach mode is off", () => {
    useGameSessionMock.mockReturnValue({
      state: { phase: "ready", snapshot, error: null },
      coachState: { phase: "idle" },
      evaluationState: { phase: "idle" },
      play: vi.fn(),
      restart: vi.fn(),
      undo: vi.fn(),
      canUndo: false,
      confirmPass: vi.fn(),
      askCoach: vi.fn(),
    });

    render(
      <GameScreen
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: false }}
        soundEnabled
        evaluationBarVisible
        undoEnabled
        onExit={vi.fn()}
      />,
    );

    expect(screen.queryByRole("heading", { name: "コーチに聞く" })).not.toBeInTheDocument();
  });
});
