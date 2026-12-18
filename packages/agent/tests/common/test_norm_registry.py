import json
import os
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml

from agent.common import norm_registry as nr
from agent.common.legacy_lane_names import LEGACY_AGENT_AUTHORED_LANE
from agent.common.source_kinds import AGENT_AUTHORED_LANE
from agent.common.source_kinds import AGENT_AUTHORED_LANE_LABEL

REPO_ROOT = Path(__file__).resolve().parents[4]


def _entry(entry_id: str, **overrides) -> dict:
    base = {
        "id": entry_id,
        "title": f"Title {entry_id}",
        "short": entry_id.upper(),
        "rank": "state_law",
        "federal_state": "Wien",
        "topics": ["bauordnung"],
        "relevance": "test",
        "application": "LrKons",
        "document_number": "LWI40000225",
        "verified_at": "2026-07-17",
    }
    base.update(overrides)
    return base


def _write_registry(norms_dir: Path, country: str, entries: list[dict]) -> Path:
    country_dir = norms_dir / country
    country_dir.mkdir(parents=True, exist_ok=True)
    path = country_dir / "registry.yml"
    payload = {"version": 1, "entries": entries}
    path.write_text(yaml.safe_dump(payload, allow_unicode=True), encoding="utf-8")
    return path


@pytest.fixture(autouse=True)
def _clean_state():
    nr.reset_registry_cache()
    yield
    nr.set_db_loader(None)  # also clears the cache
    nr.reset_registry_cache()


class TestLoader:
    def test_valid_file_loads(self, tmp_path):
        _write_registry(tmp_path, "at", [_entry("bo-wien"), _entry("aschg", rank="federal_law", federal_state="")])

        registry = nr.load_registry(str(tmp_path))

        assert registry is not None
        assert {e.id for e in registry.entries} == {"bo-wien", "aschg"}

    def test_missing_dir_fails_open(self, tmp_path):
        assert nr.load_registry(str(tmp_path / "nope")) is None

    def test_invalid_yaml_fails_open(self, tmp_path):
        bad_dir = tmp_path / "at"
        bad_dir.mkdir()
        (bad_dir / "registry.yml").write_text("not: [valid", encoding="utf-8")

        assert nr.load_registry(str(tmp_path)) is None

    def test_mtime_cache_invalidation(self, tmp_path):
        path = _write_registry(tmp_path, "at", [_entry("bo-wien")])
        first = nr.load_registry(str(tmp_path))
        assert [e.id for e in first.entries] == ["bo-wien"]

        _write_registry(tmp_path, "at", [_entry("bo-noe", federal_state="Niederösterreich")])
        st = path.stat()
        os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns + 1_000_000_000))

        second = nr.load_registry(str(tmp_path))
        assert [e.id for e in second.entries] == ["bo-noe"]

    def test_db_loader_precedence(self, tmp_path, monkeypatch):
        monkeypatch.setenv(nr.ENV_NORMS_DIR, str(tmp_path))
        _write_registry(tmp_path, "at", [_entry("yaml-entry")])
        stored = nr.NormsFile(entries=[nr.NormEntry.model_validate(_entry("db-entry"))])
        nr.set_db_loader(lambda: stored)

        registry = nr.load_registry()

        assert [e.id for e in registry.entries] == ["db-entry"]

    def test_db_loader_none_falls_back_to_yaml(self, tmp_path, monkeypatch):
        monkeypatch.setenv(nr.ENV_NORMS_DIR, str(tmp_path))
        _write_registry(tmp_path, "at", [_entry("yaml-entry")])
        nr.set_db_loader(lambda: None)

        registry = nr.load_registry()

        assert [e.id for e in registry.entries] == ["yaml-entry"]

    def test_db_loader_empty_falls_back_to_yaml(self, tmp_path, monkeypatch):
        monkeypatch.setenv(nr.ENV_NORMS_DIR, str(tmp_path))
        _write_registry(tmp_path, "at", [_entry("yaml-entry")])
        nr.set_db_loader(lambda: nr.NormsFile(entries=[]))

        registry = nr.load_registry()

        assert [e.id for e in registry.entries] == ["yaml-entry"]

    def test_db_loader_raises_falls_back_to_yaml(self, tmp_path, monkeypatch):
        monkeypatch.setenv(nr.ENV_NORMS_DIR, str(tmp_path))
        _write_registry(tmp_path, "at", [_entry("yaml-entry")])

        def boom() -> nr.NormsFile:
            raise RuntimeError("store down")

        nr.set_db_loader(boom)

        registry = nr.load_registry()

        assert [e.id for e in registry.entries] == ["yaml-entry"]

    def test_duplicate_id_dropped(self, tmp_path):
        _write_registry(tmp_path, "at", [_entry("dup", title="first"), _entry("dup", title="second")])

        registry = nr.load_registry(str(tmp_path))

        assert registry is not None
        assert len(registry.entries) == 1
        assert registry.by_id("dup").title == "first"  # later copy dropped

    def test_unknown_application_dropped(self, tmp_path):
        _write_registry(tmp_path, "at", [_entry("good"), _entry("bad", application="NOPE")])

        registry = nr.load_registry(str(tmp_path))

        assert [e.id for e in registry.entries] == ["good"]

    def test_unknown_federal_state_dropped(self, tmp_path):
        _write_registry(tmp_path, "at", [_entry("good"), _entry("bad", federal_state="Bayern")])

        registry = nr.load_registry(str(tmp_path))

        assert [e.id for e in registry.entries] == ["good"]

    def test_env_var_honored(self, tmp_path, monkeypatch):
        _write_registry(tmp_path, "at", [_entry("bo-wien")])
        monkeypatch.setenv(nr.ENV_NORMS_DIR, str(tmp_path))

        registry = nr.load_registry()

        assert registry is not None
        assert registry.by_id("bo-wien") is not None


def _match_registry() -> nr.NormRegistry:
    return nr.NormRegistry(
        entries=[
            nr.NormEntry.model_validate(
                _entry(
                    "garagengesetz-wien",
                    title="Wiener Garagengesetz 2008",
                    short="Garagengesetz Wien",
                    aliases=["Wiener Garagengesetz"],
                    topics=["garage", "stellplatz"],
                )
            ),
            nr.NormEntry.model_validate(_entry("bo-tirol", federal_state="Tirol", topics=["bauordnung"])),
            nr.NormEntry.model_validate(
                _entry(
                    "aschg",
                    rank="federal_law",
                    federal_state="",
                    application="BrKons",
                    document_number="NOR40262244",
                    topics=["arbeitnehmerinnenschutz"],
                )
            ),
        ]
    )


