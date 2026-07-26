import type { BoardSnapshot } from "../../../workers/protocol";

export type GameOperation = "move" | "cpu" | "pass" | "reset" | "undo";

export type GameSessionState =
  | {
      phase: "initializing";
      snapshot: null;
      error: null;
    }
  | {
      phase: "ready";
      snapshot: BoardSnapshot;
      error: null;
    }
  | {
      phase: "working";
      snapshot: BoardSnapshot | null;
      operation: GameOperation;
      error: null;
    }
  | {
      phase: "failed";
      snapshot: BoardSnapshot | null;
      error: string;
    };

export type GameSessionAction =
  | { type: "initialize" }
  | {
      type: "operationStarted";
      operation: GameOperation;
      snapshot: BoardSnapshot | null;
    }
  | {
      type: "snapshotReady";
      snapshot: BoardSnapshot;
    }
  | { type: "failed"; error: string };

export const initialGameSessionState: GameSessionState = {
  phase: "initializing",
  snapshot: null,
  error: null,
};

export function gameSessionReducer(
  state: GameSessionState,
  action: GameSessionAction,
): GameSessionState {
  switch (action.type) {
    case "initialize":
      return initialGameSessionState;
    case "operationStarted":
      return {
        phase: "working",
        snapshot: action.snapshot,
        operation: action.operation,
        error: null,
      };
    case "snapshotReady":
      return {
        phase: "ready",
        snapshot: action.snapshot,
        error: null,
      };
    case "failed":
      return {
        phase: "failed",
        snapshot: state.snapshot,
        error: action.error,
      };
  }
}
