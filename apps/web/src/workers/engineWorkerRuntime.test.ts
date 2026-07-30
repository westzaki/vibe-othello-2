import type {
  WasmApplyMoveResult,
  WasmCore,
  WasmEvaluationArtifact,
  WasmOpponentMoveResult,
  WasmPosition,
  WasmPositionQuery,
} from "@vibe-othello/wasm-core";
import { expect, it, vi } from "vitest";

import {
  EngineRuntime,
  type EngineDispatchResult,
} from "./engineWorkerRuntime";
import type { BoardSnapshot, GameRecordV1 } from "./protocol";

const initialPosition: WasmPosition = {
  player: 1n << 28n,
  opponent: 1n << 27n,
  sideToMove: "black",
};
const positionAfterMove: WasmPosition = {
  player: 1n << 27n,
  opponent: (1n << 28n) | (1n << 19n),
  sideToMove: "white",
};

const opponentMove: WasmOpponentMoveResult = {
  hasBestMove: true,
  bestMoveSquare: 19,
  isPass: false,
  score: 2,
  completedDepth: 1,
  nodes: 10n,
  elapsedMs: 1,
  stopped: false,
  exact: false,
  probcutEnabled: false,
  scoreKind: "heuristic",
  bound: "exact",
  selectedRank: 1,
  candidateCount: 4,
};

function boardSnapshot(result: EngineDispatchResult): BoardSnapshot {
  if (!("positionKey" in result)) {
    throw new Error("Expected a direct board snapshot result.");
  }
  return result;
}

function gameRecord(result: EngineDispatchResult): GameRecordV1 {
  if (!("gameRecord" in result)) {
    throw new Error("Expected a game record result.");
  }
  return result.gameRecord;
}

it("keeps engine session state behind the worker transport boundary", async () => {
  const initialQuery: WasmPositionQuery = {
    legalMoves: 1n << 19n,
    hasLegalMove: true,
    isTerminal: false,
  };
  const movedQuery: WasmPositionQuery = {
    legalMoves: 1n << 18n,
    hasLegalMove: true,
    isTerminal: false,
  };
  const moveResult: WasmApplyMoveResult = {
    position: positionAfterMove,
    flipped: 1n << 27n,
    ...movedQuery,
  };
  const initialPositionFactory = vi.fn(() => initialPosition);
  const queryPosition = vi.fn((position: WasmPosition) =>
    position === initialPosition ? initialQuery : movedQuery,
  );
  const applyMove = vi.fn(() => moveResult);
  const engine = {
    initialPosition: initialPositionFactory,
    queryPosition,
    applyMove,
  } as unknown as WasmCore;
  const newGameSeed = vi.fn<() => bigint>()
    .mockReturnValueOnce(11n)
    .mockReturnValueOnce(12n)
    .mockReturnValueOnce(13n);
  const runtime = new EngineRuntime({
    loadCore: async () => engine,
    newGameSeed,
  });

  const initialized = boardSnapshot(
    await runtime.dispatch({ command: "init", config: { mode: "twoPlayers" } }),
  );
  const moved = boardSnapshot(
    await runtime.dispatch({ command: "applyMove", squareIndex: 19 }),
  );
  const undone = boardSnapshot(
    await runtime.dispatch({ command: "undo" }),
  );
  const reset = boardSnapshot(
    await runtime.dispatch({ command: "reset" }),
  );

  expect(initialized.positionKey).not.toBe(moved.positionKey);
  expect(undone.positionKey).toBe(initialized.positionKey);
  expect(reset.positionKey).toBe(initialized.positionKey);
  expect(applyMove).toHaveBeenCalledWith(initialPosition, 19);
  expect(initialPositionFactory).toHaveBeenCalledTimes(2);
  expect(newGameSeed).toHaveBeenCalledTimes(3);
});

