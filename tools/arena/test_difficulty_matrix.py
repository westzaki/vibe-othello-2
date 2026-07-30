#!/usr/bin/env python3
"""Unit coverage for the opponent difficulty measurement gate."""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path


MODULE_PATH = Path(__file__).with_name("run_difficulty_matrix.py")
SPEC = importlib.util.spec_from_file_location("run_difficulty_matrix", MODULE_PATH)
assert SPEC is not None and SPEC.loader is not None
runner = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(runner)


def profile(level: int, depth: int = 5) -> dict:
    return {
        "level": level,
        "engine": {
            "preset": "normal",
            "max_depth": depth,
            "max_nodes": 0,
            "max_time_ms": 150,
            "exact_endgame_empties": 0,
            "best_move_probability_permille": level * 100,
            "candidate_rank_limit": 0,
            "candidate_percent_permille": 1000,
            "corner_preference": "none",
            "corner_preference_permille": 0,
            "flip_count_preference_permille": 0,
        },
    }


def aggregate_result(
    *, score_rate: float = 0.6, clean: bool = True, accepted: bool = True
) -> dict:
    return {
        "stronger_score_rate": score_rate,
        "clean": clean,
        "accepted": accepted,
        "seed_reports": [
            {
                "report": "seed-7/level-2-vs-1.json",
                "report_sha256": "report-sha",
            }
        ],
    }


