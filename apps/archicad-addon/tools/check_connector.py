import argparse
import json
import subprocess
import threading
from pathlib import Path

STATUS_WITHIN_SECONDS = 60
STOP_WITHIN_SECONDS = 15


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Starts a connector as the add-on does and checks its first status line."
    )
    parser.add_argument("connector", type=Path)
    parser.add_argument("--workspace", default="https://app.example.com")
    args = parser.parse_args()
    command = [args.connector, "run", "--parent", "addon", "--workspace", args.workspace]
    # nosemgrep: python.lang.security.audit.dangerous-subprocess-use-tainted-env-args.dangerous-subprocess-use-tainted-env-args  # noqa: E501
    child = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    overdue = threading.Timer(STATUS_WITHIN_SECONDS, child.kill)
    overdue.start()
    line = child.stdout.readline()
    overdue.cancel()
    try:
        first = json.loads(line)
        if first.get("type") != "status":
            raise SystemExit(f"the first line is not a status: {line!r}")
        child.stdin.close()
        child.wait(STOP_WITHIN_SECONDS)
    except ValueError as error:
        raise SystemExit(f"the first line is not JSON: {line!r}") from error
    except subprocess.TimeoutExpired as error:
        raise SystemExit("the connector keeps running after its standard input was closed") from error
    finally:
        child.kill()
    print(f"started and stopped: {first}")


if __name__ == "__main__":
    main()