it("serializes mutations and resets the seed and ply at a game boundary", async () => {
  const query: WasmPositionQuery = {
    legalMoves: 1n << 19n,
    hasLegalMove: true,
    isTerminal: false,
  };
  const moveResult: WasmApplyMoveResult = {
    position: positionAfterMove,
    flipped: 1n << 27n,
    ...query,
  };
  const initialPositionFactory = vi.fn(() => initialPosition);
  const engine = {
    initialPosition: initialPositionFactory,
    queryPosition: vi.fn(() => query),
    applyMove: vi.fn(() => moveResult),
  } as unknown as WasmCore;
  const chooseOpponentMove = vi.fn(() => opponentMove);
  const resetSearchSession = vi.fn();
  const artifact = {
    chooseOpponentMove,
    resetSearchSession,
  } as unknown as WasmEvaluationArtifact;
  let resolveArtifact: ((artifact: WasmEvaluationArtifact) => void) | undefined;
  const artifactPromise = new Promise<WasmEvaluationArtifact>((resolve) => {
    resolveArtifact = resolve;
  });
  const loadEvaluationArtifact = vi.fn(async () => artifactPromise);
  const newGameSeed = vi.fn<() => bigint>()
    .mockReturnValueOnce(21n)
    .mockReturnValueOnce(22n)
    .mockReturnValueOnce(23n);
  const runtime = new EngineRuntime({
    loadCore: async () => engine,
    loadEvaluationArtifact,
    newGameSeed,
  });

  await runtime.dispatch({
    command: "init",
    config: {
      mode: "cpu",
      humanColor: "white",
      difficulty: 5,
      coachEnabled: false,
    },
  });
  const cpuMove = runtime.dispatch({ command: "cpuMove", difficulty: 5 });
  const reset = runtime.dispatch({ command: "reset" });
  await vi.waitFor(() => expect(loadEvaluationArtifact).toHaveBeenCalledOnce());

  expect(initialPositionFactory).toHaveBeenCalledOnce();
  if (resolveArtifact === undefined) {
    throw new Error("Artifact request did not start.");
  }
  resolveArtifact(artifact);
  await cpuMove;
  await reset;

  expect(chooseOpponentMove).toHaveBeenNthCalledWith(
    1,
    initialPosition,
    expect.anything(),
    22n,
    0,
  );
  expect(initialPositionFactory).toHaveBeenCalledTimes(2);
  expect(resetSearchSession).toHaveBeenCalledOnce();

  await runtime.dispatch({ command: "cpuMove", difficulty: 5 });
  expect(chooseOpponentMove).toHaveBeenNthCalledWith(
    2,
    initialPosition,
    expect.anything(),
    23n,
    0,
  );
});

it("retries artifact loading after a failure without poisoning the queue", async () => {
  const query: WasmPositionQuery = {
    legalMoves: 1n << 19n,
    hasLegalMove: true,
    isTerminal: false,
  };
  const moveResult: WasmApplyMoveResult = {
    position: positionAfterMove,
    flipped: 1n << 27n,
    ...query,
  };
  const engine = {
    initialPosition: vi.fn(() => initialPosition),
    queryPosition: vi.fn(() => query),
    applyMove: vi.fn(() => moveResult),
  } as unknown as WasmCore;
  const artifact = {
    chooseOpponentMove: vi.fn(() => opponentMove),
  } as unknown as WasmEvaluationArtifact;
  const loadEvaluationArtifact = vi.fn()
    .mockRejectedValueOnce(new Error("artifact unavailable"))
    .mockResolvedValueOnce(artifact);
  const runtime = new EngineRuntime({
    loadCore: async () => engine,
    loadEvaluationArtifact,
    newGameSeed: () => 31n,
  });

  await runtime.dispatch({
    command: "init",
    config: {
      mode: "cpu",
      humanColor: "white",
      difficulty: 5,
      coachEnabled: false,
    },
  });
  await expect(
    runtime.dispatch({ command: "cpuMove", difficulty: 4 }),
  ).rejects.toThrow("difficulty does not match");
  await expect(
    runtime.dispatch({ command: "cpuMove", difficulty: 5 }),
  ).rejects.toThrow("artifact unavailable");
  await expect(
    runtime.dispatch({ command: "cpuMove", difficulty: 5 }),
  ).resolves.toMatchObject({
    cpuMove: { kind: "move", squareIndex: 19 },
  });

  expect(loadEvaluationArtifact).toHaveBeenCalledTimes(2);
});

it("undoes a CPU round back to the requested human side", async () => {
  const afterHumanMove: WasmPosition = {
    player: 1n << 19n,
    opponent: (1n << 27n) | (1n << 28n),
    sideToMove: "white",
  };
  const afterCpuMove: WasmPosition = {
    player: 1n << 18n,
    opponent: (1n << 19n) | (1n << 28n),
    sideToMove: "black",
  };
  const queryPosition = vi.fn((position: WasmPosition): WasmPositionQuery => ({
    legalMoves:
      position.sideToMove === "black" ? 1n << 19n : 1n << 18n,
    hasLegalMove: true,
    isTerminal: false,
  }));
  const applyMove = vi.fn((position: WasmPosition): WasmApplyMoveResult => {
    const nextPosition =
      position.sideToMove === "black" ? afterHumanMove : afterCpuMove;
    return {
      position: nextPosition,
      flipped: 0n,
      ...queryPosition(nextPosition),
    };
  });
  const engine = {
    initialPosition: vi.fn(() => initialPosition),
    queryPosition,
    applyMove,
  } as unknown as WasmCore;
  const runtime = new EngineRuntime({
    loadCore: async () => engine,
    newGameSeed: () => 7n,
  });

  const initial = boardSnapshot(
    await runtime.dispatch({
      command: "init",
      config: { mode: "twoPlayers" },
    }),
  );
  await runtime.dispatch({ command: "applyMove", squareIndex: 19 });
  await runtime.dispatch({ command: "applyMove", squareIndex: 18 });
  const undone = boardSnapshot(
    await runtime.dispatch({ command: "undo", targetSideToMove: "black" }),
  );

  expect(undone.positionKey).toBe(initial.positionKey);
  await expect(
    runtime.dispatch({ command: "undo", targetSideToMove: "black" }),
  ).rejects.toThrow("There is no move to undo.");
});

