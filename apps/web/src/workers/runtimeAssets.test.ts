import type {
  WasmCore,
  WasmEvaluationArtifact,
} from "@vibe-othello/wasm-core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadDefaultEvaluationArtifact } from "./runtimeAssets";

describe("loadDefaultEvaluationArtifact", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves and loads the default manifest and weights from BASE_URL", async () => {
    const evalRootUrl = new URL(
      "eval/",
      new URL(import.meta.env.BASE_URL, globalThis.location.origin),
    );
    const pointerUrl = new URL("default-artifact.json", evalRootUrl);
    const manifestUrl = new URL("artifacts/test/manifest.json", evalRootUrl);
    const weightsUrl = new URL("weights.bin", manifestUrl);
    const pointerText = JSON.stringify({
      artifact_manifest: "artifacts/test/manifest.json",
    });
    const manifestText = JSON.stringify({ weights_file: "weights.bin" });
    const weightsBytes = new Uint8Array([1, 3, 5, 7]);
    const responses = new Map<string, Response>([
      [pointerUrl.href, textResponse(pointerText)],
      [manifestUrl.href, textResponse(manifestText)],
      [weightsUrl.href, bytesResponse(weightsBytes)],
    ]);
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = input instanceof URL ? input : new URL(input.toString());
      const response = responses.get(url.href);
      if (response === undefined) {
        throw new Error(`Unexpected URL: ${url.href}`);
      }
      return response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const setSearchSessionReuse = vi.fn();
    const artifact = {
      setSearchSessionReuse,
    } as unknown as WasmEvaluationArtifact;
    const loadEvaluationArtifact = vi.fn(() => artifact);
    const engine = {
      loadEvaluationArtifact,
    } as unknown as WasmCore;

    await expect(loadDefaultEvaluationArtifact(engine)).resolves.toBe(
      artifact,
    );
    expect(
      fetchMock.mock.calls.map(([input]) =>
        input instanceof URL ? input.href : input.toString(),
      ),
    ).toEqual([pointerUrl.href, manifestUrl.href, weightsUrl.href]);
    expect(loadEvaluationArtifact).toHaveBeenCalledWith(
      manifestText,
      weightsBytes,
    );
    expect(setSearchSessionReuse).toHaveBeenCalledWith(true);
  });

  it("reports a non-OK default pointer response with its URL and status", async () => {
    const pointerUrl = new URL(
      "eval/default-artifact.json",
      new URL(import.meta.env.BASE_URL, globalThis.location.origin),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => textResponse("missing", 404, "Not Found")),
    );
    const engine = {
      loadEvaluationArtifact: vi.fn(),
    } as unknown as WasmCore;

    await expect(loadDefaultEvaluationArtifact(engine)).rejects.toThrow(
      `Failed to fetch default evaluation artifact pointer from ${pointerUrl.href}: 404 Not Found`,
    );
    expect(engine.loadEvaluationArtifact).not.toHaveBeenCalled();
  });

  it("rejects invalid default pointer JSON before loading the manifest", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => textResponse("{"));
    vi.stubGlobal("fetch", fetchMock);
    const engine = {
      loadEvaluationArtifact: vi.fn(),
    } as unknown as WasmCore;

    await expect(loadDefaultEvaluationArtifact(engine)).rejects.toThrow(
      "Failed to parse default evaluation artifact pointer as JSON.",
    );
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(engine.loadEvaluationArtifact).not.toHaveBeenCalled();
  });
});

function textResponse(
  text: string,
  status = 200,
  statusText = "OK",
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    text: async () => text,
  } as Response;
}

function bytesResponse(bytes: Uint8Array): Response {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    arrayBuffer: async () => buffer,
  } as Response;
}
