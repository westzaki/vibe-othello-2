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
  it("identifies the passing player and the next player", () => {
    render(
      <GameStatusBanner
        config={{ mode: "twoPlayers" }}
        state={{
          phase: "working",
          operation: "pass",
          snapshot: snapshot({ legalMoves: [], hasLegalMove: false }),
          error: null,
        }}
      />,
    );

    expect(screen.getByText("プレイヤー1（黒）はパスです")).toBeInTheDocument();
    expect(
      screen.getByText("置ける場所がないため、プレイヤー2（白）の手番に進みます"),
    ).toBeInTheDocument();
  });

  it("shows an error even when the last snapshot is terminal", () => {
    render(
      <GameStatusBanner
        config={{ mode: "twoPlayers" }}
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

    expect(screen.getByText("ゲームを準備できませんでした")).toBeInTheDocument();
    expect(screen.getByText("リセットに失敗しました")).toBeInTheDocument();
  });
});
