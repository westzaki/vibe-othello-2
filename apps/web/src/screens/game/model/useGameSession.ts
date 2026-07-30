import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";

import type { GameConfig } from "../../../domain/game";
import {
  createEngineWorkerClient,
  type GameEngineClient,
  type GameEngineClientFactory,
} from "../../../engine/workerClient";
import type {
  BoardSnapshot,
  GameRecordV1,
} from "../../../workers/protocol";
import { boardMoveFeedbackDurationMs } from "./boardMoveFeedback";
import {
  gameSessionReducer,
  initialGameSessionState,
  type GameOperation,
} from "./gameSessionReducer";
import { orchestrateGameTurns } from "./gameTurnOrchestrator";
import { useCoachRequest } from "./useCoachRequest";
import { usePositionEvaluation } from "./usePositionEvaluation";

interface GameSessionOptions {
  createClient?: GameEngineClientFactory;
  reducedMotion?: boolean;
  evaluationEnabled?: boolean;
}

export function useGameSession(
  config: GameConfig,
  {
    createClient = createEngineWorkerClient,
    reducedMotion = false,
    evaluationEnabled = false,
  }: GameSessionOptions = {},
) {
  const [state, dispatch] = useReducer(gameSessionReducer, initialGameSessionState);
  const [canUndo, setCanUndo] = useState(false);
  const [completedRecord, setCompletedRecord] =
    useState<GameRecordV1 | null>(null);
  const clientRef = useRef<GameEngineClient | null>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const lifecycleIdRef = useRef(0);
  const operationInFlightRef = useRef(false);
  const undoableMoveCountRef = useRef(0);
  const recordRequestIdRef = useRef(0);
  const requestedRecordPositionKeyRef = useRef<string | null>(null);
  const pendingPassConfirmationRef = useRef<
    ((confirmed: boolean) => void) | null
  >(null);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const matchMode = config.mode;
  const humanColor = config.mode === "cpu" ? config.humanColor : null;
  const cpuDifficulty = config.mode === "cpu" ? config.difficulty : 5;
  const coachEnabled = config.mode === "cpu" && config.coachEnabled;

  const isCurrentLifecycle = useCallback(
    (lifecycleId: number) => lifecycleId === lifecycleIdRef.current,
    [],
  );
  const { coachState, askCoach, resetCoach } = useCoachRequest({
    enabled: coachEnabled,
    matchMode,
    humanColor,
    state,
    clientRef,
    operationInFlightRef,
    lifecycleIdRef,
    isCurrentLifecycle,
  });
  const waitWhileCurrent = useCallback(
    async (milliseconds: number, lifecycleId: number) => {
      await wait(milliseconds);
      return isCurrentLifecycle(lifecycleId);
    },
    [isCurrentLifecycle],
  );
  const cancelPendingPassConfirmation = useCallback(() => {
    const resolve = pendingPassConfirmationRef.current;
    pendingPassConfirmationRef.current = null;
    resolve?.(false);
  }, []);
  const waitForPassConfirmation = useCallback(
    (lifecycleId: number) =>
      new Promise<boolean>((resolve) => {
        cancelPendingPassConfirmation();
        if (!isCurrentLifecycle(lifecycleId)) {
          resolve(false);
          return;
        }
        pendingPassConfirmationRef.current = resolve;
      }),
    [cancelPendingPassConfirmation, isCurrentLifecycle],
  );
  const feedbackWaitDurationMs = useCallback(
    (previous: BoardSnapshot | null, current: BoardSnapshot) =>
      reducedMotionRef.current
        ? 0
        : boardMoveFeedbackDurationMs(previous, current),
    [],
  );
  const settleAutomaticTurns = useCallback(
    async (
      client: GameEngineClient,
      initialSnapshot: BoardSnapshot,
      lifecycleId: number,
    ) => {
      await orchestrateGameTurns({
        client,
        initialSnapshot,
        matchMode,
        humanColor,
        cpuDifficulty,
        isActive: () => isCurrentLifecycle(lifecycleId),
        waitWhileActive: (milliseconds) =>
          waitWhileCurrent(milliseconds, lifecycleId),
        waitForPassConfirmation: () => waitForPassConfirmation(lifecycleId),
        feedbackDurationMs: feedbackWaitDurationMs,
        operationStarted: (operation, snapshot) => {
          dispatch({ type: "operationStarted", operation, snapshot });
        },
        snapshotReady: (snapshot) => {
          dispatch({ type: "snapshotReady", snapshot });
        },
      });
    },
    [
      cpuDifficulty,
      feedbackWaitDurationMs,
      humanColor,
      isCurrentLifecycle,
      matchMode,
      waitForPassConfirmation,
      waitWhileCurrent,
    ],
  );
  const evaluationLifecycleKey = useMemo(
    () => ({}),
    [createClient, settleAutomaticTurns],
  );

  useEffect(() => {
    const lifecycleId = lifecycleIdRef.current + 1;
    lifecycleIdRef.current = lifecycleId;
    const client = createClient();
    clientRef.current = client;
    operationInFlightRef.current = true;
    cancelPendingPassConfirmation();
    undoableMoveCountRef.current = 0;
    recordRequestIdRef.current += 1;
    requestedRecordPositionKeyRef.current = null;
    setCanUndo(false);
    setCompletedRecord(null);
    dispatch({ type: "initialize" });
    resetCoach();

    void client
      .init(configRef.current)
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
        cancelPendingPassConfirmation();
        lifecycleIdRef.current += 1;
        clientRef.current = null;
        operationInFlightRef.current = false;
      }
      client.dispose();
    };
  }, [
    cancelPendingPassConfirmation,
    createClient,
    isCurrentLifecycle,
    resetCoach,
    settleAutomaticTurns,
  ]);

  useEffect(() => {
    const snapshot = state.snapshot;
    if (
      state.phase !== "ready" ||
      snapshot?.result === null ||
      snapshot === null ||
      requestedRecordPositionKeyRef.current === snapshot.positionKey
    ) {
      return;
    }

    const client = clientRef.current as
      | (GameEngineClient & {
          getGameRecord?: () => Promise<GameRecordV1>;
        })
      | null;
    if (client?.getGameRecord === undefined) {
      return;
    }

    const lifecycleId = lifecycleIdRef.current;
    const requestPositionKey = snapshot.positionKey;
    const requestId = recordRequestIdRef.current + 1;
    recordRequestIdRef.current = requestId;
    requestedRecordPositionKeyRef.current = requestPositionKey;
    void client.getGameRecord().then(
      (record) => {
        if (
          isCurrentLifecycle(lifecycleId) &&
          recordRequestIdRef.current === requestId &&
          requestedRecordPositionKeyRef.current === requestPositionKey &&
          record.finalResult !== null &&
          record.actions.at(-1)?.afterSnapshot.positionKey ===
            requestPositionKey
        ) {
          setCompletedRecord(record);
        }
      },
      () => {
        if (
          isCurrentLifecycle(lifecycleId) &&
          recordRequestIdRef.current === requestId &&
          requestedRecordPositionKeyRef.current === requestPositionKey
        ) {
          requestedRecordPositionKeyRef.current = null;
        }
      },
    );
  }, [isCurrentLifecycle, state.phase, state.snapshot]);

  const { evaluationState, resetEvaluation } = usePositionEvaluation({
    enabled: evaluationEnabled,
    matchMode,
    humanColor,
    state,
    clientRef,
    lifecycleIdRef,
    isCurrentLifecycle,
    lifecycleResetKey: evaluationLifecycleKey,
  });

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
          const moveFeedbackDurationMs =
            operation === "move"
              ? feedbackWaitDurationMs(state.snapshot, snapshot)
              : 0;
          if (moveFeedbackDurationMs > 0) {
            dispatch({ type: "operationStarted", operation, snapshot });
            if (
              !(await waitWhileCurrent(moveFeedbackDurationMs, lifecycleId))
            ) {
              return;
            }
          }
          if (isCurrentLifecycle(lifecycleId)) {
            await settleAutomaticTurns(client, snapshot, lifecycleId);
          }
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
    [
      isCurrentLifecycle,
      feedbackWaitDurationMs,
      settleAutomaticTurns,
      state.snapshot,
      waitWhileCurrent,
    ],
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
      await runOperation("move", async (client) => {
        const nextSnapshot = await client.applyMove(squareIndex);
        undoableMoveCountRef.current += 1;
        setCanUndo(true);
        return nextSnapshot;
      });
    },
    [humanColor, matchMode, runOperation, state],
  );

  const restart = useCallback(async () => {
    resetCoach();
    recordRequestIdRef.current += 1;
    requestedRecordPositionKeyRef.current = null;
    setCompletedRecord(null);
    await runOperation("reset", async (client) => {
      const nextSnapshot = await client.reset();
      undoableMoveCountRef.current = 0;
      setCanUndo(false);
      return nextSnapshot;
    });
  }, [resetCoach, runOperation]);

  const undo = useCallback(async () => {
    if (
      state.phase !== "ready" ||
      !canUndo ||
      operationInFlightRef.current
    ) {
      return;
    }

    resetCoach();
    resetEvaluation();
    recordRequestIdRef.current += 1;
    requestedRecordPositionKeyRef.current = null;
    setCompletedRecord(null);
    await runOperation("undo", async (client) => {
      const nextSnapshot = await client.undo(
        matchMode === "cpu" ? humanColor ?? undefined : undefined,
      );
      undoableMoveCountRef.current = Math.max(
        0,
        undoableMoveCountRef.current - 1,
      );
      setCanUndo(undoableMoveCountRef.current > 0);
      return nextSnapshot;
    });
  }, [
    canUndo,
    humanColor,
    matchMode,
    resetCoach,
    resetEvaluation,
    runOperation,
    state.phase,
  ]);

  const confirmPass = useCallback(() => {
    const resolve = pendingPassConfirmationRef.current;
    if (resolve === null) {
      return;
    }
    pendingPassConfirmationRef.current = null;
    resolve(true);
  }, []);

  const playWithCoachReset = useCallback(
    async (squareIndex: number) => {
      resetCoach();
      await play(squareIndex);
    },
    [play, resetCoach],
  );

  return {
    state,
    coachState,
    evaluationState,
    play: playWithCoachReset,
    restart,
    undo,
    canUndo,
    confirmPass,
    askCoach,
    completedRecord,
  };
}

export type { CoachState } from "./useCoachRequest";
export type { EvaluationState } from "./usePositionEvaluation";

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  return "ゲームエンジンで予期しないエラーが発生しました。";
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}