it("records local moves and passes with engine-produced snapshots", async () => {
  const beforePass: WasmPosition = {
    player: 1n << 27n,
    opponent: (1n << 28n) | (1n << 19n),
    sideToMove: "white",
  };
  const afterPass: WasmPosition = {
    player: (1n << 28n) | (1n << 19n),
    opponent: 1n << 27n,
    sideToMove: "black",
  };
  const afterWhiteMove: WasmPosition = {
    player: 1n << 18n,
    opponent: (1n << 19n) | (1n << 28n),
    sideToMove: "white",
  };
  const queryPosition = vi.fn((position: WasmPosition): WasmPositionQuery => {
    if (position === initialPosition) {
      return { legalMoves: 1n << 19n, hasLegalMove: true, isTerminal: false };
    }
    if (position === beforePass) {
      return { legalMoves: 0n, hasLegalMove: false, isTerminal: false };
    }
    if (position === afterPass) {
      return { legalMoves: 1n << 18n, hasLegalMove: true, isTerminal: false };
    }
    return { legalMoves: 1n << 17n, hasLegalMove: true, isTerminal: false };
  });
  const engine = {
    initialPosition: vi.fn(() => initialPosition),
    queryPosition,
    applyMove: vi.fn((position: WasmPosition) => {
      const nextPosition = position === initialPosition ? beforePass : afterWhiteMove;
      return { position: nextPosition, flipped: 0n, ...queryPosition(nextPosition) };
    }),
    applyPass: vi.fn(() => ({
      position: afterPass,
      flipped: 0n,
      ...queryPosition(afterPass),
    })),
  } as unknown as WasmCore;
  const runtime = new EngineRuntime({
    loadCore: async () => engine,
    newGameSeed: () => 1n,
    newRecordId: () => "local-record",
  });

  await runtime.dispatch({ command: "init", config: { mode: "twoPlayers" } });
  await runtime.dispatch({ command: "applyMove", squareIndex: 19 });
  await runtime.dispatch({ command: "applyPass" });
  await runtime.dispatch({ command: "applyMove", squareIndex: 18 });
  const record = gameRecord(await runtime.dispatch({ command: "getGameRecord" }));

  expect(record).toMatchObject({
    version: 1,
    recordId: "local-record",
    completed: false,
    finalResult: null,
  });
  expect(record.actions.map(({ actor, color, action }) => ({ actor, color, action })))
    .toEqual([
      {
        actor: "localBlack",
        color: "black",
        action: { kind: "move", squareIndex: 19 },
      },
      { actor: "localWhite", color: "white", action: { kind: "pass" } },
      {
        actor: "localBlack",
        color: "black",
        action: { kind: "move", squareIndex: 18 },
      },
    ]);
  expect(record.actions[0]?.beforeSnapshot.positionKey).toBe(
    record.initialSnapshot.positionKey,
  );
  expect(record.actions[0]?.afterSnapshot.positionKey).toBe(
    record.actions[1]?.beforeSnapshot.positionKey,
  );
});

it("records an automatic pass by the configured CPU side", async () => {
  const beforePass: WasmPosition = {
    player: 1n << 27n,
    opponent: 1n << 28n,
    sideToMove: "white",
  };
  const afterPass: WasmPosition = {
    player: 1n << 28n,
    opponent: 1n << 27n,
    sideToMove: "black",
  };
  const blocked: WasmPositionQuery = {
    legalMoves: 0n,
    hasLegalMove: false,
    isTerminal: false,
  };
  const playable: WasmPositionQuery = {
    legalMoves: 1n << 19n,
    hasLegalMove: true,
    isTerminal: false,
  };
  const engine = {
    initialPosition: vi.fn(() => beforePass),
    queryPosition: vi.fn((position: WasmPosition) =>
      position.sideToMove === "white" ? blocked : playable,
    ),
    applyPass: vi.fn(() => ({
      position: afterPass,
      flipped: 0n,
      ...playable,
    })),
  } as unknown as WasmCore;
  const runtime = new EngineRuntime({
    loadCore: async () => engine,
    newGameSeed: () => 1n,
    newRecordId: () => "cpu-pass-record",
  });

  await runtime.dispatch({
    command: "init",
    config: {
      mode: "cpu",
      humanColor: "black",
      difficulty: 5,
      coachEnabled: false,
    },
  });
  await runtime.dispatch({ command: "applyPass" });

  expect(
    gameRecord(await runtime.dispatch({ command: "getGameRecord" })).actions[0],
  ).toMatchObject({
    actor: "cpu",
    color: "white",
    action: { kind: "pass" },
  });
});

