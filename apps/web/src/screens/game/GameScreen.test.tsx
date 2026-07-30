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
  }: {
    coachCandidates: readonly { squareIndex: number; rank: 1 | 2 }[];
  }) => (
    <div data-testid="board" data-coach-candidates={JSON.stringify(coachCandidates)} />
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
    expect(onExit).toHaveBeenCalledOnce();
    expect(
      screen.getByRole("navigation", { name: "対局メニュー" }).nextElementSibling,
    ).toContainElement(screen.getByTestId("board"));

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
