import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { BoardSnapshot } from "../../../workers/protocol";
import { GameEventOverlay } from "./GameEventOverlay";

function terminalSnapshot(): BoardSnapshot {
  return {
    cells: Array.from({ length: 64 }, () => null),
    sideToMove: "white",
    legalMoves: [],
    hasLegalMove: false,
    isTerminal: true,
    discCounts: { black: 29, white: 35 },
    result: { black: 29, white: 35, winner: "white" },
  };
}

describe("GameEventOverlay", () => {
  it("announces a pass over the board", () => {
    render(
      <GameEventOverlay
        config={{ mode: "twoPlayers" }}
        state={{
          phase: "working",
          operation: "pass",
          snapshot: {
            ...terminalSnapshot(),
            sideToMove: "black",
            isTerminal: false,
            result: null,
          },
          error: null,
        }}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("PASS");
    expect(alert).toHaveTextContent("プレイヤー1（黒）はパスです");
    expect(alert).toHaveTextContent("プレイヤー2（白）の手番に進みます");
  });

  it("shows the winner and final score in a modal game result", () => {
    render(
      <GameEventOverlay
        config={{ mode: "cpu", humanColor: "white", difficulty: 5 }}
        state={{ phase: "ready", snapshot: terminalSnapshot(), error: null }}
        resultActions={{ onRestart: vi.fn(), onExit: vi.fn() }}
      />,
    );

    expect(screen.getByRole("dialog", { name: "あなた（白）の勝ち！" })).toHaveAttribute(
      "aria-modal",
      "true",
    );
    expect(screen.getByText("GAME OVER")).toBeInTheDocument();
    expect(screen.getByLabelText("最終スコア 黒 29、白 35")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "↻ もう一度あそぶ" })).toHaveFocus();
  });
});
