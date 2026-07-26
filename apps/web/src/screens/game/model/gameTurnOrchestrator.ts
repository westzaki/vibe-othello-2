import type { CpuLevel, DiscColor } from "../../../domain/game";
import type { GameEngineClient } from "../../../engine/workerClient";
import type {
  BoardSnapshot,
  PositionEvaluation,
} from "../../../workers/protocol";
import type { GameOperation } from "./gameSessionReducer";

const PASS_NOTICE_DURATION_MS = 900;
const CPU_MOVE_REVEAL_DELAY_MS = 900;

export interface GameTurnOrchestrationOptions {
  client: GameEngineClient;
  initialSnapshot: BoardSnapshot;
  matchMode: "twoPlayers" | "cpu";
  humanColor: DiscColor | null;
  cpuDifficulty: CpuLevel;
  evaluationEnabled: boolean;
  isActive: () => boolean;
  waitWhileActive: (milliseconds: number) => Promise<boolean>;
  feedbackDurationMs: (
    previous: BoardSnapshot | null,
    current: BoardSnapshot,
  ) => number;
  acceptEvaluation: (
    evaluation: PositionEvaluation,
    expectedPositionKey: string,
  ) => void;
  operationStarted: (
    operation: GameOperation,
    snapshot: BoardSnapshot,
  ) => void;
  snapshotReady: (snapshot: BoardSnapshot) => void;
}

export async function orchestrateGameTurns({
  client,
  initialSnapshot,
  matchMode,
  humanColor,
  cpuDifficulty,
  evaluationEnabled,
  isActive,
  waitWhileActive,
  feedbackDurationMs,
  acceptEvaluation,
  operationStarted,
  snapshotReady,
}: GameTurnOrchestrationOptions): Promise<void> {
  let snapshot = initialSnapshot;

  while (isActive()) {
    if (snapshot.isTerminal) {
      snapshotReady(snapshot);
      return;
    }

    if (!snapshot.hasLegalMove) {
      operationStarted("pass", snapshot);
      if (!(await waitWhileActive(PASS_NOTICE_DURATION_MS))) {
        return;
      }
      snapshot = await client.applyPass();
      continue;
    }

    const cpuShouldMove = matchMode === "cpu" && snapshot.sideToMove !== humanColor;
    if (cpuShouldMove) {
      operationStarted("cpu", snapshot);
      if (evaluationEnabled) {
        try {
          const evaluation = await client.evaluatePosition();
          if (!isActive()) {
            return;
          }
          acceptEvaluation(evaluation, snapshot.positionKey);
        } catch {
          // Background feedback is optional; CPU play and the last visible bar continue.
        }
      }

      const snapshotBeforeCpuMove = snapshot;
      const result = await client.cpuMove(cpuDifficulty);
      if (!(await waitWhileActive(CPU_MOVE_REVEAL_DELAY_MS))) {
        return;
      }

      snapshot = result.snapshot;
      const moveFeedbackDurationMs = feedbackDurationMs(
        snapshotBeforeCpuMove,
        snapshot,
      );
      if (moveFeedbackDurationMs > 0) {
        operationStarted("cpu", snapshot);
        if (!(await waitWhileActive(moveFeedbackDurationMs))) {
          return;
        }
      }
      continue;
    }

    snapshotReady(snapshot);
    return;
  }
}
