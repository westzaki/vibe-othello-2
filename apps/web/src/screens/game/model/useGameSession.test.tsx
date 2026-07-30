import type { PropsWithChildren } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ReducedMotionProvider,
  useReducedMotion,
} from "../../../app/providers/ReducedMotionProvider";
import type {
  GameEngineClient,
  GameEngineClientFactory,
} from "../../../engine/workerClient";
import { stubReducedMotion } from "../../../test/matchMedia";
import type {
  BoardSnapshot,
  GameRecordV1,
  PositionEvaluation,
} from "../../../workers/protocol";
import { boardMoveFeedbackDurationMs } from "./boardMoveFeedback";
import { useGameSession } from "./useGameSession";

function snapshot(
  sideToMove: "black" | "white",
  legalMoves: number[],
  occupiedCount = 4,
): BoardSnapshot {
  return {
    positionKey: `${sideToMove}:${legalMoves.join(",")}`,
    cells: Array.from({ length: 64 }, () => null),
    sideToMove,
    legalMoves,
    hasLegalMove: legalMoves.length > 0,
    isTerminal: false,
    discCounts: {
      black: Math.ceil(occupiedCount / 2),
      white: Math.floor(occupiedCount / 2),
    },
    result: null,
  };
}

function evaluation(
  snapshotValue: BoardSnapshot,
  value: number,
): PositionEvaluation {
  return {
    positionKey: snapshotValue.positionKey,
    perspective: "black",
    sideToMove: snapshotValue.sideToMove,
    occupiedCount:
      snapshotValue.discCounts.black + snapshotValue.discCounts.white,
    value,
    kind: "heuristic",
  };
}

function completedRecord(
  recordId: string,
  config: { mode: "twoPlayers" },
  beforeSnapshot: BoardSnapshot,
  afterSnapshot: BoardSnapshot,
  squareIndex: number,
): GameRecordV1 {
  return {
    version: 1,
    recordId,
    config,
    initialSnapshot: beforeSnapshot,
    actions: [
      {
        ply: 1,
        actor: "localBlack",
        color: "black",
        action: { kind: "move", squareIndex },
        beforeSnapshot,
        afterSnapshot,
      },
    ],
    finalResult: afterSnapshot.result,
    completed: true,
  };
}