class TestMatching:
    def test_match_on_alias(self):
        matches = nr.match_entries(_match_registry(), "Was sagt das Wiener Garagengesetz?")
        assert [e.id for e in matches] == ["garagengesetz-wien"]

    def test_match_on_topic(self):
        matches = nr.match_entries(_match_registry(), "Stellplatzpflicht in Wien")
        assert [e.id for e in matches] == ["garagengesetz-wien"]

    def test_no_match(self):
        assert nr.match_entries(_match_registry(), "Wetterbericht für morgen") == []
        assert nr.match_entries(_match_registry(), "") == []

    def test_short_terms_never_match(self):
        assert nr.match_entries(_match_registry(), "bo") == []


class TestFocus:
    def test_drops_other_states_and_puts_own_first(self):
        entries = list(_match_registry().entries)  # garagengesetz-wien (Wien), bo-tirol (Tirol), aschg (federal)

        focused = nr.focus_entries(entries, "Wien")

        assert [e.id for e in focused] == ["garagengesetz-wien", "aschg"]  # Tirol dropped, federal kept

    def test_noop_without_federal_state(self):
        entries = list(_match_registry().entries)
        assert nr.focus_entries(entries, None) == entries


class TestExtractFederalState:
    def test_structured_token_beats_name_probing(self):
        assert nr.extract_federal_state("federal_state=lower_austria; Baustelle nahe Wien") == "Niederösterreich"

    def test_structured_ausserhalb_returns_none(self):
        assert nr.extract_federal_state("federal_state=outside_austria; Wien erwähnt") is None

    def test_umlaut_variants_probed(self):
        assert nr.extract_federal_state("Bauvorhaben in Kärnten") == "Kärnten"
        assert nr.extract_federal_state("Bauvorhaben in Kaernten") == "Kärnten"

    def test_no_federal_state(self):
        assert nr.extract_federal_state("kein Landesbezug") is None
        assert nr.extract_federal_state(None) is None


class TestOibDocClass:
    @pytest.mark.parametrize(
        "filename,expected",
        [
            ("oib-rl_2_ausgabe_mai_2023.pdf", "guideline"),
            ("oib-rl_2_leitfaden_ausgabe_mai_2023.pdf", "guide"),
            ("oib-rl_6-leitfaden_ausgabe_mai_2023.pdf", "guide"),
            ("erlaeuterungen_oib-rl_2_ausgabe_mai_2023.pdf", "explanatory_note"),
            ("oib-rl_begriffsbestimmungen_ausgabe_mai_2023.pdf", "definitions"),
            ("oib-rl_zitierte_normen_und_sonstige_technische_regelwerke_ausgabe_mai_2023.pdf", "referenced_standards"),
            ("aenderungen_oib-rl_2_ausgabe_mai_2023.pdf", "amendment"),
        ],
    )
    def test_real_filenames(self, filename, expected):
        assert nr.oib_doc_class(filename) == expected

    def test_a_family_is_read_from_the_stored_title_and_class_not_the_file_name(self):
        from types import SimpleNamespace

        def row(name, title, doc_class="oib_guideline"):
            return SimpleNamespace(file_name=name, display_title=title, doc_class=doc_class)

        rows = [
            row("oib-rl-2-2023-text-80c174ce27a0.pdf", "OIB-Richtlinie 2, Ausgabe Mai 2023"),
            row("oib-rl-2-2-2023-text-0a1b2c3d4e5f.pdf", "OIB-Richtlinie 2.2, Ausgabe Mai 2023"),
            row(
                "oib-rl-2-erlaeuterungen-2023-text-e46d560b1ab3.pdf",
                "OIB-Richtlinie 2 - Erläuterungen",
                "oib_explanatory_note",
            ),
            row("oib-rl-5-2023-text-111111111111.pdf", "OIB-Richtlinie 5, Ausgabe Mai 2023"),
        ]
        assert {f.key: f.members for f in nr.oib_families(rows)} == {"2": ("2", "2.2"), "5": ("5",)}

    def test_a_part_keeps_every_edition_newest_first(self):
        from types import SimpleNamespace

        def row(name, title):
            return SimpleNamespace(file_name=name, display_title=title, doc_class="oib_guideline")

        rows = [
            row("oib-rl-2-1-2019-text-bbbbbbbbbbbb.pdf", "OIB-Richtlinie 2.1, Ausgabe April 2019"),
            row("oib-rl-2-2023-text-dddddddddddd.pdf", "OIB-Richtlinie 2, Ausgabe Mai 2023"),
            row("oib-rl-2-1-2023-text-cccccccccccc.pdf", "OIB-Richtlinie 2.1, Ausgabe Mai 2023"),
            row("oib-rl-2-1-2023-text-cccccccccccc.pdf", "OIB-Richtlinie 2.1, Ausgabe Mai 2023"),
        ]
        (family,) = nr.oib_families(rows)
        assert family.members == ("2", "2.1")
        assert family.file_members == ("2", "2.1", "2.1")
        assert family.files == (
            "oib-rl-2-2023-text-dddddddddddd.pdf",
            "oib-rl-2-1-2023-text-cccccccccccc.pdf",
            "oib-rl-2-1-2019-text-bbbbbbbbbbbb.pdf",
        )

    def test_a_title_without_a_year_orders_its_editions_by_the_file_name(self):
        from types import SimpleNamespace

        rows = [
            SimpleNamespace(file_name="oib-rl-2-1-2019-text-bbbbbbbbbbbb.pdf", display_title="OIB-Richtlinie 2.1"),
            SimpleNamespace(file_name="oib-rl-2-1-2023-text-cccccccccccc.pdf", display_title="OIB-Richtlinie 2.1"),
        ]
        (family,) = nr.oib_families(rows)
        assert family.files == ("oib-rl-2-1-2023-text-cccccccccccc.pdf", "oib-rl-2-1-2019-text-bbbbbbbbbbbb.pdf")

    def test_non_oib_returns_none(self):
        assert nr.oib_doc_class("bauordnung_wien.pdf") is None
        assert nr.oib_doc_class("random.txt") is None


