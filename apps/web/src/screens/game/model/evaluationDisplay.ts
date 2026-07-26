import type { GameConfig } from "../../../domain/game";
import type {
  DiscColor,
  PositionEvaluation,
} from "../../../workers/protocol";

const OPENING_NEUTRAL_THROUGH_OCCUPIED = 8;
const FULL_OPENING_CONFIDENCE_AT_OCCUPIED = 20;
const NEARLY_EVEN_MAX = 3;
const SLIGHT_ADVANTAGE_MAX = 8;
const ADVANTAGE_MAX = 16;

export type AdvantageStage = -3 | -2 | -1 | 0 | 1 | 2 | 3;

export interface EvaluationPresentation {
  summary: string;
  rawDetail: string;
  blackShare: number;
  stage: AdvantageStage;
}

export interface EvaluationChangePresentation {
  indicator: "↗" | "→" | "↘";
  text: string;
}

export function evaluationPresentation(
  evaluation: PositionEvaluation,
  config: GameConfig,
): EvaluationPresentation {
  const displayValue = displayValueForEvaluation(evaluation);
  const stage = advantageStage(displayValue);

  return {
    summary:
      evaluation.kind === "exactDiscDiff"
        ? exactResultSummary(evaluation.value, config)
        : stageSummary(stage, config),
    rawDetail: rawEvaluationDetail(evaluation),
    blackShare:
      evaluation.kind === "exactDiscDiff"
        ? exactBlackShare(evaluation.value)
        : blackShareForStage(stage),
    stage,
  };
}

export function evaluationChangePresentation(
  previous: PositionEvaluation | null,
  current: PositionEvaluation,
  config: GameConfig,
): EvaluationChangePresentation | null {
  if (
    previous === null ||
    current.occupiedCount !== previous.occupiedCount + 1
  ) {
    return null;
  }

  const previousStage = advantageStage(displayValueForEvaluation(previous));
  const currentStage = advantageStage(displayValueForEvaluation(current));
  const actor = previous.sideToMove;
  const actorName = playerName(actor, config);

  if (currentStage === previousStage) {
    return {
      indicator: "→",
      text: `${actorName}の直前の手では、形勢はほぼ変わりませんでした`,
    };
  }

  const actorRelativeChange =
    (currentStage - previousStage) * (actor === "black" ? 1 : -1);
  return {
    indicator: actorRelativeChange > 0 ? "↗" : "↘",
    text: `${actorName}の直前の手で、形勢が「${stageSummary(previousStage, config)}」から「${stageSummary(currentStage, config)}」へ傾きました`,
  };
}

export function displayValueForEvaluation(
  evaluation: PositionEvaluation,
): number {
  if (evaluation.kind !== "heuristic") {
    return evaluation.value;
  }

  if (evaluation.occupiedCount <= OPENING_NEUTRAL_THROUGH_OCCUPIED) {
    return 0;
  }
  if (evaluation.occupiedCount >= FULL_OPENING_CONFIDENCE_AT_OCCUPIED) {
    return evaluation.value;
  }

  const confidence =
    (evaluation.occupiedCount - OPENING_NEUTRAL_THROUGH_OCCUPIED) /
    (FULL_OPENING_CONFIDENCE_AT_OCCUPIED -
      OPENING_NEUTRAL_THROUGH_OCCUPIED);
  return evaluation.value * confidence;
}

export function advantageStage(value: number): AdvantageStage {
  const magnitude = Math.abs(value);
  if (magnitude <= NEARLY_EVEN_MAX) {
    return 0;
  }

  const direction = value > 0 ? 1 : -1;
  if (magnitude <= SLIGHT_ADVANTAGE_MAX) {
    return direction as -1 | 1;
  }
  if (magnitude <= ADVANTAGE_MAX) {
    return (direction * 2) as -2 | 2;
  }
  return (direction * 3) as -3 | 3;
}

function stageSummary(stage: AdvantageStage, config: GameConfig): string {
  if (stage === 0) {
    return "ほぼ互角";
  }

  const color: DiscColor = stage > 0 ? "black" : "white";
  const degree =
    Math.abs(stage) === 1
      ? "少し有利"
      : Math.abs(stage) === 2
        ? "有利"
        : "かなり有利";
  return `${playerName(color, config)}が${degree}`;
}

function playerName(color: DiscColor, config: GameConfig): string {
  if (config.mode === "twoPlayers") {
    return color === "black" ? "黒" : "白";
  }
  return color === config.humanColor ? "あなた" : "CPU";
}

function rawEvaluationDetail(evaluation: PositionEvaluation): string {
  if (evaluation.kind === "heuristic") {
    return `エンジン評価値 ${signedValue(evaluation.value)}（黒視点・未校正）`;
  }

  const valueLabel = discDifferenceLabel(evaluation.value);
  return evaluation.kind === "exactDiscDiff"
    ? `最終石差 ${valueLabel}`
    : `予想石差 ${valueLabel}`;
}

function exactResultSummary(value: number, config: GameConfig): string {
  if (value === 0) {
    return "引き分け";
  }
  const winner: DiscColor = value > 0 ? "black" : "white";
  return `${playerName(winner, config)}の${Math.abs(value)}石差勝ち`;
}

function blackShareForStage(stage: AdvantageStage): number {
  const shares: Record<AdvantageStage, number> = {
    [-3]: 18,
    [-2]: 30,
    [-1]: 40,
    0: 50,
    1: 60,
    2: 70,
    3: 82,
  };
  return shares[stage];
}

function exactBlackShare(value: number): number {
  const boundedValue = Math.max(-64, Math.min(64, value));
  return ((64 + boundedValue) / 128) * 100;
}

function discDifferenceLabel(value: number): string {
  if (value === 0) {
    return "0";
  }
  return `${value > 0 ? "黒" : "白"} +${Math.abs(value)}`;
}

function signedValue(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}
