import { useCallback, useEffect, useRef, useState } from "react";

import type { DiscColor } from "../../../domain/game";
import type { GameEngineClient } from "../../../engine/workerClient";
import type { PositionEvaluation } from "../../../workers/protocol";
import {
  nextAdvantageStage,
  type AdvantageStage,
} from "./evaluationDisplay";
import type { GameSessionState } from "./gameSessionReducer";

type CurrentRef<T> = { current: T };

interface PositionEvaluationOptions {
  enabled: boolean;
  matchMode: "twoPlayers" | "cpu";
  humanColor: DiscColor | null;
  state: GameSessionState;
  clientRef: CurrentRef<GameEngineClient | null>;
  lifecycleIdRef: CurrentRef<number>;
  isCurrentLifecycle: (lifecycleId: number) => boolean;
  lifecycleResetKey: object;
}

export function usePositionEvaluation({
  enabled,
  matchMode,
  humanColor,
  state,
  clientRef,
  lifecycleIdRef,
  isCurrentLifecycle,
  lifecycleResetKey,
}: PositionEvaluationOptions) {
  const [evaluationState, setEvaluationState] = useState<EvaluationState>({
    phase: "idle",
  });
  const displayedEvaluationRef = useRef<PositionEvaluation | null>(null);
  const displayedStageRef = useRef<AdvantageStage | null>(null);

  const resetEvaluation = useCallback(() => {
    setEvaluationState({ phase: "idle" });
    displayedEvaluationRef.current = null;
    displayedStageRef.current = null;
  }, []);
  useEffect(() => {
    resetEvaluation();
  }, [lifecycleResetKey, resetEvaluation]);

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

  const snapshot = state.snapshot;
  const positionKey = snapshot?.positionKey ?? null;
  const visibleForPosition =
    state.phase === "ready" &&
    snapshot !== null &&
    (matchMode === "twoPlayers" ||
      snapshot.isTerminal ||
      (snapshot.hasLegalMove && snapshot.sideToMove === humanColor));
  useEffect(() => {
    const client = clientRef.current;
    if (!enabled || client === null || positionKey === null) {
      resetEvaluation();
      return;
    }
    if (!visibleForPosition) {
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
    acceptVisibleEvaluation,
    clientRef,
    enabled,
    isCurrentLifecycle,
    lifecycleIdRef,
    positionKey,
    resetEvaluation,
    visibleForPosition,
  ]);

  return { evaluationState, resetEvaluation };
}

export type EvaluationState =
  | { phase: "idle" }
  | { phase: "loading"; positionKey: string }
  | {
      phase: "ready";
      evaluation: PositionEvaluation;
      stage: AdvantageStage;
    }
  | { phase: "failed"; positionKey: string };
