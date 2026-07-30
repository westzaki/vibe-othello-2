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
  it("announces the human turn only after the post-CPU snapshot becomes ready", () => {
    const config: GameConfig = {
      mode: "cpu",
      humanColor: "black",
      difficulty: 5,
      coachEnabled: true,
    };
    const { rerender } = render(
      <PlayerScoreboard
        config={config}
        snapshot={snapshot({ sideToMove: "black" })}
        turnReady={false}
      />,
    );

    const liveRegion = document.querySelector('[aria-live="polite"]');
    expect(liveRegion).toBeEmptyDOMElement();
    expect(liveRegion).toHaveAttribute("aria-live", "polite");
    expect(screen.queryByText("手番")).not.toBeInTheDocument();

    rerender(
      <PlayerScoreboard
        config={config}
        snapshot={snapshot({ sideToMove: "black" })}
        turnReady
      />,
    );

    expect(screen.getByText("あなたの手番")).toBe(liveRegion);
    expect(screen.getByText("手番")).toBeInTheDocument();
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
        turnReady
      />,
    );

    expect(container.querySelector('[aria-live="polite"]')).toBeEmptyDOMElement();
    expect(screen.getByText("P1")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("P2")).toHaveAttribute("aria-hidden", "true");
  });
});
