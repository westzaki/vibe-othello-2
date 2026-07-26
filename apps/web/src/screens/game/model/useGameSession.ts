import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import type { GameConfig } from "../../../domain/game";
import {
  createEngineWorkerClient,
  type GameEngineClient,
  type GameEngineClientFactory,
} from "../../../engine/workerClient";
import type {
  BoardSnapshot,
  CoachAnalysis,
  PositionEvaluation,
} from "../../../workers/protocol";
import { boardMoveFeedbackDurationMs } from "./boardMoveFeedback";
import {
  nextAdvantageStage,
  type AdvantageStage,
  type EvaluationComparison,
} from "./evaluationDisplay";
import {
  gameSessionReducer,
  initialGameSessionState,
  type GameOperation,
} from "./gameSessionReducer";

const PASS_NOTICE_DURATION_MS = 900;
const CPU_MOVE_REVEAL_DELAY_MS = 900;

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
  const [coachState, setCoachState] = useState<CoachState>({ phase: "idle" });
  const [evaluationState, setEvaluationState] = useState<EvaluationState>({
    phase: "idle",
  });
  const [latestEvaluationComparison, setLatestEvaluationComparison] =
    useState<EvaluationComparison | null>(null);
  const [lastHumanMoveEvaluationComparison, setLastHumanMoveEvaluationComparison] =
    useState<EvaluationComparison | null>(null);
  const clientRef = useRef<GameEngineClient | null>(null);
  const latestEvaluationRef = useRef<PositionEvaluation | null>(null);
  const latestEvaluationStageRef = useRef<AdvantageStage | null>(null);
  const displayedEvaluationRef = useRef<PositionEvaluation | null>(null);
  const displayedStageRef = useRef<AdvantageStage | null>(null);
  const lifecycleIdRef = useRef(0);
  const operationInFlightRef = useRef(false);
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
  const waitWhileCurrent = useCallback(
    async (milliseconds: number, lifecycleId: number) => {
      await wait(milliseconds);
      return isCurrentLifecycle(lifecycleId);
    },
    [isCurrentLifecycle],
  );
  const feedbackWaitDurationMs = useCallback(
    (previous: BoardSnapshot | null, current: BoardSnapshot) =>
      reducedMotionRef.current
        ? 0
        : boardMoveFeedbackDurationMs(previous, current),
    [],
  );
  const acceptEvaluation = useCallback(
    (
      evaluation: PositionEvaluation,
      expectedPositionKey: string,
      visible: boolean,
    ) => {
      if (evaluation.positionKey !== expectedPositionKey) {
        return false;
      }

      const previous = latestEvaluationRef.current;
      const previousStage = latestEvaluationStageRef.current;
      const currentStage = nextAdvantageStage(
        evaluation,
        displayedStageRef.current,
      );
      const comparison =
        previous !== null &&
        previousStage !== null &&
        previous.positionKey !== evaluation.positionKey &&
        evaluation.occupiedCount === previous.occupiedCount + 1
          ? { previous, current: evaluation, previousStage, currentStage }
          : null;
      setLatestEvaluationComparison(comparison);
      if (
        matchMode === "cpu" &&
        comparison !== null &&
        comparison.previous.sideToMove === humanColor
      ) {
        setLastHumanMoveEvaluationComparison(comparison);
      }
      latestEvaluationRef.current = evaluation;
      latestEvaluationStageRef.current = currentStage;

      if (visible) {
        displayedEvaluationRef.current = evaluation;
        displayedStageRef.current = currentStage;
        setEvaluationState({ phase: "ready", evaluation, stage: currentStage });
      }
      return true;
    },
    [humanColor, matchMode],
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
          if (!(await waitWhileCurrent(PASS_NOTICE_DURATION_MS, lifecycleId))) {
            return;
          }
          snapshot = await client.applyPass();
          continue;
        }

        const cpuShouldMove = matchMode === "cpu" && snapshot.sideToMove !== humanColor;
        if (cpuShouldMove) {
          dispatch({ type: "operationStarted", operation: "cpu", snapshot });
          if (evaluationEnabled) {
            try {
              const evaluation = await client.evaluatePosition();
              if (!isCurrentLifecycle(lifecycleId)) {
                return;
              }
              acceptEvaluation(evaluation, snapshot.positionKey, false);
            } catch {
              // Background feedback is optional; CPU play and the last visible bar continue.
            }
          }
          const snapshotBeforeCpuMove = snapshot;
          const result = await client.cpuMove(cpuDifficulty);
          if (!(await waitWhileCurrent(CPU_MOVE_REVEAL_DELAY_MS, lifecycleId))) {
            return;
          }
          snapshot = result.snapshot;
          const moveFeedbackDurationMs = feedbackWaitDurationMs(
            snapshotBeforeCpuMove,
            snapshot,
          );
          if (moveFeedbackDurationMs > 0) {
            dispatch({ type: "operationStarted", operation: "cpu", snapshot });
            if (
              !(await waitWhileCurrent(moveFeedbackDurationMs, lifecycleId))
            ) {
              return;
            }
          }
          continue;
        }

        dispatch({ type: "snapshotReady", snapshot });
        return;
      }
    },
    [
      acceptEvaluation,
      cpuDifficulty,
      evaluationEnabled,
      feedbackWaitDurationMs,
      humanColor,
      isCurrentLifecycle,
      matchMode,
      waitWhileCurrent,
    ],
  );

  useEffect(() => {
    const lifecycleId = lifecycleIdRef.current + 1;
    lifecycleIdRef.current = lifecycleId;
    const client = createClient();
    clientRef.current = client;
    operationInFlightRef.current = true;
    dispatch({ type: "initialize" });
    setCoachState({ phase: "idle" });
    setEvaluationState({ phase: "idle" });
    setLatestEvaluationComparison(null);
    setLastHumanMoveEvaluationComparison(null);
    latestEvaluationRef.current = null;
    latestEvaluationStageRef.current = null;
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
        lifecycleIdRef.current += 1;
        clientRef.current = null;
        operationInFlightRef.current = false;
      }
      client.dispose();
    };
  }, [createClient, isCurrentLifecycle, settleAutomaticTurns]);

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
      setLatestEvaluationComparison(null);
      setLastHumanMoveEvaluationComparison(null);
      latestEvaluationRef.current = null;
      latestEvaluationStageRef.current = null;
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
        acceptEvaluation(evaluation, positionKey, true);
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
    acceptEvaluation,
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
      await runOperation("move", (client) => client.applyMove(squareIndex));
    },
    [humanColor, matchMode, runOperation, state],
  );

  const restart = useCallback(async () => {
    setCoachState({ phase: "idle" });
    setLatestEvaluationComparison(null);
    setLastHumanMoveEvaluationComparison(null);
    await runOperation("reset", (client) => client.reset());
  }, [runOperation]);

  const askCoach = useCallback(async () => {
    const client = clientRef.current;
    const snapshot = state.snapshot;
    if (
      client === null ||
      operationInFlightRef.current ||
      matchMode !== "cpu" ||
      !coachEnabled ||
      state.phase !== "ready" ||
      snapshot === null ||
      snapshot.isTerminal ||
      !snapshot.hasLegalMove ||
      snapshot.sideToMove !== humanColor
    ) {
      return;
    }

    const lifecycleId = lifecycleIdRef.current;
    operationInFlightRef.current = true;
    setCoachState({ phase: "analyzing" });
    try {
      const result = await client.analyzeCoach();
      if (isCurrentLifecycle(lifecycleId)) {
        setCoachState(
          result.coachAnalysis.positionKey === snapshot.positionKey
            ? { phase: "ready", analysis: result.coachAnalysis }
            : { phase: "idle" },
        );
      }
    } catch (error) {
      if (isCurrentLifecycle(lifecycleId)) {
        setCoachState({ phase: "failed", error: errorMessage(error) });
      }
    } finally {
      if (isCurrentLifecycle(lifecycleId)) {
        operationInFlightRef.current = false;
      }
    }
  }, [coachEnabled, humanColor, isCurrentLifecycle, matchMode, state]);

  const playWithCoachReset = useCallback(
    async (squareIndex: number) => {
      setCoachState({ phase: "idle" });
      setLatestEvaluationComparison(null);
      setLastHumanMoveEvaluationComparison(null);
      await play(squareIndex);
    },
    [play],
  );

  return {
    state,
    coachState,
    evaluationState,
    latestEvaluationComparison,
    lastHumanMoveEvaluationComparison,
    play: playWithCoachReset,
    restart,
    askCoach,
  };
}

export type CoachState =
  | { phase: "idle" }
  | { phase: "analyzing" }
  | { phase: "ready"; analysis: CoachAnalysis }
  | { phase: "failed"; error: string };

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
