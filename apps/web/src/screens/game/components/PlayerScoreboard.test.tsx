import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { GameConfig } from "../../../domain/game";
import type { BoardSnapshot } from "../../../workers/protocol";
import { PlayerScoreboard } from "./PlayerScoreboard";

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

describe("PlayerScoreboard", () => {
  it("announces the active player when the turn changes", () => {
    const config: GameConfig = {
      mode: "cpu",
      humanColor: "black",
      difficulty: 5,
      coachEnabled: true,
    };
    const { rerender } = render(
      <PlayerScoreboard config={config} snapshot={snapshot({ sideToMove: "white" })} />,
    );

    const liveRegion = screen.getByText("CPUの手番");
    expect(liveRegion).toHaveAttribute("aria-live", "polite");

    rerender(
      <PlayerScoreboard config={config} snapshot={snapshot({ sideToMove: "black" })} />,
    );

    expect(screen.getByText("あなたの手番")).toBe(liveRegion);
  });

  it("leaves the live region empty after the game ends", () => {
    const { container } = render(
      <PlayerScoreboard
        config={{ mode: "twoPlayers" }}
        snapshot={snapshot({
          isTerminal: true,
          hasLegalMove: false,
          legalMoves: [],
          result: { black: 40, white: 24, winner: "black" },
        })}
      />,
    );

    expect(container.querySelector('[aria-live="polite"]')).toBeEmptyDOMElement();
  });
});