class TestLaneForHit:
    def _registry(self) -> nr.NormRegistry:
        return nr.NormRegistry(
            entries=[
                nr.NormEntry.model_validate(_entry("bo-wien", rank="state_law", document_number="LWI40000225")),
                nr.NormEntry.model_validate(
                    _entry(
                        "aschg",
                        rank="federal_law",
                        federal_state="",
                        application="BrKons",
                        document_number="NOR40262244",
                    )
                ),
                nr.NormEntry.model_validate(
                    _entry(
                        "astv",
                        rank="verordnung",
                        federal_state="",
                        application="BrKons",
                        document_number="NOR40166316",
                    )
                ),
            ]
        )

    def test_oib_file(self):
        assert nr.lane_for_hit(file_name="oib-rl_2_ausgabe_mai_2023.pdf") == ("building_law_oib", "OIB-Richtlinie")

    def test_oib_guide_file(self):
        assert nr.lane_for_hit(file_name="oib-rl_2_leitfaden_ausgabe_mai_2023.pdf") == (
            "building_law_oib_guide",
            "OIB-Leitfaden",
        )

    def test_ris_url_maps_to_rank_lane(self):
        reg = self._registry()
        land = "https://www.ris.bka.gv.at/eli/lgbl/WI/1930/11/P0/LWI40000225"
        bund = "https://www.ris.bka.gv.at/eli/bgbl/1994/450/P0/NOR40262244"
        verordnung = "https://www.ris.bka.gv.at/eli/bgbl/ii/1998/368/P0/NOR40166316"

        assert nr.lane_for_hit(source_url=land, registry=reg) == ("building_law_state", "Landesrecht")
        assert nr.lane_for_hit(source_url=bund, registry=reg) == ("building_law_federal", "Bundesrecht")
        assert nr.lane_for_hit(source_url=verordnung, registry=reg) == ("building_law_ordinance", "Verordnung")

    def test_ris_url_without_registry_match(self):
        assert nr.lane_for_hit(source_url="https://www.ris.bka.gv.at/eli/foo/UNKNOWN") == (
            "building_law_ris",
            "Rechtsquelle (RIS)",
        )

    def test_wien_gv_at_is_authority_lane(self):
        authority = ("authority", "Behördliche Information")
        assert nr.lane_for_hit(source_url="https://www.wien.gv.at/wohnen/baupolizei") == authority
        assert nr.lane_for_hit(source_url="https://wien.gv.at/x") == authority
        assert nr.lane_for_hit(source_url="https://WWW.WIEN.GV.AT/x") == authority

    def test_lookalike_hosts_stay_web(self):
        assert nr.lane_for_hit(source_url="https://evil.example/wien.gv.at") == ("web", "Web")
        assert nr.lane_for_hit(source_url="https://evil.example/?q=ris.bka.gv.at") == ("web", "Web")
        assert nr.lane_for_hit(source_url="https://wien.gv.at.evil.example/x") == ("web", "Web")
        assert nr.lane_for_hit(source_url="https://ris.bka.gv.at.evil.example/") == ("web", "Web")

    def test_office_shelf_collection(self):
        assert nr.lane_for_hit(collection="archiv_buero") == ("office", "Bürobibliothek")

    def test_project_collections(self):
        assert nr.lane_for_hit(collection="proj_123") == ("project", "Projektwissen")
        assert nr.lane_for_hit(collection="s_session42") == ("project", "Private Sitzung")

    def test_a_shelf_the_caller_knows_beats_the_collection_guess(self):
        assert nr.lane_for_hit(collection="whatever", shelf="office_shelf") == ("office", "Bürobibliothek")

    def test_personal_shelf_hit_without_a_file_name_stays_in_the_personal_lane(self):
        collection = "personal_org_a1__user_b2"
        assert nr.lane_for_hit(collection=collection, shelf="personal") == ("project", "Meine Ablage")
        assert nr.lane_for_hit(collection=collection) == ("project", "Meine Ablage")
        assert nr.lane_for_hit(collection=collection, doc_class="oib_guideline") == ("project", "Meine Ablage")

    def test_the_default_class_never_relabels_a_users_document(self):
        assert nr.lane_for_hit(collection="proj_123", doc_class="other") == ("project", "Projektwissen")
        assert nr.lane_for_hit(collection="archiv_org", doc_class="other") == ("office", "Bürobibliothek")
        assert nr.lane_for_hit(collection="s_chat", doc_class="other") == ("project", "Private Sitzung")
        assert nr.lane_for_hit(collection="base_corpus", doc_class="other") == ("building_law_base", "Basisdokument")

    def test_unknown_defaults_to_web(self):
        assert nr.lane_for_hit() == ("web", "Web")
        assert nr.lane_for_hit(file_name="notes.txt") == ("web", "Web")

    def test_explicit_doc_class_overrides_filename_guess(self):
        assert nr.lane_for_hit(file_name="randomname.pdf", doc_class="oib_guideline") == (
            "building_law_oib",
            "OIB-Richtlinie",
        )

    def test_explicit_doc_class_overrides_the_base_collection(self):
        assert nr.lane_for_hit(collection="base_corpus", doc_class="law") == (
            "building_law_ris",
            "Rechtsquelle (RIS)",
        )

    def test_a_norm_on_a_users_shelf_says_which_shelf_it_came_from(self):
        assert nr.lane_for_hit(collection="proj_123", doc_class="external_standard") == ("project", "Projektwissen")
        assert nr.lane_for_hit(shelf="project", doc_class="law") == ("project", "Projektwissen")
        assert nr.lane_for_hit(shelf="office_shelf", doc_class="external_standard") == ("office", "Bürobibliothek")
        assert nr.lane_for_hit(collection="s_chat", doc_class="oib_guideline") == ("project", "Private Sitzung")

    def test_invalid_doc_class_falls_through(self):
        assert nr.lane_for_hit(doc_class="bogus", file_name="oib-rl_2_ausgabe_mai_2023.pdf") == (
            "building_law_oib",
            "OIB-Richtlinie",
        )


class TestLaneForAgentAuthoredHit:
    def test_provenance_gives_the_document_its_own_lane(self):
        assert nr.lane_for_hit(authored_by="agent") == (AGENT_AUTHORED_LANE, AGENT_AUTHORED_LANE_LABEL)

    def test_both_spellings_of_the_lane_carry_its_label(self):
        labels = {nr._LANE_LABELS[AGENT_AUTHORED_LANE], nr._LANE_LABELS[LEGACY_AGENT_AUTHORED_LANE]}
        assert labels == {AGENT_AUTHORED_LANE_LABEL}

    def test_it_beats_the_project_shelf(self):
        assert nr.lane_for_hit(shelf="project", collection="proj_abc", authored_by="agent") == (
            AGENT_AUTHORED_LANE,
            AGENT_AUTHORED_LANE_LABEL,
        )
        assert nr.lane_for_hit(shelf="project", collection="proj_abc") == ("project", "Projektwissen")

    def test_it_beats_an_explicit_doc_class(self):
        assert nr.lane_for_hit(doc_class="law", shelf="office_shelf", authored_by="agent") == (
            AGENT_AUTHORED_LANE,
            AGENT_AUTHORED_LANE_LABEL,
        )

    def test_the_lane_is_office_knowledge_not_law(self):
        from agent.common.source_kinds import kind_for_lane

        lane_key, _label = nr.lane_for_hit(authored_by="agent")
        assert kind_for_lane(lane_key) == "office"

    def test_the_knowledge_hit_classifier_agrees(self):
        assert nr.lane_for_knowledge_hit(shelf="project", authored_by="agent") == (
            AGENT_AUTHORED_LANE,
            AGENT_AUTHORED_LANE_LABEL,
        )

    def test_an_unmarked_hit_is_untouched(self):
        for authored_by in (None, "", "human", "Marianne"):
            assert nr.lane_for_hit(shelf="office_shelf", authored_by=authored_by) == ("office", "Bürobibliothek")


