import type { EngineRequest, EngineResponse } from "./protocol";
import {
  EngineRuntime,
  type EngineDispatchResult,
} from "./engineWorkerRuntime";
import type { ReviewStatus } from "./protocol";
import { ReviewRuntime } from "./review/reviewRuntime";

type WorkerGlobal = {
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<EngineRequest>) => void,
  ) => void;
  postMessage: (message: EngineResponse) => void;
};

const workerGlobal = self as unknown as WorkerGlobal;
const runtime = new EngineRuntime();
const reviewRuntime = new ReviewRuntime();

type WorkerDispatchResult = EngineDispatchResult | { reviewStatus: ReviewStatus };

workerGlobal.addEventListener("message", (event) => {
  void handleRequest(event.data);
});

async function handleRequest(request: EngineRequest): Promise<void> {
  try {
    const result = await dispatchRequest(request);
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

async function dispatchRequest(request: EngineRequest): Promise<WorkerDispatchResult> {
  switch (request.command) {
    case "startReview":
      return { reviewStatus: await reviewRuntime.startReview(request.record) };
    case "getReviewStatus":
      return {
        reviewStatus: reviewRuntime.getReviewStatus(
          request.reviewId,
          request.recordId,
        ),
      };
    case "cancelReview":
      return {
        reviewStatus: reviewRuntime.cancelReview(
          request.reviewId,
          request.recordId,
        ),
      };
    default:
      return runtime.dispatch(request);
  }
}

function successResponse(
  request: EngineRequest,
  result: WorkerDispatchResult,
): EngineResponse {
  if ("reviewStatus" in result) {
    return {
      id: request.id,
      command: request.command,
      ok: true,
      reviewStatus: result.reviewStatus,
    };
  }
  if ("gameRecord" in result) {
    return {
      id: request.id,
      command: request.command,
      ok: true,
      gameRecord: result.gameRecord,
    };
  }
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
