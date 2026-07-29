import { WasmCore } from "@vibe-othello/wasm-core";
import type {
  EmscriptenModule,
  EmscriptenModuleFactory,
  WasmEvaluationArtifact,
} from "@vibe-othello/wasm-core";

type GeneratedModuleImport =
  | EmscriptenModuleFactory
  | {
      default?: EmscriptenModuleFactory;
    };

type JsonObject = Record<string, unknown>;

export async function loadCoreFromAssets(): Promise<WasmCore> {
  const baseUrl = import.meta.env.BASE_URL;
  const moduleUrl = `${baseUrl}wasm/vibe_othello_wasm_module.mjs`;

  let imported: GeneratedModuleImport;
  try {
    imported = (await import(
      /* @vite-ignore */ moduleUrl
    )) as GeneratedModuleImport;
  } catch (error) {
    throw new Error(
      [
        `WASM runtime module was not found at ${moduleUrl}.`,
        "Build vibe_othello_wasm_module and copy the generated .mjs and .wasm files into apps/web/public/wasm/.",
        error instanceof Error ? `Original error: ${error.message}` : undefined,
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  const createModule =
    typeof imported === "function" ? imported : imported.default;
  if (typeof createModule !== "function") {
    throw new Error(
      `WASM runtime module at ${moduleUrl} does not export an Emscripten factory.`,
    );
  }

  return WasmCore.create(async (): Promise<EmscriptenModule> => {
    try {
      return await createModule({
        locateFile: (path) => `${baseUrl}wasm/${path}`,
      });
    } catch (error) {
      throw new Error(
        [
          "WASM runtime module loaded, but engine initialization failed.",
          `Expected companion file at ${baseUrl}wasm/vibe_othello_wasm_module.wasm.`,
          error instanceof Error ? `Original error: ${error.message}` : undefined,
        ]
          .filter(Boolean)
          .join(" "),
      );
    }
  });
}

export async function loadDefaultEvaluationArtifact(
  engine: WasmCore,
): Promise<WasmEvaluationArtifact> {
  const evalRootUrl = new URL(
    "eval/",
    new URL(import.meta.env.BASE_URL, globalThis.location.origin),
  );
  const defaultPointerUrl = new URL("default-artifact.json", evalRootUrl);
  const pointerText = await fetchText(
    defaultPointerUrl,
    "default evaluation artifact pointer",
  );
  const pointer = parseJsonObject(
    pointerText,
    "default evaluation artifact pointer",
  );
  const manifestPath = requiredStringField(
    pointer,
    "artifact_manifest",
    "default evaluation artifact pointer",
  );

  const manifestUrl = new URL(manifestPath, evalRootUrl);
  const manifestText = await fetchText(
    manifestUrl,
    "evaluation artifact manifest",
  );
  const manifest = parseJsonObject(
    manifestText,
    "evaluation artifact manifest",
  );
  const weightsPath = requiredStringField(
    manifest,
    "weights_file",
    "evaluation artifact manifest",
  );

  const weightsUrl = new URL(weightsPath, manifestUrl);
  const weightsBytes = await fetchBytes(
    weightsUrl,
    "evaluation artifact weights",
  );
  const artifact = engine.loadEvaluationArtifact(manifestText, weightsBytes);
  artifact.setSearchSessionReuse(true);
  return artifact;
}

async function fetchText(url: URL, description: string): Promise<string> {
  const response = await fetchReadable(url, description);
  return response.text();
}

async function fetchBytes(
  url: URL,
  description: string,
): Promise<Uint8Array> {
  const response = await fetchReadable(url, description);
  return new Uint8Array(await response.arrayBuffer());
}

async function fetchReadable(
  url: URL,
  description: string,
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error(
      [
        `Failed to fetch ${description} from ${url.href}.`,
        error instanceof Error ? `Original error: ${error.message}` : undefined,
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  if (!response.ok) {
    throw new Error(
      `Failed to fetch ${description} from ${url.href}: ${response.status} ${response.statusText}`,
    );
  }
  return response;
}

function parseJsonObject(text: string, description: string): JsonObject {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      [
        `Failed to parse ${description} as JSON.`,
        error instanceof Error ? `Original error: ${error.message}` : undefined,
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${description} must be a JSON object.`);
  }
  return parsed as JsonObject;
}

function requiredStringField(
  object: JsonObject,
  fieldName: string,
  description: string,
): string {
  const value = object[fieldName];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(
      `${description} is missing string field "${fieldName}".`,
    );
  }
  return value;
}