class TestLaneForMailHit:
    def test_a_project_thread_is_project_mail(self):
        assert nr.lane_for_hit(shelf="project", collection="proj_abc", source_format="mail") == (
            "project_mail",
            "E-Mail",
        )

    def test_an_office_thread_is_office_mail(self):
        assert nr.lane_for_hit(shelf="office_shelf", source_format="mail") == ("office_mail", "E-Mail")

    def test_an_authority_domain_on_a_mail_never_reaches_the_authority_lane(self):
        lane = nr.lane_for_hit(shelf="project", source_url="https://www.wien.gv.at/ma37", source_format="mail")
        assert lane == ("project_mail", "E-Mail")

    def test_it_outranks_a_doc_class_a_person_set(self):
        assert nr.lane_for_hit(doc_class="law", shelf="project", source_format="mail")[0] == "project_mail"

    def test_the_stated_author_still_outranks_it(self):
        lane_key, _label = nr.lane_for_hit(shelf="project", authored_by="agent", source_format="mail")
        assert lane_key == AGENT_AUTHORED_LANE

    def test_any_other_format_changes_nothing(self):
        for source_format in (None, "", "pdf", "MAIL "):
            assert nr.lane_for_hit(shelf="project", source_format=source_format) == ("project", "Projektwissen")

    def test_the_knowledge_hit_variant_passes_it_through(self):
        assert nr.lane_for_knowledge_hit(shelf="project", source_format="mail") == ("project_mail", "E-Mail")


class TestLaneForKnowledgeHit:
    def test_the_fail_open_lane_becomes_project_knowledge(self):
        assert nr.lane_for_hit(file_name="Bestandsplan.pdf") == ("web", "Web")
        assert nr.lane_for_knowledge_hit(file_name="Bestandsplan.pdf") == ("project", "Projektwissen")

    def test_a_real_classification_is_never_overridden(self):
        assert nr.lane_for_knowledge_hit(file_name="oib-rl_2_ausgabe_mai_2023.pdf") == (
            "building_law_oib",
            "OIB-Richtlinie",
        )
        assert nr.lane_for_knowledge_hit(collection="archiv_org1") == ("office", "Bürobibliothek")


class TestGuessDocClass:
    @pytest.mark.parametrize(
        "filename,expected",
        [
            ("oib-rl_2_ausgabe_mai_2023.pdf", "oib_guideline"),
            ("oib-rl_2_leitfaden_ausgabe_mai_2023.pdf", "oib_guide"),
            ("erlaeuterungen_oib-rl_2_ausgabe_mai_2023.pdf", "oib_explanatory_note"),
            ("oib-rl_begriffsbestimmungen_ausgabe_mai_2023.pdf", "oib_definitions"),
            ("oib-rl_zitierte_normen_und_sonstige_technische_regelwerke_ausgabe_mai_2023.pdf", "oib_reference"),
            ("aenderungen_oib-rl_2_ausgabe_mai_2023.pdf", "oib_amendment"),
        ],
    )
    def test_oib_filenames(self, filename, expected):
        assert nr.guess_doc_class(filename) == expected

    def test_unknown_filename_defaults_to_other(self):
        assert nr.guess_doc_class("bauordnung_wien.pdf") == "other"
        assert nr.guess_doc_class("random.txt") == "other"
        assert nr.guess_doc_class("") == "other"


def test_repo_registry_has_24_entries():
    registry = nr.load_registry(str(REPO_ROOT / "configs" / "norms"))

    assert registry is not None
    assert len(registry.entries) == 24


def test_salzburg_permit_questions_reach_the_baupolizeigesetz():
    registry = nr.load_registry(str(REPO_ROOT / "configs" / "norms"))
    permits = {
        entry.id for entry in registry.entries if entry.federal_state == "Salzburg" and "baubewilligung" in entry.topics
    }
    assert permits == {"baupolg-sbg"}


class TestNonRisEntries:
    @staticmethod
    def _write(tmp_path, entries):
        import yaml

        d = tmp_path / "at"
        d.mkdir(parents=True)
        (d / "registry.yml").write_text(
            yaml.safe_dump({"version": 1, "entries": entries}, allow_unicode=True), encoding="utf-8"
        )
        return str(tmp_path)

    def _base(self, **over):
        entry = {
            "id": "ma37",
            "title": "MA 37 Merkblätter",
            "short": "MA 37",
            "rank": "authority_info",
            "federal_state": "Wien",
            "source_url": "https://www.wien.gv.at/x",
        }
        entry.update(over)
        return entry

    def test_web_source_entry_loads(self, tmp_path):
        registry = nr.load_registry(self._write(tmp_path, [self._base()]))
        assert registry is not None and registry.entries[0].id == "ma37"
        assert registry.entries[0].source_url == "https://www.wien.gv.at/x"

    def test_law_rank_without_ris_pointer_is_dropped(self, tmp_path):
        bad = self._base(id="bad-law", rank="state_law")
        registry = nr.load_registry(self._write(tmp_path, [bad]))
        assert registry is None

    def test_repo_seed_contains_ma37_entry(self):
        registry = nr.load_registry("configs/norms")
        entry = registry.by_id("ma37-merkblaetter")
        assert entry is not None and entry.rank == "authority_info" and not entry.is_ris


class TestParcelNote:
    def test_none_without_documents(self):
        assert nr.parcel_note(None) is None
        assert nr.parcel_note([]) is None
        assert nr.parcel_note([{"file_name": "grundriss.pdf", "tags": ["Grundriss"]}]) is None

    def test_tagged_development_plan_is_named_as_governing(self):
        docs = [
            {"file_name": "bplan_7602.pdf", "tags": ["Bebauungsplan"], "summary": "x"},
            {"file_name": "fwp_wien.pdf", "tags": ["Flächenwidmungsplan"]},
            {"file_name": "gutachten.pdf", "tags": ["Gutachten"]},
        ]
        note = nr.parcel_note(docs)
        assert note is not None
        assert "Bebauungsplan: bplan_7602.pdf" in note
        assert "Flächenwidmungsplan: fwp_wien.pdf" in note
        assert "authoritative for zoning, building height, building lines" in note
        assert "gutachten.pdf" not in note

    def test_the_note_is_the_file_list_and_not_the_doctrine(self):
        note = nr.parcel_note([{"file_name": "bplan_7602.pdf", "tags": ["Bebauungsplan"]}])

        assert note is not None
        assert "knowledge_search" not in note
        assert "unzulässig" not in note
        assert note.count("\n") == 1


