import { useCallback, useState } from "react";

import type { DiscColor } from "../../../domain/game";
import type { GameEngineClient } from "../../../engine/workerClient";
import type { CoachAnalysis } from "../../../workers/protocol";
import type { GameSessionState } from "./gameSessionReducer";

type CurrentRef<T> = { current: T };

interface CoachRequestOptions {
  enabled: boolean;
  matchMode: "twoPlayers" | "cpu";
  humanColor: DiscColor | null;
  state: GameSessionState;
  clientRef: CurrentRef<GameEngineClient | null>;
  operationInFlightRef: CurrentRef<boolean>;
  lifecycleIdRef: CurrentRef<number>;
  isCurrentLifecycle: (lifecycleId: number) => boolean;
}

export function useCoachRequest({
  enabled,
  matchMode,
  humanColor,
  state,
  clientRef,
  operationInFlightRef,
  lifecycleIdRef,
  isCurrentLifecycle,
}: CoachRequestOptions) {
  const [coachState, setCoachState] = useState<CoachState>({ phase: "idle" });

  const resetCoach = useCallback(() => {
    setCoachState({ phase: "idle" });
  }, []);

  const askCoach = useCallback(async () => {
    const client = clientRef.current;
    const snapshot = state.snapshot;
    if (
      client === null ||
      operationInFlightRef.current ||
      matchMode !== "cpu" ||
      !enabled ||
      state.phase !== "ready" ||
      snapshot === null ||
      snapshot.isTerminal ||
      !snapshot.hasLegalMove ||
      snapshot.sideToMove !== humanColor
    ) {
      return;
    }

    const lifecycleId = lifecycleIdRef.current;
    const requestedPositionKey = snapshot.positionKey;
    operationInFlightRef.current = true;
    setCoachState({ phase: "analyzing" });
    try {
      const result = await client.analyzeCoach();
      if (isCurrentLifecycle(lifecycleId)) {
        const fresh =
          result.snapshot.positionKey === requestedPositionKey &&
          result.coachAnalysis.positionKey === requestedPositionKey;
        setCoachState(
          fresh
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
  }, [
    clientRef,
    enabled,
    humanColor,
    isCurrentLifecycle,
    lifecycleIdRef,
    matchMode,
    operationInFlightRef,
    state,
  ]);

  return { coachState, askCoach, resetCoach };
}

export type CoachState =
  | { phase: "idle" }
  | { phase: "analyzing" }
  | { phase: "ready"; analysis: CoachAnalysis }
  | { phase: "failed"; error: string };

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  return "ゲームエンジンで予期しないエラーが発生しました。";
}
