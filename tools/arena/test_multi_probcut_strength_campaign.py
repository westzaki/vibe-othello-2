#!/usr/bin/env python3
"""Unit coverage for Multi-ProbCut strength-campaign evidence gates."""

from __future__ import annotations

import argparse
import copy
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock


def load_runner(path: Path):
    spec = importlib.util.spec_from_file_location("multi_probcut_campaign", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("cannot load campaign runner")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def profile_text(*, uncovered_single_domain: bool = False) -> str:
    header = (
        "schema_version\tprofile_id\tsource_checksum_sha256\tjoint_holdout_checksum_sha256\t"
        "evaluator_family\tartifact_family\tnode_class\tvalidated_maximum_probes_per_node\t"
        "joint_false_cut_count\tjoint_cut_candidate_count\tjoint_false_cut_rate_upper_bound\t"
        "scheduler_domain_evidence\t"
        "phase\tsearch_mode\tminimum_empties\tmaximum_empties\tdeep_depth\tshallow_depth\t"
        "exact_handoff_enabled\texact_handoff_threshold\tminimum_exact_handoff_distance\t"
        "maximum_exact_handoff_distance\tregression_slope\tintercept\tresidual_sigma\t"
        "confidence_multiplier\tminimum_shallow_score\tmaximum_shallow_score\tminimum_beta\tmaximum_beta"
    )
    evidence = [
        "1:1:3:move:20:20:8:false:0:0:0:100:0:100:0.04",
        "2:2:3:move:20:20:8:false:0:0:0:100:0:100:0.04",
    ]
    if uncovered_single_domain:
        evidence.append("2:2:4:move:20:20:8:false:0:0:0:100:0:100:0.04")
    identity = (
        "3\tfixture-v3\t" + "1" * 64 + "\t" + "2" * 64
        + "\tfixture-eval\tfixture-artifact\tnon_pv_scout_beta_only\t2\t0\t100\t0.04\t"
        + ";".join(evidence)
    )
    rows = [header]
    for phase in (3, 4) if uncovered_single_domain else (3,):
        domain = f"\t{phase}\tmove\t20\t20\t8\t{{}}\tfalse\t0\t0\t0\t1\t0\t1\t3\t-100\t100\t-80\t80"
        rows.extend((identity + domain.format(3), identity + domain.format(4)))
    return "\n".join(rows) + "\n"


def make_stage_args(root: Path, *, dry_run: bool, resume: bool) -> argparse.Namespace:
    files = {
        name: root / name
        for name in ("arena", "artifact.json", "weights.bin", "profile.tsv", "openings.txt")
    }
    for name, path in files.items():
        path.write_bytes(f"fixture {name}\n".encode())
    return argparse.Namespace(
        arena_executable=files["arena"],
        artifact_manifest=files["artifact.json"],
        artifact_weights=files["weights.bin"],
        probcut_profile=files["profile.tsv"],
        output_dir=root / "output",
        search_preset="full",
        bootstrap_seed=9,
        bootstrap_samples=1_000,
        minimum_opening_pairs=100,
        tt_bytes=1024,
        minimum_margin=0,
        maximum_margin=10,
        minimum_confidence=0.0,
        maximum_probes=2,
        maximum_shallow_overhead_ratio=0.25,
        opening_limit=100,
        persistent_session=True,
        dry_run=dry_run,
        resume=resume,
        openings=[files["openings.txt"]],
    )


class CampaignTests(unittest.TestCase):
    runner_path: Path

    @classmethod
    def setUpClass(cls) -> None:
        cls.runner = load_runner(cls.runner_path)

    def test_matrix_contains_multi_vs_single_and_shadow_swaps(self) -> None:
        self.assertEqual(self.runner.COMPARISONS["multi_forward"], ("multi", "single"))
        self.assertEqual(self.runner.COMPARISONS["multi_reverse"], ("single", "multi"))
        self.assertEqual(self.runner.COMPARISONS["shadow_multi_forward"], ("shadow", "off"))
        self.assertEqual(self.runner.COMPARISONS["shadow_multi_reverse"], ("off", "shadow"))

    def test_profile_identity_loads_reviewed_scheduler_evidence_and_order(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "profile.tsv"
            path.write_text(profile_text(), encoding="utf-8")
            identity = self.runner.profile_identity(path)
        self.assertEqual(identity["validated_maximum_probes_per_node"], 2)
        self.assertEqual(identity["joint_cut_candidate_count"], 100)
        self.assertEqual(identity["scheduler_domain_evidence_count"], 2)
        self.assertEqual(
            identity["validated_pair_order"],
            [
                {"deep_depth": 8, "shallow_depth": 3},
                {"deep_depth": 8, "shallow_depth": 4},
            ],
        )

    def test_profile_identity_rejects_single_evidence_missing_an_enabled_domain(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "profile.tsv"
            path.write_text(profile_text(uncovered_single_domain=True), encoding="utf-8")
            with self.assertRaisesRegex(
                self.runner.CampaignError, "does not authorize all domains"
            ):
                self.runner.profile_identity(path)

    def test_reverse_summary_uses_baseline_as_tested_policy(self) -> None:
        report = {
            "results": {
                "paired_score": {
                    "point_estimate": 0.4,
                    "lower_95": 0.3,
                    "upper_95": 0.5,
                    "opening_pair_count": 100,
                    "game_count": 200,
                }
            },
            "telemetry": {
                "candidate": {
                    "overall": {
                        "completed_depth_percentiles": {"p50": 8},
                        "nodes_per_sec": 10,
                        "probcut": {"by_phase_depth_pair": []},
                    }
                },
                "baseline": {
                    "overall": {
                        "completed_depth_percentiles": {"p50": 9},
                        "nodes_per_sec": 11,
                        "probcut": {"by_phase_depth_pair": []},
                    }
                },
            },
        }
        summary = self.runner.stage_summary(report, "multi_reverse")
        self.assertAlmostEqual(summary["tested_policy_score_rate"], 0.6)
        self.assertEqual(summary["completed_depth_p50_delta"], 1)

    def test_later_pair_and_shadow_telemetry_are_aggregated_by_pair(self) -> None:
        stages = [
            {
                "summary": {
                    "tested_probcut": {
                        "by_phase_depth_pair": [
                            {
                                "phase": 3,
                                "deep_depth": 8,
                                "shallow_depth": 4,
                                "attempts": 17,
                                "successes": 3,
                                "shadow_candidates": 2,
                            }
                        ]
                    }
                }
            },
            {
                "summary": {
                    "tested_probcut": {
                        "by_phase_depth_pair": [
                            {
                                "phase": 4,
                                "deep_depth": 8,
                                "shallow_depth": 4,
                                "attempts": 13,
                                "successes": 1,
                                "shadow_candidates": 4,
                            }
                        ]
                    }
                }
            },
        ]
        pair = [{"deep_depth": 8, "shallow_depth": 4}]
        self.assertEqual(self.runner.pair_telemetry_total(stages, pair, "attempts"), 30)
        self.assertEqual(self.runner.pair_telemetry_total(stages, pair, "successes"), 4)
        self.assertGreater(self.runner.wilson_upper_bound(0, 100), 0.0)

    def test_execute_stage_dry_run_only_builds_the_command(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            args = make_stage_args(root, dry_run=True, resume=False)
            with mock.patch.object(self.runner, "stage_resume_identity") as resume_identity:
                result = self.runner.execute_stage(
                    args,
                    {},
                    1,
                    args.openings[0],
                    7,
                    "fixed-time-500ms",
                    ["--limit-mode", "time", "--time-ms", "500"],
                    8,
                    "multi_off_forward",
                    "multi",
                    "off",
                )

            self.assertEqual(result["comparison"], "multi_off_forward")
            self.assertEqual(result["status"], "dry-run")
            self.assertIn("--candidate-probcut", result["command"])
            self.assertIn("--baseline-probcut", result["command"])
            self.assertFalse(args.output_dir.exists())
            resume_identity.assert_not_called()

    def test_execute_stage_writes_and_validates_resume_sidecar(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            args = make_stage_args(root, dry_run=False, resume=False)
            report = {"same_artifact_sanity": {"neutral": True}}

            def write_report(command: list[str], **_: object) -> mock.Mock:
                report_path = Path(command[command.index("--report-out") + 1])
                report_path.write_text(json.dumps(report), encoding="utf-8")
                return mock.Mock(returncode=0, stdout="", stderr="")

            summary = {"tested_policy_score_rate": 0.5}
            with (
                mock.patch.object(self.runner.subprocess, "run", side_effect=write_report) as run,
                mock.patch.object(self.runner, "validate_report") as validate_report,
                mock.patch.object(self.runner, "stage_summary", return_value=summary),
            ):
                completed = self.runner.execute_stage(
                    args,
                    {},
                    1,
                    args.openings[0],
                    7,
                    "fixed-time-500ms",
                    ["--limit-mode", "time", "--time-ms", "500"],
                    8,
                    "multi_off_forward",
                    "multi",
                    "off",
                )

            self.assertEqual(completed["status"], "completed")
            self.assertEqual(completed["summary"], summary)
            run.assert_called_once()
            validate_report.assert_called_once()
            report_path = Path(completed["report"])
            resume_path = report_path.with_suffix(".resume.json")
            sidecar = json.loads(resume_path.read_text(encoding="utf-8"))
            self.assertEqual(sidecar["report_sha256"], self.runner.sha256_file(report_path))

            with (
                mock.patch.object(self.runner.subprocess, "run") as stale_run,
                self.assertRaisesRegex(self.runner.CampaignError, "stale report exists"),
            ):
                self.runner.execute_stage(
                    args,
                    {},
                    1,
                    args.openings[0],
                    7,
                    "fixed-time-500ms",
                    ["--limit-mode", "time", "--time-ms", "500"],
                    8,
                    "multi_off_forward",
                    "multi",
                    "off",
                )
            stale_run.assert_not_called()

            args.resume = True
            with (
                mock.patch.object(self.runner.subprocess, "run") as resumed_run,
                mock.patch.object(self.runner, "validate_report") as resumed_validate,
                mock.patch.object(self.runner, "stage_summary", return_value=summary),
            ):
                resumed = self.runner.execute_stage(
                    args,
                    {},
                    1,
                    args.openings[0],
                    7,
                    "fixed-time-500ms",
                    ["--limit-mode", "time", "--time-ms", "500"],
                    8,
                    "multi_off_forward",
                    "multi",
                    "off",
                )

            self.assertEqual(resumed["status"], "resumed")
            resumed_run.assert_not_called()
            resumed_validate.assert_called_once()

    def test_report_validation_binds_limits_openings_bootstrap_artifact_and_gate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            profile_path = root / "profile.tsv"
            profile_path.write_text(profile_text(), encoding="utf-8")
            profile = self.runner.profile_identity(profile_path)
            manifest = root / "artifact.json"
            manifest.write_text(
                json.dumps(
                    {
                        "artifact_id": "fixture-artifact",
                        "pattern_set_id": "fixture-eval",
                    }
                ),
                encoding="utf-8",
            )
            weights = root / "weights.bin"
            weights.write_bytes(b"fixture-weights")
            openings = root / "openings.txt"
            openings.write_text("fixture openings\n", encoding="utf-8")
            args = argparse.Namespace(
                search_preset="full",
                fixed_depth=8,
                fixed_nodes=100_000,
                persistent_session=True,
                tt_bytes=1024,
                bootstrap_seed=9,
                bootstrap_samples=10_000,
                minimum_opening_pairs=100,
                opening_limit=100,
                artifact_manifest=manifest,
                artifact_weights=weights,
                maximum_probes=2,
                minimum_confidence=0.0,
                minimum_margin=0,
                maximum_margin=10,
                maximum_shallow_overhead_ratio=0.25,
            )
            enabled = {
                "requested_mode": "multi",
                "enabled": True,
                "effective_enabled": True,
                "profile_id": profile["profile_id"],
                "source_checksum_sha256": profile["source_checksum_sha256"],
                "joint_holdout_checksum_sha256": profile[
                    "joint_holdout_checksum_sha256"
                ],
                "validated_maximum_probes_per_node": 2,
                "joint_false_cut_count": 0,
                "joint_cut_candidate_count": 100,
                "joint_false_cut_rate_upper_bound": 0.04,
                "scheduler_domain_evidence_count": 2,
                "evaluator_family": "fixture-eval",
                "artifact_family": "fixture-artifact",
                "ordered_depth_pairs": profile["validated_pair_order"],
                "effective_ordered_depth_pairs": profile["validated_pair_order"],
                "maximum_probes_per_node": 2,
                "effective_maximum_probes_per_node": 2,
                "stop_after_first_success": True,
                "minimum_confidence": 0.0,
                "minimum_margin": 0,
                "maximum_margin": 10,
                "maximum_shallow_overhead_ratio": 0.25,
                "near_exact_disable_empties": 8,
                "shadow_verify": False,
            }
            manifest_checksum = self.runner.fnv1a64_file(manifest)
            weights_checksum = self.runner.fnv1a64_file(weights)
            artifact = {
                "artifact_id": "fixture-artifact",
                "pattern_set_id": "fixture-eval",
                "runtime_identity_checksum": "runtime-fixture",
                "manifest_content_checksum": manifest_checksum,
                "weights_file_checksum": weights_checksum,
            }
            report = {
                "schema_version": 5,
                "arena_version": "full-game-artifact-arena-v5",
                "seed": 7,
                "search_config": {
                    "candidate_probcut_mode": "multi",
                    "baseline_probcut_mode": "off",
                    "candidate_requested_probcut_mode": "multi",
                    "baseline_requested_probcut_mode": "off",
                    "preset": "full",
                    "limit_mode": "fixed_wall_time",
                    "depth": 0,
                    "nodes": 0,
                    "time_ms": 500,
                    "exact_endgame_empties": 8,
                    "persistent_session": True,
                    "tt_requested_bytes": 1024,
                    "candidate_resolved_options": {"multi_probcut": enabled},
                    "baseline_resolved_options": {
                        "multi_probcut": {
                            "requested_mode": "off",
                            "enabled": False,
                            "effective_enabled": False,
                        }
                    },
                },
                "failed_games": 0,
                "illegal_games": 0,
                "games": 200,
                "opening_count": 100,
                "input_opening_count": 100,
                "opening_limit": 100,
                "opening_source_checksum": self.runner.fnv1a64_file(openings),
                "results": {
                    "paired_score": {
                        "bootstrap_seed": 9,
                        "bootstrap_samples": 10_000,
                        "opening_pair_count": 100,
                        "game_count": 200,
                    }
                },
                "paired_sanity": {"incomplete_pairs": 0},
                "strength_gate": {
                    "eligible": True,
                    "minimum_opening_pairs": 100,
                    "reasons": [],
                },
                "candidate": artifact,
                "baseline": dict(artifact),
                "inputs": {
                    "candidate_manifest_checksum": manifest_checksum,
                    "baseline_manifest_checksum": manifest_checksum,
                    "candidate_weights_checksum": weights_checksum,
                    "baseline_weights_checksum": weights_checksum,
                },
            }
            self.runner.validate_report(
                report,
                root / "report.json",
                args,
                profile,
                "multi",
                "off",
                "fixed-time-500ms",
                8,
                7,
                openings,
            )

            mutations = (
                ("requested limit", lambda value: value["search_config"].update(time_ms=100)),
                (
                    "bootstrap",
                    lambda value: value["results"]["paired_score"].update(
                        bootstrap_samples=999
                    ),
                ),
                ("opening", lambda value: value.update(opening_source_checksum="wrong")),
                (
                    "artifact",
                    lambda value: value["baseline"].update(
                        runtime_identity_checksum="different"
                    ),
                ),
                (
                    "strength gate",
                    lambda value: value["strength_gate"].update(eligible=False),
                ),
            )
            for label, mutate in mutations:
                invalid = copy.deepcopy(report)
                mutate(invalid)
                with self.subTest(label=label), self.assertRaises(self.runner.CampaignError):
                    self.runner.validate_report(
                        invalid,
                        root / "report.json",
                        args,
                        profile,
                        "multi",
                        "off",
                        "fixed-time-500ms",
                        8,
                        7,
                        openings,
                    )

            multi_vs_single = copy.deepcopy(report)
            multi_vs_single["search_config"].update(
                baseline_probcut_mode="single",
                baseline_requested_probcut_mode="single",
            )
            single = copy.deepcopy(enabled)
            single.update(
                requested_mode="single",
                ordered_depth_pairs=profile["validated_pair_order"][:1],
                effective_ordered_depth_pairs=profile["validated_pair_order"][:1],
                maximum_probes_per_node=1,
                effective_maximum_probes_per_node=1,
            )
            multi_vs_single["search_config"]["baseline_resolved_options"] = {
                "multi_probcut": single
            }
            self.runner.validate_report(
                multi_vs_single,
                root / "report.json",
                args,
                profile,
                "multi",
                "single",
                "fixed-time-500ms",
                8,
                7,
                openings,
            )
            multi_vs_single["search_config"]["baseline_resolved_options"][
                "multi_probcut"
            ]["effective_enabled"] = False
            with self.assertRaisesRegex(self.runner.CampaignError, "MPC identity mismatch"):
                self.runner.validate_report(
                    multi_vs_single,
                    root / "report.json",
                    args,
                    profile,
                    "multi",
                    "single",
                    "fixed-time-500ms",
                    8,
                    7,
                    openings,
                )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--runner", type=Path, required=True)
    args = parser.parse_args()
    CampaignTests.runner_path = args.runner
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(CampaignTests)
    return 0 if unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful() else 1


if __name__ == "__main__":
    raise SystemExit(main())