class TestGuessDisplayTitle:
    def test_guideline(self):
        assert nr.guess_display_title("oib-rl_2_ausgabe_mai_2023.pdf") == "OIB-Richtlinie 2, Ausgabe Mai 2023"

    def test_sub_number(self):
        assert nr.guess_display_title("oib-rl_2.3_ausgabe_mai_2023.pdf") == "OIB-Richtlinie 2.3, Ausgabe Mai 2023"

    def test_guide_underscore_and_hyphen_normalize(self):
        assert nr.guess_display_title("oib-rl_2_leitfaden_ausgabe_mai_2023.pdf") == (
            "OIB-Richtlinie 2 – Leitfaden, Ausgabe Mai 2023"
        )
        assert nr.guess_display_title("oib-rl_6-leitfaden_ausgabe_mai_2023.pdf") == (
            "OIB-Richtlinie 6 – Leitfaden, Ausgabe Mai 2023"
        )

    def test_role_prefixes(self):
        assert nr.guess_display_title("erlaeuterungen_oib-rl_2_ausgabe_mai_2023.pdf") == (
            "Erläuterungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"
        )
        assert nr.guess_display_title("aenderungen_oib-rl_2.1_ausgabe_mai_2023.pdf") == (
            "Änderungen zu OIB-Richtlinie 2.1, Ausgabe Mai 2023"
        )

    def test_named_documents(self):
        assert nr.guess_display_title("oib-rl_begriffsbestimmungen_ausgabe_mai_2023.pdf") == (
            "OIB-Richtlinie Begriffsbestimmungen, Ausgabe Mai 2023"
        )
        assert (
            nr.guess_display_title(
                "oib-rl_zitierte_normen_und_sonstige_technische_regelwerke_ausgabe_mai_2023_rev.1.pdf"
            )
            == "OIB-Richtlinie – Zitierte Normen und sonstige technische Regelwerke, Ausgabe Mai 2023, Rev. 1"
        )

    def test_edition_year_is_not_mistaken_for_the_number(self):
        assert nr.guess_display_title("oib-rl_6_ausgabe_mai_2023.pdf") == "OIB-Richtlinie 6, Ausgabe Mai 2023"

    def test_an_edition_other_than_the_shipped_one_is_read_not_assumed(self):
        assert nr.guess_display_title("oib-rl_2_ausgabe_maerz_2019.pdf") == "OIB-Richtlinie 2, Ausgabe März 2019"
        assert nr.guess_display_title("oib-rl_4_ausgabe_april_2027.pdf") == "OIB-Richtlinie 4, Ausgabe April 2027"
        assert nr.guess_display_title("oib-rl_4_ausgabe_2015.pdf") == "OIB-Richtlinie 4, Ausgabe 2015"
        assert nr.guess_display_title("oib-rl_2_leitfaden_ausgabe_oktober_2027_rev.2.pdf") == (
            "OIB-Richtlinie 2 – Leitfaden, Ausgabe Oktober 2027, Rev. 2"
        )

    def test_non_oib_returns_none(self):
        assert nr.guess_display_title("Brandschutzkonzept_v3.pdf") is None
        assert nr.guess_display_title("") is None

    def test_covers_every_real_corpus_file(self):
        corpus = Path("data/oib")
        pdfs = sorted(corpus.glob("*.pdf"))
        if not pdfs:
            pytest.skip("no OIB corpus in this checkout — see data/oib/README.md")
        for pdf in pdfs:
            assert nr.guess_display_title(pdf.name), pdf.name


class TestNormsDirResolution:
    def test_explicit_path_wins(self, tmp_path, monkeypatch):
        monkeypatch.setenv(nr.ENV_NORMS_DIR, str(tmp_path / "env"))
        assert nr._norms_dir(str(tmp_path / "explicit")) == tmp_path / "explicit"

    def test_env_var_beats_the_default(self, tmp_path, monkeypatch):
        monkeypatch.setenv(nr.ENV_NORMS_DIR, str(tmp_path / "env"))
        assert nr._norms_dir(None) == tmp_path / "env"

    def test_default_resolves_against_the_repo_root_from_another_cwd(self, tmp_path, monkeypatch):
        monkeypatch.delenv(nr.ENV_NORMS_DIR, raising=False)
        monkeypatch.chdir(tmp_path)
        resolved = nr._norms_dir(None)
        assert resolved.is_absolute()
        assert (resolved / "at" / "registry.yml").is_file()
        assert nr.registry_yaml_files(), "the seed must load from a foreign working directory"

    def test_default_stays_relative_when_the_cwd_holds_the_seed(self, tmp_path, monkeypatch):
        monkeypatch.delenv(nr.ENV_NORMS_DIR, raising=False)
        (tmp_path / "configs" / "norms").mkdir(parents=True)
        monkeypatch.chdir(tmp_path)
        assert nr._norms_dir(None) == Path(nr.DEFAULT_NORMS_DIR)


class TestOibFamilies:
    def test_a_guideline_with_parts_reports_all_of_them(self):
        from agent.common.norm_registry import oib_families

        families = oib_families(
            [
                "oib-rl_2_ausgabe_mai_2023.pdf",
                "oib-rl_2.3_ausgabe_mai_2023.pdf",
                "oib-rl_2.1_ausgabe_mai_2023.pdf",
                "oib-rl_2.2_ausgabe_mai_2023.pdf",
            ]
        )

        assert [(f.key, f.members) for f in families] == [("2", ("2", "2.1", "2.2", "2.3"))]
        assert families[0].label == "OIB-Richtlinie 2"

    def test_a_guideline_without_parts_is_still_a_family(self):
        from agent.common.norm_registry import oib_families

        assert [f.members for f in oib_families(["oib-rl_3_ausgabe_mai_2023.pdf"])] == [("3",)]

    def test_reading_aids_are_not_members(self):
        from agent.common.norm_registry import oib_families
        from agent.common.norm_registry import oib_family_member

        assert oib_family_member("oib-rl_2_leitfaden_ausgabe_mai_2023.pdf") is None
        assert oib_family_member("oib-rl_6-leitfaden_ausgabe_mai_2023.pdf") is None
        assert oib_family_member("erlaeuterungen_oib-rl_2_ausgabe_mai_2023.pdf") is None
        assert oib_family_member("aenderungen_oib-rl_2_ausgabe_mai_2023.pdf") is None
        assert oib_family_member("oib-rl_begriffsbestimmungen_ausgabe_mai_2023.pdf") is None
        assert oib_families(["oib-rl_2_leitfaden_ausgabe_mai_2023.pdf"]) == []

    def test_a_project_file_is_not_a_member(self):
        from agent.common.norm_registry import oib_family_member

        assert oib_family_member("Brandschutzkonzept.pdf") is None

    def test_two_editions_of_one_part_are_one_member(self):
        from agent.common.norm_registry import oib_families

        families = oib_families(["oib-rl_2_ausgabe_mai_2023.pdf", "oib-rl_2_ausgabe_april_2019.pdf"])
        assert [f.members for f in families] == [("2",)]

    def test_members_sort_numerically_and_families_by_number(self):
        from agent.common.norm_registry import oib_families

        names = [f"oib-rl_2.{i}_x.pdf" for i in (10, 9, 2)] + ["oib-rl_10_x.pdf", "oib-rl_2_x.pdf"]
        families = oib_families(names)

        assert [f.key for f in families] == ["2", "10"]
        assert families[0].members == ("2", "2.2", "2.9", "2.10")