class DifficultyMatrixTest(unittest.TestCase):
    def test_formal_gate_rejects_one_seed_and_one_opening(self) -> None:
        with self.assertRaisesRegex(ValueError, "at least 2 unique seeds"):
            runner.validate_formal_adjacent_inputs((7,), 32)
        with self.assertRaisesRegex(ValueError, "at least 32 opening pairs"):
            runner.validate_formal_adjacent_inputs((7, 8), 1)
        runner.validate_formal_adjacent_inputs((7, 8), 32)

    def test_seed_list_rejects_duplicates(self) -> None:
        with self.assertRaises(argparse.ArgumentTypeError):
            runner.seed_list("7,7")
        self.assertEqual(runner.seed_list("7,8"), (7, 8))

    def test_reordered_complete_adjacent_pairs_still_use_formal_gate(self) -> None:
        self.assertTrue(
            runner.measures_formal_adjacent_ladder(list(reversed(runner.ADJACENT_PAIRS)))
        )
        self.assertFalse(runner.measures_formal_adjacent_ladder([(1, 2)]))

    def test_opponent_profile_requires_positive_depth(self) -> None:
        with self.assertRaisesRegex(ValueError, "max_depth must be at least 1"):
            runner.encode_config(profile(1, depth=0))

    def test_paired_bootstrap_is_deterministic(self) -> None:
        observations = [0.0, 0.25, 0.5, 0.75, 1.0] * 8
        first = runner.bootstrap_interval(observations, 17, 1_000)
        second = runner.bootstrap_interval(observations, 17, 1_000)
        self.assertEqual(first, second)
        self.assertEqual(first["observation_count"], 40)
        self.assertLess(first["lower"], first["point_estimate"])
        self.assertGreater(first["upper"], first["point_estimate"])

    def test_repeated_seeds_are_clustered_by_opening_identity(self) -> None:
        reports = [
            {
                "payload": {
                    "opening_pairs": [
                        {"opening_id": "a", "stronger_score_rate": 0.0},
                        {"opening_id": "b", "stronger_score_rate": 0.5},
                    ]
                }
            },
            {
                "payload": {
                    "opening_pairs": [
                        {"opening_id": "a", "stronger_score_rate": 0.5},
                        {"opening_id": "b", "stronger_score_rate": 1.0},
                    ]
                }
            },
        ]
        self.assertEqual(runner.opening_cluster_observations(reports), [0.25, 0.75])

    def test_measurement_identity_hashes_every_input(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            executable = root / "arena"
            profiles_path = root / "difficulty.json"
            manifest_path = root / "manifest.json"
            weights_path = root / "weights.bin"
            openings_path = root / "openings.txt"
            executable.write_bytes(b"executable")
            profiles_path.write_text("profiles\n", encoding="utf-8")
            weights_path.write_bytes(b"weights")
            manifest_path.write_text(
                json.dumps({"artifact_id": "fixture", "weights_file": "weights.bin"}),
                encoding="utf-8",
            )
            openings_path.write_text("one: d3\ntwo: c4\n", encoding="utf-8")
            args = argparse.Namespace(
                exe=executable,
                profiles=profiles_path,
                artifact_manifest=manifest_path,
                openings=openings_path,
                seeds=(7, 8),
                bootstrap_seed=9,
                bootstrap_iterations=1_000,
                jobs=2,
            )
            profiles = {level: profile(level) for level in range(1, 11)}
            identity = runner.measurement_identity(args, "fixture-profiles", profiles)

            self.assertEqual(
                identity["profile"]["sha256"], hashlib.sha256(b"profiles\n").hexdigest()
            )
            self.assertEqual(
                identity["artifact"]["weights_sha256"], hashlib.sha256(b"weights").hexdigest()
            )
            self.assertEqual(
                identity["openings"]["corpus_sha256"],
                hashlib.sha256(b"one: d3\ntwo: c4\n").hexdigest(),
            )
            self.assertEqual(
                identity["executable"]["sha256"], hashlib.sha256(b"executable").hexdigest()
            )
            self.assertEqual(identity["seeds"], [7, 8])
            self.assertEqual(identity["parallel_jobs"], 2)
            self.assertEqual(
                identity["bootstrap"]["method"],
                "deterministic-cluster-bootstrap-opening-pair-across-seeds",
            )
            self.assertEqual(len(identity["profile"]["configs"]), 10)

    def test_matrix_report_preserves_schema_checksum_and_formal_gate(self) -> None:
        identity = {"repository": {"dirty": False}}
        aggregate = aggregate_result()
        report = runner.build_matrix_report(
            "fixture-profiles", identity, [aggregate], formal_adjacent=True
        )

        self.assertEqual(
            list(report),
            [
                "schema_version",
                "profile_set_id",
                "measurement_identity",
                "pair_report_bundle_sha256",
                "pair_report_count",
                "monotonic",
                "clean",
                "adjacent_ladder_gate",
                "pairs",
            ],
        )
        self.assertEqual(report["schema_version"], 2)
        self.assertEqual(report["pair_report_count"], 1)
        self.assertEqual(
            report["pair_report_bundle_sha256"],
            hashlib.sha256(
                b"seed-7/level-2-vs-1.json\0report-sha\n"
            ).hexdigest(),
        )
        self.assertTrue(report["monotonic"])
        self.assertTrue(report["clean"])
        self.assertEqual(
            report["adjacent_ladder_gate"],
            {
                "accepted": True,
                "minimum_opening_pairs_per_seed": 32,
                "minimum_seed_count": 2,
                "score_band": [0.5, 0.75],
                "bootstrap_95_guard_band": [0.4, 0.85],
                "repository_clean": True,
            },
        )
        self.assertIs(report["pairs"][0], aggregate)

    def test_matrix_report_keeps_formal_and_exploratory_acceptance_separate(self) -> None:
        dirty_formal = runner.build_matrix_report(
            "fixture-profiles",
            {"repository": {"dirty": True}},
            [aggregate_result()],
            formal_adjacent=True,
        )
        self.assertFalse(dirty_formal["adjacent_ladder_gate"]["accepted"])
        self.assertFalse(dirty_formal["adjacent_ladder_gate"]["repository_clean"])

        exploratory = runner.build_matrix_report(
            "fixture-profiles",
            {"repository": {"dirty": True}},
            [aggregate_result(score_rate=0.49)],
            formal_adjacent=False,
        )
        self.assertFalse(exploratory["monotonic"])
        self.assertTrue(exploratory["clean"])
        self.assertIsNone(exploratory["adjacent_ladder_gate"])


if __name__ == "__main__":
    unittest.main()
