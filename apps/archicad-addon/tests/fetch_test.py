import io
import sys
import tempfile
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "tools"))
import fetch

URL = "https://example.invalid/file"


def tries_until_kept(failures: list[Exception], target: Path) -> int:
    left, tries = list(failures), 0

    def answer(_url: str, timeout: int) -> io.BytesIO:
        nonlocal tries
        tries += 1
        if left:
            raise left.pop(0)
        return io.BytesIO(b"kept")

    fetch.time.sleep = lambda _seconds: None
    fetch.urllib.request.urlopen = answer
    try:
        fetch.copy_from(URL, target)
    except OSError:
        return -tries
    assert target.read_bytes() == b"kept"
    return tries


def main() -> None:
    lost = urllib.error.URLError("no name server answers")
    gone = urllib.error.HTTPError(URL, 404, "Not Found", None, None)
    with tempfile.TemporaryDirectory() as folder:
        target = Path(folder) / "file"
        assert tries_until_kept([lost, lost], target) == 3, "a lost connection is tried again"
        assert tries_until_kept([lost] * 9, target) == -4, "it gives up in the end"
        assert tries_until_kept([gone], target) == -1, "a file that is not there is told at once"
    print("fetch: passed")


if __name__ == "__main__":
    main()