class TestFamilyQueryNumber:
    @pytest.mark.parametrize(
        "query",
        [
            "was weißt du über die oib 2",
            "OIB 2",
            "OIB-Richtlinie 2.1",
            "worum geht es in der richtlinie 2",
            "OIB 2 Ausgabe Mai 2023",
            "Was weißt du über die OIB 2?",
            "welche Punkte hat die OIB 2",
            "OIB-RL 2 Überblick",
            "gib mir eine Zusammenfassung der OIB 2",
        ],
    )
    def test_a_question_about_the_guideline_itself_names_its_family(self, query):
        from agent.common.norm_registry import family_query_number

        assert family_query_number(query) == "2"

    def test_a_part_number_resolves_to_its_family(self):
        from agent.common.norm_registry import family_query_number

        assert family_query_number("OIB-Richtlinie 2.3") == "2"

    def test_every_spelling_of_the_anchor_is_read(self):
        from agent.common.norm_registry import family_query_number

        assert family_query_number("oib rl 4 überblick") == "4"
        assert family_query_number("OIB-RL 4") == "4"
        assert family_query_number("richtlinie 4") == "4"
        assert family_query_number("was regelt die RL 4") == "4"

    @pytest.mark.parametrize(
        "query",
        [
            "OIB 2 Fluchtweglänge GK 4",
            "was sagt die OIB 2 zum Brandschutz",
            "Fluchtwege im Wohnbau",
            "OIB-RL 2 Pkt. 5.1",
            "OIB 2 Punkt 3.5.2",
            "OIB 2 Seite 12",
            "§ 12 OIB 2",
            "Tabelle 1b der OIB 2",
            "oib-rl_2_ausgabe_mai_2023.pdf",
            "OIB-Richtlinie 2 Anhang",
            "",
            "   ",
        ],
    )
    def test_everything_else_stays_an_ordinary_search(self, query):
        from agent.common.norm_registry import family_query_number

        assert family_query_number(query) is None

    @pytest.mark.parametrize(
        ("query", "part"),
        [
            ("OIB 2.2", "2.2"),
            ("Was weißt du über die OIB-Richtlinie 2.3?", "2.3"),
            ("OIB 2", None),
            ("Was weißt du über die OIB 2?", None),
            ("OIB 2 und 2.1", None),
            ("OIB 2.2 Fluchtweglänge", None),
        ],
    )
    def test_one_dotted_number_narrows_the_overview_to_that_part(self, query, part):
        from agent.common.norm_registry import family_query_part

        assert family_query_part(query) == part

    def test_two_families_named_at_once_are_not_one_overview(self):
        from agent.common.norm_registry import family_query_number

        assert family_query_number("OIB 2 und OIB 3") is None

    @pytest.mark.parametrize(
        "query", ["OIB 2 und 4", "OIB 2 und 4.", "OIB 2, 4", "OIB 2 oder 4", "OIB-RL 2/4", "OIB 2 und 4 Überblick"]
    )
    def test_a_second_key_chained_without_its_anchor_is_still_a_second_family(self, query):
        from agent.common.norm_registry import family_query_number

        assert family_query_number(query) is None

    @pytest.mark.parametrize("query", ["OIB 2 2023", "OIB-Richtlinie 2 Ausgabe 2023", "OIB 2, 2023", "OIB 2 und 2.1"])
    def test_a_year_or_a_part_of_the_same_family_is_not_a_second_family(self, query):
        from agent.common.norm_registry import family_query_number

        assert family_query_number(query) == "2"

    @pytest.mark.parametrize(
        "query",
        [
            "OIB RL 2",
            "OIB-Richtlinie 2",
            "OIB 2.2",
            "OIB-Richtlinie Nr. 2",
            "Richtlinei 2",
            "OIB 2 Ueberblik",
            "OIB 2 Zusammenfasung",
            "what is OIB guideline 2",
            "Was regelt die OIB-RL 2?",
        ],
    )
    def test_a_phrasing_or_typo_still_names_the_family(self, query):
        from agent.common.norm_registry import family_query_number

        assert family_query_number(query) == "2"

    @pytest.mark.parametrize(
        "query",
        [
            "OIB 2 Brandschutz Garagen",
            "Richtlinie 2 Brandschutz",
            "Fluchtweglänge GK 4 in der OIB 2",
            "OIB-RL 2 Schallschutz",
        ],
    )
    def test_a_topic_beside_the_number_stays_an_ordinary_search(self, query):
        from agent.common.norm_registry import family_query_number

        assert family_query_number(query) is None

    def test_a_number_the_turns_corpus_lacks_is_no_family(self):
        from agent.common.norm_registry import family_query_number
        from agent.common.norm_registry import oib_families

        families = oib_families(["oib-rl_2_ausgabe_mai_2023.pdf"])

        assert family_query_number("OIB 2", families) == "2"
        assert family_query_number("OIB 7", families) is None

    def test_the_detected_number_is_the_key_oib_families_groups_by(self):
        from agent.common.norm_registry import family_query_number
        from agent.common.norm_registry import oib_families

        families = oib_families(["oib-rl_2_ausgabe_mai_2023.pdf", "oib-rl_2.3_ausgabe_mai_2023.pdf"])

        assert [family.key for family in families] == [family_query_number("was weißt du über die OIB 2")]


