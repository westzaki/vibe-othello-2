import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { BoardSnapshot, CoachAnalysis } from "../../../workers/protocol";
import { GameSidePanel } from "./GameSidePanel";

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

const state = {
  phase: "ready" as const,
  snapshot,
  error: null,
};

describe("GameSidePanel coach controls", () => {
  it("shows the coach button in CPU games", () => {
    render(
      <GameSidePanel
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: true }}
        state={state}
        coachState={{ phase: "idle" }}
        canAskCoach
        onAskCoach={vi.fn()}
        onRestart={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "おすすめの手を教えて" })).toBeEnabled();
  });

  it("does not show coach controls when coach mode is off", () => {
    render(
      <GameSidePanel
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: false }}
        state={state}
        coachState={{ phase: "idle" }}
        canAskCoach={false}
        onAskCoach={vi.fn()}
        onRestart={vi.fn()}
      />,
    );

    expect(screen.queryByRole("heading", { name: "コーチに聞く" })).not.toBeInTheDocument();
  });

  it("does not show coach controls in a two-player game", () => {
    render(
      <GameSidePanel
        config={{ mode: "twoPlayers" }}
        state={state}
        coachState={{ phase: "idle" }}
        canAskCoach={false}
        onAskCoach={vi.fn()}
        onRestart={vi.fn()}
      />,
    );

    expect(screen.queryByRole("heading", { name: "コーチに聞く" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /おすすめの手/ })).not.toBeInTheDocument();
  });

  it("describes an exact win/loss/draw result without treating it as a disc margin", () => {
    const coachAnalysis: CoachAnalysis = {
      positionKey: snapshot.positionKey,
      perspective: "sideToMove",
      sideToMove: "black",
      candidates: [
        {
          rank: 1,
          scoreGap: 0,
          squareIndex: 19,
          score: 1,
          scoreKind: "winLossDraw",
          bound: "exact",
          completedDepth: 12,
          exact: true,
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
        score: 1,
        scoreKind: "winLossDraw",
        bound: "exact",
        completedDepth: 12,
        nodes: 1_000n,
        elapsedMs: 20,
        stopped: false,
        exact: true,
        candidateCount: 4,
      },
    };

    render(
      <GameSidePanel
        config={{ mode: "cpu", humanColor: "black", difficulty: 5, coachEnabled: true }}
        state={state}
        coachState={{ phase: "ready", analysis: coachAnalysis }}
        canAskCoach
        onAskCoach={vi.fn()}
        onRestart={vi.fn()}
      />,
    );

    expect(screen.getByText("勝敗まで読み切った結果です")).toBeInTheDocument();
    expect(screen.getByText("終局まで正しく進むと、勝てる読みです。")).toBeInTheDocument();
    expect(screen.queryByText(/1石差/)).not.toBeInTheDocument();
  });
});
