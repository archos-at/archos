import time

from cad_connector.instances import CACHE_SECONDS, Cached, as_the_preview_read_it


def test_what_the_preview_read_serves_its_apply_however_long_the_person_thinks():
    old = Cached("read long ago", 1, time.monotonic() - CACHE_SECONDS - 1)
    assert not old.is_fresh(1)
    with as_the_preview_read_it():
        assert old.is_fresh(1)
        assert not old.is_fresh(2)
    assert not old.is_fresh(1)