describe("useGameSession", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("initializes the worker with the game config and exposes its completed record", async () => {
    const config = { mode: "twoPlayers" } as const;
    const terminal: BoardSnapshot = {
      ...snapshot("black", []),
      positionKey: "black:terminal",
      isTerminal: true,
      discCounts: { black: 40, white: 24 },
      result: { black: 40, white: 24, winner: "black" },
    };
    const beforeTerminal = snapshot("black", [0], 63);
    const record = {
      version: 1,
      recordId: "record-completed",
      config,
      initialSnapshot: beforeTerminal,
      actions: [
        {
          ply: 1,
          actor: "localBlack" as const,
          color: "black" as const,
          action: { kind: "move" as const, squareIndex: 0 },
          beforeSnapshot: beforeTerminal,
          afterSnapshot: terminal,
        },
      ],
      finalResult: terminal.result,
      completed: true,
    } as const;
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(terminal),
      reset: vi.fn(),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn(),
      getGameRecord: vi.fn().mockResolvedValue(record),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(config, { createClient }),
    );

    await waitFor(() => expect(result.current.completedRecord).toEqual(record));
    expect(client.init).toHaveBeenCalledWith(config);
    expect(client.getGameRecord).toHaveBeenCalledOnce();
  });

  it("ignores a completed record that arrives after restarting and accepts only the new game", async () => {
    const config = { mode: "twoPlayers" } as const;
    const initialA = snapshot("black", [19]);
    const initialB = snapshot("black", [20]);
    const terminalA: BoardSnapshot = {
      ...snapshot("white", []),
      positionKey: "white:terminal-a",
      isTerminal: true,
      discCounts: { black: 40, white: 24 },
      result: { black: 40, white: 24, winner: "black" },
    };
    const terminalB: BoardSnapshot = {
      ...snapshot("white", []),
      positionKey: terminalA.positionKey,
      isTerminal: true,
      discCounts: terminalA.discCounts,
      result: terminalA.result,
    };
    const recordA = completedRecord(
      "record-a",
      config,
      initialA,
      terminalA,
      19,
    );
    const recordB = completedRecord(
      "record-b",
      config,
      initialB,
      terminalB,
      20,
    );
    let resolveRecordA!: (record: GameRecordV1) => void;
    let resolveRecordB!: (record: GameRecordV1) => void;
    const getGameRecord = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<GameRecordV1>((resolve) => {
            resolveRecordA = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<GameRecordV1>((resolve) => {
            resolveRecordB = resolve;
          }),
      );
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initialA),
      reset: vi.fn().mockResolvedValue(initialB),
      applyMove: vi
        .fn()
        .mockResolvedValueOnce(terminalA)
        .mockResolvedValueOnce(terminalB),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn(),
      getGameRecord,
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(config, { createClient, reducedMotion: true }),
    );

    await waitFor(() => expect(result.current.state.snapshot).toBe(initialA));
    await act(async () => {
      await result.current.play(19);
    });
    await waitFor(() => expect(getGameRecord).toHaveBeenCalledTimes(1));

    await act(async () => {
      await result.current.restart();
    });
    expect(result.current.state.snapshot).toBe(initialB);
    await act(async () => {
      await result.current.play(20);
    });
    await waitFor(() => expect(getGameRecord).toHaveBeenCalledTimes(2));
    expect(terminalB.positionKey).toBe(terminalA.positionKey);

    await act(async () => {
      resolveRecordA(recordA);
      await Promise.resolve();
    });
    expect(result.current.completedRecord).toBeNull();

    await act(async () => {
      resolveRecordB(recordB);
      await Promise.resolve();
    });
    expect(result.current.completedRecord).toEqual(recordB);
  });

  it("ignores a completed record that arrives after undo", async () => {
    const config = { mode: "twoPlayers" } as const;
    const initial = snapshot("black", [19]);
    const terminal: BoardSnapshot = {
      ...snapshot("white", []),
      positionKey: "white:terminal-before-undo",
      isTerminal: true,
      discCounts: { black: 40, white: 24 },
      result: { black: 40, white: 24, winner: "black" },
    };
    const staleRecord = completedRecord(
      "record-before-undo",
      config,
      initial,
      terminal,
      19,
    );
    let resolveRecord!: (record: GameRecordV1) => void;
    const getGameRecord = vi.fn(
      () =>
        new Promise<GameRecordV1>((resolve) => {
          resolveRecord = resolve;
        }),
    );
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn(),
      applyMove: vi.fn().mockResolvedValue(terminal),
      applyPass: vi.fn(),
      undo: vi.fn().mockResolvedValue(initial),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn(),
      getGameRecord,
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(config, { createClient, reducedMotion: true }),
    );

    await waitFor(() => expect(result.current.state.snapshot).toBe(initial));
    await act(async () => {
      await result.current.play(19);
    });
    await waitFor(() => expect(getGameRecord).toHaveBeenCalledOnce());

    await act(async () => {
      await result.current.undo();
      resolveRecord(staleRecord);
      await Promise.resolve();
    });

    expect(result.current.state.snapshot).toBe(initial);
    expect(result.current.completedRecord).toBeNull();
  });

  it("automatically lets CPU play Black when the human selected White", async () => {
    vi.useFakeTimers();
    try {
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
        undo: vi.fn(),
        cpuMove,
        analyzeCoach: vi.fn(),
        evaluatePosition: vi.fn(),
        dispose: vi.fn(),
      };
      const createClient = () => client;

      const { result } = renderHook(() =>
        useGameSession(
          {
            mode: "cpu",
            humanColor: "white",
            difficulty: 5,
            coachEnabled: true,
          },
          { createClient },
        ),
      );

      await act(async () => Promise.resolve());
      expect(cpuMove).toHaveBeenCalledWith(5);
      expect(result.current.state).toMatchObject({
        phase: "working",
        operation: "cpu",
        snapshot: initial,
      });

      await act(async () => vi.advanceTimersByTimeAsync(899));
      expect(result.current.state.snapshot).toBe(initial);

      await act(async () => vi.advanceTimersByTimeAsync(1));
      expect(result.current.state.phase).toBe("ready");
      expect(result.current.state.snapshot).toBe(afterCpu);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the board playable while evaluation is pending", async () => {
    const initial = snapshot("black", [19]);
    const afterMove = snapshot("white", [18]);
    const evaluatePosition = vi.fn(() => new Promise<never>(() => undefined));
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn().mockResolvedValue(afterMove),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition,
      dispose: vi.fn(),
    };
    const createClient = vi.fn(() => client);

    const { result } = renderHook(() =>
      useGameSession(
        { mode: "twoPlayers" },
        { createClient, evaluationEnabled: true },
      ),
    );

    await waitFor(() => expect(result.current.state.phase).toBe("ready"));
    await waitFor(() => expect(evaluatePosition).toHaveBeenCalledOnce());
    expect(result.current.evaluationState).toMatchObject({ phase: "loading" });

    await act(async () => {
      await result.current.play(19);
    });

    expect(client.applyMove).toHaveBeenCalledWith(19);
    expect(result.current.state).toMatchObject({
      phase: "ready",
      snapshot: afterMove,
    });
    expect(createClient).toHaveBeenCalledOnce();
    expect(client.cpuMove).not.toHaveBeenCalled();
  });

  it("keeps the board playable when evaluation fails", async () => {
    const initial = snapshot("black", [19]);
    const afterMove = snapshot("white", [18]);
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn().mockResolvedValue(afterMove),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn().mockRejectedValue(new Error("eval unavailable")),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        { mode: "twoPlayers" },
        { createClient, evaluationEnabled: true },
      ),
    );

    await waitFor(() => expect(result.current.state.phase).toBe("ready"));
    await waitFor(() =>
      expect(result.current.evaluationState).toMatchObject({ phase: "failed" }),
    );

    await act(async () => {
      await result.current.play(19);
    });

    expect(client.applyMove).toHaveBeenCalledWith(19);
    expect(result.current.state).toMatchObject({
      phase: "ready",
      snapshot: afterMove,
    });
  });

  it("keeps only the evaluation matching the presented position", async () => {
    const initial = snapshot("black", [19]);
    const afterMove = snapshot("white", [18]);
    let resolveInitialEvaluation!: (value: PositionEvaluation) => void;
    const evaluatePosition = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<PositionEvaluation>((resolve) => {
            resolveInitialEvaluation = resolve;
          }),
      )
      .mockResolvedValueOnce(evaluation(afterMove, -6));
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn().mockResolvedValue(afterMove),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition,
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        { mode: "twoPlayers" },
        { createClient, evaluationEnabled: true },
      ),
    );

    await waitFor(() => expect(evaluatePosition).toHaveBeenCalledOnce());
    await act(async () => {
      await result.current.play(19);
    });
    await waitFor(() =>
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: evaluation(afterMove, -6),
        stage: 0,
      }),
    );

    await act(async () => {
      resolveInitialEvaluation(evaluation(initial, 20));
      await Promise.resolve();
    });

    expect(result.current.evaluationState).toEqual({
      phase: "ready",
      evaluation: evaluation(afterMove, -6),
      stage: 0,
    });
  });

  it("does not update the visible bar for the position immediately after a human move", async () => {
    const initial = snapshot("black", [19], 24);
    const afterHuman = snapshot("white", [18], 25);
    const initialEvaluation = evaluation(initial, 3);
    const evaluatePosition = vi.fn().mockResolvedValue(initialEvaluation);
    const cpuMove = vi.fn(() => new Promise<never>(() => undefined));
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn().mockResolvedValue(afterHuman),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove,
      analyzeCoach: vi.fn(),
      evaluatePosition,
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        {
          mode: "cpu",
          humanColor: "black",
          difficulty: 5,
          coachEnabled: false,
        },
        { createClient, evaluationEnabled: true, reducedMotion: true },
      ),
    );

    await waitFor(() =>
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: initialEvaluation,
        stage: 0,
      }),
    );

    act(() => {
      void result.current.play(19);
    });
    await waitFor(() => expect(cpuMove).toHaveBeenCalledOnce());

    expect(result.current.evaluationState).toEqual({
      phase: "ready",
      evaluation: initialEvaluation,
      stage: 0,
    });
    expect(evaluatePosition).toHaveBeenCalledOnce();
  });

  it("updates the visible bar once after the CPU reply returns control to the human", async () => {
    const initial = snapshot("black", [19], 24);
    const afterHuman = snapshot("white", [18], 25);
    const afterCpu = snapshot("black", [17], 26);
    const initialEvaluation = evaluation(initial, 3);
    const cpuEvaluation = evaluation(afterCpu, 6);
    const evaluatePosition = vi
      .fn()
      .mockResolvedValueOnce(initialEvaluation)
      .mockResolvedValueOnce(cpuEvaluation);
    const cpuMove = vi.fn().mockResolvedValue({
      snapshot: afterCpu,
      cpuMove: {
        sideToMoveBefore: "white",
        kind: "move",
        squareIndex: 18,
        search: null,
      },
    });
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn().mockResolvedValue(afterHuman),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove,
      analyzeCoach: vi.fn(),
      evaluatePosition,
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        {
          mode: "cpu",
          humanColor: "black",
          difficulty: 5,
          coachEnabled: false,
        },
        { createClient, evaluationEnabled: true, reducedMotion: true },
      ),
    );

    await waitFor(() =>
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: initialEvaluation,
        stage: 0,
      }),
    );

    await act(async () => {
      await result.current.play(19);
    });
    await waitFor(() =>
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: cpuEvaluation,
        stage: 1,
      }),
    );

    expect(evaluatePosition).toHaveBeenCalledTimes(2);
    expect(cpuMove).toHaveBeenCalledOnce();
  });

  it("keeps the old visible bar until CPU move feedback finishes", async () => {
    vi.useFakeTimers();
    try {
      const initial = snapshot("black", [19], 24);
      initial.cells[27] = "white";
      initial.cells[28] = "black";
      const afterHuman = snapshot("white", [18], 25);
      afterHuman.cells = [...initial.cells];
      afterHuman.cells[19] = "black";
      afterHuman.cells[27] = "black";
      const afterCpu = snapshot("black", [17], 26);
      afterCpu.cells = [...afterHuman.cells];
      afterCpu.cells[18] = "white";
      afterCpu.cells[27] = "white";
      const initialEvaluation = evaluation(initial, 3);
      const cpuEvaluation = evaluation(afterCpu, 6);
      const evaluatePosition = vi
        .fn()
        .mockResolvedValueOnce(initialEvaluation)
        .mockResolvedValueOnce(cpuEvaluation);
      const cpuMove = vi.fn().mockResolvedValue({
        snapshot: afterCpu,
        cpuMove: {
          sideToMoveBefore: "white",
          kind: "move",
          squareIndex: 18,
          search: null,
        },
      });
      const client: GameEngineClient = {
        init: vi.fn().mockResolvedValue(initial),
        reset: vi.fn().mockResolvedValue(initial),
        applyMove: vi.fn().mockResolvedValue(afterHuman),
        applyPass: vi.fn(),
        undo: vi.fn(),
        cpuMove,
        analyzeCoach: vi.fn(),
        evaluatePosition,
        dispose: vi.fn(),
      };
      const createClient = () => client;
      const { result } = renderHook(() =>
        useGameSession(
          {
            mode: "cpu",
            humanColor: "black",
            difficulty: 5,
            coachEnabled: false,
          },
          { createClient, evaluationEnabled: true, reducedMotion: false },
        ),
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: initialEvaluation,
        stage: 0,
      });

      let playPromise: Promise<void> | undefined;
      act(() => {
        playPromise = result.current.play(19);
      });
      await act(async () => Promise.resolve());

      await act(async () => {
        await vi.advanceTimersByTimeAsync(
          boardMoveFeedbackDurationMs(initial, afterHuman),
        );
      });
      expect(cpuMove).toHaveBeenCalledOnce();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(900);
      });
      expect(result.current.state).toMatchObject({
        phase: "working",
        operation: "cpu",
        snapshot: afterCpu,
      });
      expect(evaluatePosition).toHaveBeenCalledOnce();
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: initialEvaluation,
        stage: 0,
      });

      const cpuFeedbackDurationMs = boardMoveFeedbackDurationMs(
        afterHuman,
        afterCpu,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(cpuFeedbackDurationMs - 1);
      });
      expect(result.current.state.phase).toBe("working");
      expect(evaluatePosition).toHaveBeenCalledOnce();
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: initialEvaluation,
        stage: 0,
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
        await Promise.resolve();
      });
      expect(result.current.state).toMatchObject({
        phase: "ready",
        snapshot: afterCpu,
      });
      await act(async () => {
        await playPromise;
        await Promise.resolve();
      });
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: cpuEvaluation,
        stage: 1,
      });
      expect(evaluatePosition).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the ready evaluation when restarting the same initial position", async () => {
    const initial = snapshot("black", [19]);
    const initialEvaluation = evaluation(initial, 2);
    const evaluatePosition = vi.fn().mockResolvedValue(initialEvaluation);
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition,
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        { mode: "twoPlayers" },
        { createClient, evaluationEnabled: true },
      ),
    );

    await waitFor(() =>
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: initialEvaluation,
        stage: 0,
      }),
    );

    await act(async () => {
      await result.current.restart();
    });

    expect(client.reset).toHaveBeenCalledOnce();
    expect(result.current.state).toMatchObject({
      phase: "ready",
      snapshot: initial,
    });
    expect(result.current.evaluationState).toEqual({
      phase: "ready",
      evaluation: initialEvaluation,
      stage: 0,
    });
    expect(evaluatePosition).toHaveBeenCalledOnce();
  });

  it("resets evaluation and hysteresis when recreating the session lifecycle", async () => {
    const firstInitial = snapshot("black", [19], 24);
    const secondInitial = snapshot("black", [20], 24);
    const firstEvaluation = evaluation(firstInitial, 19);
    const secondEvaluation = evaluation(secondInitial, 10);
    const firstClient: GameEngineClient = {
      init: vi.fn().mockResolvedValue(firstInitial),
      reset: vi.fn().mockResolvedValue(firstInitial),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn().mockResolvedValue(firstEvaluation),
      dispose: vi.fn(),
    };
    let resolveSecondEvaluation!: (value: PositionEvaluation) => void;
    const secondClient: GameEngineClient = {
      init: vi.fn().mockResolvedValue(secondInitial),
      reset: vi.fn().mockResolvedValue(secondInitial),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn(
        () =>
          new Promise<PositionEvaluation>((resolve) => {
            resolveSecondEvaluation = resolve;
          }),
      ),
      dispose: vi.fn(),
    };
    const firstFactory: GameEngineClientFactory = () => firstClient;
    const secondFactory: GameEngineClientFactory = () => secondClient;
    const { result, rerender } = renderHook(
      ({ createClient }: { createClient: GameEngineClientFactory }) =>
        useGameSession(
          { mode: "twoPlayers" },
          { createClient, evaluationEnabled: true },
        ),
      { initialProps: { createClient: firstFactory } },
    );

    await waitFor(() =>
      expect(result.current.evaluationState).toEqual({
        phase: "ready",
        evaluation: firstEvaluation,
        stage: 3,
      }),
    );

    rerender({ createClient: secondFactory });
    await waitFor(() =>
      expect(secondClient.evaluatePosition).toHaveBeenCalledOnce(),
    );
    expect(firstClient.dispose).toHaveBeenCalledOnce();
    expect(result.current.evaluationState).toEqual({
      phase: "loading",
      positionKey: secondInitial.positionKey,
    });

    await act(async () => {
      resolveSecondEvaluation(secondEvaluation);
      await Promise.resolve();
    });
    expect(result.current.evaluationState).toEqual({
      phase: "ready",
      evaluation: secondEvaluation,
      stage: 1,
    });
  });

  it("keeps the human move visible until its color-change feedback finishes", async () => {
    const initial = snapshot("black", [19]);
    initial.cells[27] = "white";
    initial.cells[28] = "black";
    initial.cells[35] = "black";
    initial.cells[36] = "white";
    const afterHuman = snapshot("white", [18]);
    afterHuman.cells = [...initial.cells];
    afterHuman.cells[19] = "black";
    afterHuman.cells[27] = "black";
    const afterCpu = snapshot("black", [17]);
    const cpuMove = vi.fn().mockResolvedValue({
      snapshot: afterCpu,
      cpuMove: {
        sideToMoveBefore: "white",
        kind: "move",
        squareIndex: 18,
        search: null,
      },
    });
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn().mockResolvedValue(afterHuman),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove,
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;
    const { result } = renderHook(() =>
      useGameSession(
        {
          mode: "cpu",
          humanColor: "black",
          difficulty: 5,
          coachEnabled: true,
        },
        { createClient },
      ),
    );
    await waitFor(() => expect(result.current.state.phase).toBe("ready"));

    let playPromise: Promise<void> | undefined;
    act(() => {
      playPromise = result.current.play(19);
    });

    await waitFor(() =>
      expect(result.current.state).toMatchObject({
        phase: "working",
        operation: "move",
        snapshot: afterHuman,
      }),
    );
    expect(cpuMove).not.toHaveBeenCalled();

    await act(async () => {
      await playPromise;
    });
    expect(cpuMove).toHaveBeenCalledOnce();
    expect(result.current.state.snapshot).toBe(afterCpu);
  });

  it("starts the next CPU turn immediately when reduced motion is requested", async () => {
    stubReducedMotion(true);
    const initial = snapshot("black", [19]);
    initial.cells[27] = "white";
    initial.cells[28] = "black";
    const afterHuman = snapshot("white", [18]);
    afterHuman.cells = [...initial.cells];
    afterHuman.cells[19] = "black";
    afterHuman.cells[27] = "black";
    const cpuMove = vi.fn(() => new Promise<never>(() => undefined));
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn().mockResolvedValue(afterHuman),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove,
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;
    const wrapper = ({ children }: PropsWithChildren) => (
      <ReducedMotionProvider>{children}</ReducedMotionProvider>
    );
    const { result, unmount } = renderHook(
      () => {
        const reducedMotion = useReducedMotion();
        return useGameSession(
          {
            mode: "cpu",
            humanColor: "black",
            difficulty: 5,
            coachEnabled: true,
          },
          { createClient, reducedMotion },
        );
      },
      { wrapper },
    );
    await waitFor(() => expect(result.current.state.phase).toBe("ready"));

    act(() => {
      void result.current.play(19);
    });
    await act(
      async () => new Promise((resolve) => window.setTimeout(resolve, 0)),
    );

    expect(cpuMove).toHaveBeenCalledOnce();
    unmount();
  });

  it("keeps the current game when reduced motion changes and skips the next feedback wait", async () => {
    vi.useFakeTimers();
    try {
      const initial = snapshot("black", [19]);
      initial.cells[27] = "white";
      initial.cells[28] = "black";
      initial.cells[35] = "black";
      initial.cells[36] = "white";
      const afterBlackMove = snapshot("white", [18]);
      afterBlackMove.cells = [...initial.cells];
      afterBlackMove.cells[19] = "black";
      afterBlackMove.cells[27] = "black";
      const afterWhiteMove = snapshot("black", [17]);
      afterWhiteMove.cells = [...afterBlackMove.cells];
      afterWhiteMove.cells[18] = "white";
      afterWhiteMove.cells[27] = "white";
      const init = vi.fn().mockResolvedValue(initial);
      const applyMove = vi
        .fn()
        .mockResolvedValueOnce(afterBlackMove)
        .mockResolvedValueOnce(afterWhiteMove);
      const client: GameEngineClient = {
        init,
        reset: vi.fn().mockResolvedValue(initial),
        applyMove,
        applyPass: vi.fn(),
        undo: vi.fn(),
        cpuMove: vi.fn(),
        analyzeCoach: vi.fn(),
        evaluatePosition: vi.fn(),
        dispose: vi.fn(),
      };
      const createClient = vi.fn(() => client);
      const { result, rerender } = renderHook(
        ({ reducedMotion }: { reducedMotion: boolean }) =>
          useGameSession(
            { mode: "twoPlayers" },
            { createClient, reducedMotion },
          ),
        { initialProps: { reducedMotion: false } },
      );
      await act(async () => Promise.resolve());

      let firstPlayPromise: Promise<void> | undefined;
      act(() => {
        firstPlayPromise = result.current.play(19);
      });
      await act(async () => Promise.resolve());
      expect(result.current.state).toMatchObject({
        phase: "working",
        operation: "move",
        snapshot: afterBlackMove,
      });
      await act(async () => vi.runAllTimersAsync());
      await act(async () => {
        await firstPlayPromise;
      });
      expect(result.current.state.snapshot).toBe(afterBlackMove);

      rerender({ reducedMotion: true });
      await act(async () => Promise.resolve());

      expect(createClient).toHaveBeenCalledOnce();
      expect(init).toHaveBeenCalledOnce();
      expect(client.dispose).not.toHaveBeenCalled();
      expect(result.current.state.snapshot).toBe(afterBlackMove);

      await act(async () => {
        await result.current.play(18);
      });

      expect(applyMove).toHaveBeenCalledTimes(2);
      expect(result.current.state).toMatchObject({
        phase: "ready",
        snapshot: afterWhiteMove,
      });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("requests coach analysis only when asked on the human turn", async () => {
    const initial = snapshot("black", [19, 26]);
    const analyzeCoach = vi.fn().mockResolvedValue({
      snapshot: initial,
      coachAnalysis: {
        positionKey: initial.positionKey,
        perspective: "sideToMove",
        sideToMove: "black",
        candidates: [
          {
            rank: 1,
            squareIndex: 19,
            score: 4,
            scoreKind: "heuristic",
            bound: "exact",
            completedDepth: 5,
            exact: false,
            scoreGap: 0,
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
          score: 4,
          scoreKind: "heuristic",
          bound: "exact",
          completedDepth: 5,
          nodes: 200n,
          elapsedMs: 12,
          stopped: false,
          exact: false,
          candidateCount: 2,
        },
      },
    });
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach,
      evaluatePosition: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        {
          mode: "cpu",
          humanColor: "black",
          difficulty: 5,
          coachEnabled: true,
        },
        { createClient },
      ),
    );

    await waitFor(() => expect(result.current.state.phase).toBe("ready"));
    expect(analyzeCoach).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.askCoach();
    });

    expect(analyzeCoach).toHaveBeenCalledOnce();
    expect(result.current.coachState).toMatchObject({
      phase: "ready",
      analysis: { sideToMove: "black" },
    });
  });

  it("enables undo after a move and restores the previous two-player position", async () => {
    const initial = snapshot("black", [19]);
    const afterMove = snapshot("white", [18]);
    const undo = vi.fn().mockResolvedValue(initial);
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn().mockResolvedValue(afterMove),
      applyPass: vi.fn(),
      undo,
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        { mode: "twoPlayers" },
        { createClient },
      ),
    );

    await waitFor(() => expect(result.current.state.phase).toBe("ready"));
    expect(result.current.canUndo).toBe(false);

    await act(async () => {
      await result.current.play(19);
    });
    expect(result.current.canUndo).toBe(true);

    await act(async () => {
      await result.current.undo();
    });
    expect(undo).toHaveBeenCalledWith(undefined);
    expect(result.current.state).toMatchObject({
      phase: "ready",
      snapshot: initial,
    });
    expect(result.current.canUndo).toBe(false);
  });

  it("does not request coach analysis when coach mode is off", async () => {
    const initial = snapshot("black", [19]);
    const analyzeCoach = vi.fn();
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach,
      evaluatePosition: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        {
          mode: "cpu",
          humanColor: "black",
          difficulty: 5,
          coachEnabled: false,
        },
        { createClient },
      ),
    );

    await waitFor(() => expect(result.current.state.phase).toBe("ready"));
    await act(async () => {
      await result.current.askCoach();
    });

    expect(analyzeCoach).not.toHaveBeenCalled();
    expect(result.current.coachState).toEqual({ phase: "idle" });
  });

  it("discards coach analysis for a different position", async () => {
    const initial = snapshot("black", [19]);
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(initial),
      reset: vi.fn().mockResolvedValue(initial),
      applyMove: vi.fn(),
      applyPass: vi.fn(),
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn().mockResolvedValue({
        snapshot: initial,
        coachAnalysis: {
          positionKey: "black:different-position",
          perspective: "sideToMove",
          sideToMove: "black",
          candidates: [],
          search: {
            score: 0,
            scoreKind: "heuristic",
            bound: "exact",
            completedDepth: 1,
            nodes: 1n,
            elapsedMs: 1,
            stopped: false,
            exact: false,
            candidateCount: 1,
          },
        },
      }),
      evaluatePosition: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession(
        {
          mode: "cpu",
          humanColor: "black",
          difficulty: 5,
          coachEnabled: true,
        },
        { createClient },
      ),
    );

    await waitFor(() => expect(result.current.state.phase).toBe("ready"));
    await act(async () => {
      await result.current.askCoach();
    });

    expect(result.current.coachState).toEqual({ phase: "idle" });
  });

  it("waits for confirmation before passing a side that has no legal move", async () => {
    const beforePass = snapshot("black", []);
    const afterPass = snapshot("white", [18]);
    const applyPass = vi.fn().mockResolvedValue(afterPass);
    const client: GameEngineClient = {
      init: vi.fn().mockResolvedValue(beforePass),
      reset: vi.fn().mockResolvedValue(beforePass),
      applyMove: vi.fn(),
      applyPass,
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession({ mode: "twoPlayers" }, { createClient }),
    );

    await waitFor(() =>
      expect(result.current.state).toMatchObject({
        phase: "working",
        operation: "pass",
        snapshot: beforePass,
      }),
    );
    expect(applyPass).not.toHaveBeenCalled();

    await act(async () => {
      result.current.confirmPass();
    });
    await waitFor(() => expect(result.current.state.phase).toBe("ready"), {
      timeout: 1_000,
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
      undo: vi.fn(),
      cpuMove: vi.fn(),
      analyzeCoach: vi.fn(),
      evaluatePosition: vi.fn(),
      dispose: vi.fn(),
    };
    const createClient = () => client;

    const { result } = renderHook(() =>
      useGameSession({ mode: "twoPlayers" }, { createClient }),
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
