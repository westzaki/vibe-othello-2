import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BoardCell, BoardSnapshot } from "../../../workers/protocol";
import {
  COLOR_CHANGE_DURATION_MS,
  COLOR_CHANGE_START_DELAY_MS,
} from "../model/boardMoveFeedback";
import { OthelloBoard } from "./OthelloBoard";

const audioMocks = vi.hoisted(() => ({
  playMoveFeedbackSounds: vi.fn(),
  primeGameAudio: vi.fn(),
}));

vi.mock("../../../audio/gameAudio", () => audioMocks);

function snapshot(cells: BoardCell[], legalMoves: number[] = []): BoardSnapshot {
  return {
    positionKey: `black:${legalMoves.join(",")}`,
    cells,
    sideToMove: "black",
    legalMoves,
    hasLegalMove: legalMoves.length > 0,
    isTerminal: false,
    discCounts: { black: 2, white: 2 },
    result: null,
  };
}

function initialCells(): BoardCell[] {
  const cells: BoardCell[] = Array.from({ length: 64 }, () => null);
  cells[27] = "white";
  cells[28] = "black";
  cells[35] = "black";
  cells[36] = "white";
  return cells;
}

describe("OthelloBoard move feedback", () => {
  beforeEach(() => {
    audioMocks.playMoveFeedbackSounds.mockReset();
    audioMocks.primeGameAudio.mockReset();
  });

  it("primes audio on play and renders placement and color-change feedback", async () => {
    const user = userEvent.setup();
    const onPlay = vi.fn();
    const before = snapshot(initialCells(), [19]);
    const { container, rerender } = render(
      <OthelloBoard
        snapshot={before}
        interactive
        soundEnabled
        reducedMotion={false}
        onPlay={onPlay}
      />,
    );

    await user.click(screen.getByRole("button", { name: "d3 置けます" }));
    expect(audioMocks.primeGameAudio).toHaveBeenCalledOnce();
    expect(onPlay).toHaveBeenCalledWith(19);

    const afterCells = initialCells();
    afterCells[19] = "black";
    afterCells[27] = "black";
    rerender(
      <OthelloBoard
        snapshot={snapshot(afterCells)}
        interactive={false}
        soundEnabled
        reducedMotion={false}
        onPlay={onPlay}
      />,
    );

    expect(container.querySelectorAll('[data-disc-animation="placed"]')).toHaveLength(1);
    expect(
      container.querySelectorAll('[data-disc-animation="color-change"]'),
    ).toHaveLength(1);
    expect(
      container.querySelector('[data-disc-animation="color-change"]')?.children,
    ).toHaveLength(2);
    expect(
      container.querySelector('[data-disc-animation="color-change"]'),
    ).toHaveAttribute(
      "data-color-change-delay",
      String(COLOR_CHANGE_START_DELAY_MS),
    );
    expect(audioMocks.playMoveFeedbackSounds).toHaveBeenCalledWith([
      COLOR_CHANGE_START_DELAY_MS,
    ]);
  });

  it("keeps animation but skips every sound when effects are off", () => {
    const before = snapshot(initialCells(), [19]);
    const { container, rerender } = render(
      <OthelloBoard
        snapshot={before}
        interactive
        soundEnabled={false}
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );
    const afterCells = initialCells();
    afterCells[19] = "black";
    afterCells[27] = "black";

    rerender(
      <OthelloBoard
        snapshot={snapshot(afterCells)}
        interactive={false}
        soundEnabled={false}
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );

    expect(
      container.querySelector('[data-disc-animation="color-change"]'),
    ).toBeInTheDocument();
    expect(audioMocks.playMoveFeedbackSounds).not.toHaveBeenCalled();
    expect(audioMocks.primeGameAudio).not.toHaveBeenCalled();
  });

  it("removes visual and sound staggering when reduced motion is requested", () => {
    const before = snapshot(initialCells(), [19]);
    const { container, rerender } = render(
      <OthelloBoard
        snapshot={before}
        interactive
        soundEnabled
        reducedMotion
        onPlay={vi.fn()}
      />,
    );
    const afterCells = initialCells();
    afterCells[19] = "black";
    afterCells[27] = "black";

    rerender(
      <OthelloBoard
        snapshot={snapshot(afterCells)}
        interactive={false}
        soundEnabled
        reducedMotion
        onPlay={vi.fn()}
      />,
    );

    expect(
      container.querySelector('[data-disc-animation="color-change"]'),
    ).toHaveAttribute("data-color-change-delay", "0");
    expect(audioMocks.playMoveFeedbackSounds).toHaveBeenCalledWith([0]);
  });

  it("does not restart or replay move feedback when reduced motion is enabled", () => {
    const before = snapshot(initialCells(), [19]);
    const afterCells = initialCells();
    afterCells[19] = "black";
    afterCells[27] = "black";
    const after = snapshot(afterCells);
    const { container, rerender } = render(
      <OthelloBoard
        snapshot={before}
        interactive
        soundEnabled
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );

    rerender(
      <OthelloBoard
        snapshot={after}
        interactive={false}
        soundEnabled
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );
    const animation = container.querySelector(
      '[data-disc-animation="color-change"]',
    );
    expect(animation).toHaveAttribute(
      "data-color-change-delay",
      String(COLOR_CHANGE_START_DELAY_MS),
    );
    expect(audioMocks.playMoveFeedbackSounds).toHaveBeenCalledOnce();

    rerender(
      <OthelloBoard
        snapshot={after}
        interactive={false}
        soundEnabled
        reducedMotion
        onPlay={vi.fn()}
      />,
    );

    expect(
      container.querySelector('[data-disc-animation="color-change"]'),
    ).toBe(animation);
    expect(animation).toHaveAttribute(
      "data-color-change-delay",
      String(COLOR_CHANGE_START_DELAY_MS),
    );
    expect(audioMocks.playMoveFeedbackSounds).toHaveBeenCalledOnce();
  });

  it("does not restart reduced feedback when reduced motion is disabled", () => {
    const before = snapshot(initialCells(), [19]);
    const afterCells = initialCells();
    afterCells[19] = "black";
    afterCells[27] = "black";
    const after = snapshot(afterCells);
    const { container, rerender } = render(
      <OthelloBoard
        snapshot={before}
        interactive
        soundEnabled
        reducedMotion
        onPlay={vi.fn()}
      />,
    );

    rerender(
      <OthelloBoard
        snapshot={after}
        interactive={false}
        soundEnabled
        reducedMotion
        onPlay={vi.fn()}
      />,
    );
    const animation = container.querySelector(
      '[data-disc-animation="color-change"]',
    );
    expect(animation).toHaveAttribute("data-color-change-delay", "0");
    expect(audioMocks.playMoveFeedbackSounds).toHaveBeenCalledWith([0]);

    rerender(
      <OthelloBoard
        snapshot={after}
        interactive={false}
        soundEnabled
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );

    expect(
      container.querySelector('[data-disc-animation="color-change"]'),
    ).toBe(animation);
    expect(animation).toHaveAttribute("data-color-change-delay", "0");
    expect(audioMocks.playMoveFeedbackSounds).toHaveBeenCalledOnce();
  });

  it("does not play missed move sounds when effects are enabled later", () => {
    const before = snapshot(initialCells(), [19]);
    const afterCells = initialCells();
    afterCells[19] = "black";
    afterCells[27] = "black";
    const after = snapshot(afterCells);
    const { rerender } = render(
      <OthelloBoard
        snapshot={before}
        interactive
        soundEnabled={false}
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );

    rerender(
      <OthelloBoard
        snapshot={after}
        interactive={false}
        soundEnabled={false}
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );
    rerender(
      <OthelloBoard
        snapshot={after}
        interactive={false}
        soundEnabled
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );

    expect(audioMocks.playMoveFeedbackSounds).not.toHaveBeenCalled();
  });

  it("restarts the color-change animation when the same disc changes again", () => {
    const before = snapshot(initialCells(), [19]);
    const { container, rerender } = render(
      <OthelloBoard
        snapshot={before}
        interactive
        soundEnabled={false}
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );
    const afterBlackMove = initialCells();
    afterBlackMove[19] = "black";
    afterBlackMove[27] = "black";
    rerender(
      <OthelloBoard
        snapshot={snapshot(afterBlackMove)}
        interactive={false}
        soundEnabled={false}
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );
    const firstAnimation = container.querySelector('[data-disc-animation="color-change"]');
    expect(firstAnimation).toBeInTheDocument();

    const afterWhiteMove = [...afterBlackMove];
    afterWhiteMove[18] = "white";
    afterWhiteMove[27] = "white";
    rerender(
      <OthelloBoard
        snapshot={snapshot(afterWhiteMove)}
        interactive={false}
        soundEnabled={false}
        reducedMotion={false}
        onPlay={vi.fn()}
      />,
    );
    const secondAnimation = container.querySelector('[data-disc-animation="color-change"]');

    expect(secondAnimation).toBeInTheDocument();
    expect(secondAnimation).not.toBe(firstAnimation);
  });

  it("returns to static disc markup after move feedback finishes", () => {
    vi.useFakeTimers();
    try {
      const before = snapshot(initialCells(), [19]);
      const { container, rerender } = render(
        <OthelloBoard
          snapshot={before}
          interactive
          soundEnabled={false}
          reducedMotion={false}
          onPlay={vi.fn()}
        />,
      );
      const afterCells = initialCells();
      afterCells[19] = "black";
      afterCells[27] = "black";

      rerender(
        <OthelloBoard
          snapshot={snapshot(afterCells)}
          interactive={false}
          soundEnabled={false}
          reducedMotion={false}
          onPlay={vi.fn()}
        />,
      );
      expect(
        container.querySelector('[data-disc-animation="color-change"]'),
      ).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(
          COLOR_CHANGE_START_DELAY_MS + COLOR_CHANGE_DURATION_MS,
        );
      });

      expect(
        container.querySelector('[data-disc-animation="color-change"]'),
      ).not.toBeInTheDocument();
      expect(
        container.querySelector('[data-disc-animation="placed"]'),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders review markers on occupied and empty squares with accessible labels", () => {
    const cells = initialCells();
    cells[19] = "black";
    render(
      <OthelloBoard
        snapshot={snapshot(cells)}
        interactive={false}
        soundEnabled={false}
        reducedMotion={false}
        moveFeedbackEnabled={false}
        markers={[
          {
            squareIndex: 19,
            kind: "played",
            label: "実",
            ariaLabel: "実際に打った場所",
          },
          {
            squareIndex: 26,
            kind: "recommended",
            label: "推",
            ariaLabel: "おすすめの場所",
          },
          {
            squareIndex: 37,
            kind: "both",
            label: "✓",
            ariaLabel: "実戦手とおすすめ手が同じ",
          },
        ]}
        onPlay={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", {
        name: "d3 黒石、実際に打った場所",
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", {
        name: "c4 空きマス、おすすめの場所",
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", {
        name: "f5 空きマス、実戦手とおすすめ手が同じ",
      }),
    ).toBeDisabled();
    expect(screen.getByText("実")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("推")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("✓")).toHaveAttribute("aria-hidden", "true");
  });

  it("keeps review snapshot changes static when move feedback is disabled", () => {
    const before = snapshot(initialCells(), [19]);
    const { container, rerender } = render(
      <OthelloBoard
        snapshot={before}
        interactive={false}
        soundEnabled={false}
        reducedMotion={false}
        moveFeedbackEnabled={false}
        onPlay={vi.fn()}
      />,
    );
    const afterCells = initialCells();
    afterCells[19] = "black";
    afterCells[27] = "black";

    rerender(
      <OthelloBoard
        snapshot={snapshot(afterCells)}
        interactive={false}
        soundEnabled={false}
        reducedMotion={false}
        moveFeedbackEnabled={false}
        onPlay={vi.fn()}
      />,
    );

    expect(container.querySelector("[data-disc-animation]")).not.toBeInTheDocument();
    expect(audioMocks.playMoveFeedbackSounds).not.toHaveBeenCalled();
  });
});
