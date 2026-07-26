import type { CpuLevel, DiscColor } from "../../../domain/game";
import type { GameEngineClient } from "../../../engine/workerClient";
import type { BoardSnapshot } from "../../../workers/protocol";
import type { GameOperation } from "./gameSessionReducer";

const CPU_MOVE_REVEAL_DELAY_MS = 900;

export interface GameTurnOrchestrationOptions {
  client: GameEngineClient;
  initialSnapshot: BoardSnapshot;
  matchMode: "twoPlayers" | "cpu";
  humanColor: DiscColor | null;
  cpuDifficulty: CpuLevel;
  isActive: () => boolean;
  waitWhileActive: (milliseconds: number) => Promise<boolean>;
  waitForPassConfirmation: () => Promise<boolean>;
  feedbackDurationMs: (
    previous: BoardSnapshot | null,
    current: BoardSnapshot,
  ) => number;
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
  isActive,
  waitWhileActive,
  waitForPassConfirmation,
  feedbackDurationMs,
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
      if (!(await waitForPassConfirmation()) || !isActive()) {
        return;
      }
      snapshot = await client.applyPass();
      continue;
    }

    const cpuShouldMove = matchMode === "cpu" && snapshot.sideToMove !== humanColor;
    if (cpuShouldMove) {
      operationStarted("cpu", snapshot);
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
