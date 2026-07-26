import { describe, expect, it } from "vitest";

import type { GameConfig } from "../../../domain/game";
import type { PositionEvaluation } from "../../../workers/protocol";
import {
  displayValueForEvaluation,
  evaluationChangePresentation,
  evaluationPresentation,
} from "./evaluationDisplay";

const twoPlayers: GameConfig = { mode: "twoPlayers" };

function evaluation(
  value: number,
  occupiedCount = 24,
  sideToMove: "black" | "white" = "black",
  kind: PositionEvaluation["kind"] = "heuristic",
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

describe("evaluationPresentation", () => {
  it.each([
    { value: -3, expected: "ほぼ互角" },
    { value: 3, expected: "ほぼ互角" },
    { value: 4, expected: "黒が少し有利" },
    { value: 9, expected: "黒が有利" },
    { value: 17, expected: "黒がかなり有利" },
    { value: -4, expected: "白が少し有利" },
    { value: -9, expected: "白が有利" },
    { value: -17, expected: "白がかなり有利" },
  ])("maps $value to $expected", ({ value, expected }) => {
    expect(evaluationPresentation(evaluation(value), twoPlayers).summary).toBe(
      expected,
    );
  });

  it("uses the human perspective in CPU games", () => {
    const config: GameConfig = {
      mode: "cpu",
      humanColor: "white",
      difficulty: 5,
      coachEnabled: false,
    };

    expect(evaluationPresentation(evaluation(-6), config).summary).toBe(
      "あなたが少し有利",
    );
    expect(evaluationPresentation(evaluation(12), config).summary).toBe(
      "CPUが有利",
    );
  });

  it("keeps raw heuristic values in an explicitly uncalibrated detail", () => {
    expect(evaluationPresentation(evaluation(8), twoPlayers).rawDetail).toBe(
      "エンジン評価値 +8（黒視点・未校正）",
    );
  });

  it("keeps the bar centered throughout the first four moves", () => {
    const afterFirstMove = evaluation(30, 5, "white");
    const afterFourthMove = evaluation(-30, 8, "black");

    expect(displayValueForEvaluation(afterFirstMove)).toBe(0);
    expect(evaluationPresentation(afterFirstMove, twoPlayers).blackShare).toBe(50);
    expect(displayValueForEvaluation(afterFourthMove)).toBe(0);
  });

  it("gradually restores sensitivity through the rest of the opening", () => {
    expect(displayValueForEvaluation(evaluation(12, 12))).toBe(4);
    expect(displayValueForEvaluation(evaluation(12, 16))).toBe(8);
    expect(displayValueForEvaluation(evaluation(12, 20))).toBe(12);
  });

  it("reports exact terminal disc differences without heuristic staging", () => {
    const exact = evaluation(-14, 64, "white", "exactDiscDiff");
    const presentation = evaluationPresentation(exact, twoPlayers);

    expect(presentation.summary).toBe("白の14石差勝ち");
    expect(presentation.rawDetail).toBe("最終石差 白 +14");
  });
});

describe("evaluationChangePresentation", () => {
  const cpuGame: GameConfig = {
    mode: "cpu",
    humanColor: "black",
    difficulty: 5,
    coachEnabled: false,
  };

  it("explains when the human move changes the displayed stage", () => {
    const change = evaluationChangePresentation(
      evaluation(2, 24, "black"),
      evaluation(-12, 25, "white"),
      cpuGame,
    );

    expect(change).toEqual({
      indicator: "↘",
      text: "あなたの直前の手で、形勢が「ほぼ互角」から「CPUが有利」へ傾きました",
    });
  });

  it("labels a stable CPU move without exposing raw movement", () => {
    const change = evaluationChangePresentation(
      evaluation(-5, 24, "white"),
      evaluation(-7, 25, "black"),
      cpuGame,
    );

    expect(change).toEqual({
      indicator: "→",
      text: "CPUの直前の手では、形勢はほぼ変わりませんでした",
    });
  });

  it("does not attribute skipped or pass-only positions to one move", () => {
    expect(
      evaluationChangePresentation(
        evaluation(2, 24, "black"),
        evaluation(12, 26, "black"),
        cpuGame,
      ),
    ).toBeNull();
    expect(
      evaluationChangePresentation(
        evaluation(2, 24, "black"),
        evaluation(2, 24, "white"),
        cpuGame,
      ),
    ).toBeNull();
  });
});
