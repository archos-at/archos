import os
import subprocess
import sys

from cad_connector.official_server_process import LEFT_OUT

STARTING = f"""
import sys
sys.modules.update(dict.fromkeys({LEFT_OUT!r}))
from cad_connector.official_server_process import run_official_server
run_official_server(["--help"])
"""


def test_the_official_server_starts_without_the_packages_left_out(tmp_path):
    ran = subprocess.run(
        [sys.executable, "-c", STARTING], capture_output=True, text=True, env=os.environ | {"HOME": str(tmp_path)}
    )
    assert (ran.returncode, "--transport" in ran.stdout) == (0, True), ran.stderr
