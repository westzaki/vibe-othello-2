import { difficultyProfile, type CpuLevel } from "./difficultyProfiles";

export type DiscColor = "black" | "white";
export type { CpuLevel } from "./difficultyProfiles";

export type GameConfig =
  | {
      mode: "twoPlayers";
    }
  | {
      mode: "cpu";
      humanColor: DiscColor;
      difficulty: CpuLevel;
      coachEnabled: boolean;
    };

export interface GameSetupDraft {
  mode: GameConfig["mode"];
  humanColor: DiscColor;
  difficulty: CpuLevel;
  coachEnabled: boolean;
}

export const DEFAULT_GAME_SETUP_DRAFT: GameSetupDraft = {
  mode: "cpu",
  humanColor: "black",
  difficulty: 1,
  coachEnabled: true,
};

export function gameConfigFromSetupDraft(draft: GameSetupDraft): GameConfig {
  return draft.mode === "twoPlayers"
    ? { mode: draft.mode }
    : {
        mode: draft.mode,
        humanColor: draft.humanColor,
        difficulty: draft.difficulty,
        coachEnabled: draft.coachEnabled,
      };
}

export interface DiscCounts {
  black: number;
  white: number;
}

export interface GameResult extends DiscCounts {
  winner: DiscColor | "draw";
}

export function oppositeColor(color: DiscColor): DiscColor {
  return color === "black" ? "white" : "black";
}

export function isHumanColor(config: GameConfig, color: DiscColor): boolean {
  return config.mode === "twoPlayers" || color === config.humanColor;
}

export function isCpuColor(config: GameConfig, color: DiscColor): boolean {
  return config.mode === "cpu" && color !== config.humanColor;
}

export function colorLabel(color: DiscColor): string {
  return color === "black" ? "黒" : "白";
}

export function difficultyLabel(level: CpuLevel): string {
  const profile = difficultyProfile(level);
  return `Lv${level}・${profile.label}`;
}
