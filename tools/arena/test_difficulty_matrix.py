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


if __name__ == "__main__":
    unittest.main()
