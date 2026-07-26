import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { GameEngineClient } from "../../../engine/workerClient";
import type {
  BoardSnapshot,
  CoachAnalysis,
} from "../../../workers/protocol";
import type { GameSessionState } from "./gameSessionReducer";
import { useCoachRequest } from "./useCoachRequest";

function snapshot(positionKey: string): BoardSnapshot {
  return {
    positionKey,
    cells: Array.from({ length: 64 }, () => null),
    sideToMove: "black",
    legalMoves: [19],
    hasLegalMove: true,
    isTerminal: false,
    discCounts: { black: 2, white: 2 },
    result: null,
  };
}

function analysis(positionKey: string): CoachAnalysis {
  return {
    positionKey,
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
  };
}

function gameClient(analyzeCoach: GameEngineClient["analyzeCoach"]): GameEngineClient {
  return {
    init: vi.fn(),
    reset: vi.fn(),
    applyMove: vi.fn(),
    applyPass: vi.fn(),
    undo: vi.fn(),
    cpuMove: vi.fn(),
    analyzeCoach,
    evaluatePosition: vi.fn(),
    dispose: vi.fn(),
  };
}

function readyState(value: BoardSnapshot): GameSessionState {
  return { phase: "ready", snapshot: value, error: null };
}

it("accepts coach analysis only for the requested live position", async () => {
  const current = snapshot("black:current");
  const analyzeCoach = vi.fn().mockResolvedValue({
    snapshot: current,
    coachAnalysis: analysis(current.positionKey),
  });
  const clientRef = { current: gameClient(analyzeCoach) };
  const operationInFlightRef = { current: false };
  const lifecycleIdRef = { current: 7 };
  const { result } = renderHook(() =>
    useCoachRequest({
      enabled: true,
      matchMode: "cpu",
      humanColor: "black",
      state: readyState(current),
      clientRef,
      operationInFlightRef,
      lifecycleIdRef,
      isCurrentLifecycle: (lifecycleId) => lifecycleId === lifecycleIdRef.current,
    }),
  );

  await act(async () => result.current.askCoach());

  expect(result.current.coachState).toEqual({
    phase: "ready",
    analysis: analysis(current.positionKey),
  });
  expect(operationInFlightRef.current).toBe(false);
});

it.each([
  { staleField: "snapshot", snapshotKey: "black:stale", analysisKey: "black:current" },
  { staleField: "analysis", snapshotKey: "black:current", analysisKey: "black:stale" },
])("discards coach output when the returned $staleField key is stale", async ({
  snapshotKey,
  analysisKey,
}) => {
  const current = snapshot("black:current");
  const analyzeCoach = vi.fn().mockResolvedValue({
    snapshot: snapshot(snapshotKey),
    coachAnalysis: analysis(analysisKey),
  });
  const clientRef = { current: gameClient(analyzeCoach) };
  const operationInFlightRef = { current: false };
  const lifecycleIdRef = { current: 3 };
  const { result } = renderHook(() =>
    useCoachRequest({
      enabled: true,
      matchMode: "cpu",
      humanColor: "black",
      state: readyState(current),
      clientRef,
      operationInFlightRef,
      lifecycleIdRef,
      isCurrentLifecycle: (lifecycleId) => lifecycleId === lifecycleIdRef.current,
    }),
  );

  await act(async () => result.current.askCoach());

  expect(result.current.coachState).toEqual({ phase: "idle" });
});