it("truncates the human move and following CPU action from the record on undo", async () => {
  const afterHuman: WasmPosition = {
    player: 1n << 18n,
    opponent: (1n << 19n) | (1n << 28n),
    sideToMove: "white",
  };
  const afterCpu: WasmPosition = {
    player: 1n << 17n,
    opponent: (1n << 18n) | (1n << 27n),
    sideToMove: "black",
  };
  const queryPosition = vi.fn((position: WasmPosition): WasmPositionQuery => ({
    legalMoves: position.sideToMove === "black" ? 1n << 19n : 1n << 18n,
    hasLegalMove: true,
    isTerminal: false,
  }));
  const engine = {
    initialPosition: vi.fn(() => initialPosition),
    queryPosition,
    applyMove: vi.fn((position: WasmPosition) => {
      const nextPosition = position.sideToMove === "black" ? afterHuman : afterCpu;
      return { position: nextPosition, flipped: 0n, ...queryPosition(nextPosition) };
    }),
  } as unknown as WasmCore;
  const artifact = {
    chooseOpponentMove: vi.fn(() => ({ ...opponentMove, bestMoveSquare: 18 })),
    resetSearchSession: vi.fn(),
  } as unknown as WasmEvaluationArtifact;
  const runtime = new EngineRuntime({
    loadCore: async () => engine,
    loadEvaluationArtifact: async () => artifact,
    newGameSeed: () => 2n,
    newRecordId: () => "cpu-record",
  });

  await runtime.dispatch({
    command: "init",
    config: {
      mode: "cpu",
      humanColor: "black",
      difficulty: 5,
      coachEnabled: true,
    },
  });
  await runtime.dispatch({ command: "applyMove", squareIndex: 19 });
  await runtime.dispatch({ command: "cpuMove", difficulty: 5 });
  expect(
    gameRecord(await runtime.dispatch({ command: "getGameRecord" })).actions.map(
      (action) => action.actor,
    ),
  ).toEqual(["human", "cpu"]);

  await runtime.dispatch({ command: "undo", targetSideToMove: "black" });
  expect(
    gameRecord(await runtime.dispatch({ command: "getGameRecord" })).actions,
  ).toEqual([]);
});

it("starts a fresh immutable record on reset and completes it at terminal", async () => {
  const terminalPosition: WasmPosition = {
    player: 0n,
    opponent: (1n << 28n) | (1n << 27n) | (1n << 19n),
    sideToMove: "white",
  };
  const initialQuery: WasmPositionQuery = {
    legalMoves: 1n << 19n,
    hasLegalMove: true,
    isTerminal: false,
  };
  const terminalQuery: WasmPositionQuery = {
    legalMoves: 0n,
    hasLegalMove: false,
    isTerminal: true,
  };
  const engine = {
    initialPosition: vi.fn(() => initialPosition),
    queryPosition: vi.fn((position: WasmPosition) =>
      position === initialPosition ? initialQuery : terminalQuery,
    ),
    applyMove: vi.fn(() => ({
      position: terminalPosition,
      flipped: 1n << 27n,
      ...terminalQuery,
    })),
  } as unknown as WasmCore;
  const ids = ["record-a", "record-b"];
  const runtime = new EngineRuntime({
    loadCore: async () => engine,
    newGameSeed: () => 3n,
    newRecordId: () => ids.shift() ?? "unexpected",
  });

  await runtime.dispatch({ command: "init", config: { mode: "twoPlayers" } });
  await runtime.dispatch({ command: "applyMove", squareIndex: 19 });
  const completed = gameRecord(
    await runtime.dispatch({ command: "getGameRecord" }),
  );
  expect(completed).toMatchObject({
    recordId: "record-a",
    completed: true,
    finalResult: { winner: "black" },
  });

  completed.actions.length = 0;
  expect(
    gameRecord(await runtime.dispatch({ command: "getGameRecord" })).actions,
  ).toHaveLength(1);

  await runtime.dispatch({ command: "reset" });
  expect(
    gameRecord(await runtime.dispatch({ command: "getGameRecord" })),
  ).toMatchObject({
    recordId: "record-b",
    actions: [],
    completed: false,
    finalResult: null,
  });
});
