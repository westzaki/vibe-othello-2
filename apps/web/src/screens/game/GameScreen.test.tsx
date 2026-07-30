import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BoardSnapshot, CoachAnalysis } from "../../workers/protocol";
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
    const restart = vi.fn();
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