PUBLISHED_OIB_2023 = [
    ("oib-rl_2_ausgabe_mai_2023.pdf", "guideline", "2", "OIB-Richtlinie 2, Ausgabe Mai 2023"),
    ("oib-rl_2.1_ausgabe_mai_2023.pdf", "guideline", "2.1", "OIB-Richtlinie 2.1, Ausgabe Mai 2023"),
    ("oib-richtlinie_2.2_ausgabe_mai_2023.pdf", "guideline", "2.2", "OIB-Richtlinie 2.2, Ausgabe Mai 2023"),
    ("oib-rl_2.3_ausgabe_mai_2023.pdf", "guideline", "2.3", "OIB-Richtlinie 2.3, Ausgabe Mai 2023"),
    ("oib-rl_3_ausgabe_mai_2023.pdf", "guideline", "3", "OIB-Richtlinie 3, Ausgabe Mai 2023"),
    ("oib-rl_4_ausgabe_mai_2023.pdf", "guideline", "4", "OIB-Richtlinie 4, Ausgabe Mai 2023"),
    ("oib-rl_6_ausgabe_mai_2023.pdf", "guideline", "6", "OIB-Richtlinie 6, Ausgabe Mai 2023"),
    (
        "oib-rl_2_leitfaden_ausgabe_mai_2023.pdf",
        "guide",
        None,
        "OIB-Richtlinie 2 – Leitfaden, Ausgabe Mai 2023",
    ),
    (
        "erlaeuterungen_oib-rl_2_ausgabe_mai_2023.pdf",
        "explanatory_note",
        None,
        "Erläuterungen zu OIB-Richtlinie 2, Ausgabe Mai 2023",
    ),
    (
        "erlaeuterungen_oib-rl_2.1_ausgabe_mai_2023.pdf",
        "explanatory_note",
        None,
        "Erläuterungen zu OIB-Richtlinie 2.1, Ausgabe Mai 2023",
    ),
    (
        "erlaeuterungen-zu-oib-richtlinie_2.2_ausgabe_mai_2023.pdf",
        "explanatory_note",
        None,
        "Erläuterungen zu OIB-Richtlinie 2.2, Ausgabe Mai 2023",
    ),
    (
        "erlaeuterungen_oib-rl_2.3_ausgabe_mai_2023.pdf",
        "explanatory_note",
        None,
        "Erläuterungen zu OIB-Richtlinie 2.3, Ausgabe Mai 2023",
    ),
    (
        "erlaeuterungen_oib-rl_3_ausgabe_mai_2023.pdf",
        "explanatory_note",
        None,
        "Erläuterungen zu OIB-Richtlinie 3, Ausgabe Mai 2023",
    ),
    (
        "erlaeuterungen_oib-rl_4_ausgabe_mai_2023.pdf",
        "explanatory_note",
        None,
        "Erläuterungen zu OIB-Richtlinie 4, Ausgabe Mai 2023",
    ),
    (
        "erlaeuterungen_oib-rl_6_ausgabe_mai_2023.pdf",
        "explanatory_note",
        None,
        "Erläuterungen zu OIB-Richtlinie 6, Ausgabe Mai 2023",
    ),
    (
        "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf",
        "amendment",
        None,
        "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023",
    ),
    (
        "aenderungen_oib-rl_2_leitfaden_ausgabe_mai_2023.pdf",
        "amendment",
        None,
        "Änderungen zu OIB-Richtlinie 2 – Leitfaden, Ausgabe Mai 2023",
    ),
    (
        "aenderungen_oib-rl_2.1_ausgabe_mai_2023.pdf",
        "amendment",
        None,
        "Änderungen zu OIB-Richtlinie 2.1, Ausgabe Mai 2023",
    ),
    (
        "aenderungen_oib-richtlinie_2.2_ausgabe_mai_2023.pdf",
        "amendment",
        None,
        "Änderungen zu OIB-Richtlinie 2.2, Ausgabe Mai 2023",
    ),
    (
        "aenderungen_oib-rl_2.3_ausgabe_mai_2023.pdf",
        "amendment",
        None,
        "Änderungen zu OIB-Richtlinie 2.3, Ausgabe Mai 2023",
    ),
    (
        "aenderungen_oib-rl_3_ausgabe_mai_2023.pdf",
        "amendment",
        None,
        "Änderungen zu OIB-Richtlinie 3, Ausgabe Mai 2023",
    ),
    (
        "aenderungen_oib-rl_4_ausgabe_mai_2023.pdf",
        "amendment",
        None,
        "Änderungen zu OIB-Richtlinie 4, Ausgabe Mai 2023",
    ),
    (
        "aenderungen_oib-rl_6_ausgabe_mai_2023.pdf",
        "amendment",
        None,
        "Änderungen zu OIB-Richtlinie 6, Ausgabe Mai 2023",
    ),
]


PUBLISHED_OIB_OTHER_EDITIONS = [
    ("richtlinie_1_12.04.19_0.pdf", "1", "OIB-Richtlinie 1, Ausgabe April 2019"),
    ("oib-rl-2-brandschutz-2019.pdf", "2", "OIB-Richtlinie 2, Ausgabe April 2019"),
    ("oib-rl-2.1-brandschutz-bei-betriebsbauten-2019.pdf", "2.1", "OIB-Richtlinie 2.1, Ausgabe April 2019"),
    (
        "oib-rl-2.2-brandschutz-bei-garagen-ueberdachten-stellplaetzen-und-parkdecks-2019.pdf",
        "2.2",
        "OIB-Richtlinie 2.2, Ausgabe April 2019",
    ),
    (
        "oib-rl-2.3-brandschutz-bei-gebaeuden-mit-einem-fluchtniveau-von-mehr-als-22-m-2019.pdf",
        "2.3",
        "OIB-Richtlinie 2.3, Ausgabe April 2019",
    ),
    ("oib-rl-3-hygiene-gesundheit-und-umweltschutz-2019.pdf", "3", "OIB-Richtlinie 3, Ausgabe April 2019"),
    ("oib-rl-4-nutzungssicherheit-und-barrierefreiheit-2019.pdf", "4", "OIB-Richtlinie 4, Ausgabe April 2019"),
    ("oib-rl-5-schallschutz-2019.pdf", "5", "OIB-Richtlinie 5, Ausgabe April 2019"),
    ("oib-rl-6-energieeinsparung-und-waermeschutz-2019.pdf", "6", "OIB-Richtlinie 6, Ausgabe April 2019"),
    ("oib-rl_6_september_2025.pdf", "6", "OIB-Richtlinie 6, Ausgabe September 2025"),
    ("oib-rl-6-energieeinsparung-und-waermeschutz-2015.pdf", "6", "OIB-Richtlinie 6, Ausgabe März 2015"),
]


