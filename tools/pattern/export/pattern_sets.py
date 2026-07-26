"""Runtime-backed pattern-set metadata shared by local artifact exporters."""

from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class PatternSetSpec:
    pattern_set_id: str
    note: str
    v0a_artifact_id: str
    v0b_artifact_id: str
    patterns: tuple[tuple[str, int], ...] = ()


PATTERN_SETS: dict[str, PatternSetSpec] = {
    "fixed-pattern-fixture-v1": PatternSetSpec(
        pattern_set_id="fixed-pattern-fixture-v1",
        note="local smoke artifact; not production",
        v0a_artifact_id="tiny-smoke-phase-bias-v0a-artifact-v1",
        v0b_artifact_id="tiny-smoke-pattern-sgd-v0b-artifact-v1",
    ),
    "pattern-v1-buro-lite": PatternSetSpec(
        pattern_set_id="pattern-v1-buro-lite",
        note="local pattern-v1-buro-lite artifact; not production",
        v0a_artifact_id="buro-lite-phase-bias-v0a-local-artifact-v1",
        v0b_artifact_id="buro-lite-pattern-sgd-v0b-local-artifact-v1",
    ),
    "pattern-v2-endgame-lite": PatternSetSpec(
        pattern_set_id="pattern-v2-endgame-lite",
        note="local pattern-v2-endgame-lite artifact; not production",
        v0a_artifact_id="endgame-lite-phase-bias-v0a-local-artifact-v1",
        v0b_artifact_id="endgame-lite-pattern-sgd-v0b-local-artifact-v1",
    ),
}

ALIASES = {
    "tiny": "fixed-pattern-fixture-v1",
    "buro-lite": "pattern-v1-buro-lite",
    "endgame-lite": "pattern-v2-endgame-lite",
}


def resolve_pattern_set(name: str) -> PatternSetSpec:
    key = ALIASES.get(name, name)
    try:
        return PATTERN_SETS[key]
    except KeyError as error:
        choices = ", ".join(sorted((*PATTERN_SETS, *ALIASES)))
        raise RuntimeError(f"--pattern-set must be one of: {choices}") from error


def _load_json_object(path: Path, label: str) -> dict[str, Any]:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(f"cannot read {label}: {path}: {error}") from error
    if not isinstance(payload, dict):
        raise RuntimeError(f"{label} root must be an object")
    return payload


def _run_catalog_dump(dump_exe: Path, pattern_set_id: str) -> dict[str, Any]:
    result = subprocess.run(
        [
            str(dump_exe),
            "--pattern-set",
            pattern_set_id,
            "--index-mode",
            "raw",
        ],
        check=False,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if result.returncode != 0:
        detail = result.stderr.strip() or result.stdout.strip()
        suffix = f": {detail}" if detail else ""
        raise RuntimeError(
            f"pattern catalog dump failed with exit code {result.returncode}{suffix}"
        )
    try:
        payload = json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise RuntimeError(f"pattern catalog dump did not emit JSON: {error}") from error
    if not isinstance(payload, dict):
        raise RuntimeError("pattern catalog dump JSON root must be an object")
    return payload


def load_runtime_pattern_set(
    pattern_set: PatternSetSpec,
    *,
    catalog_dump_exe: Path | None,
    pattern_contract_json: Path | None,
) -> tuple[PatternSetSpec, dict[str, Any]]:
    if pattern_contract_json is not None and catalog_dump_exe is not None:
        raise RuntimeError("--pattern-contract-json and --catalog-dump-exe are mutually exclusive")
    if pattern_contract_json is not None:
        payload = _load_json_object(pattern_contract_json, "pattern contract JSON")
    elif catalog_dump_exe is not None:
        payload = _run_catalog_dump(catalog_dump_exe, pattern_set.pattern_set_id)
    else:
        raise RuntimeError("--catalog-dump-exe or --pattern-contract-json is required")

    if payload.get("schema_version") != 1:
        raise RuntimeError("pattern contract JSON schema_version must be 1")
    contracts = payload.get("pattern_sets")
    if not isinstance(contracts, list):
        raise RuntimeError("pattern contract JSON pattern_sets must be an array")
    matched = [
        item
        for item in contracts
        if isinstance(item, dict)
        and item.get("pattern_set_id") == pattern_set.pattern_set_id
        and item.get("index_mode") == "raw"
    ]
    if len(matched) != 1:
        raise RuntimeError(
            "pattern contract JSON must contain exactly one raw contract for "
            f"{pattern_set.pattern_set_id}"
        )
    contract = matched[0]
    patterns_payload = contract.get("patterns")
    if not isinstance(patterns_payload, list) or not patterns_payload:
        raise RuntimeError("pattern contract patterns must be a non-empty array")

    patterns: list[tuple[str, int]] = []
    for index, item in enumerate(patterns_payload):
        if not isinstance(item, dict):
            raise RuntimeError(f"pattern contract patterns[{index}] must be an object")
        pattern_id = item.get("pattern_id")
        length = item.get("length")
        if not isinstance(pattern_id, str) or not pattern_id:
            raise RuntimeError(f"pattern contract patterns[{index}].pattern_id must be a string")
        if isinstance(length, bool) or not isinstance(length, int) or length <= 0:
            raise RuntimeError(f"pattern contract patterns[{index}].length must be positive")
        patterns.append((pattern_id, length))

    ordered_ids = contract.get("ordered_pattern_ids")
    if ordered_ids != [pattern_id for pattern_id, _ in patterns]:
        raise RuntimeError("pattern contract ordered_pattern_ids does not match patterns")
    digest = contract.get("pattern_contract_digest")
    if not isinstance(digest, str) or not digest:
        raise RuntimeError("pattern contract pattern_contract_digest must be a string")
    return replace(pattern_set, patterns=tuple(patterns)), contract
