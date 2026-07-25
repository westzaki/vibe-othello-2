import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { CoachAnalysis } from "../../../workers/protocol";
import { CoachPanel } from "./CoachPanel";

describe("CoachPanel", () => {
  it("asks the coach from an enabled button", async () => {
    const user = userEvent.setup();
    const onAskCoach = vi.fn();
    render(
      <CoachPanel coachState={{ phase: "idle" }} canAskCoach onAskCoach={onAskCoach} />,
    );

    await user.click(screen.getByRole("button", { name: "おすすめの手を教えて" }));

    expect(onAskCoach).toHaveBeenCalledOnce();
  });

  it("disables controls while the coach is analyzing", () => {
    render(
      <CoachPanel
        coachState={{ phase: "analyzing" }}
        canAskCoach
        onAskCoach={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "コーチが考え中…" })).toBeDisabled();
  });

  it("describes an exact win/loss/draw result without treating it as a disc margin", () => {
    const coachAnalysis: CoachAnalysis = {
      positionKey: "black:initial",
      perspective: "sideToMove",
      sideToMove: "black",
      candidates: [
        {
          rank: 1,
          scoreGap: 0,
          squareIndex: 19,
          score: 1,
          scoreKind: "winLossDraw",
          bound: "exact",
          completedDepth: 12,
          exact: true,
          flippedCount: 1,
          opponentLegalMoveCount: 3,
          takesCorner: false,
          allowsOpponentCorner: false,
          avoidsCornerRisk: false,
          forcesPass: false,
          minimizesOpponentMobility: true,
        },
      ],
      search: {
        score: 1,
        scoreKind: "winLossDraw",
        bound: "exact",
        completedDepth: 12,
        nodes: 1_000n,
        elapsedMs: 20,
        stopped: false,
        exact: true,
        candidateCount: 4,
      },
    };

    render(
      <CoachPanel
        coachState={{ phase: "ready", analysis: coachAnalysis }}
        canAskCoach
        onAskCoach={vi.fn()}
      />,
    );

    expect(screen.getByText("勝敗まで読み切った結果です")).toBeInTheDocument();
    expect(screen.getByText("終局まで正しく進むと、勝てる読みです。")).toBeInTheDocument();
    expect(screen.queryByText(/1石差/)).not.toBeInTheDocument();
  });
});