class TestPublishedOibFilenames:
    @pytest.mark.parametrize(("file_name", "doc_class", "member", "title"), PUBLISHED_OIB_2023)
    def test_each_published_name_parses(self, file_name, doc_class, member, title):
        assert nr.oib_doc_class(file_name) == doc_class
        assert nr.oib_family_member(file_name) == member
        assert nr.guess_display_title(file_name) == title

    @pytest.mark.parametrize(("file_name", "member", "title"), PUBLISHED_OIB_OTHER_EDITIONS)
    def test_each_published_name_of_another_edition_parses(self, file_name, member, title):
        assert nr.oib_doc_class(file_name) == "guideline"
        assert nr.oib_family_member(file_name) == member
        assert nr.guess_display_title(file_name) == title

    def test_every_published_name_has_its_manifestation_in_the_austria_pack(self):
        pack = json.loads((REPO_ROOT / "configs" / "knowledge-packs" / "at.json").read_text(encoding="utf-8"))
        corpus = {r["corpusFile"] for r in pack["records"] if r["type"] == "manifestation"}
        assert {name for name, *_ in PUBLISHED_OIB_OTHER_EDITIONS} <= corpus

    def test_a_family_carries_the_stored_title_of_each_released_file(self):
        rows = [
            SimpleNamespace(file_name="oib-rl-2-text-80c174ce27a0.pdf", display_title="OIB-Richtlinie 2, Ausgabe 2023"),
            SimpleNamespace(
                file_name="oib-rl-2-3-text-b0617800e09a.pdf", display_title="OIB-Richtlinie 2.3, Ausgabe 2023"
            ),
        ]
        (family,) = nr.oib_families(rows)
        assert family.members == ("2", "2.3")
        assert family.titles == ("OIB-Richtlinie 2, Ausgabe 2023", "OIB-Richtlinie 2.3, Ausgabe 2023")

    def test_oib_2_family_holds_all_four_parts_under_published_names(self):
        families = nr.oib_families(name for name, *_ in PUBLISHED_OIB_2023)
        oib_2 = next(family for family in families if family.key == "2")
        assert oib_2.members == ("2", "2.1", "2.2", "2.3")
        assert "oib-richtlinie_2.2_ausgabe_mai_2023.pdf" in oib_2.files

    @pytest.mark.parametrize(
        ("published", "canonical"),
        [
            ("oib-richtlinie_2.2_ausgabe_mai_2023.pdf", "oib-rl_2.2_ausgabe_mai_2023.pdf"),
            (
                "erlaeuterungen-zu-oib-richtlinie_2.2_ausgabe_mai_2023.pdf",
                "erlaeuterungen_oib-rl_2.2_ausgabe_mai_2023.pdf",
            ),
            (
                "aenderungen_oib-richtlinie_2.2_ausgabe_mai_2023.pdf",
                "aenderungen_oib-rl_2.2_ausgabe_mai_2023.pdf",
            ),
            ("OIB-RL_3_ausgabe_mai_2023.pdf", "oib-rl_3_ausgabe_mai_2023.pdf"),
        ],
    )
    def test_published_spelling_canonicalises(self, published, canonical):
        assert nr.canonical_oib_file_name(published) == canonical

    @pytest.mark.parametrize(
        "file_name",
        [
            "richtlinie_2.2_garagen.pdf",  # no oib- stem
            "meine-oib-richtlinie_2.2_notizen.pdf",  # not anchored at the start
            "erlaeuterungen-zu-bauordnung.pdf",  # a role prefix without an OIB stem
            "oib-richtlinien-uebersicht.pdf",  # no separator after the stem
            "zu-oib-richtlinie_2.2.pdf",
            "richtlinie_2_01.02.20.pdf",  # a dated name the table does not list
            "oib-rl-2-brandschutz-2023.pdf",  # a titled name the table does not list
            *(
                f"oib-rl-{n}-aenderungen-gegenueber-version-2015.pdf"
                for n in ("1", "2", "2.1", "2.2", "2.3", "3", "4", "5", "6")
            ),
            "oib-rl-6-aenderungen-gegenueber-version-2011.pdf",
            "oib-rl_6_normaussentemperaturen.pdf",  # a table beside RL 6 2025, under the Richtlinie's stem
            "pfd_normaussentemperaturen_2015.pdf",  # a table published beside RL 6
        ],
    )
    def test_near_misses_stay_unrecognised(self, file_name):
        assert nr.oib_doc_class(file_name) is None
        assert nr.oib_family_member(file_name) is None
        assert nr.guess_display_title(file_name) is None

    @pytest.mark.parametrize(
        ("file_name", "guideline"),
        [
            *((f"oib-rl-{n}-aenderungen-gegenueber-version-2015.pdf", n) for n in ("1", "2", "2.1", "3", "6")),
            ("oib-rl-6-aenderungen-gegenueber-version-2011.pdf", "6"),
            ("leitfaden-oib-rl-2-aenderungen-gegenueber-version-2015.pdf", "2"),
            ("begriffsbestimmungen-aenderungen-gegenueber-version-2015.pdf", None),
            ("aenderungen_oib-rl_6_september_2025.pdf", "6"),
            ("aenderungen_oib-richtlinie_2.2_ausgabe_mai_2023.pdf", "2.2"),
            ("aenderungen_oib-rl_6-leitfaden_ausgabe_mai_2023.pdf", "6"),
        ],
    )
    def test_every_change_document_is_classed_as_one_with_the_guideline_it_changes(self, file_name, guideline):
        from agent.common.change_documents import names_guideline

        assert nr.guess_doc_class(file_name) == "oib_amendment"
        named = [number for number in ("1", "2", "2.1", "2.2", "3", "6") if names_guideline(file_name, [number])]
        assert named == ([guideline] if guideline else [])

    def test_every_published_amendments_file_is_classed_as_a_change_document(self):
        published_diffs = {name for name, doc_class, *_ in PUBLISHED_OIB_2023 if doc_class == "amendment"}
        assert len(published_diffs) == 8
        assert {nr.guess_doc_class(name) for name in published_diffs} == {"oib_amendment"}

    def test_a_guideline_is_not_a_change_document(self):
        assert nr.guess_doc_class("oib-rl_2_ausgabe_mai_2023.pdf") == "oib_guideline"


class TestRegistryStoredBeforeTheEnglishNames:
    def test_german_state_tokens_of_a_stored_registry_are_read_as_english_ones(self):
        stored = nr.NormsFile.model_validate({"states": {"wien": "Wien", "ausserhalb_oesterreichs": None}})
        assert stored.states == {"vienna": "Wien", "outside_austria": None}

    def test_a_prompt_view_line_of_an_older_pod_still_names_the_state(self):
        assert nr.extract_federal_state("confirmed:\n- bundesland=niederoesterreich") == "Niederösterreich"
        assert nr.extract_federal_state("confirmed:\n- federal_state=lower_austria") == "Niederösterreich"


class TestTheGermanRanksStillRead:
    def test_each_german_rank_reads_as_its_english_one(self):
        for old, new in nr.LEGACY_NORM_RANK.items():
            entry = nr.NormEntry.model_validate({"id": "x", "title": "t", "short": "s", "rank": old})
            assert entry.rank == new
