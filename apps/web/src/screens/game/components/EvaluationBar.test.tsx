import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { PositionEvaluation } from "../../../workers/protocol";
import { EvaluationBar } from "./EvaluationBar";

function evaluation(
  value: number,
  kind: PositionEvaluation["kind"] = "heuristic",
  occupiedCount = 24,
  sideToMove: "black" | "white" = "black",
): PositionEvaluation {
  return {
    positionKey: `${sideToMove}:${occupiedCount}:${value}`,
    perspective: "black",
    sideToMove,
    occupiedCount,
    value,
    kind,
  };
}

describe("EvaluationBar", () => {
  it("shows staged wording and keeps the raw value in collapsed details", async () => {
    const user = userEvent.setup();
    render(
      <EvaluationBar
        config={{ mode: "twoPlayers" }}
        evaluation={evaluation(8)}
        stage={1}
        loading={false}
        failed={false}
      />,
    );

    expect(screen.getByText("黒が少し有利")).toBeInTheDocument();
    expect(screen.getByText("エンジン評価値 +8（黒視点・未校正）"))
      .not.toBeVisible();

    await user.click(screen.getByText("評価の詳細"));
    expect(screen.getByText("エンジン評価値 +8（黒視点・未校正）"))
      .toBeVisible();
  });

  it("uses you and CPU labels without adding move commentary", () => {
    render(
      <EvaluationBar
        config={{
          mode: "cpu",
          humanColor: "black",
          difficulty: 5,
          coachEnabled: false,
        }}
        evaluation={evaluation(6, "heuristic", 26, "black")}
        stage={1}
        loading={false}
        failed={false}
      />,
    );

    expect(screen.getByText("あなたが少し有利")).toBeInTheDocument();
    expect(screen.queryByText(/直前の手/)).not.toBeInTheDocument();
    expect(screen.getByRole("meter")).toHaveAttribute(
      "aria-valuetext",
      "あなたが少し有利",
    );
  });

  it("fills the exact winner's bar and keeps disc difference details", async () => {
    const user = userEvent.setup();
    render(
      <EvaluationBar
        config={{ mode: "twoPlayers" }}
        evaluation={evaluation(-14, "exactDiscDiff", 64, "white")}
        stage={-2}
        loading={false}
        failed={false}
      />,
    );

    expect(screen.getByText("白の勝ち")).toBeInTheDocument();
    expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "0");
    await user.click(screen.getByText("評価の詳細"));
    expect(screen.getByText("最終石差 白 +14")).toBeVisible();
  });

  it("shows a non-blocking unavailable state after evaluation failure", () => {
    render(
      <EvaluationBar
        config={{ mode: "twoPlayers" }}
        evaluation={null}
        stage={null}
        loading={false}
        failed
      />,
    );

    expect(screen.getByText("形勢を表示できません")).toBeInTheDocument();
    expect(screen.getByText("対局は続けられます")).toBeInTheDocument();
  });

  it("keeps the details slot mounted while the first evaluation loads", () => {
    const { rerender } = render(
      <EvaluationBar
        config={{ mode: "twoPlayers" }}
        evaluation={null}
        stage={null}
        loading
        failed={false}
      />,
    );

    const placeholder = screen.getByText("評価の詳細");
    const detailsSlot = placeholder.parentElement;
    expect(placeholder).toHaveAttribute("aria-hidden", "true");

    rerender(
      <EvaluationBar
        config={{ mode: "twoPlayers" }}
        evaluation={evaluation(8)}
        stage={1}
        loading={false}
        failed={false}
      />,
    );

    const summary = screen.getByText("評価の詳細");
    expect(summary).toBeInstanceOf(HTMLElement);
    expect(summary.closest("details")?.parentElement).toBe(detailsSlot);
  });
});
