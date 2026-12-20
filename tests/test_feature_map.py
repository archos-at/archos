"""Every product event, catalogue row and app route names its feature in configs/product-features.yaml."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]


def _load_generator():
    path = REPO_ROOT / "scripts" / "generate_feature_views.py"
    spec = importlib.util.spec_from_file_location("generate_feature_views", path)
    module = importlib.util.module_from_spec(spec)
    sys.modules["generate_feature_views"] = module
    spec.loader.exec_module(module)
    return module


gen = _load_generator()
REGISTRY = gen.load_registry()
FEATURES = REGISTRY["features"]
SKIPPED_EVENTS = {entry["event"] for entry in REGISTRY["not_a_use"]["events"]}
SKIPPED_ROUTES = {entry["route"] for entry in REGISTRY["not_a_use"]["routes"]}
USED_EVENTS = {use["event"] for feature in FEATURES for use in feature.get("uses") or []}
VISITED_ROUTES = {route for feature in FEATURES for route in feature.get("visits") or []}


def test_feature_ids_are_unique() -> None:
    ids = [feature["id"] for feature in FEATURES]
    assert len(ids) == len(set(ids)), sorted({i for i in ids if ids.count(i) > 1})


def test_every_emitted_event_is_a_use_or_named_as_none() -> None:
    missing = sorted(gen.emitted_events() - USED_EVENTS - SKIPPED_EVENTS)
    assert missing == [], f"map these events to a feature, or list them under not_a_use, in {gen.REGISTRY}: {missing}"


def test_every_catalogue_row_is_a_use_or_named_as_none() -> None:
    missing = sorted(gen.catalogue_events() - USED_EVENTS - SKIPPED_EVENTS)
    assert missing == [], f"map these catalogue events in {gen.REGISTRY}: {missing}"


def test_every_union_member_has_a_catalogue_row() -> None:
    missing = sorted(gen.emitted_events() - gen.catalogue_events())
    assert missing == [], f"add a row to {gen.CATALOGUE} for: {missing}"


def test_the_registry_names_only_events_the_product_sends() -> None:
    strays = sorted((USED_EVENTS | SKIPPED_EVENTS) - gen.emitted_events())
    assert strays == [], f"no union sends these; fix the spelling or drop them from {gen.REGISTRY}: {strays}"


def test_every_app_route_is_a_visit_or_named_as_none() -> None:
    missing = sorted(gen.app_routes() - VISITED_ROUTES - SKIPPED_ROUTES)
    assert missing == [], f"map these routes in {gen.REGISTRY}: {missing}"


def test_every_click_label_is_on_a_control_in_the_ui() -> None:
    labels = {label for feature in FEATURES for label in feature.get("clicks") or []}
    found = gen.ui_click_labels()
    missing = sorted(label for label in labels if not gen.labelled_in_ui(label, found))
    assert missing == [], (
        f"no data-attr or data-testid carries these labels in apps/workspace/ui, app or shared: {missing}"
    )


def test_the_registry_names_only_routes_that_exist() -> None:
    strays = sorted((VISITED_ROUTES | SKIPPED_ROUTES) - gen.app_routes())
    assert strays == [], f"these routes are not in APP_ROUTE_URLS: {strays}"


@pytest.mark.parametrize("feature", FEATURES, ids=lambda f: f["id"])
def test_a_feature_has_an_action_signal_or_names_its_gap(feature: dict) -> None:
    acted = feature.get("uses") or feature.get("clicks") or feature.get("agent_tools")
    assert acted or feature.get("gap"), (
        f"{feature['id']} has no event, click label or agent tool; a page visit alone does not show use: "
        "add one, or name the missing signal as gap"
    )


@pytest.mark.parametrize("feature", FEATURES, ids=lambda f: f["id"])
def test_a_feature_belongs_to_a_capability_section(feature: dict) -> None:
    assert feature["capability"] in gen.capability_sections(), (
        f"{feature['capability']} is no heading of capabilities.md"
    )
    assert feature["capability"] in REGISTRY["areas"], f"add {feature['capability']} to areas"


def test_the_committed_views_are_what_the_registry_generates() -> None:
    stale = [
        path.relative_to(REPO_ROOT).as_posix()
        for path, text in gen.render().items()
        if not path.exists() or path.read_text(encoding="utf-8") != text
    ]
    assert stale == [], f"run `task generate` and commit: {stale}"


def test_the_union_reader_sees_members_after_a_comment() -> None:
    assert "office_norm_cited" in gen._ts_union(gen.SERVER_CLIENT, "ServerEvent")


def test_the_generator_reads_the_sources_this_test_holds_it_to() -> None:
    sources = {
        "apps/workspace/bff/navigation/app-routes.ts",
        "apps/workspace/bff/analytics/posthog.ts",
        "apps/workspace/bff/analytics/posthog-server.ts",
        "packages/agent/src/agent/observability/posthog_client.py",
        "docs/observability/posthog-events.md",
        "docs/product/capabilities.md",
        "packages/brand/identity.json",
        "configs/product-features.yaml",
    }
    read = {
        path.relative_to(REPO_ROOT).as_posix()
        for path in (
            gen.APP_ROUTES, gen.BROWSER_CLIENT, gen.SERVER_CLIENT, gen.PYTHON_CLIENT,
            gen.CATALOGUE, gen.CAPABILITIES, gen.IDENTITY, gen.REGISTRY,
        )
    }  # fmt: skip
    assert read == sources
