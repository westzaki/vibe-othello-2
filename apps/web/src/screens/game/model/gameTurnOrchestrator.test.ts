import { expect, it, vi } from "vitest";

import type { GameEngineClient } from "../../../engine/workerClient";
import type { BoardSnapshot } from "../../../workers/protocol";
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
    undo: vi.fn(),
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
  const waitForPassConfirmation = vi.fn().mockResolvedValue(true);

  await orchestrateGameTurns({
    client: gameClient({ applyPass }),
    initialSnapshot: blocked,
    matchMode: "twoPlayers",
    humanColor: null,
    cpuDifficulty: 5,
    isActive: () => true,
    waitWhileActive,
    waitForPassConfirmation,
    feedbackDurationMs: () => 0,
    operationStarted,
    snapshotReady,
  });

  expect(operationStarted).toHaveBeenCalledWith("pass", blocked);
  expect(waitForPassConfirmation).toHaveBeenCalledOnce();
  expect(waitWhileActive).not.toHaveBeenCalled();
  expect(applyPass).toHaveBeenCalledOnce();
  expect(snapshotReady).toHaveBeenCalledWith(playable);
});

it("coordinates CPU reveal and move feedback without a pre-move evaluation", async () => {
  const beforeCpu = snapshot("black", [19]);
  const afterCpu = snapshot("white", [18]);
  const evaluatePosition = vi.fn();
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
  const operationStarted = vi.fn();
  const snapshotReady = vi.fn();

  await orchestrateGameTurns({
    client: gameClient({ evaluatePosition, cpuMove }),
    initialSnapshot: beforeCpu,
    matchMode: "cpu",
    humanColor: "white",
    cpuDifficulty: 5,
    isActive: () => true,
    waitWhileActive,
    waitForPassConfirmation: vi.fn(),
    feedbackDurationMs: () => 120,
    operationStarted,
    snapshotReady,
  });

  expect(evaluatePosition).not.toHaveBeenCalled();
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
    isActive: () => true,
    waitWhileActive: async () => false,
    waitForPassConfirmation: async () => false,
    feedbackDurationMs: () => 0,
    operationStarted: vi.fn(),
    snapshotReady,
  });

  expect(applyPass).not.toHaveBeenCalled();
  expect(snapshotReady).not.toHaveBeenCalled();
});
