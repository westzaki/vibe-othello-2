import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { BoardSnapshot } from "../../../workers/protocol";
import { GameStatusBanner } from "./GameStatusBanner";

function snapshot(overrides: Partial<BoardSnapshot> = {}): BoardSnapshot {
  return {
    positionKey: "black:test",
    cells: Array.from({ length: 64 }, () => null),
    sideToMove: "black",
    legalMoves: [19],
    hasLegalMove: true,
    isTerminal: false,
    discCounts: { black: 2, white: 2 },
    result: null,
    ...overrides,
  };
}

describe("GameStatusBanner", () => {
  it("omits internal move, undo, and pass processing messages", () => {
    const { rerender } = render(
      <GameStatusBanner
        state={{
          phase: "ready",
          snapshot: snapshot(),
          error: null,
        }}
      />,
    );

    expect(screen.queryByText("準備中…")).not.toBeInTheDocument();

    rerender(
      <GameStatusBanner
        state={{
          phase: "working",
          operation: "move",
          snapshot: snapshot(),
          error: null,
        }}
      />,
    );
    expect(screen.queryByText("反映中…")).not.toBeInTheDocument();

    rerender(
      <GameStatusBanner
        state={{
          phase: "working",
          operation: "undo",
          snapshot: snapshot(),
          error: null,
        }}
      />,
    );
    expect(screen.queryByText("反映中…")).not.toBeInTheDocument();

    rerender(
      <GameStatusBanner
        state={{
          phase: "working",
          operation: "pass",
          snapshot: snapshot({ legalMoves: [], hasLegalMove: false }),
          error: null,
        }}
      />,
    );

    expect(screen.queryByText("準備中…")).not.toBeInTheDocument();
  });

  it("shows an error even when the last snapshot is terminal", () => {
    render(
      <GameStatusBanner
        state={{
          phase: "failed",
          snapshot: snapshot({
            legalMoves: [],
            hasLegalMove: false,
            isTerminal: true,
            result: { black: 40, white: 24, winner: "black" },
          }),
          error: "リセットに失敗しました",
        }}
      />,
    );

    expect(screen.getByText("読み込めませんでした")).toBeInTheDocument();
    expect(screen.getByText("リセットに失敗しました")).toBeInTheDocument();
  });
});
