from __future__ import annotations

import pytest
from ris_adapter.cache import ingested_marker_key
from ris_adapter.cache import ris_cache_ttl_seconds

_DAY = 24 * 60 * 60


class TestTtl:
    @pytest.mark.parametrize("bad", ["0", "-1", "abc", "", "  ", "${RIS_CACHE_TTL_DAYS}"])
    def test_invalid_falls_back_to_default(self, monkeypatch, bad):
        monkeypatch.setenv("RIS_CACHE_TTL_DAYS", bad)
        assert ris_cache_ttl_seconds() == 7 * _DAY


class TestKeys:
    def test_the_doc_key_moves_with_the_text_conversion(self):
        from ris_adapter.cache import DOC_TEXT_VERSION
        from ris_adapter.client import html_to_text

        markup = (
            "<html><head><title>T</title><script>x</script></head><body><div id='nav'>Nav</div>"
            "<div id='content'><span aria-hidden='true'>a)</span><span class='sr-only'>Litera a</span>"
            "<p>§ 63.</p><p>(1)\xa0 Text  hier</p></div></body></html>"
        )
        assert (DOC_TEXT_VERSION, html_to_text(markup)) == (2, ("T", "a)\n§ 63.\n(1) Text hier"))

    def test_ingested_marker_scoped_by_collection_and_url(self):
        assert ingested_marker_key("s_1", "https://x") != ingested_marker_key("s_2", "https://x")
        assert ingested_marker_key("s_1", "https://x") != ingested_marker_key("s_1", "https://y")
        assert ingested_marker_key("s_1", "https://x").startswith("ris:ingested:s_1:")
