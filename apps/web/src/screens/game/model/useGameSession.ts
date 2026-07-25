import { useCallback, useEffect, useReducer, useRef } from "react";

import type { GameConfig } from "../../../domain/game";
import {
  createEngineWorkerClient,
  type GameEngineClient,
  type GameEngineClientFactory,
} from "../../../engine/workerClient";
import type { BoardSnapshot } from "../../../workers/protocol";
import {
  gameSessionReducer,
  initialGameSessionState,
  type GameOperation,
} from "./gameSessionReducer";

const PASS_NOTICE_MS = 900;

export function useGameSession(
  config: GameConfig,
  createClient: GameEngineClientFactory = createEngineWorkerClient,
) {
  const [state, dispatch] = useReducer(gameSessionReducer, initialGameSessionState);
  const clientRef = useRef<GameEngineClient | null>(null);
  const lifecycleIdRef = useRef(0);
  const operationInFlightRef = useRef(false);
  const matchMode = config.mode;
  const humanColor = config.mode === "cpu" ? config.humanColor : null;
  const cpuDifficulty = config.mode === "cpu" ? config.difficulty : 5;

  const isCurrentLifecycle = useCallback(
    (lifecycleId: number) => lifecycleId === lifecycleIdRef.current,
    [],
  );

  const settleAutomaticTurns = useCallback(
    async (
      client: GameEngineClient,
      initialSnapshot: BoardSnapshot,
      lifecycleId: number,
    ) => {
      let snapshot = initialSnapshot;

      while (isCurrentLifecycle(lifecycleId)) {
        if (snapshot.isTerminal) {
          dispatch({ type: "snapshotReady", snapshot });
          return;
        }

        if (!snapshot.hasLegalMove) {
          dispatch({ type: "operationStarted", operation: "pass", snapshot });
          await wait(PASS_NOTICE_MS);
          if (!isCurrentLifecycle(lifecycleId)) {
            return;
          }
          snapshot = await client.applyPass();
          continue;
        }

        const cpuShouldMove = matchMode === "cpu" && snapshot.sideToMove !== humanColor;
        if (cpuShouldMove) {
          dispatch({ type: "operationStarted", operation: "cpu", snapshot });
          const result = await client.cpuMove(cpuDifficulty);
          snapshot = result.snapshot;
          continue;
        }

        dispatch({ type: "snapshotReady", snapshot });
        return;
      }
    },
    [cpuDifficulty, humanColor, isCurrentLifecycle, matchMode],
  );

  useEffect(() => {
    const lifecycleId = lifecycleIdRef.current + 1;
    lifecycleIdRef.current = lifecycleId;
    const client = createClient();
    clientRef.current = client;
    operationInFlightRef.current = true;
    dispatch({ type: "initialize" });

    void client
      .init()
      .then((snapshot) => settleAutomaticTurns(client, snapshot, lifecycleId))
      .catch((error: unknown) => {
        if (isCurrentLifecycle(lifecycleId)) {
          dispatch({ type: "failed", error: errorMessage(error) });
        }
      })
      .finally(() => {
        if (isCurrentLifecycle(lifecycleId)) {
          operationInFlightRef.current = false;
        }
      });

    return () => {
      if (isCurrentLifecycle(lifecycleId)) {
        lifecycleIdRef.current += 1;
        clientRef.current = null;
        operationInFlightRef.current = false;
      }
      client.dispose();
    };
  }, [createClient, isCurrentLifecycle, settleAutomaticTurns]);

  const runOperation = useCallback(
    async (
      operation: GameOperation,
      request: (client: GameEngineClient) => Promise<BoardSnapshot>,
    ) => {
      const client = clientRef.current;
      if (client === null || operationInFlightRef.current) {
        return;
      }

      const lifecycleId = lifecycleIdRef.current;
      operationInFlightRef.current = true;
      dispatch({ type: "operationStarted", operation, snapshot: state.snapshot });
      try {
        const snapshot = await request(client);
        if (isCurrentLifecycle(lifecycleId)) {
          await settleAutomaticTurns(client, snapshot, lifecycleId);
        }
      } catch (error) {
        if (isCurrentLifecycle(lifecycleId)) {
          dispatch({ type: "failed", error: errorMessage(error) });
        }
      } finally {
        if (isCurrentLifecycle(lifecycleId)) {
          operationInFlightRef.current = false;
        }
      }
    },
    [isCurrentLifecycle, settleAutomaticTurns, state.snapshot],
  );

  const play = useCallback(
    async (squareIndex: number) => {
      const snapshot = state.snapshot;
      if (
        state.phase !== "ready" ||
        snapshot === null ||
        snapshot.isTerminal ||
        (matchMode === "cpu" && snapshot.sideToMove !== humanColor) ||
        !snapshot.legalMoves.includes(squareIndex)
      ) {
        return;
      }
      await runOperation("move", (client) => client.applyMove(squareIndex));
    },
    [humanColor, matchMode, runOperation, state],
  );

  const restart = useCallback(async () => {
    await runOperation("reset", (client) => client.reset());
  }, [runOperation]);

  return { state, play, restart };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  return "ゲームエンジンで予期しないエラーが発生しました。";
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}
