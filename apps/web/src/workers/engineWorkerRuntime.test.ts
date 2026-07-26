import type {
  WasmApplyMoveResult,
  WasmCore,
  WasmPosition,
  WasmPositionQuery,
} from "@vibe-othello/wasm-core";
import { expect, it, vi } from "vitest";

import {
  EngineWorkerRuntime,
  type EngineWorkerDispatchResult,
} from "./engineWorkerRuntime";
import type { BoardSnapshot } from "./protocol";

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

function boardSnapshot(result: EngineWorkerDispatchResult): BoardSnapshot {
  if (!("positionKey" in result)) {
    throw new Error("Expected a direct board snapshot result.");
  }
  return result;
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
  const runtime = new EngineWorkerRuntime({
    loadCore: async () => engine,
    newGameSeed,
  });

  const initialized = boardSnapshot(
    await runtime.dispatch({ command: "init" }),
  );
  const moved = boardSnapshot(
    await runtime.dispatch({ command: "applyMove", squareIndex: 19 }),
  );
  const reset = boardSnapshot(
    await runtime.dispatch({ command: "reset" }),
  );

  expect(initialized.positionKey).not.toBe(moved.positionKey);
  expect(reset.positionKey).toBe(initialized.positionKey);
  expect(applyMove).toHaveBeenCalledWith(initialPosition, 19);
  expect(initialPositionFactory).toHaveBeenCalledTimes(2);
  expect(newGameSeed).toHaveBeenCalledTimes(3);
});
