import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import type { GameConfig } from "../../../domain/game";
import {
  createEngineWorkerClient,
  type GameEngineClient,
  type GameEngineClientFactory,
} from "../../../engine/workerClient";
import type {
  BoardSnapshot,
  PositionEvaluation,
} from "../../../workers/protocol";
import { boardMoveFeedbackDurationMs } from "./boardMoveFeedback";
import {
  nextAdvantageStage,
  type AdvantageStage,
} from "./evaluationDisplay";
import {
  gameSessionReducer,
  initialGameSessionState,
  type GameOperation,
} from "./gameSessionReducer";
import { orchestrateGameTurns } from "./gameTurnOrchestrator";
import { useCoachRequest } from "./useCoachRequest";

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
  const [evaluationState, setEvaluationState] = useState<EvaluationState>({
    phase: "idle",
  });
  const [canUndo, setCanUndo] = useState(false);
  const clientRef = useRef<GameEngineClient | null>(null);
  const displayedEvaluationRef = useRef<PositionEvaluation | null>(null);
  const displayedStageRef = useRef<AdvantageStage | null>(null);
  const lifecycleIdRef = useRef(0);
  const operationInFlightRef = useRef(false);
  const undoableMoveCountRef = useRef(0);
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
  const acceptVisibleEvaluation = useCallback(
    (evaluation: PositionEvaluation, expectedPositionKey: string) => {
      if (evaluation.positionKey !== expectedPositionKey) {
        return false;
      }

      const currentStage = nextAdvantageStage(
        evaluation,
        displayedStageRef.current,
      );
      displayedEvaluationRef.current = evaluation;
      displayedStageRef.current = currentStage;
      setEvaluationState({ phase: "ready", evaluation, stage: currentStage });
      return true;
    },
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

  useEffect(() => {
    const lifecycleId = lifecycleIdRef.current + 1;
    lifecycleIdRef.current = lifecycleId;
    const client = createClient();
    clientRef.current = client;
    operationInFlightRef.current = true;
    cancelPendingPassConfirmation();
    undoableMoveCountRef.current = 0;
    setCanUndo(false);
    dispatch({ type: "initialize" });
    resetCoach();
    setEvaluationState({ phase: "idle" });
    displayedEvaluationRef.current = null;
    displayedStageRef.current = null;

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

  const snapshot = state.snapshot;
  const positionKey = snapshot?.positionKey ?? null;
  const evaluationVisibleForPosition =
    state.phase === "ready" &&
    snapshot !== null &&
    (matchMode === "twoPlayers" ||
      snapshot.isTerminal ||
      (snapshot.hasLegalMove && snapshot.sideToMove === humanColor));
  useEffect(() => {
    const client = clientRef.current;
    if (!evaluationEnabled || client === null || positionKey === null) {
      setEvaluationState({ phase: "idle" });
      displayedEvaluationRef.current = null;
      displayedStageRef.current = null;
      return;
    }
    if (!evaluationVisibleForPosition) {
      return;
    }

    const lifecycleId = lifecycleIdRef.current;
    let active = true;
    if (displayedEvaluationRef.current === null) {
      setEvaluationState({ phase: "loading", positionKey });
    }

    void client
      .evaluatePosition()
      .then((evaluation) => {
        if (!active || !isCurrentLifecycle(lifecycleId)) {
          return;
        }
        acceptVisibleEvaluation(evaluation, positionKey);
      })
      .catch(() => {
        if (
          active &&
          isCurrentLifecycle(lifecycleId) &&
          displayedEvaluationRef.current === null
        ) {
          setEvaluationState({ phase: "failed", positionKey });
        }
      });

    return () => {
      active = false;
    };
  }, [
    evaluationEnabled,
    evaluationVisibleForPosition,
    acceptVisibleEvaluation,
    isCurrentLifecycle,
    positionKey,
  ]);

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
    setEvaluationState({ phase: "idle" });
    displayedEvaluationRef.current = null;
    displayedStageRef.current = null;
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
  }, [canUndo, humanColor, matchMode, resetCoach, runOperation, state.phase]);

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
  };
}

export type { CoachState } from "./useCoachRequest";

export type EvaluationState =
  | { phase: "idle" }
  | { phase: "loading"; positionKey: string }
  | {
      phase: "ready";
      evaluation: PositionEvaluation;
      stage: AdvantageStage;
    }
  | { phase: "failed"; positionKey: string };

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  return "ゲームエンジンで予期しないエラーが発生しました。";
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}
