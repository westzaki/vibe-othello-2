#!/usr/bin/env python3
"""Run paired play-level measurements from the shared Web/engine profile set."""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
import random
import statistics
import subprocess
import sys
from pathlib import Path
from typing import Any


ADJACENT_PAIRS = [(level, level + 1) for level in range(1, 10)]
MIN_ADJACENT_OPENING_PAIRS = 32
MIN_ADJACENT_SEEDS = 2
ADJACENT_SCORE_MIN = 0.50
ADJACENT_SCORE_MAX = 0.75
ADJACENT_CI_GUARD_MIN = 0.40
ADJACENT_CI_GUARD_MAX = 0.85
DEFAULT_BOOTSTRAP_ITERATIONS = 10_000


def nonnegative_integer(value: str) -> int:
    parsed = int(value)
    if parsed < 0:
        raise argparse.ArgumentTypeError("value must be non-negative")
    return parsed


def positive_integer(value: str) -> int:
    parsed = int(value)
    if parsed <= 0:
        raise argparse.ArgumentTypeError("value must be positive")
    return parsed


def seed_list(value: str) -> tuple[int, ...]:
    try:
        seeds = tuple(int(part) for part in value.split(","))
    except ValueError as error:
        raise argparse.ArgumentTypeError("seeds must be comma-separated integers") from error
    if not seeds or any(seed < 0 for seed in seeds):
        raise argparse.ArgumentTypeError("seeds must be non-negative")
    if len(set(seeds)) != len(seeds):
        raise argparse.ArgumentTypeError("seeds must be unique")
    return seeds


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=Path)
    parser.add_argument("--profiles", required=True, type=Path)
    parser.add_argument("--artifact-manifest", required=True, type=Path)
    parser.add_argument("--openings", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    seed_group = parser.add_mutually_exclusive_group()
    seed_group.add_argument("--seed", type=nonnegative_integer)
    seed_group.add_argument("--seeds", type=seed_list, default=(20260725, 20260726))
    parser.add_argument("--opening-limit", type=nonnegative_integer, default=0)
    parser.add_argument("--bootstrap-seed", type=nonnegative_integer, default=20260725)
    parser.add_argument(
        "--bootstrap-iterations", type=positive_integer, default=DEFAULT_BOOTSTRAP_ITERATIONS
    )
    parser.add_argument("--jobs", type=positive_integer, default=1)
    parser.add_argument("--all-pairs", action="store_true")
    parser.add_argument("--pairs", help="comma-separated weaker:stronger pairs")
    args = parser.parse_args(argv)
    if args.seed is not None:
        args.seeds = (args.seed,)
    return args


def load_profiles(path: Path) -> tuple[str, dict[int, dict[str, Any]]]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("schema_version") != 1:
        raise ValueError("unsupported difficulty profile schema")
    profile_set_id = payload.get("profile_set_id")
    if not isinstance(profile_set_id, str) or not profile_set_id:
        raise ValueError("difficulty profile_set_id must be a non-empty string")
    profiles = payload.get("play_profiles")
    if not isinstance(profiles, list) or len(profiles) != 10:
        raise ValueError("difficulty profile set must contain 10 play profiles")
    if any(not isinstance(profile, dict) or not isinstance(profile.get("level"), int)
           for profile in profiles):
        raise ValueError("every difficulty profile must have an integer level")
    by_level = {profile["level"]: profile for profile in profiles}
    if sorted(by_level) != list(range(1, 11)):
        raise ValueError("difficulty levels must be exactly 1 through 10")
    for profile in profiles:
        encode_config(profile)
    return profile_set_id, by_level


def encode_config(profile: dict[str, Any]) -> str:
    engine = profile.get("engine")
    if not isinstance(engine, dict):
        raise ValueError("difficulty profile engine config must be an object")
    fields = (
        engine.get("preset"),
        engine.get("max_depth"),
        engine.get("max_nodes"),
        engine.get("max_time_ms"),
        engine.get("exact_endgame_empties"),
        engine.get("best_move_probability_permille"),
        engine.get("candidate_rank_limit"),
        engine.get("candidate_percent_permille"),
        engine.get("corner_preference"),
        engine.get("corner_preference_permille"),
        engine.get("flip_count_preference_permille"),
    )
    if fields[0] not in {"easy", "normal", "hard"}:
        raise ValueError("difficulty profile has an invalid search preset")
    if any(not isinstance(value, int) for value in (*fields[1:8], *fields[9:11])):
        raise ValueError("difficulty profile numeric engine fields must be integers")
    if fields[8] not in {"none", "searched-best", "probabilistic"}:
        raise ValueError("difficulty profile has an invalid corner preference")
    if not 0 <= fields[9] <= 1000:
        raise ValueError("difficulty profile has an invalid corner preference probability")
    if not 0 <= fields[10] <= 1000:
        raise ValueError("difficulty profile has an invalid flip-count preference")
    if fields[1] < 1:
        raise ValueError("difficulty opponent max_depth must be at least 1")
    if fields[2] < 0 or fields[3] < 0:
        raise ValueError("difficulty opponent node/time limits must be non-negative")
    return ",".join(str(field) for field in fields)


def requested_pairs(args: argparse.Namespace) -> list[tuple[int, int]]:
    if args.pairs:
        pairs = []
        for value in args.pairs.split(","):
            try:
                weaker, stronger = (int(part) for part in value.split(":"))
            except ValueError as error:
                raise ValueError(f"invalid pair: {value}") from error
            if not 1 <= weaker < stronger <= 10:
                raise ValueError(f"invalid pair: {value}")
            pairs.append((weaker, stronger))
        if len(set(pairs)) != len(pairs):
            raise ValueError("pairs must be unique")
        return pairs
    if args.all_pairs:
        return [(weaker, stronger) for weaker in range(1, 10)
                for stronger in range(weaker + 1, 11)]
    return ADJACENT_PAIRS


def measures_formal_adjacent_ladder(pairs: list[tuple[int, int]]) -> bool:
    return len(pairs) == len(ADJACENT_PAIRS) and set(pairs) == set(ADJACENT_PAIRS)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def opening_count(path: Path) -> int:
    count = 0
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.split("#", 1)[0].strip()
        count += bool(line)
    return count


def repository_identity() -> tuple[str, bool]:
    repository = Path(__file__).resolve().parents[2]
    revision = subprocess.run(
        ["git", "-C", str(repository), "rev-parse", "HEAD"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    dirty = bool(subprocess.run(
        ["git", "-C", str(repository), "status", "--porcelain"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip())
    if len(revision) != 40:
        raise ValueError("repository revision is not a full commit SHA")
    return revision, dirty


def measurement_identity(
    args: argparse.Namespace,
    profile_set_id: str,
    profiles: dict[int, dict[str, Any]],
) -> dict[str, Any]:
    manifest = json.loads(args.artifact_manifest.read_text(encoding="utf-8"))
    artifact_id = manifest.get("artifact_id")
    weights_file = manifest.get("weights_file")
    if not isinstance(artifact_id, str) or not artifact_id:
        raise ValueError("artifact manifest has no artifact_id")
    if not isinstance(weights_file, str) or not weights_file:
        raise ValueError("artifact manifest has no weights_file")
    weights_path = args.artifact_manifest.parent / weights_file
    revision, dirty = repository_identity()
    return {
        "repository": {"revision": revision, "dirty": dirty},
        "executable": {"sha256": sha256_file(args.exe)},
        "profile": {
            "profile_set_id": profile_set_id,
            "sha256": sha256_file(args.profiles),
            "configs": {str(level): encode_config(profiles[level]) for level in sorted(profiles)},
        },
        "artifact": {
            "artifact_id": artifact_id,
            "manifest_sha256": sha256_file(args.artifact_manifest),
            "weights_sha256": sha256_file(weights_path),
        },
        "openings": {
            "corpus_sha256": sha256_file(args.openings),
            "available_opening_pairs": opening_count(args.openings),
        },
        "pairing": "two-games-per-opening-with-colors-swapped",
        "seeds": list(args.seeds),
        "bootstrap": {
            "method": "deterministic-cluster-bootstrap-opening-pair-across-seeds",
            "seed": args.bootstrap_seed,
            "iterations": args.bootstrap_iterations,
            "confidence_level": 0.95,
        },
        "parallel_jobs": args.jobs,
    }


def validate_formal_adjacent_inputs(seeds: tuple[int, ...], openings_used: int) -> None:
    if len(seeds) < MIN_ADJACENT_SEEDS:
        raise ValueError(
            f"formal adjacent ladder requires at least {MIN_ADJACENT_SEEDS} unique seeds"
        )
    if openings_used < MIN_ADJACENT_OPENING_PAIRS:
        raise ValueError(
            "formal adjacent ladder requires at least "
            f"{MIN_ADJACENT_OPENING_PAIRS} opening pairs per seed"
        )


def percentile(values: list[float], probability: float) -> float:
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, int(probability * (len(ordered) - 1))))
    return ordered[index]


def bootstrap_interval(
    observations: list[float], seed: int, iterations: int
) -> dict[str, Any]:
    if not observations:
        raise ValueError("cannot bootstrap an empty observation set")
    generator = random.Random(seed)
    count = len(observations)
    estimates = [
        statistics.fmean(observations[generator.randrange(count)] for _ in range(count))
        for _ in range(iterations)
    ]
    return {
        "method": "deterministic-cluster-bootstrap-opening-pair-across-seeds",
        "confidence_level": 0.95,
        "point_estimate": statistics.fmean(observations),
        "lower": percentile(estimates, 0.025),
        "upper": percentile(estimates, 0.975),
        "observation_count": count,
        "seed": seed,
        "iterations": iterations,
    }


def write_json(path: Path, payload: dict[str, Any]) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def validate_arena_report(
    report: dict[str, Any],
    identity: dict[str, Any],
    seed: int,
    weaker: int,
    stronger: int,
    stronger_config: str,
    weaker_config: str,
) -> None:
    expected = {
        "schema_version": 2,
        "artifact_id": identity["artifact"]["artifact_id"],
        "seed": seed,
        "weaker_level": weaker,
        "stronger_level": stronger,
        "stronger_config": stronger_config,
        "weaker_config": weaker_config,
    }
    for field, value in expected.items():
        if report.get(field) != value:
            raise ValueError(f"arena report {field} does not match the requested measurement")
    pairs = report.get("opening_pairs")
    if not isinstance(pairs, list) or len(pairs) != report.get("openings"):
        raise ValueError("arena report opening-pair observations are incomplete")
    opening_ids = [pair.get("opening_id") for pair in pairs if isinstance(pair, dict)]
    if len(opening_ids) != len(pairs) or len(set(opening_ids)) != len(pairs):
        raise ValueError("arena report opening-pair identities are missing or duplicated")


def run_arena_report(
    args: argparse.Namespace,
    identity: dict[str, Any],
    profiles: dict[int, dict[str, Any]],
    seed: int,
    weaker: int,
    stronger: int,
) -> dict[str, Any]:
    report_dir = args.output_dir / f"seed-{seed}"
    report_dir.mkdir(parents=True, exist_ok=True)
    report_path = report_dir / f"level-{stronger}-vs-{weaker}.json"
    stronger_config = encode_config(profiles[stronger])
    weaker_config = encode_config(profiles[weaker])
    command = [
        str(args.exe),
        "--artifact-manifest", str(args.artifact_manifest),
        "--openings", str(args.openings),
        "--report-out", str(report_path),
        "--stronger-level", str(stronger),
        "--weaker-level", str(weaker),
        "--stronger-config", stronger_config,
        "--weaker-config", weaker_config,
        "--seed", str(seed),
        "--opening-limit", str(args.opening_limit),
    ]
    subprocess.run(command, check=True)
    arena_payload = report_path.read_bytes()
    report = json.loads(arena_payload)
    validate_arena_report(
        report, identity, seed, weaker, stronger, stronger_config, weaker_config
    )
    report["measurement_identity"] = {
        **identity,
        "seed": seed,
        "levels": {"stronger": stronger, "weaker": weaker},
        "opponent_configs": {
            "stronger": stronger_config,
            "weaker": weaker_config,
        },
    }
    report["arena_payload_sha256"] = hashlib.sha256(arena_payload).hexdigest()
    write_json(report_path, report)
    return {
        "payload": report,
        "relative_path": report_path.relative_to(args.output_dir).as_posix(),
        "sha256": sha256_file(report_path),
    }


def add_side_stats(target: dict[str, int], source: dict[str, Any]) -> None:
    for field in ("moves", "rank_one_moves", "rank_sum", "candidate_sum", "nodes"):
        target[field] += int(source[field])


def serialized_side_stats(totals: dict[str, int]) -> dict[str, Any]:
    moves = totals["moves"]
    return {
        **totals,
        "rank_one_rate": totals["rank_one_moves"] / moves if moves else 0.0,
        "mean_selected_rank": totals["rank_sum"] / moves if moves else 0.0,
        "mean_candidates": totals["candidate_sum"] / moves if moves else 0.0,
    }


def opening_cluster_observations(reports: list[dict[str, Any]]) -> list[float]:
    observations_by_opening: dict[str, list[float]] = {}
    for wrapped in reports:
        for pair in wrapped["payload"]["opening_pairs"]:
            observations_by_opening.setdefault(pair["opening_id"], []).append(
                pair["stronger_score_rate"]
            )
    if any(len(scores) != len(reports) for scores in observations_by_opening.values()):
        raise ValueError("pair reports used different opening identities across seeds")
    return [
        statistics.fmean(observations_by_opening[opening_id])
        for opening_id in sorted(observations_by_opening)
    ]


def aggregate_pair(
    reports: list[dict[str, Any]],
    weaker: int,
    stronger: int,
    bootstrap_seed: int,
    bootstrap_iterations: int,
    formal_adjacent: bool,
) -> dict[str, Any]:
    totals: dict[str, int | float] = {
        "games": 0,
        "stronger_wins": 0,
        "draws": 0,
        "stronger_losses": 0,
        "invalid_games": 0,
        "stronger_score_total": 0.0,
        "stronger_disc_diff_sum": 0,
    }
    stronger_stats = {field: 0 for field in
                      ("moves", "rank_one_moves", "rank_sum", "candidate_sum", "nodes")}
    weaker_stats = dict(stronger_stats)
    seed_reports = []
    openings_per_seed: set[int] = set()
    for wrapped in reports:
        report = wrapped["payload"]
        for field in totals:
            totals[field] += report[field]
        add_side_stats(stronger_stats, report["stronger_move_stats"])
        add_side_stats(weaker_stats, report["weaker_move_stats"])
        openings_per_seed.add(report["openings"])
        seed_reports.append({
            "seed": report["seed"],
            "report": wrapped["relative_path"],
            "report_sha256": wrapped["sha256"],
            "arena_payload_sha256": report["arena_payload_sha256"],
        })
    if len(openings_per_seed) != 1:
        raise ValueError("pair reports used different opening counts")
    observations = opening_cluster_observations(reports)
    interval = bootstrap_interval(
        observations,
        bootstrap_seed ^ (stronger << 8) ^ weaker,
        bootstrap_iterations,
    )
    games = int(totals["games"])
    score_rate = float(totals["stronger_score_total"]) / games if games else 0.0
    point_in_band = ADJACENT_SCORE_MIN <= score_rate <= ADJACENT_SCORE_MAX
    interval_in_guard_band = (
        interval["lower"] >= ADJACENT_CI_GUARD_MIN
        and interval["upper"] <= ADJACENT_CI_GUARD_MAX
    )
    clean = totals["invalid_games"] == 0
    aggregate = {
        "stronger_level": stronger,
        "weaker_level": weaker,
        **totals,
        "openings_per_seed": openings_per_seed.pop(),
        "seed_count": len(reports),
        "stronger_score_rate": score_rate,
        "mean_disc_diff": float(totals["stronger_disc_diff_sum"]) / games if games else 0.0,
        "stronger_move_stats": serialized_side_stats(stronger_stats),
        "weaker_move_stats": serialized_side_stats(weaker_stats),
        "paired_bootstrap_95": interval,
        "point_in_adjacent_band": point_in_band if formal_adjacent else None,
        "interval_in_guard_band": interval_in_guard_band if formal_adjacent else None,
        "clean": clean,
        "accepted": (
            clean and score_rate >= ADJACENT_SCORE_MIN
            and (point_in_band and interval_in_guard_band if formal_adjacent else True)
        ),
        "seed_reports": seed_reports,
    }
    return aggregate


def evidence_bundle_sha256(pairs: list[dict[str, Any]]) -> str:
    lines = [
        f"{report['report']}\0{report['report_sha256']}"
        for pair in pairs for report in pair["seed_reports"]
    ]
    return hashlib.sha256(("\n".join(sorted(lines)) + "\n").encode()).hexdigest()


def write_summary(path: Path, matrix: dict[str, Any]) -> None:
    rows = [
        "# Difficulty Matrix",
        "",
        "| Stronger | Weaker | W-D-L | Score | Paired 95% CI | Disc diff | Accepted |",
        "| ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for report in matrix["pairs"]:
        interval = report["paired_bootstrap_95"]
        rows.append(
            f"| {report['stronger_level']} | {report['weaker_level']} | "
            f"{report['stronger_wins']}-{report['draws']}-{report['stronger_losses']} | "
            f"{report['stronger_score_rate']:.3f} | "
            f"[{interval['lower']:.3f}, {interval['upper']:.3f}] | "
            f"{report['mean_disc_diff']:.2f} | {str(report['accepted']).lower()} |"
        )
    gate = matrix["adjacent_ladder_gate"]
    rows.extend([
        "",
        f"Monotonic: `{str(matrix['monotonic']).lower()}`",
        f"Clean: `{str(matrix['clean']).lower()}`",
        f"Formal adjacent gate: `{str(gate['accepted']).lower()}`"
        if gate is not None else "Formal adjacent gate: `not measured`",
        "",
    ])
    path.write_text("\n".join(rows), encoding="utf-8")


def build_matrix_report(
    profile_set_id: str,
    identity: dict[str, Any],
    aggregates: list[dict[str, Any]],
    formal_adjacent: bool,
) -> dict[str, Any]:
    monotonic = all(
        report["stronger_score_rate"] >= ADJACENT_SCORE_MIN for report in aggregates
    )
    clean = all(report["clean"] for report in aggregates)
    repository_clean = not identity["repository"]["dirty"]
    adjacent_gate = None
    if formal_adjacent:
        adjacent_gate = {
            "accepted": all(report["accepted"] for report in aggregates)
            and repository_clean,
            "minimum_opening_pairs_per_seed": MIN_ADJACENT_OPENING_PAIRS,
            "minimum_seed_count": MIN_ADJACENT_SEEDS,
            "score_band": [ADJACENT_SCORE_MIN, ADJACENT_SCORE_MAX],
            "bootstrap_95_guard_band": [
                ADJACENT_CI_GUARD_MIN,
                ADJACENT_CI_GUARD_MAX,
            ],
            "repository_clean": repository_clean,
        }
    return {
        "schema_version": 2,
        "profile_set_id": profile_set_id,
        "measurement_identity": identity,
        "pair_report_bundle_sha256": evidence_bundle_sha256(aggregates),
        "pair_report_count": sum(len(pair["seed_reports"]) for pair in aggregates),
        "monotonic": monotonic,
        "clean": clean,
        "adjacent_ladder_gate": adjacent_gate,
        "pairs": aggregates,
    }


def run(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    profile_set_id, profiles = load_profiles(args.profiles)
    pairs = requested_pairs(args)
    formal_adjacent = measures_formal_adjacent_ladder(pairs)
    available_openings = opening_count(args.openings)
    openings_used = (available_openings if args.opening_limit == 0
                     else min(available_openings, args.opening_limit))
    if formal_adjacent:
        validate_formal_adjacent_inputs(args.seeds, openings_used)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    identity = measurement_identity(args, profile_set_id, profiles)
    reports_by_pair: dict[tuple[int, int], list[dict[str, Any]]] = {
        pair: [] for pair in pairs
    }
    tasks = [
        (seed, weaker, stronger)
        for seed in args.seeds
        for weaker, stronger in pairs
    ]
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as executor:
        future_tasks = {
            executor.submit(
                run_arena_report, args, identity, profiles, seed, weaker, stronger
            ): (seed, weaker, stronger)
            for seed, weaker, stronger in tasks
        }
        completed: dict[tuple[int, int, int], dict[str, Any]] = {}
        for future in concurrent.futures.as_completed(future_tasks):
            completed[future_tasks[future]] = future.result()
    for seed, weaker, stronger in tasks:
        reports_by_pair[(weaker, stronger)].append(completed[(seed, weaker, stronger)])

    aggregates = [
        aggregate_pair(
            reports_by_pair[(weaker, stronger)],
            weaker,
            stronger,
            args.bootstrap_seed,
            args.bootstrap_iterations,
            formal_adjacent,
        )
        for weaker, stronger in pairs
    ]
    matrix = build_matrix_report(profile_set_id, identity, aggregates, formal_adjacent)
    write_json(args.output_dir / "matrix.json", matrix)
    write_summary(args.output_dir / "summary.md", matrix)
    adjacent_gate = matrix["adjacent_ladder_gate"]
    accepted = (
        adjacent_gate["accepted"]
        if adjacent_gate is not None
        else matrix["monotonic"] and matrix["clean"]
    )
    return 0 if accepted else 1


def main() -> int:
    try:
        return run()
    except (OSError, ValueError, json.JSONDecodeError, subprocess.CalledProcessError) as error:
        print(f"difficulty matrix failed: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
