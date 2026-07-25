#!/usr/bin/env python3
"""Run paired play-level measurements from the shared Web/engine profile set."""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=Path)
    parser.add_argument("--profiles", required=True, type=Path)
    parser.add_argument("--artifact-manifest", required=True, type=Path)
    parser.add_argument("--openings", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--seed", type=int, default=20260725)
    parser.add_argument("--opening-limit", type=int, default=0)
    parser.add_argument("--all-pairs", action="store_true")
    parser.add_argument("--pairs", help="comma-separated weaker:stronger pairs")
    return parser.parse_args()


def load_profiles(path: Path) -> tuple[str, dict[int, dict]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("schema_version") != 1:
        raise ValueError("unsupported difficulty profile schema")
    profiles = payload.get("play_profiles")
    if not isinstance(profiles, list) or len(profiles) != 10:
        raise ValueError("difficulty profile set must contain 10 play profiles")
    by_level = {profile["level"]: profile for profile in profiles}
    if sorted(by_level) != list(range(1, 11)):
        raise ValueError("difficulty levels must be exactly 1 through 10")
    return payload["profile_set_id"], by_level


def encode_config(profile: dict) -> str:
    engine = profile["engine"]
    fields = (
        engine["preset"],
        engine["max_depth"],
        engine["max_nodes"],
        engine["max_time_ms"],
        engine["exact_endgame_empties"],
        engine["best_move_probability_permille"],
        engine["candidate_rank_limit"],
        engine["candidate_percent_permille"],
    )
    return ",".join(str(field) for field in fields)


def requested_pairs(args: argparse.Namespace) -> list[tuple[int, int]]:
    if args.pairs:
        pairs = []
        for value in args.pairs.split(","):
            weaker, stronger = (int(part) for part in value.split(":"))
            if not 1 <= weaker < stronger <= 10:
                raise ValueError(f"invalid pair: {value}")
            pairs.append((weaker, stronger))
        return pairs
    if args.all_pairs:
        return [(weaker, stronger) for weaker in range(1, 10) for stronger in range(weaker + 1, 11)]
    return [(level, level + 1) for level in range(1, 10)]


def run() -> int:
    args = parse_args()
    profile_set_id, profiles = load_profiles(args.profiles)
    pairs = requested_pairs(args)
    measures_adjacent_ladder = pairs == [
        (level, level + 1) for level in range(1, 10)
    ]
    args.output_dir.mkdir(parents=True, exist_ok=True)
    reports = []
    for weaker, stronger in pairs:
        report_path = args.output_dir / f"level-{stronger}-vs-{weaker}.json"
        command = [
            str(args.exe),
            "--artifact-manifest", str(args.artifact_manifest),
            "--openings", str(args.openings),
            "--report-out", str(report_path),
            "--stronger-level", str(stronger),
            "--weaker-level", str(weaker),
            "--stronger-config", encode_config(profiles[stronger]),
            "--weaker-config", encode_config(profiles[weaker]),
            "--seed", str(args.seed),
            "--opening-limit", str(args.opening_limit),
        ]
        subprocess.run(command, check=True)
        reports.append(json.loads(report_path.read_text(encoding="utf-8")))

    monotonic = all(report["stronger_score_rate"] >= 0.5 for report in reports)
    target_band = all(0.50 <= report["stronger_score_rate"] <= 0.75 for report in reports)
    clean = all(report["invalid_games"] == 0 for report in reports)
    matrix = {
        "schema_version": 1,
        "profile_set_id": profile_set_id,
        "seed": args.seed,
        "monotonic": monotonic,
        "adjacent_target_band": target_band if measures_adjacent_ladder else None,
        "clean": clean,
        "pairs": reports,
    }
    (args.output_dir / "matrix.json").write_text(
        json.dumps(matrix, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    rows = [
        "# Difficulty Matrix",
        "",
        "| Stronger | Weaker | W-D-L | Score | Disc diff | Rank-1 stronger | Rank-1 weaker |",
        "| ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for report in reports:
        rows.append(
            f"| {report['stronger_level']} | {report['weaker_level']} | "
            f"{report['stronger_wins']}-{report['draws']}-{report['stronger_losses']} | "
            f"{report['stronger_score_rate']:.3f} | {report['mean_disc_diff']:.2f} | "
            f"{report['stronger_move_stats']['rank_one_rate']:.3f} | "
            f"{report['weaker_move_stats']['rank_one_rate']:.3f} |"
        )
    rows.extend(
        [
            "",
            f"Monotonic: `{str(monotonic).lower()}`",
            f"Adjacent 0.50-0.75 band: `{str(target_band).lower()}`"
            if measures_adjacent_ladder
            else "Adjacent 0.50-0.75 band: `not measured`",
            f"Clean: `{str(clean).lower()}`",
            "",
        ]
    )
    (args.output_dir / "summary.md").write_text("\n".join(rows), encoding="utf-8")
    accepted = monotonic and clean and (target_band if measures_adjacent_ladder else True)
    return 0 if accepted else 1


if __name__ == "__main__":
    raise SystemExit(run())
