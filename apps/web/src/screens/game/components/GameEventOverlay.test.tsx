import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { BoardSnapshot } from "../../../workers/protocol";
import { GameEventOverlay } from "./GameEventOverlay";

function terminalSnapshot(): BoardSnapshot {
  return {
    positionKey: "white:terminal",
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
  it("keeps the pass dialog open until OK is pressed", async () => {
    const user = userEvent.setup();
    const onConfirmPass = vi.fn();
    render(
      <>
        <button type="button">背後の操作</button>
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
          onConfirmPass={onConfirmPass}
        />
      </>,
    );

    const dialog = screen.getByRole("dialog", {
      name: "プレイヤー1（黒）はパス",
    });
    expect(dialog).toHaveTextContent("PASS");
    expect(onConfirmPass).not.toHaveBeenCalled();
    const confirm = screen.getByRole("button", { name: "OK" });
    expect(confirm).toHaveFocus();

    await user.tab();
    expect(confirm).toHaveFocus();

    await user.click(confirm);
    expect(onConfirmPass).toHaveBeenCalledOnce();
  });

  it("shows the winner and final score in a modal game result", async () => {
    const user = userEvent.setup();
    const onReview = vi.fn();
    render(
      <>
        <button type="button">背後の操作</button>
        <GameEventOverlay
          config={{ mode: "cpu", humanColor: "white", difficulty: 5, coachEnabled: true }}
          state={{ phase: "ready", snapshot: terminalSnapshot(), error: null }}
          resultActions={{ onReview, onRestart: vi.fn(), onExit: vi.fn() }}
        />
      </>,
    );

    expect(screen.getByRole("dialog", { name: "あなた（白）の勝ち！" })).toHaveAttribute(
      "aria-modal",
      "true",
    );
    expect(screen.getByLabelText("最終スコア 黒 29、白 35")).toBeInTheDocument();
    const review = screen.getByRole("button", { name: "対局をふりかえる" });
    const restart = screen.getByRole("button", { name: "↻ もう一度" });
    const exit = screen.getByRole("button", { name: "対戦設定" });
    const background = screen.getByRole("button", { name: "背後の操作" });
    expect(review).toHaveFocus();

    await user.tab();
    expect(restart).toHaveFocus();
    await user.tab();
    expect(exit).toHaveFocus();
    await user.tab();
    expect(review).toHaveFocus();
    await user.tab({ shift: true });
    expect(exit).toHaveFocus();
    expect(background).not.toHaveFocus();

    await user.click(review);
    expect(onReview).toHaveBeenCalledOnce();
  });

  it("keeps focus in place when the completed record makes review available", async () => {
    const user = userEvent.setup();
    const onReview = vi.fn();
    const onRestart = vi.fn();
    const onExit = vi.fn();
    const rendered = render(
      <GameEventOverlay
        config={{ mode: "twoPlayers" }}
        state={{ phase: "ready", snapshot: terminalSnapshot(), error: null }}
        resultActions={{
          reviewAvailable: true,
          onRestart,
          onExit,
        }}
      />,
    );

    const preparing = screen.getByRole("button", {
      name: "ふりかえりを準備中",
    });
    const restart = screen.getByRole("button", { name: "↻ もう一度" });
    expect(preparing).toBeDisabled();
    expect(restart).toHaveFocus();

    await user.tab();
    const exit = screen.getByRole("button", { name: "対戦設定" });
    expect(exit).toHaveFocus();

    rendered.rerender(
      <GameEventOverlay
        config={{ mode: "twoPlayers" }}
        state={{ phase: "ready", snapshot: terminalSnapshot(), error: null }}
        resultActions={{
          reviewAvailable: true,
          onReview,
          onRestart,
          onExit,
        }}
      />,
    );

    expect(
      screen.getByRole("button", { name: "対局をふりかえる" }),
    ).toBeEnabled();
    expect(exit).toHaveFocus();
  });

  it("does not cover a terminal error with the result dialog", () => {
    render(
      <GameEventOverlay
        config={{ mode: "twoPlayers" }}
        state={{
          phase: "failed",
          snapshot: terminalSnapshot(),
          error: "リセットに失敗しました",
        }}
        resultActions={{ onRestart: vi.fn(), onExit: vi.fn() }}
      />,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
