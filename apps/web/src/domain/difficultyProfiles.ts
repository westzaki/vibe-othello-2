import rawProfileSet from "../../../../data/opponent/difficulty-v1.json";

import type {
  WasmAnalysisConfig,
  WasmCornerPreference,
  WasmOpponentConfig,
  WasmSearchPreset,
} from "@vibe-othello/wasm-core";

export type CpuLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface DifficultyProfile {
  level: CpuLevel;
  label: string;
  description: string;
  icon: string;
  engine: WasmOpponentConfig;
}

interface JsonObject {
  [key: string]: unknown;
}

const profileSetRoot = objectValue(rawProfileSet, "difficulty profile set");

export const DIFFICULTY_PROFILE_SET_ID = requiredString(profileSetRoot, "profile_set_id");
export const DIFFICULTY_PROFILES: readonly DifficultyProfile[] = parseProfiles(rawProfileSet);
export const COACH_PROFILE: WasmAnalysisConfig = parseAnalysisConfig(
  objectValue(profileSetRoot.analysis_profiles, "analysis profiles").coach,
  "coach",
);
export const REVIEW_PROFILE_ID = "review-v1-depth4-n100k-t100";
export const REVIEW_PROFILE: WasmAnalysisConfig = {
  limits: {
    maxDepth: 4,
    maxNodes: 100_000,
    maxTimeMs: 100,
  },
  preset: "normal",
  exactEndgameEmpties: 0,
};

export function difficultyProfile(level: CpuLevel): DifficultyProfile {
  const profile = DIFFICULTY_PROFILES.find((candidate) => candidate.level === level);
  if (profile === undefined) {
    throw new Error(`Missing CPU difficulty profile for level ${level}.`);
  }
  return profile;
}

function parseProfiles(value: unknown): readonly DifficultyProfile[] {
  const root = objectValue(value, "difficulty profile set");
  if (requiredInteger(root, "schema_version", 1, 1) !== 1) {
    throw new Error("Unsupported difficulty profile schema version.");
  }
  const profiles = root.play_profiles;
  if (!Array.isArray(profiles) || profiles.length !== 10) {
    throw new Error("Difficulty profile set must contain exactly 10 play profiles.");
  }
  const parsed = profiles.map(parseProfile);
  parsed.forEach((profile, index) => {
    if (profile.level !== index + 1) {
      throw new Error("Difficulty play profiles must be ordered from level 1 through 10.");
    }
  });
  return parsed;
}

function parseProfile(value: unknown): DifficultyProfile {
  const profile = objectValue(value, "difficulty profile");
  const level = requiredInteger(profile, "level", 1, 10) as CpuLevel;
  return {
    level,
    label: requiredString(profile, "label"),
    description: requiredString(profile, "description"),
    icon: requiredString(profile, "icon"),
    engine: parseEngineConfig(profile.engine, `level ${level}`),
  };
}

function parseEngineConfig(value: unknown, description: string): WasmOpponentConfig {
  const config = objectValue(value, `${description} engine config`);
  return {
    ...parseSearchConfig(config, description),
    bestMoveProbabilityPermille: requiredInteger(
      config,
      "best_move_probability_permille",
      0,
      1000,
    ),
    candidateRankLimit: requiredInteger(config, "candidate_rank_limit", 0, 64),
    candidatePercentPermille: requiredInteger(
      config,
      "candidate_percent_permille",
      1,
      1000,
    ),
    cornerPreference: requiredCornerPreference(config, "corner_preference"),
    cornerPreferencePermille: requiredInteger(
      config,
      "corner_preference_permille",
      0,
      1000,
    ),
    flipCountPreferencePermille: requiredInteger(
      config,
      "flip_count_preference_permille",
      0,
      1000,
    ),
  };
}

function parseAnalysisConfig(value: unknown, description: string): WasmAnalysisConfig {
  return parseSearchConfig(objectValue(value, `${description} analysis config`), description);
}

function parseSearchConfig(config: JsonObject, description: string): WasmAnalysisConfig {
  const preset = requiredString(config, "preset");
  if (!isSearchPreset(preset)) {
    throw new Error(`${description} has an invalid search preset.`);
  }
  return {
    limits: {
      maxDepth: requiredInteger(config, "max_depth", 1, 127),
      maxNodes: requiredInteger(config, "max_nodes", 0, 0xffffffff),
      maxTimeMs: requiredInteger(config, "max_time_ms", 0, 60_000),
    },
    preset,
    exactEndgameEmpties: requiredInteger(config, "exact_endgame_empties", 0, 60),
  };
}

function objectValue(value: unknown, description: string): JsonObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${description} must be an object.`);
  }
  return value as JsonObject;
}

function requiredString(object: JsonObject, field: string): string {
  const value = object[field];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${field} must be a non-empty string.`);
  }
  return value;
}

function requiredInteger(object: JsonObject, field: string, minimum: number, maximum: number) {
  const value = object[field];
  if (!Number.isInteger(value) || (value as number) < minimum || (value as number) > maximum) {
    throw new Error(`${field} must be an integer in [${minimum}, ${maximum}].`);
  }
  return value as number;
}

function isSearchPreset(value: string): value is WasmSearchPreset {
  return value === "easy" || value === "normal" || value === "hard";
}

function requiredCornerPreference(
  object: JsonObject,
  field: string,
): WasmCornerPreference {
  const value = requiredString(object, field);
  if (value !== "none" && value !== "searched-best" && value !== "probabilistic") {
    throw new Error(`${field} has an invalid corner preference.`);
  }
  return value;
}
