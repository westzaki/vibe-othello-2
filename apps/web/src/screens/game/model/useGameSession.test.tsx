import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GameEngineClient } from "../../../engine/workerClient";
import type { BoardSnapshot } from "../../../workers/protocol";
import { useGameSession } from "./useGameSession";

function snapshot(sideToMove: "black" | "white", legalMoves: number[]): BoardSnapshot {
  return {
    cells: Array.from({ length: 64 }, () => null),
    sideToMove,
    legalMoves,
    hasLegalMove: legalMoves.length > 0,
    isTerminal: false,
    discCounts: { black: 2, white: 2 },
    result: null,
  };
}

describe("useGameSession", () => {
  it("automatically lets CPU play Black when the human selected White", async () => {
    const initial = snapshot("black", [19]);
    const afterCpu = snapshot("white", [18]);
    const cpuMove = vi.fn().mockResolvedValue({
      snapshot: afterCpu,
      cpuMove: {
        sideToMoveBefore: "black",
        kind: "move",
        squareIndex: 19,
        search: null,
      },
    });
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      cpuMove,
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        { mode: "cpu", humanColor: "white", difficulty: 5 },
        createClient,
      ),
    );

    await waitFor(() => expect(result.current.state.phase).toBe("ready"));
    expect(cpuMove).toHaveBeenCalledWith(5);
    expect(result.current.state.snapshot?.sideToMove).toBe("white");
  });

  it("does not call CPU in a two-player game", async () => {
    const initial = snapshot("black", [19]);
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      cpuMove: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession({ mode: "twoPlayers" }, createClient),
    );

    await waitFor(() => expect(result.current.state.phase).toBe("ready"));
    expect(client.cpuMove).not.toHaveBeenCalled();
  });

  it("automatically passes a side that has no legal move", async () => {
    const beforePass = snapshot("black", []);
    const afterPass = snapshot("white", [18]);
    const applyPass = vi.fn().mockResolvedValue(afterPass);
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(beforePass),
      reset: vi.fn().mockResolvedValue(beforePass),
      applyMove: vi.fn(),
      applyPass,
      cpuMove: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession({ mode: "twoPlayers" }, createClient),
    );

    await waitFor(() =>
      expect(result.current.state).toMatchObject({
        phase: "working",
        operation: "pass",
        snapshot: beforePass,
      }),
    );
    expect(applyPass).not.toHaveBeenCalled();

    await waitFor(() => expect(result.current.state.phase).toBe("ready"), {
      timeout: 2_000,
    });
    expect(applyPass).toHaveBeenCalledOnce();
    expect(result.current.state.snapshot?.sideToMove).toBe("white");
  });

  it("exposes a reset failure while preserving the terminal snapshot", async () => {
    const finished: BoardSnapshot = {
      ...snapshot("black", []),
      isTerminal: true,
      discCounts: { black: 40, white: 24 },
      result: { black: 40, white: 24, winner: "black" },
    };
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(finished),
      reset: vi.fn().mockRejectedValue(new Error("リセットに失敗しました")),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      cpuMove: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession({ mode: "twoPlayers" }, createClient),
    );
    await waitFor(() => expect(result.current.state.phase).toBe("ready"));

    await act(async () => {
      await result.current.restart();
    });

    expect(client.reset).toHaveBeenCalledOnce();
    expect(result.current.state).toMatchObject({
      phase: "failed",
      snapshot: finished,
      error: "リセットに失敗しました",
    });
  });
});
