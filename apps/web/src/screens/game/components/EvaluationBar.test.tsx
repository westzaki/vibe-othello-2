import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { PositionEvaluation } from "../../../workers/protocol";
import {
  blackShareForEvaluation,
  evaluationCopy,
  EvaluationBar,
} from "./EvaluationBar";

function evaluation(
  value: number,
  kind: PositionEvaluation["kind"],
): PositionEvaluation {
  return {
    positionKey: "black:position",
    perspective: "black",
    value,
    kind,
  };
}

describe("EvaluationBar", () => {
  it("labels mixed evaluator output as a unitless position value", () => {
    render(
      <EvaluationBar
        evaluation={evaluation(8, "heuristic")}
        loading={false}
        failed={false}
      />,
    );

    expect(screen.getByText("黒優勢")).toBeInTheDocument();
    expect(screen.getByText("形勢値 +8")).toBeInTheDocument();
    expect(screen.queryByText("予想石差")).not.toBeInTheDocument();
  });

  it("labels exact terminal values as the final disc difference", () => {
    render(
      <EvaluationBar
        evaluation={evaluation(-14, "exactDiscDiff")}
        loading={false}
        failed={false}
      />,
    );

    expect(screen.getByText("白 +14")).toBeInTheDocument();
    expect(screen.getByText("最終石差")).toBeInTheDocument();
  });

  it("shows a non-blocking unavailable state after evaluation failure", () => {
    render(<EvaluationBar evaluation={null} loading={false} failed />);

    expect(screen.getByText("形勢を表示できません")).toBeInTheDocument();
    expect(screen.getByText("対局は続けられます")).toBeInTheDocument();
  });
});

describe("evaluation display policy", () => {
  it("uses a bounded curve for unitless heuristic values", () => {
    expect(blackShareForEvaluation(evaluation(0, "heuristic"))).toBe(50);
    expect(blackShareForEvaluation(evaluation(8, "heuristic"))).toBeGreaterThan(50);
    expect(blackShareForEvaluation(evaluation(-8, "heuristic"))).toBeLessThan(50);
    expect(blackShareForEvaluation(evaluation(10_000, "heuristic"))).toBeLessThan(100);
  });

  it("reserves disc-difference wording for typed disc-difference values", () => {
    expect(evaluationCopy(evaluation(5, "predictedDiscDiff"), false, false)).toEqual({
      summary: "黒 +5",
      detail: "予想石差",
    });
    expect(evaluationCopy(evaluation(0, "exactDiscDiff"), false, false)).toEqual({
      summary: "引き分け",
      detail: "最終石差",
    });
  });
});
