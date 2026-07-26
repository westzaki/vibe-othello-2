import type { EngineRequest, EngineResponse } from "./protocol";
import {
  EngineWorkerRuntime,
  type EngineWorkerDispatchResult,
} from "./engineWorkerRuntime";

type WorkerGlobal = {
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<EngineRequest>) => void,
  ) => void;
  postMessage: (message: EngineResponse) => void;
};

const workerGlobal = self as unknown as WorkerGlobal;
const runtime = new EngineWorkerRuntime();
let requestQueue: Promise<void> = Promise.resolve();

workerGlobal.addEventListener("message", (event) => {
  if (event.data.command === "evaluatePosition") {
    void handleRequest(event.data);
    return;
  }
  requestQueue = requestQueue.then(() => handleRequest(event.data)).catch(() => undefined);
});

async function handleRequest(request: EngineRequest): Promise<void> {
  try {
    const result = await runtime.dispatch(request);
    workerGlobal.postMessage(successResponse(request, result));
  } catch (error) {
    workerGlobal.postMessage({
      id: request.id,
      command: request.command,
      ok: false,
      error: {
        message: toAppErrorMessage(error),
      },
    });
  }
}

function successResponse(
  request: EngineRequest,
  result: EngineWorkerDispatchResult,
): EngineResponse {
  if ("evaluation" in result) {
    return {
      id: request.id,
      command: request.command,
      ok: true,
      evaluation: result.evaluation,
    };
  }

  const snapshot = "snapshot" in result ? result.snapshot : result;
  return {
    id: request.id,
    command: request.command,
    ok: true,
    snapshot,
    ...("cpuMove" in result ? { cpuMove: result.cpuMove } : {}),
    ...("coachAnalysis" in result ? { coachAnalysis: result.coachAnalysis } : {}),
  };
}

function toAppErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  return "Engine worker failed with an unknown error.";
}
