import { expect, it, vi } from "vitest";

import type { GameEngineClient } from "../../../engine/workerClient";
import type {
  BoardSnapshot,
  PositionEvaluation,
} from "../../../workers/protocol";
import { orchestrateGameTurns } from "./gameTurnOrchestrator";

function snapshot(
  sideToMove: "black" | "white",
  legalMoves: number[],
): BoardSnapshot {
  return {
    positionKey: `${sideToMove}:${legalMoves.join(",")}`,
    cells: Array.from({ length: 64 }, () => null),
    sideToMove,
    legalMoves,
    hasLegalMove: legalMoves.length > 0,
    isTerminal: false,
    discCounts: { black: 2, white: 2 },
    result: null,
  };
}

function gameClient(overrides: Partial<GameEngineClient>): GameEngineClient {
  return {
    init: vi.fn(),
    reset: vi.fn(),
    applyMove: vi.fn(),
    applyPass: vi.fn(),
    cpuMove: vi.fn(),
    analyzeCoach: vi.fn(),
    evaluatePosition: vi.fn(),
    dispose: vi.fn(),
    ...overrides,
  };
}

it("orchestrates an automatic pass before yielding a playable turn", async () => {
  const blocked = snapshot("black", []);
  const playable = snapshot("white", [18]);
  const applyPass = vi.fn().mockResolvedValue(playable);
  const operationStarted = vi.fn();
  const snapshotReady = vi.fn();
  const waitWhileActive = vi.fn().mockResolvedValue(true);

  await orchestrateGameTurns({
    client: gameClient({ applyPass }),
    initialSnapshot: blocked,
    matchMode: "twoPlayers",
    humanColor: null,
    cpuDifficulty: 5,
    evaluationEnabled: false,
    isActive: () => true,
    waitWhileActive,
    feedbackDurationMs: () => 0,
    acceptEvaluation: vi.fn(),
    operationStarted,
    snapshotReady,
  });

  expect(operationStarted).toHaveBeenCalledWith("pass", blocked);
  expect(waitWhileActive).toHaveBeenCalledWith(900);
  expect(applyPass).toHaveBeenCalledOnce();
  expect(snapshotReady).toHaveBeenCalledWith(playable);
});

it("coordinates background evaluation, CPU reveal, and move feedback", async () => {
  const beforeCpu = snapshot("black", [19]);
  const afterCpu = snapshot("white", [18]);
  const evaluation: PositionEvaluation = {
    positionKey: beforeCpu.positionKey,
    perspective: "black",
    sideToMove: "black",
    occupiedCount: 4,
    value: 3,
    kind: "heuristic",
  };
  const evaluatePosition = vi.fn().mockResolvedValue(evaluation);
  const cpuMove = vi.fn().mockResolvedValue({
    snapshot: afterCpu,
    cpuMove: {
      sideToMoveBefore: "black",
      kind: "move",
      squareIndex: 19,
      search: null,
    },
  });
  const waitWhileActive = vi.fn().mockResolvedValue(true);
  const acceptEvaluation = vi.fn();
  const operationStarted = vi.fn();
  const snapshotReady = vi.fn();

  await orchestrateGameTurns({
    client: gameClient({ evaluatePosition, cpuMove }),
    initialSnapshot: beforeCpu,
    matchMode: "cpu",
    humanColor: "white",
    cpuDifficulty: 5,
    evaluationEnabled: true,
    isActive: () => true,
    waitWhileActive,
    feedbackDurationMs: () => 120,
    acceptEvaluation,
    operationStarted,
    snapshotReady,
  });

  expect(evaluatePosition).toHaveBeenCalledOnce();
  expect(acceptEvaluation).toHaveBeenCalledWith(
    evaluation,
    beforeCpu.positionKey,
  );
  expect(cpuMove).toHaveBeenCalledWith(5);
  expect(waitWhileActive.mock.calls).toEqual([[900], [120]]);
  expect(operationStarted.mock.calls).toEqual([
    ["cpu", beforeCpu],
    ["cpu", afterCpu],
  ]);
  expect(snapshotReady).toHaveBeenCalledWith(afterCpu);
});

it("stops before mutating the game when its lifecycle expires", async () => {
  const blocked = snapshot("black", []);
  const applyPass = vi.fn();
  const snapshotReady = vi.fn();

  await orchestrateGameTurns({
    client: gameClient({ applyPass }),
    initialSnapshot: blocked,
    matchMode: "twoPlayers",
    humanColor: null,
    cpuDifficulty: 5,
    evaluationEnabled: false,
    isActive: () => true,
    waitWhileActive: async () => false,
    feedbackDurationMs: () => 0,
    acceptEvaluation: vi.fn(),
    operationStarted: vi.fn(),
    snapshotReady,
  });

  expect(applyPass).not.toHaveBeenCalled();
  expect(snapshotReady).not.toHaveBeenCalled();
});
