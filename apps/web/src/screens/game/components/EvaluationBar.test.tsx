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
        comparison={null}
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

  it("uses you and CPU labels and explains the preceding human move", () => {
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
        comparison={{
          previous: evaluation(2, "heuristic", 24, "black"),
          current: evaluation(-12, "heuristic", 25, "white"),
          previousStage: 0,
          currentStage: -2,
        }}
        loading={false}
        failed={false}
      />,
    );

    expect(screen.getByText("あなたが少し有利")).toBeInTheDocument();
    expect(
      screen.getByText(
        "あなたの直前の手で、形勢が「ほぼ互角」から「CPUが有利」へ傾きました",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("↘")).toBeInTheDocument();
  });

  it("labels exact terminal values as the final disc difference", async () => {
    const user = userEvent.setup();
    render(
      <EvaluationBar
        config={{ mode: "twoPlayers" }}
        evaluation={evaluation(-14, "exactDiscDiff", 64, "white")}
        stage={-2}
        comparison={null}
        loading={false}
        failed={false}
      />,
    );

    expect(screen.getByText("白の14石差勝ち")).toBeInTheDocument();
    await user.click(screen.getByText("評価の詳細"));
    expect(screen.getByText("最終石差 白 +14")).toBeVisible();
  });

  it("shows a non-blocking unavailable state after evaluation failure", () => {
    render(
      <EvaluationBar
        config={{ mode: "twoPlayers" }}
        evaluation={null}
        stage={null}
        comparison={null}
        loading={false}
        failed
      />,
    );

    expect(screen.getByText("形勢を表示できません")).toBeInTheDocument();
    expect(screen.getByText("対局は続けられます")).toBeInTheDocument();
  });
});
